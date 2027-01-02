# Clients: browser extension and web app

What can't be seen quickly in the code: how the parts work together, formats, and the reasons behind them. The product rules are in [requirements.md](requirements.md), the server is described in [server.md](server.md).

## Overview

| Part | Entry point | Task |
| --- | --- | --- |
| Popup | `src/extension/popup.js` | The UI of the web app, plus a banner to follow the series of the active tab |
| Background of the extension | `src/extension/service-worker/sw.js` | Refresh every 5 minutes, badge, answers for the content script. Service worker in Chrome (manifest v3), persistent page in Firefox (v2) |
| Content script | `src/extension/content-script.js` | Runs on every page: detects series, shows the banner, tracks the reading progress |
| Web app | `src/web/index.js`, `src/web/sw/sw.js` | The same UI with another storage adapter, a service worker for the offline start |
| Admin page | `src/web/stats` | Independent of the rest, see [server.md](server.md) |

UI: Preact, styled-components, `tiny-atom`. `src/common` is shared by all parts. Both clients call the live server, its address is fixed in `src/extension/constants.js` (the web app uses its own origin).

```
popup / web tab ──┐ actions write                          ┌── POST /api/links/:key/sync (account)
                  ├──> createDB (src/common/db.js) <──> createSync ── POST /api/urls/fetch (chapters)
background ───────┘          │
   ^                         └── onChange in all contexts ──> store of the UI, badge, sync
   └── messages of the content script
```

**The UI never changes its store directly:** actions write to the storage, and the store (`src/web/store/atom.js`) follows `db.onChange`. The same way popup, tabs and background learn about each other's changes.

## Build, package, release

| Command | Result |
| --- | --- |
| `npm run build` | `dist/web` (served by the server), `dist/extension_chrome`, `dist/extension_firefox`. Both extensions only differ in their manifest |
| `npm run watch` | The same as development build with source maps |
| `npm run package` | Build, plus `dist/*.zip` and the sources for Mozilla. Mozilla repeats the build with them, so the output must not depend on time or place |
| `npm run test:package` | Repeats the build of Mozilla and shows the differences. Run `package` first |
| `npm run patch` / `minor` / `major` | Raises the version in both manifests, commits, tags `release/x.y.z` and pushes. If all tests pass, CircleCI publishes the tag to the Chrome Web Store (pipeline not set up yet) |

Firefox and the web app have no automated release. File names have no hash, browsers always ask the server if a file has changed.

## Storage

`createDB(adapter)` is the only access. The adapters write several keys at once, so nobody sees a part of a change. The web app has no areas, everything is in the IndexedDB `localforage`, store `keyvaluepairs` (names of a library that older releases used, they must stay).

