
/**
 * Edit / delete controls for place cards, the "Manage places" panel and the
 * places.json export. Used by the Nearby page.
 */

import { escapeHtml } from "./place-card.js";
import {
  clearAllChanges,
  countChanges,
  deletePlace,
  formatPlacesJson,
  isEdited,
  loadOverrides,
  restorePlace,
  revertEdit,
  saveEdit,
} from "./overrides.js";

const TYPES = [
  "restaurant",
  "cafe",
  "shop",
  "street",
  "mall",
  "attraction",
  "hotel",
  "person",
  "product",
  "other",
];

let ctx = null;
let dialogEl = null;
let lastFocus = null;

/**
 * @param {{
 *  getBaseDb: () => any,          // published places.json as loaded
 *  getRawText: () => string|null, // its original text
 *  getDb: () => any,              // after local edits/deletions
 *  onChanged: () => void,         // re-apply overrides and re-render
 * }} options
 */
export function initCardEditor(options) {
  ctx = options;
  dialogEl = document.createElement("div");
  dialogEl.className = "modal-backdrop";
  dialogEl.hidden = true;
  document.body.appendChild(dialogEl);
  dialogEl.addEventListener("click", (e) => {
    if (e.target === dialogEl) closeDialog();
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !dialogEl.hidden) closeDialog();
  });

  // Card buttons (event delegation: cards are re-rendered often)
  document.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-card-action]");
    if (!btn) return;
    const id = btn.getAttribute("data-place-id");
    const action = btn.getAttribute("data-card-action");
    if (action === "edit") openEditDialog(id);
    else if (action === "delete") openDeleteDialog(id);
  });
}

function findBasePlace(id) {
  return (ctx.getBaseDb().places || []).find((p) => p.id === id) || null;
}

function findPlace(id) {
  return (ctx.getDb().places || []).find((p) => p.id === id) || null;
}

/** Edit / Delete buttons shown at the bottom of a card. */
export function cardManageRow(place) {
  const edited = isEdited(place.id);
  return (
    '<div class="card-manage">' +
    (edited ? '<span class="chip chip-edited">已在這部裝置編輯</span>' : "") +
    '<button class="mini-btn" type="button" data-card-action="edit" data-place-id="' +
    escapeHtml(place.id) +
    '">編輯</button>' +
    '<button class="mini-btn mini-btn-danger" type="button" data-card-action="delete" data-place-id="' +
    escapeHtml(place.id) +
    '">刪除</button>' +
    "</div>"
  );
}

/* ---------------------------- dialog shell ---------------------------- */

function openDialog(html, labelledBy) {
  lastFocus = document.activeElement;
  dialogEl.innerHTML =
    '<div class="modal" role="dialog" aria-modal="true" aria-labelledby="' +
    labelledBy +
    '">' +
    html +
    "</div>";
  dialogEl.hidden = false;
  document.body.classList.add("modal-open");
  const first = dialogEl.querySelector("input, select, textarea, button");
  first?.focus({ preventScroll: true });
}

function closeDialog() {
  dialogEl.hidden = true;
  dialogEl.innerHTML = "";
  document.body.classList.remove("modal-open");
  if (lastFocus && document.contains(lastFocus)) lastFocus.focus?.();
}

/* ------------------------------ delete ------------------------------- */

function openDeleteDialog(id) {
  const place = findPlace(id);
  if (!place) return;
  openDialog(
    '<h2 id="dlg-title" class="modal-title">要刪除這張卡片嗎？</h2>' +
      '<p class="modal-place">' +
      escapeHtml(place.name) +
      "</p>" +
      '<p class="muted">這張卡片會在這部裝置的「附近」和「滑動」頁面中移除。你可以在「管理地點」中還原它。</p>' +
      '<div class="modal-actions">' +
      '<button class="btn btn-ghost" type="button" data-dlg="cancel">取消</button>' +
      '<button class="btn btn-danger" type="button" data-dlg="confirm-delete">刪除卡片</button>' +
      "</div>",
    "dlg-title"
  );
  dialogEl.querySelector('[data-dlg="cancel"]').addEventListener("click", closeDialog);
  dialogEl
    .querySelector('[data-dlg="confirm-delete"]')
    .addEventListener("click", () => {
      deletePlace(id, place, ctx.getBaseDb().updated_at);
      closeDialog();
      ctx.onChanged();
      flash("已刪除「" + place.name + "」。");
    });
}

