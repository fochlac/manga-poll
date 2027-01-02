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

Every 10 minutes the process forks a worker. The worker gets all sources and all chapters, fetches the manga sites and returns what is new. Only the main process changes data.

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
| `schedule-worker/fetch-chapters.ts` | Code of the worker |
| `parser.ts` | Parser registry and helpers: Cloudflare, browser, comparing chapters |
| `parser/generic-parser.ts` | Factory for parsers that read a front page |
| `parser/parse-*.ts` | One file per site or theme |
| `utils/db.ts` | Reads and writes the JSON files |
| `utils/images.ts` | Stores and serves covers |
| `utils/parse.ts` | Host names, Asura normalization, "2 days ago" |
| `utils/keys.ts` | Builds chapter ids |

## Build, start and configuration

`npm run build` in `server/` compiles to `server/dist`. `npm start` builds, sets `ENVM=DEV` and starts. The scripts mix `rm` and `chmod` with the Windows command `set`.

The server needs:

- `dist/web` in the project root, built with `npm run build` there.
- `server/firebase-credentials.json`. It is loaded while starting. Without a valid file the server doesn't start, although push messages are disabled.
- `tiny-worker`. It is only listed in `devDependencies`, but needed at runtime.
- The Chromium of Playwright, only for pages behind Cloudflare.
- A Node version on which the package `esm` works. See [S1](#bugs).

| Variable | Default | Effect |
| --- | --- | --- |
| `PORT` | `43214` | Port, listens on `0.0.0.0`. The default is also used if it's empty, `0` or not a number |
| `DB_PATH` | `server/db` | Folder of the JSON files. It must exist |
| `THREADS` | `100` | Parallel jobs in the worker |
| `ENVM` | | `DEV` scrapes the series of inactive accounts too |
| `LINK_FAILURE_DELAY` | `5000` | Delay in ms of answers to wrong keys |
| `MANGA_GAPI_SERVER_KEY` | | Allows reading the topics of a push token |

Three paths can't be configured. They are relative to `server/dist`: `server/images`, `server/puppeteer` (HTML dumps for debugging) and `server/firebase-credentials.json`.

The worker is always loaded from `server/dist/schedule-worker/fetch-chapters.js`. The path in `scheduler.ts:20` is relative to `server/node_modules/tiny-worker/lib`, not to the working directory. An outdated `server/dist` means an outdated worker.

## Startup

1. Importing the modules reads all JSON files and runs the [migrations](#migrations-at-startup). `warnings.ts` also cleans old warnings. Firebase is initialized.
2. All parsers register themselves. This happens in the main process and in every worker. A new parser must be imported in `index.ts` **and** in `schedule-worker/fetch-chapters.ts`.
3. Middleware and routes are added.
4. `findAndCleanDuplicates()` runs once.
5. The server listens. Then `init()` starts the first scraping run and the 10 minute timer. Duplicates are cleaned every 24 hours.

The storage modules import each other in a circle: `link-storage` → `duplicates` → `source-storage` → `link-storage`. This works because they only use each other inside functions. One migration in `source-storage.ts` needs `setTimeout` for this reason.

### Shutdown

`SIGINT` and `SIGTERM` write all pending changes synchronously, then exit. This also works while a file is being written: that write is cancelled and the current data is written instead. Small files are written first, `urls.json` last. Running requests and the worker are cut off. A worker exits when it loses the connection to its parent.

After an exception that stops the process, pending changes are written too. After a hard crash (`SIGKILL`, power failure), the last 500 ms are lost, and the last 20 seconds of chapters, updates of sources, warnings and the user history. The scraper finds those chapters again.

The process manager must wait long enough before it kills the process. Writing 160,000 chapters takes 0.3 to 0.6 s on a desktop PC.

### Timers

| Timer | Interval | Where |
| --- | --- | --- |
| Scraping run | 10 min, first one at startup | `scheduler.ts:167` |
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
- `publicAgent` is an agent for `node-fetch`. It checks every redirect and the address the host name really resolves to. It is used for covers.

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

`init()` starts a run at once and then checks every 10 minutes (`scheduler.ts:165`).

- Only sources followed by an account seen in the last 7 days are included.
- A new run is skipped while another one is running, but for at most 15 minutes. A longer run overlaps with the next one.
- `POST` and `PUT /api/sources` start their own worker for one source, independent of that.

### Worker

Each run forks a new process with `tiny-worker`. It gets all sources of the run and **all stored chapters** as JSON. It doesn't read or write the database. The result is one message at the end: a list of `{ hasError, source, error, result }`.

- After 59 minutes, `FORCE_STOP` skips the series that haven't started.
- After 59.5 minutes, the worker is killed. All results of the run are lost.
- If the worker dies without a message, nobody notices. The run only ends after 59.5 minutes.
- Errors become `{}` on the way, because JSON doesn't keep them. Undefined fields disappear.
- Nothing survives in the worker between runs. Everything must be passed in.

### Jobs

Two kinds of jobs exist:

- **Front page**: one job per host, if the type has a front page parser. It gets all sources of this host. The type of the first source decides, even if others have another type.
- **Series**: one job per source, for all other types.

Up to `THREADS` jobs run at the same time. A series job takes at least 2.5 seconds, also if the answer was faster. This is the only brake: there is no limit per host. With 100 threads, up to 100 requests can go to the same host at once.

A series job is skipped if an earlier job of the same host failed with a Cloudflare error. This rarely works: most parsers turn errors into warnings, and then the worker doesn't see them. It only works for the chapter check of Madara.

### Cloudflare

`testForCloudFlare` recognizes the challenge and block pages by their text. What happens then depends on the parser:

| Step | Front page parsers | Series parsers |
| --- | --- | --- |
| 1. Request with `node-fetch` and fixed browser headers | yes | yes |
| 2. Chromium (Playwright with the stealth plugin), one page after another | Only if allowed in this run | no |
| 3. browserless.io | Meant for `rizzfables.com` and only `mangastream`, but can't be reached, see [S17](#bugs) | no |

Chromium is allowed if the run has more than 2 sources and the last such run was at least 6 hours ago. So a front page behind Cloudflare is read at most every 6 hours. Otherwise the job returns nothing, without a warning.

Pages read by Chromium or browserless are also saved in `server/puppeteer`.

### Comparing chapters

`categorizeRemoteUrls` (`parser.ts:313`) compares each found chapter with the stored one of the same id:

| Result | When |
| --- | --- |
| New | Valid and the id is unknown |
| Changed | Valid, and the address is different, or the stored chapter number is missing, or the lock changed |
| Warning | No address, no host, no valid chapter number, or rejected by the parser's own check |
| Ignored | Nothing changed |

The lock counts as changed if `lockedUntil` is different and at least one of both values is in the future. `undefined` means the parser doesn't know it.

A chapter that disappears from the site stays stored.

### Storing the results

`fetchForSources` (`scheduler.ts:62`) handles each result:

1. **Cover and description**: if one is missing and the parser delivered both, the cover is stored first, then the source is updated. Covers from `fmcdn.mfcdn.net` are not used.
2. **Otherwise, changed source data**: title, address or `mangaId` are updated.
3. **Changed chapters**: address, number, host and lock are updated, `created` stays.
4. **New chapters** are added.
5. **Warnings** are stored. A warning with the key `null` is only logged.

`created` of a new chapter is the current time. The date on the page is used instead:

- for the first chapters of a source,
- after `POST` and `PUT /api/sources`,
- **in the first run after each start of the server**. Chapters released while the server was down can therefore be older than `hide` and count as read.

Every `updateSource` marks all accounts following the source as changed, so they load the complete account with the next sync. New chapters don't do this, clients request them separately.

### Covers

`storeImage` saves the file as `server/images/img_<source id>.<ext>`. The extension comes from the address, the content isn't checked. After an answer other than `200`, the source is not tried again until the server restarts.

## Parsers

A parser is `{ type, fetchFunction, fetchFrontPageFunction? }`, registered with `registerParser`. If `fetchFrontPageFunction` exists, `fetchFunction` is never used.

`getHost` returns the last two parts of the host name. `www.site.co.uk` becomes `co.uk`. All Asura hosts become `asurascans.com`.

### Series parsers

| Type | Host | Requests | Chapters | Number | Date | Cover and description |
| --- | --- | --- | --- | --- | --- | --- |
| `madara` | Any | See [below](#madara) | `li.wp-manga-chapter a[href*="/"]` | From the address, `12-5` becomes `12.5` | `.chapter-release-date`, format is guessed from all rows | `.summary_image img`, `meta[name=description]` |
| `fanfox` | `fanfox.net` | `GET` series page with cookie `isAdult=1` | `#chapterlist .detail-main-list li` | `.title3, .title3a`, for example `12 (Vol. 3)` | `.title2` | `.detail-info-cover-img`, `.detail-info-right .fullcontent` |
| `genkan` | Any | `GET` series page | `#content > .container > .row > .col-lg-9 .card .list-item` | `span` | `.item-company` plus the chapter number in ms | `.media-comic-card a.media-content`, `meta[name=description]` |
| `mangadex` | `api.mangadex.org` | `GET /manga/<id>/feed`, 100 per page, one after another | `data[]`, English only, one per number | `attributes.chapter` | `attributes.publishAt` | Two more requests: `/manga/<id>`, `/cover/<id>` |
| `webtoon` | From the source, `webtoons.com` | `GET <url>/rss?title_no=<mangaId>` | RSS `item` | `episode_no` in the address | `pubDate` | RSS `channel` |

Quirks:

- `fanfox`: the chapter address must match `https://fanfox.net/manga/…/c<n>/1.html`. If a chapter gets its volume later, its id changes and it is new again.
- `genkan`: a page without a cover fails completely (`parse-genkan.ts:33`).
- `mangadex`: chapters without a number (one-shots) cause a warning in every run. The status of the answer isn't checked.
- `webtoon`: certificates aren't checked. Needs `https`. An empty feed causes a warning.

### Madara

1. `GET` the series page. Limit of 15 seconds until the headers arrive.
2. If it contains chapters, they are used. Title, `mangaId` and address are compared with the source and updated.
3. Otherwise `POST /wp-admin/admin-ajax.php` with `action=manga_get_chapters`.
4. If this request fails and the page has `#manga-chapters-holder`, `POST <url>/ajax/chapters/`.
5. If there are 1 to 4 new chapters, each one is opened after a pause of 5 seconds. Chapters without `#wp-manga-current-chap`, or without `#image-0` and `#image-1`, are dropped and tried again in the next run. With 5 or more, nothing is checked.

Ambiguous dates like `01/02/2026` are read as day first, unless other rows show that the month is first.

### Front page parsers

These types read the front page of the host once for all series. They only see chapters that are on this page, and never have a cover or description.

A series is found by its path, otherwise by its title without special characters. If title, address or `mangaId` differ, the source is updated.

| Type | Host | Page | Series | Chapters | Number |
| --- | --- | --- | --- | --- | --- |
| `asura` | `asurascans.com` | `/` | `a.font-bold[href^="/comics/"]` in `div.grid.grid-cols-12` | `a[href*="/chapter/"]` in the same grid | From the address |
| `mangastream` | Any | `/` | `a.series:has(h4)` | `li` in the parent | `Chapter <n>` in the link |
| `flame` | Any | `/` | `.info a[href*="/series/"]` | `.chapter-list a` two levels up | `Chapter <n>` in `.epxs` |
| `mangagalaxy` | Any | `/` | `div.grid > div` below `h1` "Latest Update" | `a[href*="chapter"]` | `Chapter <n>` in `.chapterName` |
| `reaper` | `reaperscans.com` | `/latest/comics` | `.grid > .flex a[href*="/series/"]:has(h5)` below "Latest updates on comics" | `a[href*="/series/<slug>/chapter"]` | `Chapter <n>` in the first `span` |

All dates are like "2 hours ago" and are parsed with `parseNAgoDateString`. An unreadable date becomes today at 0:00.

Quirks:

- `asura`: the slug ends with 8 random characters that change. They are removed, so `some-story-c987e2a8` becomes `some-story-`. Only the first 30 characters of the title are compared. The locks come from the `props` of an `astro-island` element; if they can't be read, chapters are still found.
- `mangagalaxy`: one entry without a cover makes the whole page fail.
- `reaper`: see [S12](#bugs).
- No extension creates `flame` or `mangagalaxy` sources. They only exist in old data.
- The status of the answer isn't checked. An error page or a new layout looks like a page without followed series. There is no warning.

### Adding a parser

1. Create `parser/parse-<name>.ts`, with `createParser` for a front page.
2. Import it in `index.ts` and in `schedule-worker/fetch-chapters.ts`.
3. Add a detector to the extension with the same `type` and the same format of chapter numbers, see [clients.md](clients.md#relation-to-the-server-parsers).

Never remove a parser while sources of its type exist, see [S3](#bugs).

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
- On Node 24 the worker doesn't run ([S1](#bugs)). Tests have to replace `esm`, for example with a preloaded script, or replace the worker.
- The worker is loaded from `server/dist`, also if the main process runs from elsewhere. Tests need a fresh build.
- `madara`, `genkan`, `mangastream`, `flame` and `mangagalaxy` work with a fake site on `http://localhost:<port>`. The source must be written to `sources.json`, because the API rejects local addresses. The host in the ids is then `localhost:<port>`. Don't use `127.0.0.1`, it becomes `0.1:<port>`.
- `asura`, `mangadex`, `fanfox`, `webtoon` and `reaper` contain fixed addresses or need `https`. Their requests must be intercepted.
- Each fetch takes at least 2.5 seconds, for Madara 5 more per new chapter if there are fewer than 5. Use 5 or more chapters for fast tests.
- All modules have state from the import on. Use a new process or `jest.isolateModules` for a clean start.

## Bugs and oddities found

**Run** means reproduced with the compiled code, with a local fake site or a fake worker. **Read** means clear from the code, but not executed. **Suspected** depends on something that wasn't checked, for example the live data or the markup of a site.

### Bugs

Missing numbers were fixed.

| # | Where | Problem | State |
| --- | --- | --- | --- |
| S1 | `scheduler.ts:20` | The option `esm: true` loads the package `esm`, which fails on Node 24. The worker dies at once and nothing is scraped. `POST /api/sources` doesn't answer, and the source stays without chapters for 59.5 minutes. CircleCI uses Node 24. Which version the live server uses wasn't checked | Run |
| S3 | `parser.ts:52`, `fetch-chapters.ts:66` | One followed source with a type that has no parser kills the worker. Chapters of all other series are lost too. `leviathan` was removed in 2024, so old data may contain such sources | Run; old data suspected |
| S4 | `scheduler.ts:30-43` | The server doesn't notice when a worker dies. The run hangs for 59.5 minutes. After 15 minutes the next run starts anyway | Run |
| S5 | `scheduler.ts:85,98` | `updateSource` rejects if the source was deleted during the run. Nobody handles this, **the server stops** | Run |
| S7 | `source-controller.ts`, parsers | Only partly fixed. Addresses of sources and covers are checked, and only images are stored. But the parsers don't use `publicAgent` yet, so a public host name that resolves or redirects to an internal address is still requested | Read |
| S10 | `parser.ts:385`, `parse-madara.ts:244` | If one new chapter can't be opened (`404`, Cloudflare), all results for this series are lost, also the other new chapters. This repeats in every run while the page fails | Run |
| S11 | `parse-madara.ts:171,190` | Ids and titles are sorted ascending, so the **least** frequent one wins. See [below](#madara-takes-the-least-frequent-title) | Run |
| S12 | `source-storage.ts`, `parse-reaper.ts` | Sources of `reaperscans.com` are deleted at every start, but `POST /api/sources` still accepts them and the parser still exists. Users can follow a series, and lose it with the next restart. The chapters stay in `urls.json` without a source | Run |
| S15 | `extract-source.js:30-33` in the extension | `leviatanscans.com` and `immortalupdates.com` are detected as type `leviathan`, which has no parser. The answer is always `500`. See [B9 in clients.md](clients.md#bugs) | Read |
| S17 | `generic-parser.ts:120` | The condition contains `rizzfables.com.` with a dot at the end, so browserless is never used | Run |
| S19 | `parser.ts:3`, `parse-*.ts` | Only Madara has a time limit, and only until the headers arrive. One site that doesn't answer blocks the whole run, which is then killed without storing anything | Read |
| S25 | `parse-madara.ts:192` | Addresses with more than two folders are cut: `/en/manga/slug/` becomes `/en/manga/`. The source is then useless. Addresses without a slash at the end are never updated | Run (expression); affected sites suspected |
| S26 | `utils/parse.ts:20,32` | An Asura slug without the random suffix loses a last word of 8 letters, `solo-leveling` becomes `solo-`. The client does the same | Run (function); real slugs suspected |

#### Madara takes the least frequent title

Can S11 happen with real markup? No saved Madara page was available, so this is based on the structure of the theme.

- **Title: likely.** The candidates are the `headline` of the structured data, the heading of the page and the title of the rating. Without changes all three are equal. If an SEO text is used as `headline`, it appears once and the real title twice. In a test with this markup, the title `Some Story` was replaced by `Some Story Manga - Read Online Free`.
- **Id: unlikely.** All places normally contain the id of the series. It would need another id on the page, for example `manga_id` in the script of a widget. In a test with such a page, the wrong id was stored. It is used for the request in step 3 of [Madara](#madara).

If all values appear equally often, the first title, or the smallest id, is used.

### Oddities

| # | Where | What | State |
| --- | --- | --- | --- |
| Q1 | `parser.ts:312,364` | Repeated warnings should be reduced with counters. They are in the worker, which is new for every run, so this has no effect | Read |
| Q2 | `fetch-chapters.ts:39` | If sources of one host have different types, the front page parser of the first one handles all | Read |
| Q3 | `generic-parser.ts:52-54` | If a followed series isn't on the page, another one with the same title replaces its data. For Asura the first 30 characters are enough | Read; real cases suspected |
| Q4 | `generic-parser.ts:111` | Error pages and changed layouts cause no warning | Read |
| Q5 | `utils/parse.ts:41` | Hosts like `site.co.uk` become `co.uk`. All such sites share warnings and the front page job | Run |
| Q8 | `link-storage.ts` | When a source is deleted, accounts that stored it with an old id aren't marked as changed | Read |
| Q9 | `link-controller.ts` | `sync` answers unknown ids at once with `404`. This shows which ids exist, and avoids the delay | Run |
| Q11 | `parse-madara.ts:253-274` | If `admin-ajax.php` answers with an empty page and `200`, the third way isn't tried | Read |
| Q12 | `parse-mangadex.ts:29` | If the number of chapters is a multiple of 100, one request is unnecessary | Read |
| Q13 | `index.ts` | Missing files and covers return the start page with `200` | Run |
| Q14 | `scheduler.ts:76` | Storing a cover writes back the title and address from the start of the run. Changes by the admin in the meantime are lost | Read |
| Q15 | `link-storage.ts` | Deleted accounts, unused sources, old chapters, covers and `allTime` are never removed. The files only grow | Read |
| Q16 | `server/package.json` | `body-parser` and `node-polyfill-webpack-plugin` aren't used | Read |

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