| Key | Area | Format |
| --- | --- | --- |
| `link` | sync | `{ key }` or `null` |
| `uid` | sync | Key of the account or `anon_` + 20 characters, sent as header `msuid` to count users |
| `hide` | sync | Timestamp in ms, chapters created before are read |
| `sources` | local | `[{ id, title, type, url, mangaId, imageUrl, description, created }]` |
| `urls` | local | **JSON string**, much faster than an array in Chrome: `[{ id, sourceId, title, url, chapter, host, created, lockedUntil? }]`, newest first |
| `hidden` | local | `{ [chapterId]: true }`, read chapters which are newer than `hide` |
| `localSettings` | local | **JSON string**: `{ dark }` |
| `syncState` | local | `{ key, lastModified, operations }`, see [Sync](#sync). Only with an account |

- **The sync area is shared between browsers, the series are not.** So nothing that describes the state of the series may be stored there.
- The id of a chapter is `host--sourceId--chapter` without spaces and brackets, the server uses the same rule (`server/src/utils/keys.ts`).
- Outside of `createDB`: `localStorage` has the display and order of the stories (`persisted-state_*`). `sessionStorage` of the web app has `MangaScoutLinkKey`, written by the content script: the key of the extension or `unlinked`. `sessionStorage` of a manga page counts how often a chapter was opened.

### Older formats

`init` in `db.js` migrates them when a context starts. Versions before 2.0 (everything in the sync area) aren't supported anymore.

| Version | Difference |
| --- | --- |
| 2.1 and older | Read chapters are JSON strings in `hiddenChapters_<n>`, listed in `hiddenRegistry`, or one `hiddenChapters`. `sources` and `urls` might be objects with outdated hosts of Asura. `link` has a `lastModified`, which is ignored |
| 2.2 | As today. `maxOld` is ignored |

The sync area can contain old values at any time, because another browser of the user may have an older version. The same is true for ids of Asura chapters in an account. So `hide`, `uid` and read marks are checked whenever they arrive.

### Locks

`src/common/lock.js` uses Web Locks, which cover all contexts of an origin.

- `db`: every read-modify-write runs in `change()`. It can't be nested, calling another changing function inside of it blocks forever.
- `sync`: only one context talks to the account. Code that holds it may take `db`, never the other way round.
- `page`: held by each open popup and tab, see `prune` below.
- `link.create` holds `db` while it waits for the server, so no change gets lost in between.

## Refresh

When a page is opened and then every minute while it is visible, with the alarm of the background, and after following a series:

1. Sync with the account. If this fails, the chapters are loaded anyway.
2. `POST /api/urls/fetch` with the ids of all series: everything since `hide`, 150 older chapters and at least 2 of each series.
3. `importUrls` adds them to the stored ones.

- **`prune`:** chapters that weren't loaded again are only dropped if no page is open, otherwise they would disappear while the user looks at them (after scrolling or in the details, which load more).
- The server might answer with the id of another series, if it has merged duplicates. So chapters of sources that weren't requested are kept.
- At the end of the feed 100 older chapters more are requested, the details load all chapters of a series.
- Locks of chapters end without a request, everything compares `lockedUntil` with the clock.

## Sync

With an account each change is stored together with an operation (`follow`, `unfollow`, `read`, `readAll`) in **one** write. Sending operations instead of lists means that a client with outdated data can't undo the changes of others.

- The page sends them at once. The background does the same after every change of the storage, because the popup might already be closed.
- `confirmSync` removes exactly the operations that were sent. If the server has returned the account, it replaces the local data, and operations which were added in the meantime are applied on top.
- Failed operations stay in the queue and are sent with the next sync. All of them can be repeated.
- `hide` becomes the highest `created` + 1 instead of the current time, so chapters that the client doesn't know yet stay new. It is stored before `hidden` is emptied, because the browser can reject writes to the sync area.

| Answer | Reaction |
| --- | --- |
| `valid` | `payload` is the account, or `null` if only the sent operations have changed it |
| `unknown` | The server lost the account, it is restored from the local data |
| `deleted` | Disconnect, but keep the series |
| Anything else | The operations stay |

If the account is empty on the first contact, the local series are uploaded instead of deleted.

## Content script

It runs on everything the user visits, so **it must cost nothing there**: it waits until the page is idle, looks for classes and ids before complex selectors, and sends and stores nothing without a detected series. If it finds nothing, it tries once more after 1.5 s, because some sites create their content later.

On `https://manga.fochlac.com` it only passes the key of the account to the web app. **Whoever knows the key can change and delete the account**, so the origin is compared exactly.

Titles come from websites and from the server, where everybody can create series: insert them only as text. Clicks and scroll events of page scripts are ignored (`isTrusted`).

### Detection

`extract-source.js` chooses by host, then by the theme of the page. The values which aren't obvious:

| Type | Recognized by | Quirks |
| --- | --- | --- |
| `fanfox` | Host | Chapters have leading zeros and volumes: `001`, `12 (Vol. 2)`. They are ignored when comparing, unless more than one new chapter fits |
| `webtoon` | Host | Id and chapter are parameters of the address |
| `mangadex` | Host | The stored address is the one of the API. Chapter pages are filled later, the series is only known from a link |
| `asura` | Host | The slug ends with 8 characters that change with each build of the site. They are cut, the `-` stays. Hosts and paths have changed several times, see `chapters.js`. The server needs the same rules (`server/src/utils/parse.ts`) |
| `asura-novel` | Host and `/novels/` | The same slug can exist as comic. The changing suffix is cut with its `-`, so the ids are different and the address still works. " (Novel)" is added to the title |
| `genkan` | Path `/comics/<number>-` and a text in the HTML | The text is only searched if the path fits, reading the HTML is slow |
| `mangastream` | Breadcrumb or link back to the series | Titles may contain numbers, so the title is removed before the number of the chapter is searched. Many blogs have a similar structure, without these links a list of chapters is required |
| `madara` | Everything else with an id of the theme | Its variants contradict each other, so the most frequent id, title and chapter are used |

### Relation to the server parsers

`type` chooses the parser on the server, and both have to write chapter numbers in the same way, otherwise the reading progress finds no chapter. `findChapterNumber` turns `chapter-10-5` into `10.5` like the server. The server types `flame` and `mangagalaxy` have no detector.

### Reading progress

A chapter is marked as read once it is scrolled by half (only pages longer than 4 screens), or after 12 scroll events, 12 clicks or 11 visits in the same tab. Scroll events count at most every 2 seconds.

## UI

- Selectors of `useSelector` must return stored objects, new ones would render the component with each change. Chapters keep their identity as long as the stored text is the same, so memoized rows aren't rendered again. Never modify them.
- `Rows` adds the rows of long lists step by step, so the first ones are visible at once.
- Settings and legal disclosure are overlays without an address. The popup changes its address too, so reloading `popup.html` in a tab fails.
- The listener for messages in the popup must not return a promise or `true`, otherwise it answers messages for the background.
- The background can be stopped at any time. Listeners have to be registered synchronously, and the alarm is only created if it is missing, because this would restart its countdown.

## Service worker of the web app

All files of the app are answered from a cache, which belongs to one release (`version_<build time>`). So a new release is downloaded during the first load after a deployment and visible with the next one. `/api`, `/stats*` and `localhost` are never cached.

## Known oddities

- "Hide all" also marks locked chapters as read, they don't show up when they are free.
- Chapters of a series that was unfollowed in another browser stay in the feed until the next refresh, if the change arrives with a sync that sends an own change.
- "Latest Updates" and "Last Update" of the stories prefer new chapters, even if a chapter that was already read is newer.
- Opening a chapter with the middle mouse button doesn't mark it as read, neither do links in cards.
- Pages that change without a reload are only checked once. Reading a chapter within 2 seconds after the first scroll event isn't noticed.
- An Asura slug without suffix loses its last word if this has 8 letters (`solo-leveling` becomes `solo-`).
- If marking as read fails on a manga page, or connecting in the bar of the web app, there is no message.
- "Refreshed" is shown when a refresh starts, also if it fails.
- An operation that the server rejects as invalid would block all later ones. No way to create one is known.
- Chromium: a page that is loaded in the moment in which a new release replaces the service worker can stay blank until it is opened in another tab.
