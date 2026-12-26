/** The checks a location list passes before it's saved, from Settings and from setup. */
import { z } from "zod";
import { COUNTRIES } from "@/lib/places";

const Code = z.string().refine((c) => COUNTRIES.some((k) => k.code === c), "Not a country the app knows");

export const ListPlaces = z
  .array(
    z.discriminatedUnion("kind", [
      z.object({ kind: z.literal("country"), code: Code, focus: z.boolean().optional() }),
      z.object({ kind: z.literal("city"), name: z.string().trim().min(2).max(60), country: Code }),
    ]),
  )
  .max(200);

export const LocationLists = z
  .array(z.object({ id: z.string().regex(/^[a-z0-9-]{1,40}$/), name: z.string().trim().min(1).max(60), active: z.boolean(), remote: z.boolean(), places: ListPlaces }))
  .min(1)
  .max(50)
  .refine((lists) => lists.some((l) => l.active && (l.places.length || l.remote)), "Switch on at least one list that has a place, or remote jobs.");
