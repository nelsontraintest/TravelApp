import {
  formatDistance,
  getCurrentPosition,
  haversineKm,
  locationFromQuery,
} from "./geo.js";
import {
  rankNearby,
  addedTime,
  latestAddedTime,
  sortByNewestAdded,
} from "./recommend.js";
import {
  escapeHtml,
  localNameLine,
  photoHtml,
  quoteHtml,
  actionRow,
  ungeocodedChip,
} from "./place-card.js";
import { applyOverrides } from "./overrides.js";
import {
  cardManageRow,
  initCardEditor,
  renderChangesPanel,
} from "./edit-ui.js";

const statusEl = document.getElementById("status");
const listEl = document.getElementById("list");
const radiusEl = document.getElementById("radius");
const demoEl = document.getElementById("demo");
const locateBtn = document.getElementById("locate");
const radiusAllEl = document.getElementById("radius-all");
const sortRowEl = document.getElementById("sort-row");

const SORT_KEY = "travel_app_nearby_sort_v1";
/** "distance" (default order) or "newest" (latest added first). */
let sortMode = loadSortMode();

function loadSortMode() {
  try {
    return localStorage.getItem(SORT_KEY) === "newest" ? "newest" : "distance";
  } catch {
    return "distance";
  }
}

function saveSortMode(mode) {
  try {
    localStorage.setItem(SORT_KEY, mode);
  } catch {
    /* storage unavailable: keep the choice for this visit only */
  }
}

function isAllInArea() {
  return isPreviewMode() && radiusEl.value === "all";
}

/** The sort control is only offered with a preview area and All in area. */
function syncSortControl() {
  if (!sortRowEl) return;
  sortRowEl.hidden = !isAllInArea();
  for (const btn of sortRowEl.querySelectorAll("[data-sort]")) {
    const on = btn.dataset.sort === sortMode;
    btn.classList.toggle("active", on);
    btn.setAttribute("aria-pressed", on ? "true" : "false");
  }
}

/** Added date in the user's zone label style, e.g. 2026年12月23日. */
function formatAddedDate(ms) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Macau",
    year: "numeric",
    month: "numeric",
    day: "numeric",
  }).formatToParts(new Date(ms));
  const get = (type) => parts.find((p) => p.type === type)?.value || "";
  return `${get("year")}年${get("month")}月${get("day")}日`;
}

/** Added date and time (Macau time), e.g. 2026年12月23日 14:45. */
function formatAddedDateTime(ms) {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Macau",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date(ms));
  const get = (type) => parts.find((p) => p.type === type)?.value || "";
  return `${formatAddedDate(ms)} ${get("hour")}:${get("minute")}`;
}

function addedDivider(text, extraClass = "") {
  const el = document.createElement("div");
  el.className = "added-divider" + (extraClass ? " " + extraClass : "");
  el.innerHTML = `<span>${escapeHtml(text)}</span>`;
  return el;
}

/** Published places.json as loaded (before local edits/deletions). */
let baseDb = { places: [], demo_pins: [] };
let baseText = null;
/** places.json with local edits/deletions applied. */
let placesDb = { places: [], demo_pins: [] };
/** @type {Record<string, {lat:number,lng:number,label:string,city?:string,preview_url?:string}>} */
let demoLocations = {};
let userLoc = null;
let activePreviewId = null;

function setStatus(msg, isError = false) {
  statusEl.textContent = msg;
  statusEl.classList.toggle("error", isError);
}

function isPreviewMode() {
  return userLoc?.source === "demo" && activePreviewId != null;
}

function syncRadiusOptions({ defaultAll = false } = {}) {
  if (!radiusAllEl) return;
  if (isPreviewMode()) {
    radiusAllEl.hidden = false;
    if (defaultAll || radiusEl.value === "all") {
      radiusEl.value = "all";
    }
  } else {
    radiusAllEl.hidden = true;
    if (radiusEl.value === "all") {
      radiusEl.value = "1";
    }
  }
}

