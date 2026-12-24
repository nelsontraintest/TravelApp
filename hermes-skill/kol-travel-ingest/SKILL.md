---
name: kol-travel-ingest
description: "Add or improve places in travel_app data/places.json from a travel YouTube video, an Instagram post or reel, or a Google Maps link, then open a pull request for the user to merge. Use when the user sends any of these links (including over WhatsApp), asks to ingest a travel vlog or post, enrich place names, or update the travel_app data."
version: 2.0.0
author: travel_app
license: MIT
platforms: [linux, macos, windows]
metadata:
  hermes:
    tags: [youtube, instagram, google-maps, travel, kol, places, ingest, travel_app, pull-request]
    related_skills: [youtube-content, maps]
    requires_toolsets: [terminal]
---

# TravelApp link ingest (kol-travel-ingest)

## Overview

The user only sends a link: a YouTube travel video, an Instagram post or reel, or a Google Maps link.
Read the places in it, research them on the web, update `data/places.json` (deduplicated, grouped by region,
Traditional Chinese), and **open a pull request**. The user merges it. After the merge, GitHub Pages updates
the live app (usually in 1–2 minutes).

**Do all the work on the agent's own computer.** Never use or suggest the user's MacBook, and do not ask the user
to run commands or approve prompts on their devices.

**Never push to `main` and never merge.** Do not use `./scripts/publish_places.sh` or
`ingest_pipeline.py --publish`: both push straight to `origin/main`. Every change goes through a pull request.

Live app: https://nelsontraintest.github.io/TravelApp/web/

## Inputs

- **A YouTube travel video link**: add the places shown in the video.
- **An Instagram post or reel link** (`instagram.com/p/...`, `/reel/...`, `/reels/...`, or `/<user>/reel/...`):
  add the places shown or named in the post, the same way as a YouTube video.
- **A Google Maps link** (including short `maps.app.goo.gl` links): improve one existing place, or add it if it is
  not in the data. If the user names the card, use that card; otherwise match the link to a place and say which one
  was updated.
- **Several links in one message**: handle them together in one pull request.

Don't use this for general YouTube summaries (use `youtube-content`) or live "near me" queries (that is the web app).

## Project paths

Work in a clone of https://github.com/nelsontraintest/TravelApp on the agent's own computer. All paths are relative
to the repo root:

```text
SKILL_DIR=hermes-skill/kol-travel-ingest
DATA=data/places.json
SCHEMA=data/schema.json
```

## Workflow (follow in order)

### 1. Start from the latest main

- `git fetch` and start from the latest `origin/main`.
- Read `data/schema.json` and this guide, and follow their fields.
- Check open pull requests with `gh pr list`. If an earlier TravelApp data PR is still open and this new link also
  changes `data/places.json`, base the new branch on that open PR's branch so the two do not conflict, and say so in
  the new PR. If that earlier PR has already been merged, start from the latest `main`.
- Run commands directly. If a command fails before it runs, retry it immediately. If no files for this link have
  appeared after a few minutes, the attempt is stuck: stop it and start the ingest again.

### 2. Read the link

#### YouTube

Get the transcript, title and description, for example:

```bash
uv pip install youtube-transcript-api
uv run python3 fetch_transcript.py "YOUTUBE_URL" --timestamps --language zh-Hans,zh-Hant,zh,en,ja,ko
```

If the transcript is empty, retry without `--language`. If it is still empty, use the title, description and chapters,
or the video frames. Do not invent places.

List the places actually visited or featured. Ignore filler, ads with no place name, and vague "a cafe nearby"
without a name.

#### Instagram

`yt-dlp` can read public posts. Public posts worked without a login on 2026-12-25.

1. **Caption and author first.**

   ```bash
   yt-dlp --ignore-no-formats-error --skip-download --dump-json <url>
   ```

   Read `description` for the caption, `uploader` for the account name, and `channel` for the handle. A numbered
   caption often lists every place with its Instagram handle and address. Resolve any `maps.app.goo.gl` links in
   the caption.
2. **Reel: check the frames.** Download it (`yt-dlp -f mp4 -o reel.mp4 <url>`), extract frames with ffmpeg (about one
   every 2-3 seconds), and also make one contact sheet so the frames can be checked together. Read the on-screen place
   names and shop signs, and compare them with the caption. On the 2026-12-25 Hong Kong vinyl-cafe reel, the caption
   and the frames named the same five cafes.
