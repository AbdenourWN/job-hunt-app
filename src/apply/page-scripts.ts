/**
 * The scripts the app runs inside a form page (one frame at a time). They are strings, not functions, so no
 * build helper ends up inside them in the page. They read and mark the page; they never click or submit.
 */

/** The attach tiles of SAP SuccessFactors' application forms: their "+" opens the popup that holds the file input. */
const SF_PLUS = ".attachmentBtn .addAttachments[role='button']";

/**
 * Reads every field a person can fill in this frame and tags each with data-jh="<n>" (options of a radio or
 * checkbox group with data-jh="<n>:<i>"), numbering from `start`. Hidden fields (a later step of the form) are
 * left out, except file inputs, which sites hide behind their own "Attach" button, and SuccessFactors' attach
 * tiles, which have no file input until you press their "+". A fresh read clears the tags and outlines of an
 * earlier one, so no old number can point at the wrong field.
 */
export const READ_FORM = String.raw`(start) => {
  for (const el of document.querySelectorAll("[data-jh]")) el.removeAttribute("data-jh");
  for (const el of document.querySelectorAll("[data-jh-opener]")) el.removeAttribute("data-jh-opener");
  for (const el of document.querySelectorAll("[data-jh-box]")) { el.removeAttribute("data-jh-box"); el.removeAttribute("data-jh-colour"); }
  const text = (el) => (el ? (el.innerText || el.textContent || "") : "").replace(/\s+/g, " ").trim();
  const shown = (el) => !!el && (el.checkVisibility ? el.checkVisibility({ visibilityProperty: true }) : el.getClientRects().length > 0);
  const byIds = (ids) => ids.split(/\s+/).map((id) => document.getElementById(id)).filter(Boolean).map(text).join(" ").trim();
  // "First name*": the star only marks it required.
  const clean = (s) => s.replace(/\s*\*+\s*$/, "").replace(/\s+/g, " ").trim().slice(0, 300);
  const own = (el) => {
    if (el.getAttribute("aria-labelledby")) { const t = byIds(el.getAttribute("aria-labelledby")); if (t) return t; }
    if (el.id) { const l = document.querySelector('label[for="' + CSS.escape(el.id) + '"]'); if (l && text(l)) return text(l); }
    const wrap = el.closest("label"); if (wrap && text(wrap)) return text(wrap);
    return el.getAttribute("aria-label") || "";
  };
  // The name a field carries on the page: its own label, else the nearest label or legend around it.
  const labelOf = (el, skip, notName) => {
    const mine = skip ? "" : own(el);
    if (mine) return mine;
    let box = el.parentElement;
    for (let i = 0; box && i < 6; i++, box = box.parentElement) {
      const group = box.matches("fieldset") ? box.querySelector("legend") : [...box.querySelectorAll(":scope > label, :scope > legend, :scope > [class*='label' i], :scope > h3, :scope > h4, :scope > p")].find((g) => !notName || !notName.test(text(g)));
      if (group && !group.contains(el) && text(group)) return text(group);
    }
    return el.getAttribute("placeholder") || el.getAttribute("name") || "";
  };
  // The smallest box holding the field and its name: where the outline goes.
  const boxOf = (el, label) => {
    let box = el.parentElement;
    for (let i = 0; box && i < 6; i++, box = box.parentElement) if (label && text(box).includes(label.slice(0, 40))) return box;
    return el.parentElement || el;
  };
  // What a file input is for. Sites hide it behind their own button, so the label beside it often says only "Attach"
  // (Greenhouse's do). A button's words or a note on file types never name it; the group around it does.
  const NOT_A_LABEL = /^(attach|upload|choose|browse|select)( (a |your )?files?)?$|^accepted file types/i;
  const fileLabel = (el) => {
    const mine = own(el);
    if (mine && !NOT_A_LABEL.test(mine)) return mine;
    const group = el.closest("[role='group'][aria-labelledby]");
    return (group && byIds(group.getAttribute("aria-labelledby"))) || labelOf(el, true, NOT_A_LABEL);
  };
  const fields = [];
  let n = start;
  const add = (el, field, at) => {
    const id = String(n++);
    el.setAttribute("data-jh", id);
    const box = at || boxOf(el, field.label);
    box.setAttribute("data-jh-box", id);
    fields.push({ n: id, required: false, value: null, ...field, label: clean(field.label) });
    return id;
  };
  const required = (el, label) => el.required || el.getAttribute("aria-required") === "true" || /\*\s*$/.test(label);
  const done = new Set();

  for (const el of document.querySelectorAll("input, textarea, select, [role='combobox']:not(input)")) {
    if (done.has(el) || el.disabled || el.readOnly || el.closest("[aria-hidden='true']")) continue;
    const type = (el.getAttribute("type") || "").toLowerCase();
    if (el.tagName === "INPUT" && ["hidden", "submit", "button", "image", "reset", "search"].includes(type)) continue;
    if (type === "file") {
      const box = el.closest("div, fieldset, section") || el.parentElement;
      if (!shown(el) && !shown(box)) continue;
      const label = fileLabel(el);
      add(el, { kind: "file", label, required: required(el, label), accept: el.getAttribute("accept") || "" });
      continue;
    }
    if (!shown(el)) continue;
    // A phone field's country-code picker is part of the phone field, not a question of its own.
    if (el.getAttribute("role") === "combobox" && el.tagName !== "INPUT" && el.parentElement && el.parentElement.querySelector("input[type='tel']")) continue;
    if (type === "radio" || type === "checkbox") {
      const group = el.name ? [...document.querySelectorAll('input[type="' + type + '"][name="' + CSS.escape(el.name) + '"]')].filter(shown) : [el];
      group.forEach((g) => done.add(g));
      if (type === "checkbox" && group.length === 1) {
        const label = own(el) || labelOf(el, true);
        add(el, { kind: "checkbox", label, required: required(el, label), value: el.checked ? "yes" : "no", options: ["yes", "no"] });
        continue;
      }
      const container = el.closest("fieldset, [role='radiogroup'], [role='group']") || (el.parentElement && el.parentElement.parentElement) || el.parentElement || el;
      const label = container.matches("fieldset") && container.querySelector("legend") ? text(container.querySelector("legend")) : container.getAttribute("aria-labelledby") ? byIds(container.getAttribute("aria-labelledby")) : labelOf(container, true);
      const id = add(container, { kind: type, label, required: group.some((g) => required(g, label)), multiple: type === "checkbox", options: group.map((g) => clean(own(g) || g.value)) });
      group.forEach((g, i) => g.setAttribute("data-jh", id + ":" + i));
      const picked = group.filter((g) => g.checked).map((g) => clean(own(g) || g.value));
      fields[fields.length - 1].value = picked.length ? picked.join("; ") : null;
      continue;
    }
    if (el.tagName === "SELECT") {
      const label = own(el) || labelOf(el, true);
      const options = [...el.options].filter((o) => o.value !== "" && !/^(select|choose|please|--)/i.test(o.text.trim())).map((o) => o.text.replace(/\s+/g, " ").trim());
      const sel = el.selectedOptions[0];
      add(el, { kind: "select", label, required: required(el, label), multiple: el.multiple, options, value: sel && options.includes(sel.text.trim()) ? sel.text.trim() : null });
      continue;
    }
    if (el.getAttribute("role") === "combobox" || el.getAttribute("aria-autocomplete") === "list") {
      const label = own(el) || labelOf(el, true);
      const shownValue = text(el.closest("[class*='control' i], [class*='select' i]") || el.parentElement);
      add(el, { kind: "combobox", label, required: required(el, label), value: el.value || (shownValue && !/^(select|choose|start typing)/i.test(shownValue) ? shownValue : null) });
      continue;
    }
    const label = own(el) || labelOf(el, true);
    const kind = el.tagName === "TEXTAREA" ? "textarea" : ["email", "tel", "url", "number", "date", "password"].includes(type) ? type : "text";
    add(el, { kind, label, required: required(el, label), value: el.value || null });
  }

  // SuccessFactors: the tile's "+" stands in for the file field, named by the first label it points to
  // ("* Resume / CV:", the star marking it required).
  for (const plus of document.querySelectorAll("${SF_PLUS}")) {
    if (!shown(plus)) continue;
    const first = (plus.getAttribute("aria-labelledby") || "").split(/\s+/).filter(Boolean)[0];
    const named = first ? text(document.getElementById(first)) : "";
    plus.setAttribute("data-jh-opener", "");
    // Outlined, and checked for the file's name, on its own tile.
    add(plus, { kind: "file", label: named.replace(/^\*\s*/, "") || own(plus), required: /^\*/.test(named), accept: "", opener: true }, plus.closest(".attachmentBtn"));
  }
  return fields;
}`;