function buildDemoPinOptions() {
  demoLocations = {};
  const pins = placesDb.demo_pins || [];
  demoEl.innerHTML = '<option value="">—</option>';
  for (const pin of pins) {
    if (!pin.id || pin.lat == null || pin.lng == null) continue;
    demoLocations[pin.id] = {
      lat: pin.lat,
      lng: pin.lng,
      label: pin.label || pin.id,
      city: pin.city,
      preview_url: pin.preview_url,
    };
    const opt = document.createElement("option");
    opt.value = pin.id;
    opt.textContent = pin.label || pin.id;
    demoEl.appendChild(opt);
  }
}

async function loadPlaces() {
  const res = await fetch("../data/places.json", { cache: "no-store" });
  if (!res.ok) throw new Error("Could not load places.json");
  baseText = await res.text();
  baseDb = JSON.parse(baseText);
  placesDb = applyOverrides(baseDb);
  buildDemoPinOptions();
}

function getRankOptions() {
  const useAllInArea = isPreviewMode() && radiusEl.value === "all";
  const preview = activePreviewId ? demoLocations[activePreviewId] : null;
  return {
    lat: userLoc.lat,
    lng: userLoc.lng,
    radiusKm: useAllInArea ? Infinity : parseFloat(radiusEl.value) || 1,
    cityFilter: useAllInArea && preview?.city ? preview.city : null,
    haversineKm,
  };
}

function render() {
  listEl.innerHTML = "";
  if (!userLoc) {
    syncSortControl();
    listEl.innerHTML =
      '<div class="empty"><strong>Waiting for location</strong>Tap the button to use your iPhone location, or pick a preview area.</div>';
    return;
  }

  const useAllInArea = isPreviewMode() && radiusEl.value === "all";
  let ranked = rankNearby(placesDb.places || [], getRankOptions());
  syncSortControl();
  const newestSort = useAllInArea && sortMode === "newest";
  if (newestSort) ranked = sortByNewestAdded(ranked);
  // "New" = added in the most recent addition across the whole database.
  const globalLatest = latestAddedTime(placesDb.places || []);

  if (!ranked.length) {
    const hint = useAllInArea
      ? "No ingested places for this area yet."
      : "Try a larger radius, pick a preview area, or choose All in area.";
    listEl.innerHTML = `<div class="empty panel"><strong>No travel spots nearby</strong>Nothing from your KOL database (or like suggestions) in range. ${hint}</div>`;
    return;
  }

  if (newestSort && globalLatest != null) {
    const areaLatest = latestAddedTime(ranked.map((r) => r.place));
    if (areaLatest == null || areaLatest < globalLatest) {
      listEl.appendChild(
        addedDivider(
          areaLatest == null
            ? "這個地區沒有最新加入的地點"
            : `這個地區最近一次加入：${formatAddedDateTime(areaLatest)}`,
          "added-note"
        )
      );
    }
  }

  let prevAdded = null;
  ranked.forEach(({ place, distanceKm, suggestionReason, ungeocoded }, i) => {
    const addedMs = addedTime(place);
    const isNew = globalLatest != null && addedMs === globalLatest;
    if (newestSort) {
      if (i === 0 || addedMs !== prevAdded) {
        listEl.appendChild(
          addedDivider(
            addedMs == null ? "加入時間不明" : `${formatAddedDateTime(addedMs)} 加入`
          )
        );
      }
      prevAdded = addedMs;
    }
    const card = document.createElement("article");
    card.className = "place-card";
    card.dataset.placeId = place.id;
    card.style.animationDelay = `${i * 40}ms`;

    const originLabel =
      suggestionReason === "like_preference"
        ? "From your likes (not KOL)"
        : "From KOL video";

    const tags = (place.tags || [])
      .slice(0, 4)
      .map((t) => `<span class="chip">${escapeHtml(t)}</span>`)
      .join("");

    const distLabel = ungeocoded || !Number.isFinite(distanceKm)
      ? "位置未定"
      : formatDistance(distanceKm);

    card.innerHTML = `
      ${photoHtml(place)}
      <div class="row" style="justify-content:space-between">
        <h3>${escapeHtml(place.name)}</h3>
        <span class="distance${ungeocoded ? " distance-ungeocoded" : ""}">${escapeHtml(distLabel)}</span>
      </div>
      ${localNameLine(place)}
      <div class="meta">
        <span class="chip">${escapeHtml(place.type)}</span>
        <span class="chip origin-${suggestionReason === "like_preference" ? "like" : "kol"}">${originLabel}</span>
        ${isNew ? '<span class="chip chip-new" title="最近一次加入的地點">新</span>' : ""}
        ${
          newestSort
            ? `<span class="chip chip-added">${
                addedMs == null ? "加入時間不明" : `${escapeHtml(formatAddedDate(addedMs))} 加入`
              }</span>`
            : ""
        }
        ${ungeocodedChip(place)}
        ${tags}
      </div>
      <p class="muted">${escapeHtml(place.description || place.location?.address || "")}</p>
      ${quoteHtml(place)}
      ${actionRow(place)}
      ${cardManageRow(place)}
    `;
    listEl.appendChild(card);
  });
}