3. **Skip audio transcription** when the caption and the frames already name every place. Transcribe only when they
   do not.
4. **Photo post or carousel:** download every image with
   `yt-dlp --ignore-no-formats-error --write-thumbnail --skip-download -o "%(id)s" <url>` and read the text in each image.
5. If Instagram does not show the post without a login, say so and ask the user for a screenshot or the caption
   instead of guessing.

#### Google Maps

- Resolve short links (`maps.app.goo.gl`) by following the redirect.
- Read the place name, address, coordinates and details, and fill or correct the matching place, including
  `enrichment.maps_url`.
- **A different branch of the same shop is a new place, not a duplicate.** On 2026-12-25 the Cotiz link was the
  Lisboeta branch, so it was added as The Cotiz (Lisboeta branch); the existing Praia Grande branch was left unchanged.

### 3. Research each place

Research each place on the web: address, coordinates, Chinese and English names, phone, website.

- **Never invent coordinates.** Leave them empty (`null`) and mark `needs_review` if not found.
- A coordinate for the shop's building is acceptable when it comes from a real lookup, such as the Hong Kong
  government's address lookup or OpenStreetMap, and matches the address. Record which lookup it came from.
- The helper scripts can enrich and merge an extracted array (they never publish unless `--publish` is passed, which
  must not be used):

  ```bash
  python3 "$SKILL_DIR/scripts/ingest_pipeline.py" /tmp/travel_app/extract_<id>.json
  # or step by step:
  python3 "$SKILL_DIR/scripts/enrich_places.py" /tmp/travel_app/extract_<id>.json > /tmp/travel_app/enriched.json
  python3 "$SKILL_DIR/scripts/merge_places.py" /tmp/travel_app/enriched.json
  ```

  Check the result afterwards: the scripts do not apply the deduplication, grouping or Traditional Chinese rules below.

### 4. Deduplicate

- If a new place duplicates an existing one, **keep the existing place and remove the new one**. This includes when
  the YouTube play times are the same.
- Search the existing data by name, alias, street and Instagram account.
- Decide this yourself. **Do not ask the user to check duplicates one by one.**
- A different branch of the same shop is a new place.

### 5. Group by region

Places in the same region belong together, whatever the region is. A region is the city or territory a traveler treats
as one destination, not each district, neighborhood or town inside it.

- Set `location.city` to the region's name, and keep the district or neighborhood in `location.area`.
- **Macau:** places in Coloane, Taipa, Cotai, the Macau peninsula and Nam Van all belong to 澳門. Use
  `location.city` = `澳門`, with the district in `location.area` in Traditional Chinese, and keep one `澳門` preview pin.
- **Hong Kong:** places in districts and towns such as Fanling, Central, Wan Chai, Sheung Wan, Sai Ying Pun,
  Causeway Bay, Sham Shui Po and Cheung Sha Wan belong to Hong Kong. Use `location.city` = `Hong Kong`, the same as the
  existing Hong Kong places, keep the district in `location.area`, and keep one Hong Kong preview pin. New district
  labels are written in Traditional Chinese, for example 西營盤, 銅鑼灣, 深水埗, 中環 and 長沙灣. Do not rewrite the older
  English district labels unless the user asks.
- **Tokyo:** places in Tokyo neighborhoods such as Kiyosumi-Shirakawa belong to Tokyo. Use `location.city` = `Tokyo`,
  keep the neighborhood in `location.area`, and keep one Tokyo preview pin.
- **Any other region:** match the region name already used in the data when one exists, and give each region one
  preview pin in `demo_pins`. Do not split a region into several pins by district.
- Separate cities that are their own destinations stay separate, for example Sapporo, Otaru and Furano in Hokkaido,
  unless the user says otherwise.
- **Do not regroup the existing Fanling places into Hong Kong unless the user asks.** That offer is still unanswered.
- If a new place falls in a region that is currently split across pins, group that region the same way, except for
  that unanswered Fanling offer.
- If `merge_places.py` moves or renames a preview pin, put the existing pin back.

### 6. Traditional Chinese and added time

- Write Chinese text, including area labels, in Traditional Chinese.
- **Added time:** if places in the data have `added_at`, give every new place `added_at` set to the current time
  (UTC, like `2026-12-23T06:45:50Z`), so the app's 最新加入 sort shows it first. Keep the original `added_at` when
  updating an existing place. `scripts/merge_places.py` does this when used.

### 7. Format and validate

