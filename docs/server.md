# Server

How the server in `server/src` works today. What the product must do is in [requirements.md](requirements.md). The extension and the web app are described in [clients.md](clients.md).

Paths without a folder are relative to `server/src`. Line numbers are from commit `5932abe`, they are only used for the scraper and the parsers.

## Contents

- [Overview](#overview)
- [Build, start and configuration](#build-start-and-configuration)
- [Startup](#startup)
- [Requests: middleware and static files](#requests-middleware-and-static-files)
- [HTTP endpoints](#http-endpoints)
- [Database files](#database-files)
- [Scraping](#scraping)
- [Parsers](#parsers)
- [Duplicates](#duplicates)
- [Migrations at startup](#migrations-at-startup)
- [Endpoints for released extension versions](#endpoints-for-released-extension-versions)
- [Statistics and the stats page](#statistics-and-the-stats-page)
- [Invariants](#invariants)
- [Notes for tests](#notes-for-tests)
- [Bugs and oddities found](#bugs-and-oddities-found)
- [Measured costs](#measured-costs)

## Overview

One Node process runs an Express 4 server. All data is in memory and is written to JSON files. There is no database server.

Every 10 minutes the process starts a worker thread. It gets the followed sources and their chapters, fetches the manga sites and returns what is new. Only the main thread changes data.

| File | Task |
| --- | --- |
| `index.ts` | Starts everything, static files, 404 |
| `source-controller.ts`, `source-storage.ts` | Series ("sources") |
| `url-controller.ts`, `url-storage.ts` | Chapters ("urls") |
| `link-controller.ts`, `link-storage.ts` | Accounts ("links") |
| `duplicates.ts` | Merges sources that are the same series |
| `utils/db.ts` | Reads and writes the database files |
| `utils/network.ts` | Blocks requests to internal addresses |
| `utils/images.ts` | Stores and serves covers |
| `utils/rate-limiter.ts`, `utils/keys.ts` | Rate limiter, formats of chapter ids and account keys |
| `subscriptions-controller.ts` | Firebase topics, sending is disabled |
| `stats.ts` | Statistics, failure rates, host list |
| `warnings.ts` | Stores and cleans warnings, blacklist |
| `user-history.ts` | User counts |
| `scheduler.ts` | Starts the worker, stores its results |
| `schedule-worker/` | Worker: `fetch-chapters.ts` is the entry point, `scrape.ts` distributes the work, `messages.ts` are the types of the messages |
| `parser.ts`, `parser/types.ts` | The part of the parsers that the main process needs: list of types, `createSource`. Must stay free of heavy imports |
| `parser/request.ts` | All requests of the parsers: limits per host, time limits |
| `parser/cloudflare.ts` | Recognizes Cloudflare pages, reads them with Chromium |
| `parser/compare-chapters.ts` | Finds new and changed chapters |
| `parser/generic-parser.ts`, `parser/series-parser.ts` | Factories for parsers that read a front page, or one page per series |
| `parser/parse-*.ts` | One file per site or theme |
| `utils/db.ts` | Reads and writes the JSON files |
| `utils/images.ts` | Stores and serves covers |
| `utils/parse.ts` | Host names, Asura normalization, dates like "2 days ago" |
| `utils/fetch.ts` | Request with time limit, reused connections and browser headers |
| `utils/keys.ts` | Builds chapter ids |

## Build, start and configuration

`npm run build` in `server/` compiles to `server/dist`. `npm start` builds, sets `ENVM=DEV` and starts. The scripts mix `rm` and `chmod` with the Windows command `set`.

The server needs:

- `dist/web` in the project root, built with `npm run build` there.
- `server/firebase-credentials.json`. It is loaded while starting. Without a valid file the server doesn't start, although push messages are disabled.
- The Chromium of Playwright, only for pages behind Cloudflare.
- Node 20 or newer. Production uses 20, CircleCI 24.

| Variable | Default | Effect |
| --- | --- | --- |
| `PORT` | `43214` | Port, listens on `0.0.0.0`. The default is also used if it's empty, `0` or not a number |
| `DB_PATH` | `server/db` | Folder of the JSON files. It must exist |
| `THREADS` | `100` | Parallel jobs in the worker. Empty or `0` means the default |
| `ENVM` | | `DEV` scrapes the series of inactive accounts too |
| `LINK_FAILURE_DELAY` | `5000` | Delay in ms of answers to wrong keys |
| `MANGA_GAPI_SERVER_KEY` | | Allows reading the topics of a push token |

Two paths can't be configured. They are relative to `server/dist`: `server/images` and `server/firebase-credentials.json`.

## Startup

1. Importing the modules reads all JSON files and runs the [migrations](#migrations-at-startup). `warnings.ts` also cleans old warnings. Firebase is initialized.
2. The parsers are only loaded by the worker.
3. Middleware and routes are added.
4. `findAndCleanDuplicates()` runs once.
5. The server listens. Then `init()` starts the first scraping run and the 10 minute timer. Duplicates are cleaned every 24 hours.

The storage modules import each other in a circle: `link-storage` → `duplicates` → `source-storage` → `link-storage`. This works because they only use each other inside functions. One migration in `source-storage.ts` needs `setTimeout` for this reason.

### Shutdown

`SIGINT` and `SIGTERM` write all pending changes synchronously, then exit. This also works while a file is being written: that write is cancelled and the current data is written instead. Small files are written first, `urls.json` last. Running requests and the worker are cut off. The worker thread ends together with the process, Chromium too.

After an exception that stops the process, pending changes are written too. After a hard crash (`SIGKILL`, power failure), the last 500 ms are lost, and the last 20 seconds of chapters, updates of sources, warnings and the user history. The scraper finds those chapters again.

The process manager must wait long enough before it kills the process. Writing 160,000 chapters takes 0.3 to 0.6 s on a desktop PC.

### Timers

| Timer | Interval | Where |
| --- | --- | --- |
| Scraping run | 10 min, first one at startup | `scheduler.ts` |
| Clean duplicates | 24 h, and at startup | `index.ts` |
| Clean warnings | 1 h, and at startup | `warnings.ts` |
| New hour in the user history | 1 h | `user-history.ts` |
| Reset of the rate limiter | 30 s | `utils/rate-limiter.ts` |
| Writing a changed file | 500 ms or 20 s after the first change, see [Database files](#database-files) | `utils/db.ts` |
| Update of the host list | 500 ms after the last call | `stats.ts` |

## Requests: middleware and static files

The order is important:

1. `cors()`: every origin is allowed. Preflight requests are answered here.
2. `compression({ level: 4 })`. This is faster than the default, the answers are only slightly larger.
3. `express.json({ limit: '2mb' })`. Broken JSON gives `400`, larger bodies `413`, both as an HTML page.
4. Static files from `dist/web`, see [caching](#caching).
5. `/images`: static files from `server/images`, see [covers](#delivery-of-covers).
6. Rate limiter. Static files and covers are not counted.
7. User counter: remembers the header `msuid` ([ip-history.json](#ip-historyjson)).
8. API routes: stats, sources, urls, subscriptions, links.
9. `GET /api/*`: `404` as JSON, `{ valid: false, message: 'Unknown Endpoint.' }`.
10. `GET /*`: `index.html` with status `200`. This also applies to missing files, for example a missing cover.

Other unknown requests get the HTML `404` page of Express. Clients use this: a `404` without JSON tells them that an endpoint doesn't exist.

Handlers are not protected against rejected promises. Express 4 ignores them, and Node then stops the process.

### Caching

| Files | `Cache-Control` |
| --- | --- |
| Names with a hash, for example `app.0123abcd.js` | `public, max-age=31536000, immutable` |
| All other files, and `index.html` for unknown addresses | `no-cache`: the browser asks with the `ETag` and gets `304` |
| Covers | `public, max-age=2592000` |

The build doesn't create names with a hash yet.

### Delivery of covers

Covers come from unknown pages, so the browser must not run anything in them. They are sent with `X-Content-Type-Options: nosniff` and `Content-Security-Policy: default-src 'none'; sandbox`. Older files with another extension than that of an image get the type of their content, or `application/octet-stream`.

### Rate limiter

`createRateLimiter({ slowDown: 50, block: 300, seconds: 30 })` counts requests per IP. All counters are reset every 30 seconds.

- From the 50th request on, each request waits 5 seconds and is then handled normally.
- From the 300th request on, the answer is `429 { valid: false, message: 'Too many requests.' }` at once. Clients wait for most of their answers, so popup, service worker and web app together don't get there.

The IP comes from the header `proxy_ip`, otherwise from the connection. The reverse proxy must set this header. Someone who reaches the port directly can choose any value.

The limiter logs every request with its path. Account keys are replaced by `<account (id)>`, because the password is part of the key.

### Requests to unknown addresses

Anyone can create a source with any address, and its page contains the address of the cover. `utils/network.ts` prevents requests to internal services:

- `isPublicUrl` only allows `http` and `https`, without user name, and no local names or internal IP addresses. New and edited sources are checked with it.
- `publicAgent` is an agent for `node-fetch`. It checks every redirect and the address the host name really resolves to. It is used for covers. The requests of the parsers do the same checks in `utils/fetch.ts`, with agents that keep connections open.

## HTTP endpoints

All answers are JSON in the form `{ valid, payload }` unless noted. "Admin" means: the header `authentication` must contain the password from `utils/authentication.ts`, otherwise the answer is `401 { valid: false }`.

| Method and path | Auth | Called by |
| --- | --- | --- |
| [`POST /api/sources`](#post-apisources) | | Clients, when following a series |
| `POST /api/sources/:id/upload` | | Nobody in this repository. Same code as `POST /api/sources`, `:id` is ignored |
| [`POST /api/sources/bulkMatch`](#post-apisourcesbulkmatch) | | Released extensions before 2.2.0 |
| [`PUT /api/sources/:id`](#put-apisourcesid) | Admin | Stats page |
| [`DELETE /api/sources/:id`](#delete-apisourcesid) | Admin | Stats page |
| `GET /api/sources` | | Nobody in this repository. `payload` is a list of all sources |
| [`GET /api/sources/hosts`](#host-list) | | Clients, list of supported pages |
| [`POST /api/urls/fetch`](#post-apiurlsfetch) | | Clients, every refresh |
| `POST /api/subscriptions` | | Web app, notifications |
| `DELETE /api/subscriptions` | | Web app, notifications |
| [`POST /api/links`](#accounts) | | Clients, creating an account |
| [`POST /api/links/:key/sync`](#accounts) | Key | Clients since 2.2.0 |
| [`GET /api/links/:key`](#accounts) | Key | Connecting to an account, older extensions |
| [`PUT /api/links/:key`](#accounts) | Key | Restoring an account, older extensions |
| [`DELETE /api/links/:key`](#accounts) | Key | Deleting an account |
| `GET /api/stats/users` | | Stats page |
| `GET /api/stats/sources` | | Stats page |
| `GET /api/stats/warnings/blacklist` | | Stats page |
| `POST /api/stats/warnings/blacklist` | Admin | Stats page |

### `POST /api/sources`

Input: `{ title, url, mangaId, type }`.

| Status | When |
| --- | --- |
| `200` | `payload` is the new or the existing source |
| `500` | A field is missing, title or `mangaId` are longer than 1000 characters, the address isn't [allowed](#requests-to-unknown-addresses), the type has no parser, or the first fetch failed |

An existing source is found by exact `url` and `mangaId`. Asura values are normalized first. An existing source is returned at once.

A new source is stored first. Then its chapters are fetched in an own worker, and the answer waits for that. For Madara this can take more than 20 seconds, because up to 4 new chapters are checked with a pause of 5 seconds each. Clients give up after 30 seconds.

The source is only removed again if the whole run fails. Parsers turn their errors into warnings, so **a source is also created if the site can't be read**. Sources of front page parsers have no chapters until the series appears on the front page.

### `POST /api/sources/bulkMatch`

Input: `{ sources: Source[] }`. Answer: `{ sources, hasChanges }`. Each source is searched by id, also through the duplicates, then by `url` and `mangaId`. Unknown ones are left out. `hasChanges` is `true` if something was not found by its own id. `400` if `sources` is not a list.

### `PUT /api/sources/:id`

Input: `{ title, url }`. Type and `mangaId` stay the same. The source is updated, its chapters are fetched, accounts following it are marked as changed. `400` if the id is unknown, `500` if a field is missing or fetching fails. In the second case the new title and address are kept, nothing is rolled back, and the accounts aren't marked as changed. Errors have the text in `payload`.

If the host changes, all chapters are added again with new ids. The old ones stay.

### `DELETE /api/sources/:id`

Removes the source, its chapters and its id from all accounts. `200 { valid, payload: id }`, `400` if the id is unknown. The cover stays in `server/images`.

### `POST /api/urls/fetch`

| Input | Meaning |
| --- | --- |
| `sources` | Source ids. Old ids of duplicates work. An empty list or only unknown ids give an empty answer |
| `date` | Timestamp, clients send `hide`. `0` counts as missing |
| `limit` | Number of chapters older than `date`, default 25. `0` also gives 25. Only used with `date` |
| `requiredPerSource` | Adds the newest n chapters of each source. Needs `sources` |

The status is always `200`, `payload` is a list of chapters.

- With `date`: all chapters since `date`, and up to `limit` older ones, newest first. There is no upper limit for the newer ones.
- With `requiredPerSource`: the newest chapters of each source that aren't in the list yet are appended.
- With neither: an empty list.
- Without `sources` but with `date`: chapters of all sources. No client does this.

Chapters are found through the sorted list of each source.

### Accounts

The key has 15 digits. `id` is the 10 digit id, `pw` the 5 digit password, mixed like this (`utils/keys.ts`): `pw[0..1] id[0..4] pw[2] id[5..9] pw[3..4]`.

Answers with an account contain `{ key, sources, hiddenChapters, hide, lastModified }`. `sources` are complete sources. Old ids are replaced and unknown ones left out.

| Endpoint | Input | Success | Side effects |
| --- | --- | --- | --- |
| `POST /api/links` | `{ sources: id[], hiddenChapters, hide }` | `200`, account | New account |
| `POST …/sync` | `{ lastModified, operations }` | `200 { valid, lastModified, payload }` | Applies the operations |
| `GET …` | Optional `?changedSince=` | `200`, account, or `304` if nothing changed since | |
| `PUT …` | Part of `{ sources, hiddenChapters, hide }` | `200`, account | Replaces the given fields |
| `DELETE …` | | `204` without body | Account is marked as deleted |

`sync`, `GET` and `PUT` also update `lastSeen`.

| Error | Answer |
| --- | --- |
| Key is not 15 digits, unknown id (`GET`, `DELETE`), wrong password, locked id | `400 { valid: false }` after `LINK_FAILURE_DELAY` |
| Any exception in the handler | The same |
| Unknown id with `sync` | `404 { reason: 'unknown' }` at once |
| Unknown id with `PUT` | The account is created with this key |
| Account was deleted | `404 { reason: 'deleted' }`. Needs the right password |
| Wrong types in `POST` and `PUT`, more than 10,000 sources | `400 { valid: false }` at once, nothing is changed |
| Invalid operations | `400 { reason: 'invalid' }` at once, nothing is applied |

**Lock.** After 3 wrong passwords for an id, all requests for it fail, also with the right key. The lock ends 10 seconds after the last request, because each request during the lock extends it. A correct request doesn't reset the counter. The counters are only in memory.

**Operations** are defined in [requirements.md](requirements.md#accounts-and-sync). Details of the server:

- Ids of duplicates are replaced in `follow` and `unfollow`, and in the stored list.
- `readAll` is ignored if `until` isn't newer than `hide`. Otherwise it removes the read chapters older than `until` and keeps newer ones.
- `lastModified` changes with every non-empty list, also if nothing else changed.
- `payload` is `null` if the `lastModified` of the client was current before the operations were applied.

**`PUT`** ignores an empty `sources` if the account has some, and a `hide` of 0.

**Types** are checked by `parseLinkData`. Missing and empty fields are allowed. Ids in `sources` that aren't text are left out. Wrong data stored by older versions is repaired at startup.

### Subscriptions

Input: `{ topics: string | string[], key }`. `key` is a Firebase token, topics are source ids. `POST` subscribes to new topics and unsubscribes from the others. `DELETE` unsubscribes. `200` or `400`, without `payload`. It's also `400` if Google can't be reached within 10 seconds.

Without `MANGA_GAPI_SERVER_KEY` the old topics are unknown, so `POST` never unsubscribes. Nothing is ever sent, because `sendTopicMessage` is commented out.

### Stats

| Endpoint | Payload |
| --- | --- |
| `GET /api/stats/users` | `{ daily, allTime }`, each `{ anon, linked }` |
| `GET /api/stats/sources` | Per host: `{ latest, type, sources, count, warnings, chapterWarnings, url, failureRate }` |
| `GET /api/stats/warnings/blacklist` | `{ [message]: true }` |
| `POST /api/stats/warnings/blacklist` | Input `{ message }`, returns the new list. `400` without a message |

## Database files

Every file is a JSON object in `DB_PATH`. It is read once at startup and then only written.

**Writing** (`utils/db.ts`): `createWrite(path, delay)` returns a function that schedules a write. Further changes until then are part of the same write. Files are compact JSON without line breaks, and nothing is written if nothing has changed.

1. The data is converted and written to `<file>.tmp` in parts of 256 KB. Other requests are handled in between. An entry that changes during this time is stored with its old or its new value, and the change itself schedules the next write.
2. The current file becomes `<file>.backup` through a hard link, or a copy if the file system has none.
3. `.tmp` is renamed.

Steps 2 and 3 are synchronous, so both files are complete at any time. The backup is always one write old, not a daily backup. If writing fails, it's tried again after 20 seconds.

**Reading**: if the file is missing or broken, `.backup` is used. A broken file never replaces a good backup. If the backup fails too, the server starts with an empty object, and the broken backup is kept as `.backup_<timestamp>`.

| File | Key | Written when | Delay |
| --- | --- | --- | --- |
| `sources.json` | Source id | A source is added, changed or removed | 500 ms, changes of a source 20 s |
| `urls.json` | Chapter id | Chapters are found, changed or removed | 20 s |
| `links.json` | Account id | Every change of an account. Only for `lastSeen`: at most once per hour | 500 ms |
| `duplicates.json` | Old source id | Duplicates were found | 500 ms |
| `warnings.json` | Host | A parser reports a problem, old entries are removed | 20 s |
| `warnings-blacklist.json` | Message | The admin hides a message | 500 ms |
| `ip-history.json` | `daily`, `allTime` | A new user is seen, and every hour | 20 s |

### sources.json

| Field | Meaning |
| --- | --- |
| `id` | 10 characters from `A-Za-z0-9_-`, can contain `--` |
| `title`, `url`, `mangaId` | From the client. Some parsers update them |
| `type` | Chooses the parser, never changes |
| `created` | Timestamp |
| `description` | From the site, empty at first |
| `imageUrl` | `/images/img_<id>.<ext>`, empty at first |

A source is created by `POST /api/sources`. It is removed by an admin, as a duplicate, or if its first fetch fails. Sources nobody follows are kept, but not scraped.

### urls.json

| Field | Meaning |
| --- | --- |
| `id` | `<host>--<source id>--<chapter>`, spaces and brackets are removed from the chapter. Example: `fanfox.net--abc123XYZ0--12Vol.3` |
| `url` | Address of the chapter |
| `chapter` | Text that matches `/^[\d.-]+(\s\(Vol.\s\d+\))?$/`. At startup the first character must be a digit |
| `host` | Last two parts of the host name |
| `title` | Title of the **source** when the chapter was found. Later changes are not copied |
| `sourceId` | Source |
| `created` | When the chapter was found, or the date on the page, see [below](#storing-the-results) |
| `lockedUntil` | Only Asura: end of the early access. `0` if the lock ended early |

One index is kept in memory: `sourceIdMap`, the chapter ids of each source, newest first. Chapters with the same `created` are ordered by their number.

Chapters are only removed together with their source, or by the migrations. Nothing removes old chapters.

### links.json

| Field | Meaning |
| --- | --- |
| `id`, `pw` | Parts of the key, as plain text |
| `sources` | Source ids, can contain old ids of duplicates |
| `hiddenChapters` | `{ [chapter id]: true }`, read chapters |
| `hide` | Everything older is read |
| `lastModified` | Timestamp of the last change, always increases |
| `lastSeen` | Last request. Decides if the series are scraped. On disk up to one hour old |
| `deleted` | The account was deleted. The entry stays forever, without data |

### duplicates.json

`{ [old id]: id of the source that is kept }`. Entries are never removed. They can form chains, `checkForDuplicate` follows them.

### warnings.json

`{ [host]: { warnings, chapterWarnings } }`

- `warnings`: `{ [hour]: { count, warnings: message[] } }`, problems of a host.
- `chapterWarnings`: the same for each source. The key is `<host>--<source id>--`. Warnings with a chapter id are added to its source.

`count` is the exact number. Only examples of the messages are stored: per day up to 3 different ones for each source and 20 for each host. Dates after `created` in a message are replaced, so the same problem is only stored once.

The hour is a UTC text like `2027-01-02T14:00`. Every hour and at startup, hours before yesterday are merged into one entry per day, and entries older than 8 days are removed. Hosts without sources are removed completely. Files of older versions with every message of each chapter are reduced in the same way.

### warnings-blacklist.json

`{ [message]: true }`. These messages are no longer stored. The text must match exactly, either the original or the stored one.

### ip-history.json

Despite its name it contains no IP addresses. `daily` is a list of up to 24 objects, one per hour. `allTime` contains everyone. The keys are the values of the header `msuid`: `anon_…`, or `link_<account id>` for connected clients. Older versions stored the complete account key, this is changed at startup. Values longer than 64 characters are ignored.

## Scraping

### Schedule

`init()` starts a run at once and then every 10 minutes.

- Only sources followed by an account seen in the last 7 days are included.
- Runs never overlap. If the previous one is still active, the next one is skipped.
- `POST` and `PUT /api/sources` start their own worker for one source, independent of that.
- Every 6 hours, and after the start, a run is **thorough**: Chromium is allowed, and MangaDex lists are read completely.

### Worker

Each run starts a new worker thread. It has no access to the database, everything is sent to it: the sources in parts of 10, together with their stored chapters, then `START` with the options. Each message only blocks the server for a few milliseconds.

The worker sends one message per source with `{ sourceId, result }` or `{ sourceId, error }` as soon as it is checked, and `DONE` at the end. Nothing survives in the worker between runs.

- The main thread stores the results every 5 minutes and at the end of the run (a normal run takes up to 3 minutes). It doesn't store each one at once, because every change writes complete database files.
- If the worker dies, the run ends at once with an error. Results that were already received are stored. `POST /api/sources` answers with `500`.
- If the worker sends nothing for 15 minutes, it is stopped with `terminate()`. This is only the last resort: in about 1 of 100 cases in the E2E tests (Node 24, Windows), it crashed the whole process. More than 1,000 attempts outside of the tests, also with Node 20, didn't.
- The heap of the worker is limited to 1 GB. Without the limit, a lack of memory would stop the server.

Why a new thread for each run: starting one costs less than a second in the background, and all its memory is released afterwards. A permanent thread would keep it, and its counters and connections, for the 9 minutes in which nothing happens.

### Jobs

Two kinds of jobs exist:

- **Front page**: one job per host, if the type has a front page parser. It gets all sources of this host. The type of the first source decides, even if others have another type.
- **Series**: one job per source, for all other types.

A source with an unknown type only causes a warning. Errors of a job don't affect the others.

Limits:

| Limit | Value | Where |
| --- | --- | --- |
| Parallel jobs | `THREADS` | `scrape.ts` |
| Parallel jobs per host (last two parts of the name) | 3 | `scrape.ts` |
| Start of two requests to the same host | At least 500 ms between them, 250 ms for `api.mangadex.org` (it allows 5 per second) | `parser/request.ts` |
| Time until the headers arrive, and again until the end of the body | 15 s each | `utils/fetch.ts` |
| Timeouts in a row until a host is skipped for the rest of the run | 3 | `parser/request.ts` |
| A page in Chromium | 60 s | `parser/cloudflare.ts` |

The skipped series of a host get a warning too. So a host that doesn't answer never blocks the others.

Answers are parsed one after another. In between, the worker reads from the other connections. Otherwise many answers at the same time would block it so long that requests reach their time limit, although the site answered.

Connections are reused. Idle ones are closed after 3 seconds, because some servers close them after 5.

### Cloudflare

`testForCloudFlare` recognizes the challenge and block pages by their text. What happens then depends on the parser:

| Step | Front page parsers | Series parsers |
| --- | --- | --- |
| 1. Request with `node-fetch` and fixed browser headers | yes | yes |
| 2. Chromium (Playwright with the stealth plugin), one page after another | Only in thorough runs | no |
| 3. browserless.io, if Chromium fails | Only `rizzfables.com` with the type `mangastream` | no |

So a front page behind Cloudflare is read at most every 6 hours. Otherwise the job returns nothing, without a warning.

Chromium is started with the first page that needs it, and used for all pages of the run. Playwright is only loaded then.

### Comparing chapters

`compareChapters` compares each found chapter with the stored one of the same id:

| Result | When |
| --- | --- |
| New | Valid and the id is unknown |
| Changed | Valid, and the address is different, or the stored chapter number is missing, or the lock changed |
| Warning | No address, no host, no valid chapter number, or rejected by the parser's own check |
| Ignored | Nothing changed |

- If a page contains a chapter twice, the last one is used.
- Dates are only read for new chapters (`getCreated`).
- The lock counts as changed if `lockedUntil` is different and at least one of both values is in the future. `undefined` means the parser doesn't know it.
- A chapter that disappears from the site stays stored.

### Storing the results

`storeResult` in `scheduler.ts` handles each result. If the source was deleted during the run, the result is ignored.

1. **Changed source data**: title, address or `mangaId` are updated, unless an admin changed them during the run.
2. **Cover and description**: if one is missing and the parser delivered both, the cover is stored and then the source is updated. If the cover can't be loaded, only a missing description is stored. Covers from `fmcdn.mfcdn.net` are not used, and then the description isn't stored either.
3. **Changed chapters**: address, number, host and lock are updated, `created` stays.
4. **New chapters** are added, with the new title of the source. Chapters that were stored in the meantime are skipped.
5. **Warnings** are stored.

Nobody waits for the cover. `POST /api/sources` answers before cover and description are stored, clients get them with the next sync.

`created` of a new chapter is the current time. The date on the page is used instead:

- for the first chapters of a source,
- after `POST` and `PUT /api/sources`,
- **in the first run after each start of the server**. Chapters released while the server was down can therefore be older than `hide` and count as read.

Every `updateSource` marks all accounts following the source as changed, so they load the complete account with the next sync. New chapters don't do this, clients request them separately.

### Covers

`storeImage` saves the file as `server/images/img_<source id>.<ext>`. The extension comes from the address, the content isn't checked. After an answer other than `200`, the source is not tried again until the server restarts.

## Parsers

A parser has either `fetchSeries` (created with `createSeriesParser`) or `fetchFrontPage` (created with `createParser`). `schedule-worker/scrape.ts` contains the list of all parsers, `parser/types.ts` the list of their types. TypeScript checks that both fit together.

`getHost` returns the last two parts of the host name. `www.site.co.uk` becomes `co.uk`. All Asura hosts become `asurascans.com`.

### Series parsers

| Type | Host | Requests | Chapters | Number | Date | Cover and description |
| --- | --- | --- | --- | --- | --- | --- |
| `madara` | Any | See [below](#madara) | `li.wp-manga-chapter a[href*="/"]` | From the address, `12-5` becomes `12.5` | `.chapter-release-date`, format is guessed from all rows | `.summary_image img`, `meta[name=description]` |
| `fanfox` | `fanfox.net` | `GET` series page with cookie `isAdult=1` | `#chapterlist .detail-main-list li` | `.title3, .title3a`, for example `12 (Vol. 3)` | `.title2` | `.detail-info-cover-img`, `.detail-info-right .fullcontent` |
| `genkan` | Any | `GET` series page | `#content > .container > .row > .col-lg-9 .card .list-item` | `span` | `.item-company` plus the chapter number in ms | `.media-comic-card a.media-content`, `meta[name=description]` |
| `mangadex` | `mangadex.org`, requests go to `api.mangadex.org` | See [below](#mangadex) | `data[]`, English only, one per number | `attributes.chapter` | `attributes.publishAt` | Two more requests: `/manga/<id>`, `/cover/<id>` |
| `webtoon` | From the source, `webtoons.com` | `GET <url>/rss?title_no=<mangaId>` | RSS `item` | `episode_no` in the address | `pubDate` | RSS `channel` |

Quirks:

- `fanfox`: the chapter address must match `https://fanfox.net/manga/…/c<n>/1.html`. If a chapter gets its volume later, its id changes and it is new again.
- `genkan`: the chapter number is added to the date in ms, so chapters of the same day are sorted.
- `mangadex`: chapters without a number (one-shots) cause a warning in every thorough run.
- `webtoon`: certificates aren't checked. A feed without chapters causes a warning.

### Madara

1. `GET` the series page.
2. If it contains chapters, they are used. Title and `mangaId` are compared with the source and updated. Both can be found in several places of the page, the most frequent value wins. If several are equally frequent, it is the first one.
3. Otherwise `POST /wp-admin/admin-ajax.php` with `action=manga_get_chapters`.
4. If this request fails and the page has `#manga-chapters-holder`, `POST <url>/ajax/chapters`.
5. If there are 1 to 4 new chapters, each one is opened, with a pause of 5 seconds between two of them. Chapters that can't be opened, or without `#wp-manga-current-chap` and without `#image-0` and `#image-1`, are dropped and tried again in the next run. The others are stored. After a Cloudflare page, the remaining ones are not opened. With 5 or more, nothing is checked.

The address of a chapter must end with a slash. Otherwise its number isn't recognized, and it causes a warning instead of a chapter.

Ambiguous dates like `01/02/2026` are read as day first, unless other rows show that the month is first.

### MangaDex

Most runs only ask for the newest English chapters (`order[publishAt]=desc`) and stop at the first page without a new one. This is usually one request with 100 entries. If this fails, the complete list is read.

The complete list, in the default order of the API, is read if nothing is stored yet, after `POST` and `PUT /api/sources`, and in thorough runs. If a chapter was translated more than once, the **last** entry of this list is used.

So replaced or removed older chapters are noticed after up to 6 hours. A new chapter that was translated twice may have the address of the other translation until then. Cover and description are only requested together with the complete list.

### Front page parsers

These types read the front page of the host once for all series. They only see chapters that are on this page, and never have a cover or description.

A series is found by its path, otherwise by its title without special characters. If title, address or `mangaId` differ, the source is updated.

| Type | Host | Page | Series | Chapters | Number |
| --- | --- | --- | --- | --- | --- |
| `asura` | `asurascans.com` | `/` | `a.font-bold[href^="/comics/"]` in `div.grid.grid-cols-12` | `a[href*="/chapter/"]` in the same grid | From the address |
| `mangastream` | Any | `/` | `a.series:has(h4)` | `li` in the parent | `Chapter <n>` in the link |
| `flame` | Any | `/` | `.info a[href*="/series/"]` | `.chapter-list a` two levels up | `Chapter <n>` in `.epxs` |
| `mangagalaxy` | Any | `/` | `div.grid > div` below `h1` "Latest Update" | `a[href*="chapter"]` | `Chapter <n>` in `.chapterName` |

All dates are like "2 hours ago" and are parsed with `parseNAgoDateString`. An unreadable date becomes today at 0:00.

Quirks:

- `asura`: the slug ends with 8 random characters that change. They are removed, so `some-story-c987e2a8` becomes `some-story-`. Only the first 30 characters of the title are compared. The locks come from the `props` of an `astro-island` element; if they can't be read, chapters are still found.
- `mangagalaxy`: one entry without a cover makes the whole page fail.
- Reaper Scans isn't supported anymore. `POST /api/sources` rejects the type `reaper`.
- No extension creates `flame` or `mangagalaxy` sources. They only exist in old data.
- The status of the answer isn't checked. An error page or a new layout looks like a page without followed series. There is no warning.

### Adding a parser

1. Add the type to `SOURCE_TYPES` in `parser/types.ts`.
2. Create `parser/parse-<name>.ts`, with `createParser` for a front page, otherwise with `createSeriesParser`. Use `fetchBody` or `fetchPage` for all requests, they contain the limits.
3. Add it to the list in `schedule-worker/scrape.ts`.
4. Add a detector to the extension with the same `type` and the same format of chapter numbers, see [clients.md](clients.md#relation-to-the-server-parsers).

If a parser is removed while sources of its type exist, they cause a warning in every run.

## Duplicates

`findAndCleanDuplicates` finds sources that are the same series:

- Same `url` and `mangaId`.
- Only `mangastream`: same title on the same host.
- Only `mangastream`: same `url`, and the `mangaId` isn't the last part of the address (old format). If there is no newer source, the old one gets the new `mangaId`.

For each duplicate, the id is added to `duplicates.json`, the accounts following it (also with an older id) are marked as changed, and the source and its chapters are deleted. Chapters are not moved to the source that is kept. Read marks for the deleted chapters no longer match anything.

Accounts keep the old id in their list until their next operation. Every code that reads `link.sources` has to use `checkForDuplicate`. If `duplicates.json` is broken, the backup is used like for all other files.

## Migrations at startup

These run on every start, before the server listens.

| Data | What | Where |
| --- | --- | --- |
| Sources | Sources with `reaperscans.com` in the address are deleted, one second later also in the accounts. Their chapters stay | `source-storage.ts` |
| Sources | Asura: address and `mangaId` are normalized | `source-storage.ts` |
| Chapters | Asura: address, host, number and id are normalized. If the new id exists, that chapter is kept | `url-storage.ts` |
| Chapters | `realmscans.xyz` becomes `realmscans.to`, also in the id | `url-storage.ts` |
| Chapters | If several have the same address, only the first is kept, also across sources | `url-storage.ts` |
| Chapters | Ids ending with `.`, `-` or `_`, and invalid chapter numbers are deleted | `url-storage.ts` |
| Duplicates | Old entries contain the complete source instead of its id | `duplicates.ts` |
| Chapters | A key that differs from the `id` in the entry is used as `id` | `url-storage.ts` |
| Accounts | Data with wrong types is repaired | `link-storage.ts` |
| Warnings | Reduced to examples, see [warnings.json](#warningsjson) | `warnings.ts` |
| User history | Account keys are replaced by ids | `user-history.ts` |

All changes are written back once. The migrations of chapters don't change the chapter ids in `hiddenChapters` of the accounts.

## Endpoints for released extension versions

Version 2.2.0 introduced the sync endpoint. Older versions stay installed until the browser updates them, and need:

| Endpoint | Used for | Must stay like this |
| --- | --- | --- |
| `GET /api/links/:key` | Reading the account | `changedSince` and `304` |
| `PUT /api/links/:key` | Sending complete lists | Partial bodies, ignored empty list |
| `DELETE /api/links/:key` | Deleting the account | `204` |
| `POST /api/sources/bulkMatch` | Checking stored sources | Answer with `sources` and `hasChanges` |

New clients use some of them too: `GET` to connect, `PUT` to restore an account the server doesn't know, `DELETE` to delete it. So they can't simply be removed together with the old versions.

## Statistics and the stats page

`getStats` groups all sources by host and adds warnings and failure rates. The result is cached for a minute. The cache is also cleared when a source changes, new chapters are found or a warning is stored.

`failureRate` is the number of warnings divided by the sources and the expected fetches, one every 10 minutes. `hour` and `day` start with the current hour and day in UTC, `week` 7 days before the current day.

### Host list

`GET /api/sources/hosts` returns `{ stable, unstable }`, each a list of `{ name, url, failureRate }`. A host is unstable if it has 10 chapters or less, or a weekly failure rate of at least 20 %. The list is updated after startup, after warnings, when new chapters are found, and when a source is created, changed or deleted.

The limit used to be 10 %, but the calculated rates were half as high as the real ones. So the limit is reached with the same number of warnings as before.

### Stats page

`/stats.html` (`static/web/stats.html`, `src/web/stats`) is for the admin. It loads user counts and sources at once, every 2 minutes, and when the tab becomes visible.

| Action | Request |
| --- | --- |
| Edit title and address of a source | `PUT /api/sources/:id` |
| Delete a source | `DELETE /api/sources/:id` |
| Hide a warning | `POST /api/stats/warnings/blacklist`, in the dialog behind the warning icon |

The page asks for the password before the first change. It keeps it in memory until a request fails.

Titles, addresses and warnings come from strangers. HTML is only created with the template `html` in `src/web/stats/utils.js`, which escapes all values, and links are only created for `http` and `https`.

## Invariants

A refactoring must not break these:

1. **Ids are stored on clients.** The formats of source ids, chapter ids and account keys can't change without a migration. Clients compare chapter ids with their own read marks.
2. Old source ids keep working everywhere a client can send one.
3. `created` of a stored chapter never changes. It decides whether a chapter is read.
4. `lastModified` changes with every change of an account or of a source it follows, and always increases.
5. `payload: null` in the sync answer means: nothing changed except the sent operations.
6. Operations can be repeated without a different result. `readAll` never moves `hide` back.
7. An empty list in `PUT` never clears an account.
8. A `404` with JSON and a `reason` is an answer. A `404` without JSON means the endpoint doesn't exist.
9. A deleted account stays known as deleted. Otherwise clients would restore it.
10. Confirmed changes of accounts are written within 500 ms. All changes are written on `SIGTERM`.
11. Files are replaced in one step, and a broken file falls back to the backup.
12. An unknown or empty `sources` filter never returns the chapters of other series.
13. Parser errors become warnings. They must not stop the run or the server.
14. Asura is normalized the same way in `utils/parse.ts` and in `src/common/utils.js`.
15. Locked chapters are stored like others. `lockedUntil: undefined` never overwrites a known lock.
16. Only the main process writes the database files.
17. The database files stay readable for the previous version of the server.
18. The password of an account is never logged or stored outside of `links.json`.
19. The server never requests an address from a client or a site without checking it.

## Notes for tests

- Set `DB_PATH` to a temporary folder before importing any module, and `LINK_FAILURE_DELAY` to a small value.
- Importing `index.ts`, `scheduler.ts` or `source-controller.ts` needs Firebase credentials. A file with a made up account and a newly generated RSA key is enough, nothing is sent.
- Importing `index.ts` starts a scraping run. With an empty `links.json` nothing is requested from a site.
- The worker is loaded from the folder of the compiled `scheduler.js`. Tests of the scheduler need a build, `scrape()` can be tested without a thread.
- `madara`, `genkan`, `mangastream`, `flame` and `mangagalaxy` work with a fake site on `http://localhost:<port>`. The source must be written to `sources.json`, because the API rejects local addresses. The host in the ids is then `localhost:<port>`. Don't use `127.0.0.1`, it becomes `0.1:<port>`.
- `asura`, `mangadex`, `fanfox` and `webtoon` contain fixed addresses or need `https`. Their requests must be intercepted.
- Requests to the same host start 500 ms after each other. For Madara there are 5 seconds between the checks of new chapters if there are fewer than 5. Use 5 or more chapters for fast tests.
- All modules have state from the import on. Use a new process or `jest.isolateModules` for a clean start.

## Bugs and oddities found

**Run** means reproduced with the compiled code, with a local fake site or a fake worker. **Read** means clear from the code, but not executed. **Suspected** depends on something that wasn't checked, for example the live data or the markup of a site.

### Bugs

Missing numbers were fixed.

| # | Where | Problem | State |
| --- | --- | --- | --- |
| S7 | `parser/cloudflare.ts` | If a page looks like a Cloudflare check, Chromium opens it. Chromium would also follow a redirect to an internal address. All other requests are protected | Read |
| S15 | `extract-source.js:30-33` in the extension | `leviatanscans.com` and `immortalupdates.com` are detected as type `leviathan`, which has no parser. The answer is always `500`. See [B9 in clients.md](clients.md#bugs) | Read |
| S26 | `utils/parse.ts:20,32` | An Asura slug without the random suffix loses a last word of 8 letters, `solo-leveling` becomes `solo-`. The client does the same | Run (function); real slugs suspected |

### Oddities

| # | Where | What | State |
| --- | --- | --- | --- |
| Q2 | `schedule-worker/scrape.ts` | If sources of one host have different types, the front page parser of the first one handles all | Read |
| Q3 | `generic-parser.ts` | If a followed series isn't on the page, another one with the same title replaces its data. For Asura the first 30 characters are enough | Read; real cases suspected |
| Q4 | `generic-parser.ts` | Error pages and changed layouts cause no warning | Read |
| Q5 | `utils/parse.ts:41` | Hosts like `site.co.uk` become `co.uk`. All such sites share warnings and the front page job | Run |
| Q8 | `link-storage.ts` | When a source is deleted, accounts that stored it with an old id aren't marked as changed | Read |
| Q9 | `link-controller.ts` | `sync` answers unknown ids at once with `404`. This shows which ids exist, and avoids the delay | Run |
| Q11 | `parse-madara.ts:253-274` | If `admin-ajax.php` answers with an empty page and `200`, the third way isn't tried | Read |
| Q13 | `index.ts` | Missing files and covers return the start page with `200` | Run |
| Q15 | `link-storage.ts` | Deleted accounts, unused sources, old chapters, covers and `allTime` are never removed. The files only grow | Read |

The admin password and the browserless token in the source code are listed in [requirements.md](requirements.md#known-issues-not-changed).

## Measured costs

Measured with generated data: 4,426 sources, 161,000 chapters (50 MB) and the warnings of an older version (45 MB), on a desktop PC with Node 24. The live data wasn't used. Other programs were running, so the values vary by about a third.

| Step | Time |
| --- | --- |
| First start with the files of an older version, without Firebase | 2.6 s, of this 1.0 s for reducing the warnings |
| Each later start | 2.0 to 2.4 s, of this 1.2 to 1.5 s for `urls.json` |
| Writing `urls.json` (42 MB) | 0.8 to 1.3 s in the background, blocks other requests for up to 0.1 s |
| Writing `urls.json` at shutdown | 0.3 to 0.6 s |
| Statistics without cache | 0.07 s, and 0.7 s until the 5.8 MB are sent |
| `POST /api/urls/fetch`, 100 series, nothing new | 3 ms, 46 KB |
| `POST /api/urls/fetch`, 250 series, `date` 30 days ago | 14 ms, 309 KB |
| `POST /api/urls/fetch`, 250 series, `date` 90 days ago | 36 ms, 983 KB |
| Memory after the start | 376 MB, 329 MB from the second start on |

Sending all chapters to a worker takes about 0.4 s for each run and each new source. Loading the modules of a worker takes 0.6 s and 86 MB, before it gets the data. Both were measured with an older version.
