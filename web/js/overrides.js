/**
 * Local edits and deletions of place cards.
 *
 * The app is static (GitHub Pages), so changes made in the UI cannot be written
 * back to data/places.json. They are stored in this browser's localStorage as a
 * small overlay on top of the published file and applied every time the file is
 * loaded. "Export places.json" writes the merged result in the same format as
 * the repo file so it can be published later.
 */

const OVERRIDES_KEY = "travel_app_place_overrides_v1";

function emptyOverrides() {
  return { version: 1, base_updated_at: null, edits: {}, deleted: {} };
}

export function loadOverrides() {
  try {
    const raw = localStorage.getItem(OVERRIDES_KEY);
    if (!raw) return emptyOverrides();
    const data = JSON.parse(raw);
    if (!data || typeof data !== "object") return emptyOverrides();
    return {
      version: 1,
      base_updated_at: data.base_updated_at ?? null,
      edits: data.edits && typeof data.edits === "object" ? data.edits : {},
      deleted:
        data.deleted && typeof data.deleted === "object" ? data.deleted : {},
    };
  } catch {
    return emptyOverrides();
  }
}

function saveOverrides(ov) {
  const empty =
    !Object.keys(ov.edits).length && !Object.keys(ov.deleted).length;
  if (empty) localStorage.removeItem(OVERRIDES_KEY);
  else localStorage.setItem(OVERRIDES_KEY, JSON.stringify(ov));
}

export function countChanges(ov = loadOverrides()) {
  return {
    edited: Object.keys(ov.edits).length,
    deleted: Object.keys(ov.deleted).length,
  };
}

export function isEdited(id, ov = loadOverrides()) {
  return Object.prototype.hasOwnProperty.call(ov.edits, id);
}

/** Record an edited place (full place object). The id never changes. */
export function saveEdit(place, baseUpdatedAt) {
  const ov = loadOverrides();
  if (!ov.base_updated_at) ov.base_updated_at = baseUpdatedAt ?? null;
  ov.edits[place.id] = JSON.parse(JSON.stringify(place));
  delete ov.deleted[place.id];
  saveOverrides(ov);
}

/** Undo the local edit of one place (back to the published version). */
export function revertEdit(id) {
  const ov = loadOverrides();
  delete ov.edits[id];
  saveOverrides(ov);
}

export function deletePlace(id, snapshot, baseUpdatedAt) {
  const ov = loadOverrides();
  if (!ov.base_updated_at) ov.base_updated_at = baseUpdatedAt ?? null;
  ov.deleted[id] = {
    name: snapshot?.name || id,
    deleted_at: new Date().toISOString(),
  };
  saveOverrides(ov);
}

export function restorePlace(id) {
  const ov = loadOverrides();
  delete ov.deleted[id];
  saveOverrides(ov);
}

export function clearAllChanges() {
  localStorage.removeItem(OVERRIDES_KEY);
}

function isPlainObject(v) {
  return v && typeof v === "object" && !Array.isArray(v);
}

/**
 * Apply stored edits/deletions to a places database.
 * Returns a new object; the input is not modified.
 */
export function applyOverrides(db, ov = loadOverrides()) {
  const out = JSON.parse(JSON.stringify(db));
  out.places = (out.places || [])
    .filter((p) => !Object.prototype.hasOwnProperty.call(ov.deleted, p.id))
    .map((p) => {
      const edit = ov.edits[p.id];
      if (!edit) return p;
      // Stored edits are complete place objects, so replace (a deep merge
      // would bring back fields the edit removed, such as a stale osm_url).
      const merged = JSON.parse(JSON.stringify(edit));
      merged.id = p.id;
      // Edits saved before added_at existed do not carry it; keep the
      // published added time so the place still sorts by latest added.
      if (merged.added_at == null && p.added_at != null) {
        merged.added_at = p.added_at;
      }
      return merged;
    });
  return out;
}