- JSON format: 2-space indent, Chinese unescaped, trailing newline.
- Run the validator and confirm it passes:

  ```bash
  python3 "$SKILL_DIR/scripts/validate_places.py"
  ```

### 8. Commit, push a branch, open a pull request

- Commit on a new branch, push the branch, and open a pull request against `main` that changes only the data files
  needed (usually only `data/places.json`). Never `git add -A`.
- Use `gh` on the agent's own computer (logged in as nelsontraintest):

  ```bash
  git checkout -b ingest-<source>-<id> origin/main
  git add -- data/places.json
  git commit -m "Add places from <video, post or place name>"
  git push -u origin ingest-<source>-<id>
  gh pr create --base main --title "..." --body "..."
  ```

- **Do not push to `main` and do not merge.** The user merges.
- Before reporting, read the pull request diff and confirm it contains the places found in the link.
- If GitHub write access stops working, say so plainly instead of switching to the user's devices.

### 9. Reply to the user

Reply briefly: the pull request link, what was added, changed or removed as duplicates, the region each new place was
grouped under, and anything uncertain. The change reaches the live app after the user merges the pull request.

## Data fields (extraction guidance)

`data/places.json` has `version`, `updated_at`, `kols`, `demo_pins` and `places`. See `data/schema.json` and
`references/schema.md` for the full field list.

Each extracted place matches:

```json
[
  {
    "type": "restaurant",
    "name": "Exact Name",
    "names": { "primary": "日本語名", "en": "English Name", "ja": "日本語名", "zh-Hant": "繁體中文名" },
    "aliases": [],
    "description": "one short sentence from context",
    "tags": ["city-or-area", "food-type"],
    "source": {
      "youtube_url": "FULL_URL",
      "youtube_title": "",
      "kol_id": "kol_slug",
      "timestamp_sec": 123,
      "quote": "short quote from transcript"
    },
    "location": {
      "lat": null,
      "lng": null,
      "address": "",
      "city": "Region name, e.g. 澳門 / Hong Kong / Tokyo",
      "country": "",
      "area": "district or neighborhood if known"
    },
    "contact": { "phone": "", "website": "" },
    "enrichment": { "rating": null, "photos": [], "maps_url": "" },
    "confidence": 0.7,
    "needs_review": true,
    "origin": "kol"
  }
]
```

- Allowed `type` values: `restaurant`, `cafe`, `shop`, `street`, `mall`, `attraction`, `hotel`, `person`,
  `product`, `other`.
- For people, also allow: `"person": { "role": "designer", "bio": "", "related_places": [] }`
- `names.primary` is the local/native name, `names.en` the English name, `names.ja` the Japanese name, and
  `names.zh-Hant` the Traditional Chinese name. Keep `name` as the display default.
- Set `timestamp_sec` when possible for YouTube videos.
- Prefer lower `confidence` when the name is unclear; set `needs_review: true` unless the name is crystal clear.
- Do not set `added_at` in the extracted array; it is stamped when the place is added (see step 6).
- Never invent lat/lng.
- Long transcripts: work in chunks, then merge and dedupe by name + region.
- **Instagram source:** put the Instagram post URL in `source.youtube_url` and the caption's first line or post title
  in `source.youtube_title`, so the card's link opens the post. Set `timestamp_sec` to null. Add or reuse a `kols`
  entry for the Instagram account, with the account name and the handle in `notes`.

Write the extracted array to a temp file, for example `/tmp/travel_app/extract_<id>.json`.

## Other rules

- Do not publish changes to the card edit/delete UI unless the user asks.

## Dev-only: local preview

Only if the user asks to test without a pull request, the agent can serve the app on its own computer:

```bash
./scripts/serve.sh
```

## Verification checklist

- [ ] Started from the latest `main` (or from an open data PR's branch, noted in the PR)
- [ ] Places read from the link (YouTube transcript; Instagram caption first, then frames; Google Maps after resolving the short link)
- [ ] Each place researched on the web; no invented coordinates
- [ ] Duplicates removed, keeping the existing place; no one-by-one questions to the user
- [ ] Places grouped by region; Fanling left unchanged unless asked
- [ ] Chinese text in Traditional Chinese
- [ ] New places have `added_at`
- [ ] `validate_places.py` ok
- [ ] Committed on a branch, branch pushed, pull request opened against `main`; nothing pushed to `main`, nothing merged
- [ ] Pull request diff read and confirmed to contain the places from the link
- [ ] User got the pull request link and a short summary
