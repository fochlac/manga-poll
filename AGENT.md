# AGENT.md

Manga Scout is a hobby project of one person: a browser extension (`src/extension`), a web app (`src/web`) with the same UI, shared code (`src/common`) and a Node server (`server/`). Keep it as small and simple as possible, every line has to be worth its maintenance. Throwing an error is fine for rare cases.

## Read first

- [docs/clients.md](docs/clients.md): extension and web app, storage formats, sync, site detection, build and release
- [docs/server.md](docs/server.md): scraping, parsers, API, database
- [docs/requirements.md](docs/requirements.md): what must stay true
- [e2e/README.md](e2e/README.md): E2E tests

Change them together with the behaviour they describe.

## Rules

- Released versions of the extension still use the API and the stored data. Keep both readable or migrate them.
- The `type` and the chapter numbers of the detection in the extension have to fit to the parsers of the server. After changing either, check the banner on the series page and the reading progress on the chapter page.
- If addresses or ids of chapters change, migrate the stored series, chapters and read marks, without creating duplicates.
- Asura changes its host, paths and slugs often. Old addresses are normalized to `https://asurascans.com/comics/...` in `src/common/chapters.js` and `server/src/utils/parse.ts`.
- Tests never contact real sites or the live server.

## Commands

Needs `npm ci` in `./` and `./server`.

| Command | |
| --- | --- |
| `npm test` | Unit tests of clients and server |
| `npm run test:e2e` | Production builds in a real browser |
| `npx eslint src e2e --ext .js,.jsx` | |
| `npm run build` | Web app and extensions in `dist/` |