/* ------------------------------- edit -------------------------------- */

function val(v) {
  return v == null ? "" : String(v);
}

function input(name, label, value, opts = {}) {
  return (
    '<label class="form-field' +
    (opts.half ? " half" : "") +
    '">' +
    escapeHtml(label) +
    '<input id="f-' +
    name +
    '" name="' +
    name +
    '" type="' +
    (opts.type || "text") +
    '" value="' +
    escapeHtml(val(value)) +
    '" ' +
    (opts.attrs || "") +
    " /></label>"
  );
}

function textarea(name, label, value, rows = 3) {
  return (
    '<label class="form-field">' +
    escapeHtml(label) +
    '<textarea id="f-' +
    name +
    '" name="' +
    name +
    '" rows="' +
    rows +
    '">' +
    escapeHtml(val(value)) +
    "</textarea></label>"
  );
}

function openEditDialog(id) {
  const place = findPlace(id);
  if (!place) return;
  const names = place.names || {};
  const loc = place.location || {};
  const contact = place.contact || {};
  const source = place.source || {};
  const edited = isEdited(id);

  const typeOptions = TYPES.map(
    (t) =>
      '<option value="' +
      t +
      '"' +
      (t === place.type ? " selected" : "") +
      ">" +
      t +
      "</option>"
  ).join("");

  const hasPin = loc.lat != null && loc.lng != null;

  openDialog(
    '<h2 id="dlg-title" class="modal-title">Edit card</h2>' +
      '<form id="edit-form" novalidate>' +
      '<fieldset class="form-group"><legend>Place</legend>' +
      input("name", "Name (searched location)", place.name, { attrs: "required" }) +
      '<div class="form-row">' +
      input("names_zh", "Chinese name (繁體)", names["zh-Hant"], { half: true }) +
      input("names_en", "English name", names.en, { half: true }) +
      "</div>" +
      '<div class="form-row">' +
      input("names_ja", "Japanese name", names.ja, { half: true }) +
      input("names_primary", "Primary local name", names.primary, { half: true }) +
      "</div>" +
      '<label class="form-field">Type<select id="f-type" name="type">' +
      typeOptions +
      "</select></label>" +
      textarea("description", "Description", place.description) +
      input("tags", "Tags (comma separated)", (place.tags || []).join(", ")) +
      input("aliases", "Aliases (comma separated)", (place.aliases || []).join(", ")) +
      "</fieldset>" +
      '<fieldset class="form-group"><legend>Location</legend>' +
      input("address", "Address", loc.address) +
      '<div class="form-row">' +
      input("area", "Area", loc.area, { half: true }) +
      input("city", "City", loc.city, { half: true }) +
      "</div>" +
      input("country", "Country code", loc.country) +
      '<div class="form-row">' +
      input("lat", "Latitude", loc.lat, { half: true, attrs: 'inputmode="decimal"' }) +
      input("lng", "Longitude", loc.lng, { half: true, attrs: 'inputmode="decimal"' }) +
      "</div>" +
      '<p class="form-hint">Leave latitude and longitude empty if the location is unknown. Changing the name does not move the map pin — update the coordinates too if the pin is wrong.</p>' +
      (hasPin
        ? '<a class="form-link" target="_blank" rel="noopener" href="https://www.google.com/maps/search/?api=1&query=' +
          encodeURIComponent(loc.lat + "," + loc.lng) +
          '">Check current pin on Google Maps</a>'
        : "") +
      "</fieldset>" +
      '<fieldset class="form-group"><legend>Contact &amp; video</legend>' +
      input("phone", "Phone", contact.phone, { attrs: 'inputmode="tel"' }) +
      input("website", "Website", contact.website, {
        attrs: 'inputmode="url" placeholder="https://"',
      }) +
      (contact.instagram !== undefined
        ? input("instagram", "Instagram", contact.instagram)
        : "") +
      textarea("quote", "KOL quote", source.quote, 2) +
      '<label class="form-check"><input type="checkbox" id="f-needs_review" name="needs_review"' +
      (place.needs_review ? " checked" : "") +
      " /> Needs review</label>" +
      "</fieldset>" +
      '<p class="form-id">ID (kept unchanged): <code>' +
      escapeHtml(place.id) +
      "</code></p>" +
      '<p class="form-error" id="edit-error" hidden></p>' +
      '<div class="modal-actions">' +
      (edited
        ? '<button class="btn btn-ghost" type="button" data-dlg="revert">復原我的編輯</button>'
        : "") +
      '<button class="btn btn-ghost" type="button" data-dlg="cancel">取消</button>' +
      '<button class="btn btn-primary" type="submit">儲存</button>' +
      "</div>" +
      "</form>",
    "dlg-title"
  );

  const form = dialogEl.querySelector("#edit-form");
  dialogEl.querySelector('[data-dlg="cancel"]').addEventListener("click", closeDialog);
  dialogEl.querySelector('[data-dlg="revert"]')?.addEventListener("click", () => {
    revertEdit(id);
    closeDialog();
    ctx.onChanged();
    flash("Edit undone.");
  });
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    const result = readForm(form, place);
    if (result.error) {
      const err = dialogEl.querySelector("#edit-error");
      err.textContent = result.error;
      err.hidden = false;
      err.scrollIntoView({ block: "nearest" });
      return;
    }
    saveEdit(result.place, ctx.getBaseDb().updated_at);
    closeDialog();
    ctx.onChanged();
    flash("Saved “" + result.place.name + "”.");
  });
}

