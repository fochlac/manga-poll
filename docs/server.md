# Server

What can't be seen quickly in the code of `server/src`. What the product must do is in [requirements.md](requirements.md), the extension and the web app are described in [clients.md](clients.md).

- [Overview](#overview)
- [Run, configure, deploy](#run-configure-deploy)
- [API](#api)
- [Database files](#database-files)
- [Scraping](#scraping)
- [Parsers](#parsers)
- [Decisions](#decisions)
- [Known problems](#known-problems)

## Overview

One Node process with Express. All data is in memory and is written to JSON files, there is no database server.

```
clients ──> nginx ──> index.ts ──> *-controller.ts ──> *-storage.ts ──> utils/db.ts ──> DB_PATH/*.json
                                                            ^
scheduler.ts, every 10 minutes: followed sources + known chapters ──> worker thread (schedule-worker/, parser/) ──> manga sites
             stores each result as soon as it arrives     <── new and changed chapters, warnings
```

| Name in the code | Meaning |
| --- | --- |
| source | Series on a site |
| url | Chapter |
| link | Account. Its key gives access to it, there is no other login |
| `hide` | Everything older than this time is read |
| `hiddenChapters` | Single chapters that were read |

Only the main thread changes data. Each run has its own worker thread, a new or edited source too. `duplicates.ts` merges sources that are the same series, `stats.ts` and `warnings.ts` are for the admin page `/stats.html`.

## Run, configure, deploy

- `npm run build` in `./` creates `dist/web`, which is served by this server. `npm ci && npm run build` in `server/` compiles to `server/dist`, start it with `node server/dist/index.js`. `npm start` is for development on Windows: it builds and sets `ENVM=DEV`.
- Needs Node 20 or newer, and Chromium (`npx playwright install chromium` in `server/`) for pages behind Cloudflare.
- Covers are stored in `server/images`, this path can't be configured.
- Stop it with `SIGTERM` or `SIGINT`, then all changes are stored. The worker and running requests are cut off.
- The reverse proxy must set the header `proxy_ip`, the rate limit is counted for it. The port itself (`0.0.0.0`) must not be public: anyone who reaches it can choose this header.

| Variable | Default | Effect |
| --- | --- | --- |
| `PORT` | `43214` | |
| `DB_PATH` | `server/db` | Folder of the JSON files, it must exist |
| `ENVM` | | `DEV` also scrapes the series of inactive accounts |
| `LINK_FAILURE_DELAY` | `5000` | Delay in ms of answers to wrong keys |

Tests: `npx jest server` for parsers, sync and storage, `npm run test:e2e -- server- api-sync scrape-basic` for the complete server ([e2e/README.md](../e2e/README.md)).

## API

Answers are `{ valid, payload }`. Released extensions depend on everything that isn't marked with "admin" or "unused".

| Method and path | Used by |
| --- | --- |
| `POST /api/sources` | Following a series. `/api/sources/:id/upload` is the same, unused |
| `POST /api/sources/bulkMatch` | Extensions before 2.2.0 |
| `PUT`, `DELETE /api/sources/:id` | Admin |
| `GET /api/sources` | Unused, all sources |
| `GET /api/sources/hosts` | Supported pages in the settings |
| `POST /api/urls/fetch` | Every refresh |
| `POST /api/links` | Creating an account |
| `POST /api/links/:key/sync` | Clients since 2.2.0 |
| `GET`, `PUT /api/links/:key` | Extensions before 2.2.0. Newer ones connect with `GET` and restore lost accounts with `PUT` |
| `DELETE /api/links/:key` | Deleting an account |
| `GET /api/stats/users`, `GET /api/stats/sources`, `GET` and `POST /api/stats/warnings/blacklist` | Admin page, only `POST` needs the password |

"Admin" means that the header `authentication` contains the password, otherwise the answer is `401`.

General rules:

- Every origin is allowed. Bodies can have up to 2 MB.
- From the 50th request within 30 seconds on, an IP waits 5 seconds for each answer, from the 300th on it gets `429`. Files of the web app and covers aren't counted.
- Unknown `GET /api/*` get a `404` with JSON, other unknown requests to the API one without. Clients use this: **a `404` without JSON means that the endpoint doesn't exist**, with a `reason` it is an answer.
- Other unknown addresses get the start page of the web app, but missing files (with an extension) a `404`. The service worker of the web app would store the start page instead of the file.

### Sources

`POST /api/sources` with `{ title, url, mangaId, type }` returns the source that already exists for `url` and `mangaId`, or creates it and waits for its first scrape. Clients give up after 30 seconds. If the site can't be read, the source is still created without chapters. `500` means that the values or the address aren't allowed, the type is unknown, or the worker died.

`PUT` with `{ title, url }` also scrapes the source. If the host changes, all chapters are added again with new ids. `DELETE` also removes its chapters and the source from all accounts.

`bulkMatch` with `{ sources }` returns `{ sources, hasChanges }`: the current version of each source, found by id, old id or address. Unknown ones are left out.

### Chapters

`POST /api/urls/fetch`, `payload` is a list of chapters, newest first:

| Input | Meaning |
| --- | --- |
| `sources` | Ids, also old ones. Without known ids the answer is empty, never the chapters of other series |
| `date`, `limit` | All chapters since `date`, and up to `limit` (default 25) older ones |
| `requiredPerSource` | Appends the newest n chapters of each source which aren't part of the list yet |

### Accounts

The key has 15 digits and contains id and password: `pw[0..1] id[0..4] pw[2] id[5..9] pw[3..4]`. An account is sent as `{ key, sources, hiddenChapters, hide, lastModified }` with complete sources.

`POST …/sync` is described in [requirements.md](requirements.md#accounts-and-sync).

| Request | Details |
| --- | --- |
| `GET ?changedSince=` | `304` if `lastModified` isn't newer |
| `PUT` | Replaces only the sent fields. Ignores an empty list of sources and `hide: 0`, because old clients send them after losing their data. Creates an unknown account with this key |
| `DELETE` | `204`. The account stays known as deleted, otherwise other clients would restore it |

| Error | Answer |
| --- | --- |
| Wrong password, malformed key, unknown id (`GET`, `DELETE`) | `400` after 5 seconds |
| 3 wrong passwords within 10 seconds of each other | The id is locked, also for the right key, until nobody has tried it for 10 seconds |
| Unknown id in `sync` | `404`, `reason: 'unknown'`, at once. Clients restore the account with `PUT` |
| Deleted account | `404`, `reason: 'deleted'` |
| Invalid operations or data | `400` at once, nothing is changed. For `sync` with `reason: 'invalid'` |

### Rules for changes

1. Ids are stored on clients. The formats of source ids, chapter ids and keys can't change without a migration.
2. Old source ids must work wherever a client can send one, so use `checkForDuplicate` for everything from `link.sources`.
3. `created` of a stored chapter never changes, it decides whether the chapter is read. The only exception are bought chapters that become free.
4. `lastModified` increases with every change of an account or of a source it follows.
5. Asura addresses are normalized in the same way in `utils/parse.ts` and in the clients (`src/common`).

## Database files

Each file is a JSON object in `DB_PATH`. It is read at startup, and written 500 ms after a change, `urls.json` (about 50 MB) and `warnings.json` after 60 seconds, because they change all the time during a run. A crash loses the changes of this time. Chapters are found again, but may get the older date of the site.

Files are replaced in one step, `<file>.backup` is the version before the last write. If a file is broken, the backup is used. If that is broken too, the server starts with an empty file and keeps the backup as `.backup_<time>`.

| File | Content |
| --- | --- |
| `sources.json` | `{ [id]: { id, title, url, mangaId, type, created, description, imageUrl } }` |
| `urls.json` | `{ [id]: { id, sourceId, title, chapter, host, url, created, lockedUntil? } }` |
| `links.json` | `{ [id]: { id, pw, sources: id[], hiddenChapters: { [chapter id]: true }, hide, lastModified, lastSeen, deleted? } }` |
| `duplicates.json` | `{ [old source id]: id }`, the id might have been replaced as well |
| `warnings.json` | `{ [host]: { warnings, chapterWarnings: { ['<host>--<source id>--']: … } } }`, both contain `{ [UTC day]: { count, warnings: up to 10 messages } }`. Kept for 8 days |
| `warnings-blacklist.json` | `{ [message]: true }`, these warnings aren't counted |
| `ip-history.json` | Values of the header `msuid` (no IPs): `daily`, one object per hour, and `allTime` |

- The id of a chapter is `<host>--<source id>--<chapter>` without spaces and brackets, e.g. `fanfox.net--abc123XYZ0--12Vol.3`. `host` are the last two parts of the host name.
- `title` of a chapter is the title of the series when it was found.
- `created` of a chapter is the time when it was found. For a new source, and in the first run after a start, it is the date of the site.
- `lockedUntil` only exists for Asura: end of the early access, `0` if it ended earlier, `8.64e15` if the chapter has to be bought and the end isn't known. Locked chapters are stored like all others. If a bought one becomes free, `created` is set to this time.
- `lastSeen` is stored at most once per hour.

The live data is irregular. The code must accept:

- accounts without `sources`, `hiddenChapters` or `lastSeen`,
- chapters with `created: null` or of sources that don't exist anymore,
- sources without `created`, `description` or `imageUrl`, with types that aren't supported anymore (`reaper`), or with a relative `url`,
- complete sources instead of ids in `duplicates.json`,
- hours instead of days, and single chapters instead of sources, in `warnings.json`.

Accounts, sources, chapters and covers are never removed automatically.

## Scraping

- Only sources of accounts that were active during the last 7 days are read. Runs never overlap, a run that is due during another one is skipped.
- All hosts are read at the same time, with up to 3 requests each and 500 ms between their starts. Each request has a time limit of 30 seconds for the headers and again for the body. After 3 timeouts in a row, a host is skipped until the end of the run.
- Errors of a page become warnings and never stop the other ones. The worker is stopped after an hour.
- Chapters that disappear from a site stay stored. If address or lock of a chapter change, they are updated.
- Title, address and `mangaId` of a source are updated from the page, if the parser can read them.
- Cover and description are stored in the background, clients get them with the next sync. If the answer isn't an image, it isn't tried again until the next start. Covers from `fmcdn.mfcdn.net` can't be loaded.

**Cloudflare:** front pages that answer with a Cloudflare page are opened with Chromium, one after another, at most every 6 hours. In the other runs they are skipped without a warning. Series pages behind Cloudflare only cause a warning.

**Internal addresses:** sources and covers can have any address, so `utils/network.ts` protects internal services. `isPublicUrl` checks new and changed addresses, `publicAgent` checks each request, redirect and resolved IP. Every request needs this agent. Covers are only stored if their content is an image, and are sent with headers that forbid scripts.

## Parsers

Series parsers read one page per source:

| Type | Site | Quirks |
| --- | --- | --- |
| `madara` | Many sites with this WordPress theme | See below |
| `fanfox` | fanfox.net | The chapter contains the volume, e.g. `12 (Vol. 3)`. It is a new chapter if the site adds the volume later. Needs a cookie for adult series |
| `genkan` | Any | The chapter number is added to the date in ms to sort chapters of the same day |
| `mangadex` | api.mangadex.org | English chapters, 500 per request. If there are several translations, the last one is used. Chapters without number are ignored |
| `asura-novel` | asurascans.com/novels | The chapters are part of the `props` of an `astro-island`. About 50 of them have to be bought, the oldest ones become free one by one |
| `webtoon` | webtoons.com | RSS feed. The certificate isn't checked, because it can't always be verified |

`madara`:

- The list of chapters is part of the page, or has to be loaded from `/wp-admin/admin-ajax.php` or `<url>/ajax/chapters`.
- Some sites list chapters too early. Up to 4 new ones are opened and dropped if they can't be read yet, the next run tries again. 5 or more are usually a new series and aren't checked.
- Chapter numbers are read from the address, `12-5` becomes `12.5`. The address must end with a slash.
- Dates like `01/02/2026` start with the day, unless another date of the page shows that the month is first.

Front page parsers read the start page of a host once for all its sources. They only find chapters that are listed there and have no cover or description. A series is found by its path, or by its title without special characters.

| Type | Site | Quirks |
| --- | --- | --- |
| `asura` | asurascans.com and its old addresses | Slugs end with 8 characters that change, `some-story-c987e2a8` is stored as `some-story-`. Only the first 30 characters of titles are compared. Locks are read from the `props` of an `astro-island` |
| `mangastream` | Any | Sources with the same title on the same host are duplicates |
| `flame`, `mangagalaxy` | Any | Only used by old sources, no client creates them |

To add a parser: create `parser/parse-<type>.ts` and use `fetchBody` for all requests, add it to `schedule-worker/scrape.ts` and its type to `parser/types.ts`, add a page to `__tests__/scrape.test.js`, and add a detector with the same type and the same chapter numbers to the extension ([clients.md](clients.md)).

## Decisions

- **JSON files instead of a database:** everything fits into memory.
- **A new worker for each run:** parsing doesn't block requests, all its memory is released afterwards, and a crash doesn't stop the server. Its heap is limited to 1 GB for the same reason.
- **Chapters of a duplicate are deleted, not moved.** Read marks for them are lost. Accounts keep the old id until their next operation.
- **`sync` answers unknown ids at once,** which shows that an id doesn't exist. Otherwise restoring an account would take longer.

## Known problems

Security:

- The admin password is part of the source code.
- Chromium, which is used for Cloudflare pages, also follows redirects to internal addresses. All other requests are protected.
- Passwords of accounts have 5 digits and are stored as plain text.

Others:

- Front pages with a new layout cause no warning, they look like a page without followed series.
- If a followed series isn't on the front page, another one with the same title replaces its data.
- If sources of one host have different front page types, the parser of the first one reads all.
- Hosts like `site.co.uk` become `co.uk` and share their queue and warnings.
- An Asura slug without the changing suffix loses a last word of 8 letters, `solo-leveling` becomes `solo-`.