/* ------------------------------------------------------------------ */
/* Python-compatible JSON formatting                                    */
/* json.dumps(db, ensure_ascii=False, indent=2) + "\n"                   */
/* ------------------------------------------------------------------ */

/**
 * Collect original number literals keyed by a stable path. Places are keyed
 * by their id (not array index) so deletions do not shift the mapping.
 */
function collectNumberLiterals(text, db) {
  const literals = [];
  let i = 0;
  const n = text.length;
  while (i < n) {
    const c = text[i];
    if (c === '"') {
      i++;
      while (i < n) {
        if (text[i] === "\\") i += 2;
        else if (text[i] === '"') {
          i++;
          break;
        } else i++;
      }
      continue;
    }
    if (c === "-" || (c >= "0" && c <= "9")) {
      const m = /-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?/y;
      m.lastIndex = i;
      const hit = m.exec(text);
      if (hit) {
        literals.push(hit[0]);
        i += hit[0].length;
        continue;
      }
    }
    i++;
  }

  const map = new Map();
  let cursor = 0;
  function walk(v, path) {
    if (typeof v === "number") {
      map.set(path, { value: v, literal: literals[cursor++] });
    } else if (Array.isArray(v)) {
      v.forEach((item, idx) => {
        const key =
          isPlainObject(item) && typeof item.id === "string"
            ? "@" + item.id
            : String(idx);
        walk(item, path + "/" + key);
      });
    } else if (isPlainObject(v)) {
      for (const [k, val] of Object.entries(v)) walk(val, path + "/" + k);
    }
  }
  walk(db, "");
  return map;
}

function pyEscapeString(s) {
  let out = '"';
  for (const ch of s) {
    const code = ch.codePointAt(0);
    if (ch === '"') out += '\\"';
    else if (ch === "\\") out += "\\\\";
    else if (ch === "\n") out += "\\n";
    else if (ch === "\r") out += "\\r";
    else if (ch === "\t") out += "\\t";
    else if (ch === "\b") out += "\\b";
    else if (ch === "\f") out += "\\f";
    else if (code < 0x20) out += "\\u" + code.toString(16).padStart(4, "0");
    else out += ch;
  }
  return out + '"';
}

/**
 * Serialize like Python's json.dumps(indent=2, ensure_ascii=False) + newline.
 * originalText/originalDb: the places.json as loaded, used to keep the
 * original spelling of unchanged numbers (e.g. 1.0).
 */
export function formatPlacesJson(db, originalText = null, originalDb = null) {
  const literals =
    originalText && originalDb ? collectNumberLiterals(originalText, originalDb) : null;

  function write(v, path, indent) {
    const pad = "  ".repeat(indent);
    const padIn = "  ".repeat(indent + 1);
    if (v === null || v === undefined) return "null";
    if (typeof v === "number") {
      const rec = literals?.get(path);
      if (rec && rec.value === v && rec.literal !== undefined) return rec.literal;
      return Number.isFinite(v) ? String(v) : "null";
    }
    if (typeof v === "string") return pyEscapeString(v);
    if (typeof v === "boolean") return v ? "true" : "false";
    if (Array.isArray(v)) {
      if (!v.length) return "[]";
      const items = v.map((item, idx) => {
        const key =
          isPlainObject(item) && typeof item.id === "string"
            ? "@" + item.id
            : String(idx);
        return padIn + write(item, path + "/" + key, indent + 1);
      });
      return "[\n" + items.join(",\n") + "\n" + pad + "]";
    }
    if (isPlainObject(v)) {
      const keys = Object.keys(v);
      if (!keys.length) return "{}";
      const items = keys.map(
        (k) =>
          padIn +
          pyEscapeString(k) +
          ": " +
          write(v[k], path + "/" + k, indent + 1)
      );
      return "{\n" + items.join(",\n") + "\n" + pad + "}";
    }
    return "null";
  }

  return write(db, "", 0) + "\n";
}