function splitList(s) {
  return String(s || "")
    .split(/[,，]/)
    .map((x) => x.trim())
    .filter(Boolean);
}

function parseCoord(s) {
  const t = String(s || "").trim();
  if (!t) return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : NaN;
}

function readForm(form, original) {
  const f = (name) => form.elements[name];
  const text = (name) => (f(name) ? f(name).value.trim() : "");
  const place = JSON.parse(JSON.stringify(original));

  const name = text("name");
  if (!name) return { error: "Name cannot be empty." };

  const lat = parseCoord(text("lat"));
  const lng = parseCoord(text("lng"));
  if (Number.isNaN(lat) || Number.isNaN(lng))
    return { error: "Latitude and longitude must be numbers." };
  if ((lat == null) !== (lng == null))
    return { error: "Enter both latitude and longitude, or leave both empty." };
  if (lat != null && (lat < -90 || lat > 90))
    return { error: "Latitude must be between -90 and 90." };
  if (lng != null && (lng < -180 || lng > 180))
    return { error: "Longitude must be between -180 and 180." };

  const website = text("website");
  if (website && !/^https?:\/\//i.test(website))
    return { error: "Website must start with http:// or https://." };

  place.name = name;
  place.type = f("type").value;

  const names = { ...(place.names || {}) };
  const nameFields = {
    "zh-Hant": text("names_zh"),
    en: text("names_en"),
    ja: text("names_ja"),
    primary: text("names_primary"),
  };
  for (const [k, v] of Object.entries(nameFields)) {
    if (v) names[k] = v;
    else if (k in names) names[k] = "";
  }
  if (Object.keys(names).length) place.names = names;

  place.description = f("description").value.trim();
  place.tags = splitList(f("tags").value);
  place.aliases = splitList(f("aliases").value);

  const oldLoc = place.location || {};
  const coordsChanged =
    (oldLoc.lat ?? null) !== lat || (oldLoc.lng ?? null) !== lng;
  place.location = {
    ...oldLoc,
    address: text("address"),
    area: text("area"),
    city: text("city"),
    country: text("country"),
    lat,
    lng,
  };

  place.contact = {
    ...(place.contact || {}),
    phone: text("phone"),
    website,
  };
  if (f("instagram")) place.contact.instagram = text("instagram");

  place.source = { ...(place.source || {}), quote: f("quote").value.trim() };
  place.needs_review = Boolean(f("needs_review").checked);

  if (coordsChanged) {
    const enr = { ...(place.enrichment || {}) };
    if (lat != null) {
      enr.maps_url =
        "https://www.google.com/maps/search/?api=1&query=" + lat + "," + lng;
      enr.geocode_status = "resolved";
    } else {
      // Old pin removed: point the map link at a name search instead.
      const q = [name, place.location.area, place.location.city]
        .filter(Boolean)
        .join(", ");
      enr.maps_url =
        "https://www.google.com/maps/search/?api=1&query=" + encodeURIComponent(q);
      enr.geocode_status = "missing";
    }
    // The stored OSM link referred to the old pin.
    if (enr.osm_url) delete enr.osm_url;
    place.enrichment = enr;
  }

  place.id = original.id;
  return { place };
}

/* --------------------------- changes panel --------------------------- */

let panelEl = null;

function ensurePanel() {
  if (panelEl) return panelEl;
  panelEl = document.createElement("section");
  panelEl.className = "panel changes-panel";
  panelEl.id = "changes-panel";
  const list = document.getElementById("list");
  list.parentNode.insertBefore(panelEl, list);
  panelEl.addEventListener("click", onPanelClick);
  panelEl.addEventListener("input", (e) => {
    if (e.target.id === "manage-search") renderManageResults();
  });
  // Tapping 管理地點 opens the panel and shows 編輯 / 刪除 on every card;
  // tapping it again closes the panel and hides those buttons.
  panelEl.addEventListener(
    "toggle",
    (e) => {
      if (e.target instanceof HTMLDetailsElement) syncManageMode();
    },
    true
  );
  return panelEl;
}

export function renderChangesPanel() {
  const panel = ensurePanel();
  const ov = loadOverrides();
  const { edited, deleted } = countChanges(ov);
  const wasOpen = panel.querySelector("details")?.open ?? false;
  const searchValue = panel.querySelector("#manage-search")?.value ?? "";

  const baseDb = ctx.getBaseDb();
  const stale =
    ov.base_updated_at && baseDb.updated_at && ov.base_updated_at !== baseDb.updated_at;

  const editedItems = Object.keys(ov.edits)
    .map((id) => {
      const p = findPlace(id) || ov.edits[id];
      const inBase = Boolean(findBasePlace(id));
      const dis = inBase ? "" : " disabled";
      return (
        "<li><span>" +
        escapeHtml(p.name) +
        (inBase ? "" : ' <em class="muted">(no longer in published data)</em>') +
        '</span><span class="changes-actions"><button class="mini-btn" type="button" data-panel="edit" data-place-id="' +
        escapeHtml(id) +
        '"' +
        dis +
        '>編輯</button><button class="mini-btn" type="button" data-panel="revert" data-place-id="' +
        escapeHtml(id) +
        '">復原</button></span></li>'
      );
    })
    .join("");
  const deletedItems = Object.entries(ov.deleted)
    .map(
      ([id, info]) =>
        "<li><span>" +
        escapeHtml(info.name || id) +
        '</span><span class="changes-actions"><button class="mini-btn" type="button" data-panel="restore" data-place-id="' +
        escapeHtml(id) +
        '">還原</button></span></li>'
    )
    .join("");

  const summary =
    edited || deleted
      ? "已編輯 " + edited + " 張 · 已刪除 " + deleted + " 張"
      : "這部裝置沒有變更";

  panel.innerHTML =
    "<details" +
    (wasOpen || searchValue ? " open" : "") +
    '><summary class="changes-summary">管理地點 <span class="changes-count">' +
    escapeHtml(summary) +
    "</span></summary>" +
    '<p class="muted changes-help">管理期間，每張卡片會顯示<strong>編輯</strong>和<strong>刪除</strong>；再按一次「管理地點」即可隱藏。變更只會儲存在這個瀏覽器。如要更新已發佈的 app，請匯出 places.json 再發佈。</p>' +
    (stale
      ? '<p class="form-hint">The published data changed since you made these edits. Your edits are still applied on top of it.</p>'
      : "") +
    '<label class="form-field">Find any place (all areas)<input id="manage-search" type="search" placeholder="Name, city, area or address" value="' +
    escapeHtml(searchValue) +
    '" autocomplete="off" /></label>' +
    '<div id="manage-results" class="manage-results"></div>' +
    (edited
      ? '<h3 class="changes-heading">已編輯</h3><ul class="changes-list">' + editedItems + "</ul>"
      : "") +
    (deleted
      ? '<h3 class="changes-heading">已刪除</h3><ul class="changes-list">' + deletedItems + "</ul>"
      : "") +
    '<div class="changes-buttons"><button class="btn btn-primary" type="button" data-panel="export">匯出 places.json</button>' +
    (edited || deleted
      ? '<button class="btn btn-ghost" type="button" data-panel="discard">捨棄所有本機變更</button>'
      : "") +
    "</div>" +
    '<p class="status lcd" id="changes-status" hidden></p>' +
    "</details>";
  renderManageResults();
  syncManageMode();
}

/** Show the card 編輯 / 刪除 buttons only while the 管理地點 panel is open. */
function syncManageMode() {
  const open = Boolean(panelEl?.querySelector("details")?.open);
  document.body.classList.toggle("manage-mode", open);
}

function renderManageResults() {
  const box = panelEl?.querySelector("#manage-results");
  const q = (panelEl?.querySelector("#manage-search")?.value || "")
    .trim()
    .toLowerCase();
  if (!box) return;
  if (!q) {
    box.innerHTML = "";
    return;
  }
  const matches = (ctx.getDb().places || []).filter((p) => {
    const loc = p.location || {};
    const names = p.names || {};
    const hay = [
      p.name,
      ...(p.aliases || []),
      ...Object.values(names),
      loc.city,
      loc.area,
      loc.address,
    ]
      .filter(Boolean)
      .join(" ")
      .toLowerCase();
    return hay.includes(q);
  });
  if (!matches.length) {
    box.innerHTML = '<p class="muted">No places match.</p>';
    return;
  }
  box.innerHTML =
    '<ul class="changes-list">' +
    matches
      .slice(0, 30)
      .map(
        (p) =>
          "<li><span>" +
          escapeHtml(p.name) +
          ' <em class="muted">' +
          escapeHtml(p.location?.city || "") +
          '</em></span><span class="changes-actions"><button class="mini-btn" type="button" data-panel="edit" data-place-id="' +
          escapeHtml(p.id) +
          '">編輯</button><button class="mini-btn mini-btn-danger" type="button" data-card-action="delete" data-place-id="' +
          escapeHtml(p.id) +
          '">刪除</button></span></li>'
      )
      .join("") +
    "</ul>" +
    (matches.length > 30
      ? '<p class="muted">' + (matches.length - 30) + " more — refine the search.</p>"
      : "");
}

function onPanelClick(e) {
  const btn = e.target.closest("[data-panel]");
  if (!btn) return;
  const action = btn.getAttribute("data-panel");
  const id = btn.getAttribute("data-place-id");
  if (action === "edit") openEditDialog(id);
  else if (action === "revert") {
    revertEdit(id);
    ctx.onChanged();
  } else if (action === "restore") {
    restorePlace(id);
    ctx.onChanged();
  } else if (action === "discard") openDiscardDialog();
  else if (action === "export") exportJson();
}

function openDiscardDialog() {
  openDialog(
    '<h2 id="dlg-title" class="modal-title">要捨棄本機變更嗎？</h2>' +
      '<p class="muted">All edits and deletions made in this browser will be removed, and the published places will come back. Export first if you want to keep them.</p>' +
      '<div class="modal-actions">' +
      '<button class="btn btn-ghost" type="button" data-dlg="cancel">取消</button>' +
      '<button class="btn btn-danger" type="button" data-dlg="confirm-discard">捨棄</button>' +
      "</div>",
    "dlg-title"
  );
  dialogEl.querySelector('[data-dlg="cancel"]').addEventListener("click", closeDialog);
  dialogEl
    .querySelector('[data-dlg="confirm-discard"]')
    .addEventListener("click", () => {
      clearAllChanges();
      closeDialog();
      ctx.onChanged();
    });
}

function flash(msg) {
  const el = panelEl?.querySelector("#changes-status");
  if (!el) return;
  el.textContent = msg;
  el.hidden = false;
}

export function exportJson() {
  const db = ctx.getDb();
  const out = { ...db };
  const { edited, deleted } = countChanges();
  if (edited || deleted)
    out.updated_at = new Date().toISOString().replace(/\.\d{3}Z$/, "Z");
  const text = formatPlacesJson(out, ctx.getRawText(), ctx.getBaseDb());
  const blob = new Blob([text], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = "places.json";
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
  flash("Exported places.json (" + (out.places || []).length + " places).");
  return text;
}
