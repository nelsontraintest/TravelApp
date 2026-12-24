import { getLikes } from "./storage.js";

/** Score how similar a candidate is to the user's liked places (tag overlap). */
export function similarityScore(candidate, allPlaces, likedIds) {
  if (!likedIds.size) return 0;
  const liked = allPlaces.filter((p) => likedIds.has(p.id));
  if (!liked.length) return 0;

  const likedTags = new Set(liked.flatMap((p) => p.tags || []));
  const likedTypes = new Set(liked.map((p) => p.type));
  const likedCities = new Set(
    liked.map((p) => (p.location && p.location.city) || "").filter(Boolean)
  );

  let score = 0;
  for (const tag of candidate.tags || []) {
    if (likedTags.has(tag)) score += 2;
  }
  if (likedTypes.has(candidate.type)) score += 2;
  const city = (candidate.location && candidate.location.city) || "";
  if (city && likedCities.has(city)) score += 1;
  return score;
}

/**
 * Nearby results: KOL places + preference-origin places that match likes.
 * Preference suggestions are marked with reason "like_preference".
 * When cityFilter is set (All in area), includes places without lat/lng.
 */
export function rankNearby(places, { lat, lng, radiusKm, cityFilter, haversineKm }) {
  const likedIds = getLikes();
  const withDist = [];
  const cityKey = cityFilter ? cityFilter.toLowerCase() : "";

  for (const place of places) {
    const loc = place.location || {};
    const hasCoords = loc.lat != null && loc.lng != null;
    const placeCity = (loc.city || "").toLowerCase();

    if (cityKey) {
      if (placeCity !== cityKey) continue;
    } else if (!hasCoords) {
      continue;
    }

    let distanceKm;
    let ungeocoded = false;
    if (hasCoords) {
      distanceKm = haversineKm(lat, lng, loc.lat, loc.lng);
      if (!cityKey && distanceKm > radiusKm) continue;
    } else {
      distanceKm = Infinity;
      ungeocoded = true;
    }

    const origin = place.origin || "kol";
    const sim = similarityScore(place, places, likedIds);

    if (origin === "like_preference") {
      if (!likedIds.size || sim < 2) continue;
    }

    withDist.push({
      place,
      distanceKm,
      ungeocoded,
      suggestionReason:
        origin === "like_preference" ? "like_preference" : "kol",
      similarity: sim,
    });
  }

  withDist.sort((a, b) => {
    if (a.suggestionReason !== b.suggestionReason) {
      return a.suggestionReason === "kol" ? -1 : 1;
    }
    if (a.ungeocoded !== b.ungeocoded) {
      return a.ungeocoded ? 1 : -1;
    }
    return a.distanceKm - b.distanceKm;
  });

  return withDist;
}

/** Parsed added time in ms, or null when missing/invalid. */
export function addedTime(place) {
  const raw = place && place.added_at;
  if (typeof raw !== "string" || !raw.trim()) return null;
  const ms = Date.parse(raw);
  return Number.isFinite(ms) ? ms : null;
}

/** Latest added time among places, or null if none has one. */
export function latestAddedTime(places) {
  let latest = null;
  for (const place of places || []) {
    const t = addedTime(place);
    if (t != null && (latest == null || t > latest)) latest = t;
  }
  return latest;
}

/**
 * Newest added first. Places added at the same time keep their current
 * (distance) order; places without a usable added_at go last.
 */
export function sortByNewestAdded(ranked) {
  return ranked
    .map((item, index) => ({ item, index, t: addedTime(item.place) }))
    .sort((a, b) => {
      if (a.t == null && b.t == null) return a.index - b.index;
      if (a.t == null) return 1;
      if (b.t == null) return -1;
      if (a.t !== b.t) return b.t - a.t;
      return a.index - b.index;
    })
    .map((x) => x.item);
}
