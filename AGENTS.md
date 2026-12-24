# travel_app

When adding or improving places in this repo from a link:

- Travel DB path: `data/places.json` (fields: `data/schema.json`)
- Ingest workflow: `kol-travel-ingest` (see `hermes-skill/kol-travel-ingest/SKILL.md`). It covers YouTube videos, Instagram posts and reels, and Google Maps links, including deduplication, grouping by region, Traditional Chinese and `added_at`.
- Always run `hermes-skill/kol-travel-ingest/scripts/validate_places.py` after changes
- Do not invent coordinates; geocode with a real lookup
- After a successful ingest, commit on a new branch, push the branch, and **open a pull request** against `main`. **Do not push directly to `main`** and do not merge; the user merges the pull request. Do not use `./scripts/publish_places.sh` or `ingest_pipeline.py --publish`, which push straight to `main`.
- Do the work on the agent's own computer; do not depend on the user's Mac or ask the user to run commands.
- WhatsApp flow (older notes; publishing there is replaced by a pull request as above): `hermes-skill/kol-travel-ingest/references/whatsapp.md`
