/**
 * OpenAI's strict answer shapes (Codex's --output-schema) want every field of an object listed as required. The
 * app's shapes have a few optional fields: those become required but may be null, and the nulls the AI fills
 * them with are taken out again before the answer is checked against the app's own shape.
 */

type Json = Record<string, unknown>;

const isObject = (v: unknown): v is Json => typeof v === "object" && v !== null && !Array.isArray(v);

/** May this schema also be null? */
function withNull(schema: Json): Json {
  if (Array.isArray(schema.type)) return schema.type.includes("null") ? schema : { ...schema, type: [...schema.type, "null"] };
  if (typeof schema.type === "string") return schema.type === "null" ? schema : { ...schema, type: [schema.type, "null"] };
  return { anyOf: [schema, { type: "null" }] };
}

/** The shape with every field required: the ones that weren't may be null. */
export function strictSchema(schema: Json): Json {
  const out: Json = { ...schema };
  if (isObject(schema.properties)) {
    const required = new Set(Array.isArray(schema.required) ? (schema.required as string[]) : []);
    out.properties = Object.fromEntries(
      Object.entries(schema.properties).map(([key, sub]) => {
        const strict = isObject(sub) ? strictSchema(sub) : sub;
        return [key, required.has(key) || !isObject(strict) ? strict : withNull(strict)];
      }),
    );
    out.required = Object.keys(schema.properties);
    out.additionalProperties = false;
  }
  if (isObject(schema.items)) out.items = strictSchema(schema.items);
  for (const key of ["anyOf", "oneOf", "allOf"] as const) {
    if (Array.isArray(schema[key])) out[key] = (schema[key] as unknown[]).map((s) => (isObject(s) ? strictSchema(s) : s));
  }
  return out;
}

/** The answer without the nulls strictSchema let in: a null in a field the app's shape left optional goes. */
export function dropAddedNulls(value: unknown, schema: Json): unknown {
  if (Array.isArray(value)) return isObject(schema.items) ? value.map((v) => dropAddedNulls(v, schema.items as Json)) : value;
  if (!isObject(value)) return value;
  const branch = [schema, ...(["anyOf", "oneOf", "allOf"] as const).flatMap((k) => (Array.isArray(schema[k]) ? (schema[k] as Json[]) : []))].find((s) => isObject(s.properties));
  if (!branch) return value;
  const props = branch.properties as Json;
  const required = new Set(Array.isArray(branch.required) ? (branch.required as string[]) : []);
  const out: Json = {};
  for (const [key, v] of Object.entries(value)) {
    if (v === null && !required.has(key)) continue;
    out[key] = isObject(props[key]) ? dropAddedNulls(v, props[key] as Json) : v;
  }
  return out;
}