/** Marks the file inputs already on the page, so the one a popup then adds is told apart. */
export const MARK_FILE_INPUTS = String.raw`() => {
  for (const el of document.querySelectorAll("input[type='file']")) el.setAttribute("data-jh-old", "");
}`;

/** True once a SuccessFactors tile shows its tick: the site took the file. */
export const SF_UPLOADED = String.raw`(n) => {
  const plus = document.querySelector('[data-jh="' + n + '"]');
  const tick = plus && plus.closest(".attachmentBtn") && plus.closest(".attachmentBtn").querySelector("[id$='_attachSuccess']");
  return !!tick && tick.checkVisibility();
}`;

/**
 * What each tagged field holds now, to check that what the app typed stuck. A file field holds its file's name,
 * also when the site took the file and swapped the input for that name (`files` says which name to look for).
 */
export const READ_VALUES = String.raw`([ns, files]) => {
  const text = (el) => (el ? (el.innerText || el.textContent || "") : "").replace(/\s+/g, " ").trim();
  const onPage = (n) => {
    const box = document.querySelector('[data-jh-box="' + n + '"]');
    return files[n] && box && text(box).includes(files[n]) ? files[n] : null;
  };
  const out = {};
  for (const n of ns) {
    const el = document.querySelector('[data-jh="' + n + '"]');
    const group = [...document.querySelectorAll('[data-jh^="' + n + ':"]')];
    if (group.length) {
      out[n] = group.filter((g) => g.checked).length ? "picked" : null;
    } else if (!el) {
      out[n] = onPage(n);
    } else if (el.hasAttribute("data-jh-opener")) {
      // A SuccessFactors tile: its file's name on the page, or its tick.
      const tick = el.closest(".attachmentBtn") && el.closest(".attachmentBtn").querySelector("[id$='_attachSuccess']");
      out[n] = onPage(n) || (tick && tick.checkVisibility() ? files[n] || "attached" : null);
    } else if (el.type === "file") {
      out[n] = el.files && el.files.length ? el.files[0].name : onPage(n);
    } else if (el.type === "checkbox") {
      out[n] = el.checked ? "yes" : "no";
    } else if (el.tagName === "SELECT") {
      out[n] = el.selectedOptions.length && el.value ? text(el.selectedOptions[0]) : null;
    } else if (el.getAttribute("role") === "combobox") {
      const shown = text(el.closest("[class*='control' i], [class*='select' i]") || el.parentElement);
      out[n] = el.value || (shown && !/^(select|choose|start typing)/i.test(shown) ? shown : null);
    } else {
      out[n] = el.value || null;
    }
  }
  return out;
}`;