function previewStatusMessage(demo) {
  const useAllInArea = radiusEl.value === "all";
  if (useAllInArea) {
    return `Previewing ${demo.label} (not your location) — all places in area`;
  }
  const radiusKm = parseFloat(radiusEl.value) || 1;
  const hint =
    radiusKm < 5 ? " — try All in area to see every ingested spot" : "";
  return `Previewing ${demo.label} (not your location)${hint}`;
}

async function locateFromDevice() {
  setStatus("Getting your location…");
  try {
    userLoc = await getCurrentPosition();
    activePreviewId = null;
    syncRadiusOptions();
    setStatus(
      `Located (±${Math.round(userLoc.accuracy || 0)} m). Showing spots within radius.`
    );
    demoEl.value = "";
    render();
  } catch (err) {
    setStatus(err.message, true);
  }
}

function applyDemo() {
  const key = demoEl.value;
  if (!key) {
    activePreviewId = null;
    syncRadiusOptions();
    userLoc = null;
    render();
    setStatus("Ready. Use your location on iPhone Safari (allow when prompted).");
    return;
  }
  const demo = demoLocations[key];
  if (!demo) return;
  activePreviewId = key;
  userLoc = { lat: demo.lat, lng: demo.lng, source: "demo" };
  syncRadiusOptions({ defaultAll: true });
  setStatus(previewStatusMessage(demo));
  render();
}

locateBtn.addEventListener("click", locateFromDevice);
sortRowEl?.addEventListener("click", (e) => {
  const btn = e.target.closest("[data-sort]");
  if (!btn) return;
  const mode = btn.dataset.sort === "newest" ? "newest" : "distance";
  if (mode === sortMode) return;
  sortMode = mode;
  saveSortMode(mode);
  render();
});

radiusEl.addEventListener("change", () => {
  if (isPreviewMode()) {
    const demo = demoLocations[activePreviewId];
    if (demo) setStatus(previewStatusMessage(demo));
  }
  render();
});
demoEl.addEventListener("change", applyDemo);

function refreshFromOverrides() {
  placesDb = applyOverrides(baseDb);
  renderChangesPanel();
  render();
}

(async function init() {
  try {
    await loadPlaces();
    initCardEditor({
      getBaseDb: () => baseDb,
      getRawText: () => baseText,
      getDb: () => placesDb,
      onChanged: refreshFromOverrides,
    });
    renderChangesPanel();
    const fromQuery = locationFromQuery();
    if (fromQuery) {
      userLoc = fromQuery;
      activePreviewId = null;
      syncRadiusOptions();
      setStatus("Location from link query (?lat=&lng=). Try 5–15 km radius if needed.");
      render();
    } else {
      syncRadiusOptions();
      render();
      setStatus("Ready. Use your location on iPhone Safari (allow when prompted).");
    }
  } catch (err) {
    setStatus(err.message, true);
  }
})();
