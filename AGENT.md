# AGENT.md

## Repo basics
- Project: Manga Scout browser extension and supporting server.
- Main extension source: `src/extension/`
- Shared client logic: `src/common/`
- Server parsers and migrations: `server/src/`
- Technical requirements and sync protocol: `docs/requirements.md`
- Production extension build output: `dist/`

## Working guidance
- Prefer small targeted changes.
- Preserve existing APIs and storage formats unless migration is included.
- After selector changes, also check:
  - existing source migration
  - cached URL migration
  - host normalization
  - bookmark detection
  - reading progress detection
- For Asura specifically:
  - canonical host is `asurascans.com`
  - canonical series path is `/comics/...`
  - normalize legacy hosts and `/series/` URLs
  - prefer metadata, structured data, and URL-derived chapter numbers over brittle text selectors
  - when chapter URLs or ids change, migrate persisted sources and cached chapter URLs
- When fixing extension page integrations, verify both:
  - series page bookmark detection
  - chapter page progress detection / overlay behavior

## Validation
- Run the tests: `npm test` (needs `npm i` in `./` and `./server`)
- Check edited files for errors.
- Build the extension after meaningful client changes.
- If storage normalization changes, ensure old cached records are deduplicated after migration.

## Build
- Install deps: `npm i`
- Build extension: `npm run build`
- Build and zip all packages: `npm run package`