/** The options a combobox shows once opened: those of the list it controls, else the last list on the page. */
export const COMBO_OPTIONS = String.raw`(n) => {
  const el = document.querySelector('[data-jh="' + n + '"]');
  if (!el) return null;
  const id = el.getAttribute("aria-controls") || el.getAttribute("aria-owns");
  const visible = (l) => (l.checkVisibility ? l.checkVisibility() : l.getClientRects().length > 0);
  let list = id ? document.getElementById(id) : null;
  if (!list || !visible(list)) list = [...document.querySelectorAll("[role='listbox']")].filter(visible).pop() || null;
  if (!list) return null;
  return [...list.querySelectorAll("[role='option']")].map((o) => (o.innerText || o.textContent || "").replace(/\s+/g, " ").trim()).filter(Boolean).slice(0, 61);
}`;

/** Clicks the shown option whose text matches best (exact, then starts with, then contains). True when one was clicked. */
export const PICK_OPTION = String.raw`([n, want]) => {
  const el = document.querySelector('[data-jh="' + n + '"]');
  const norm = (s) => s.toLowerCase().replace(/\s+/g, " ").trim();
  const id = el && (el.getAttribute("aria-controls") || el.getAttribute("aria-owns"));
  const visible = (l) => (l.checkVisibility ? l.checkVisibility() : l.getClientRects().length > 0);
  let list = id ? document.getElementById(id) : null;
  if (!list || !visible(list)) list = [...document.querySelectorAll("[role='listbox']")].filter(visible).pop() || null;
  if (!list) return false;
  const options = [...list.querySelectorAll("[role='option']")];
  const w = norm(want);
  const pick = options.find((o) => norm(o.textContent || "") === w) || options.find((o) => norm(o.textContent || "").startsWith(w)) || options.find((o) => norm(o.textContent || "").includes(w));
  if (!pick) return false;
  pick.scrollIntoView({ block: "nearest" });
  pick.click();
  return true;
}`;

/**
 * Outlines each field's box in its colour (green, amber, red) with a style the page can't confuse with its
 * own. A field turns green once you change it, so what is left to check stays visible.
 */
export const OUTLINE = String.raw`(colours) => {
  const COLOURS = { green: "#22c55e", amber: "#f59e0b", red: "#ef4444" };
  let style = document.getElementById("jh-outline-style");
  if (!style) {
    style = document.createElement("style");
    style.id = "jh-outline-style";
    document.head.appendChild(style);
  }
  style.textContent = Object.entries(COLOURS).map(([c, hex]) => '[data-jh-colour="' + c + '"] { outline: 2px solid ' + hex + ' !important; outline-offset: 3px !important; border-radius: 6px; }').join("\n");
  for (const [n, colour] of Object.entries(colours)) {
    const box = document.querySelector('[data-jh-box="' + n + '"]');
    if (!box) continue;
    box.setAttribute("data-jh-colour", colour);
    const settle = () => box.setAttribute("data-jh-colour", "green");
    box.addEventListener("input", settle, { once: true });
    box.addEventListener("change", settle, { once: true });
  }
}`;
