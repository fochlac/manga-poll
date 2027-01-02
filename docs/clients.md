# Clients: browser extension and web app

This describes what the clients do today, including their bugs. What they should do is in [requirements.md](requirements.md).
Paths are relative to the repository root. The admin page `src/web/stats` is not covered.

## Contents

1. [Bundles and builds](#bundles-and-builds)
2. [Store](#store)
3. [Storage](#storage)
4. [Data flow and timing](#data-flow-and-timing)
5. [Content scripts](#content-scripts)
6. [User interface](#user-interface)
7. [Service worker of the web app](#service-worker-of-the-web-app)
8. [Invariants](#invariants)
9. [Notes for tests](#notes-for-tests)
10. [Bugs and oddities found](#bugs-and-oddities-found)
11. [File map](#file-map)

## Bundles and builds

The UI uses Preact 10 and styled-components (through the alias `react` → `preact/compat`). The store is `tiny-atom`.
`src/common` is shared by all bundles. The popup has no UI code of its own except `popup.js` and `popup/bookmark-banner.jsx`; everything else comes from `src/web`.

| Output in `dist/` | Entry point | Runs in |
| --- | --- | --- |
| `extension_*/popup.js`, `qrcode.js` | `src/extension/popup.js` | Popup (`qrcode.js` lazy-loaded when Settings shows a linked account) |
| `extension_*/sw.js` | `src/extension/service-worker/sw.js` | Chrome: service worker (manifest v3). Firefox: persistent background page (manifest v2) |
| `extension_*/content-script.js` | `src/extension/content-script.js` | Top frame of every http(s) page |
| `extension_*/test-bookmark.js` | `src/extension/test-bookmark.js` | Injected into the active tab when the popup opens |
| `web/index.<hash>.js`, `qrcode.<hash>.js` | `src/web/index.js` | Web app (`index.html` generated with the hashed filename; `qrcode` chunk lazy-loaded) |
| `web/sw.js` | `src/web/sw/sw.js` | Service worker of the web app (fixed path) |
| `web/stats.js` | `src/web/stats/stats.js` | Admin page (`stats.html`, fixed path) |

`extension_*` stands for `extension_chrome` and `extension_firefox`. Both are built from the same sources; only the manifest differs.

### How extension and web app differ

| | Extension | Web app |
| --- | --- | --- |
| Storage adapter | `src/extension/storage.js`: `chrome.storage.sync` and `.local` | `src/web/storage.js`: native IndexedDB wrapper (`src/web/utils/localforage.js`, aliased as `localforage`, same `localforage`/`keyvaluepairs` store); ignores the namespace |
| Change events | `chrome.storage.onChanged`. Chrome only reports keys whose value changed | Every written key is reported, changed or not. Own context directly, other tabs through the `BroadcastChannel` `manga-scout-storage` |
| API address | `src/extension/constants.js`, hard-coded to the live server | `''` (same origin) |
| Background work | Alarm every 5 minutes, badge, messages | Static asset caching in `web/sw.js` |
| Props | `small`, `isExtension` | none |
| Reading progress | Content script | None |

### Build configs

| Command | Config | Result |
| --- | --- | --- |
| `npm run build` | `webpack.config.prod.js` | All bundles (`web`, `chrome`, `firefox`), minified production mode, no `eval`, no source maps |
| `npm run build:package` | `webpack.config.package.js` | Same minified production build for release packages (Chrome, Firefox and web) |
| `npm run watch` | `webpack.config.js` | Multi-compiler development build with inline source maps |
| `npm run package` | `build:package` + `zip-files.js` | Also writes `dist/extension_chrome.zip`, `extension_firefox.zip` and `extension_firefox_source.zip` |
| `npm run test:package` | `webpack.config.ff.js`, `compare-source.js` | Rebuilds Firefox from `dist/extension_firefox_source` and compares every output file (fixed, [B7](#bugs)) |

- `webpack.config.js` exports three separate webpack configs (`web`, `chrome`, `firefox`, sharing `webpack.config.ff.js`). Build scripts clean `./dist` with Node's `fs.rmSync`, so they work cross-platform.
- `__SWVERSION__` (build timestamp `version_<ms>`) and `__PRECACHE_URLS__` (emitted by `WebAssetsPlugin`) are only injected into `web/sw.js`. Extension builds contain no build timestamp so Firefox source builds are deterministic.
- `WebAssetsPlugin` generates `dist/web/index.html` pointing to `/index.<hash>.js` and `/index.css` while keeping `/sw.js`, `/stats.html` and `/stats.js` at fixed addresses.
- Babel targets `chrome >= 99, firefox >= 102, safari >= 15.4`, so async/await and modern syntax compile natively. `src/web/index.js` and `src/web/sw/sw.js` no longer import `regenerator-runtime`.
- `polished` is replaced with precomputed CSS variables in `src/web/utils/theme.js`; `localforage` is aliased in `web` to `src/web/utils/localforage.js`; `@wojtekmaj/react-qr-svg` is dynamically imported into a separate `qrcode` chunk; unused packages and Node polyfill fallbacks were removed.

Sizes measured on 2027-01-02 (`build` and `build:package` produce identical minified outputs):

| Bundle | Raw | gzip |
| --- | --- | --- |
| `extension_*/popup.js` | 152 kB | 50 kB |
| `extension_*/qrcode.js` (lazy) | 22 kB | 8 kB |
| `extension_*/content-script.js` | 19 kB | 5 kB |
| `extension_*/sw.js` | 19 kB | 7 kB |
| `extension_*/test-bookmark.js` | 11 kB | 3 kB |
| `web/index.<hash>.js` | 145 kB | 48 kB |
| `web/qrcode.<hash>.js` (lazy) | 22 kB | 8 kB |
| `web/sw.js` | 1.3 kB | 0.6 kB |
| `web/stats.js` | 18 kB | 5 kB |

### Release

1. `npm run patch`, `minor` or `major` runs `build/release.js`. It needs a clean working tree, raises the version in both manifests, commits, tags `release/x.y.z` and pushes.
2. CircleCI (`.circleci/config.yml`) builds every branch and release tag: `npm ci`, `build:package`, `zip-files.js`. It doesn't run the tests.
3. For a release tag it runs `build/publish.mjs`, which uploads and publishes the Chrome zip.

The repository has no automated release for Firefox or the web app. The server serves `dist/web`. The `version` in `package.json` isn't used.

## Store

`src/web/store/atom.js` creates the store; `src/web/utils/atom.js` has the hooks. The store is a copy of the storage for the UI: **most actions only write to the storage, and the store follows through `db.onChange`.**

### State

| Key | Content | Updated by |
| --- | --- | --- |
| `isLoading` | `true` until `initStore` is done | `initStore` |
| `route` | `{ key, params, query, overlay }` | `navigate`, `overlay`, browser history events |
| `externalKey` | 15 digit key from `?link=` | Set once |
| `urls` | `{ newUrls, oldUrls }`, newest first | Storage keys `urls`, `hidden`, `hide` |
| `sources` | `{ [id]: source }` | Storage key `sources` |
| `link` | `{ key }` or `null` | Storage key `link` |
| `settings` | `{ dark, notifications }` | Storage key `localSettings` |
| `maxOld` | Number of old chapters to load | Storage key `maxOld` |
| `fetchTime` | `{ lastPing, nextPing }` | Schedule |
| `hosts` | `{ stable, unstable }` | `fetchHosts` |
| `hide` | Timestamp | `initStore` only. Goes stale, nobody reads it |

### Actions

`dispatch(name, payload)` takes **one** payload. It returns what the action returns, usually a promise.

| Action | What it does |
| --- | --- |
| `initStore` | Resets `maxOld` to 150, reads everything from the storage, ends the loading state |
| `navigate(key)` | Pushes the path and replaces `route`, which also closes an overlay. Declares `params` and `query`, but they never arrive |
| `overlay(id)` | Sets `route.overlay` |
| `triggerFetch` | Refreshes now and restarts the 60 s countdown |
| `connectToLink(key)` | Sends pending changes, replaces the local data with the account, refreshes. Rejects if the key is wrong |
| `createNewLink` | Creates an account from the local data |
| `unlinkAccount` | Sends pending changes, then disconnects. Data stays |
| `reset` | Sends pending changes, then clears series, chapters, read marks, settings and link. `hide` stays |
| `resetAndDeleteAccount` | Deletes the account on the server, then clears like `reset`. Rejects if the server fails |
| `fetchHosts` | Loads the supported hosts |
| `fetchSourceChapters(id)` | Loads up to 10000 chapters of a series and merges them into the storage |
| `followSource(source)` | Creates the source on the server, stores it, refreshes in the background. Rejects if the server fails |
| `deleteSource(id)` | Removes the series and its chapters, sends the change |
| `hideChapter(id)` | Marks a chapter as read, sends the change |
| `hideAll` | Marks everything as read, sends the change |
| `incrementMaxOld` | Raises `maxOld` by 100 and refreshes. Parallel calls share one promise |
| `setTheme(dark)` | Writes `localSettings.dark` |
| `subscribeNotifications(token)`, `unsubscribeNotifications(token)` | Writes `localSettings.notifications`, tells the server |

### What components read

| Component | Reads |
| --- | --- |
| `Theme` | `settings.dark` |
| `Cover` | `isLoading` |
| `Header`, `NavigationTab` (2×), `Router` | `route` |
| `TabBar` | `urls` |
| `LinkDetector` | `link`, `isLoading`, `externalKey` |
| `MangaFeed` | `urls`, `maxOld` (only causes renders) |
| `RefreshTimer` | `fetchTime` |
| `MangaList` | `urls`, `sources` |
| `MangaCard`, `MangaRow` | `sources[sourceId]` |
| `SettingsView` | `settings`, `link`, `externalKey` |
| `NotificationsToggle` | `settings` |
| `LinkingSection` | `link` |
| `SupportedHosts` | `hosts` |

### When components render

- Each `useSelector` is its own listener. After every `atom.set` each one waits for an animation frame, runs its selector and compares the result: objects by their first level, everything else by identity.
- **The selector of the first render is kept.** It must not depend on props that change. `MangaCard` and `MangaRow` only work because their `key` is the source id.
- Listeners run in the order in which the components were first rendered, so parents come first. A render by the parent cancels the pending update of the child.
- Reading the chapters creates new objects each time, so any change of `urls`, `hidden` or `hide` renders the whole feed or list. Nothing is virtualized.
- `MangaCard` uses `memo`, but it has no effect: `chapters` and `showDetails` are new on each render.
- The `Router` renders the view again when an overlay opens or closes.

## Storage

`createDB(adapter)` in `src/common/db.js` is the only access to this data. The web app stores all keys in one IndexedDB store (localForage defaults: database `localforage`, store `keyvaluepairs`).

| Key | Area in the extension | Format | Written by |
| --- | --- | --- | --- |
| `link` | sync | `{ key }` or `null` | connect, create, remove, reset |
| `uid` | sync | Account key, or `anon_` + 20 characters. Sent as header `msuid` | init, connect, create, remove, reset |
| `hide` | sync | Timestamp in ms. Older chapters are read | init (today 00:00), `hideAll`, reading the last chapter, sync |
| `sources` | local | Array of `{ id, title, type, url, mangaId, imageUrl, description, created }` | follow, unfollow, sync, connect, reset |
| `urls` | local | **JSON string**: array of `{ id, title, url, chapter, host, created, sourceId, lockedUntil? }` | refresh, details, unfollow, connect, reset |
| `hidden` | local | `{ [chapterId]: true }` | reading, `hideAll`, sync, connect, reset |
| `localSettings` | local | **JSON string**: `{ dark, notifications }` | settings, reset |
| `maxOld` | local | Number | start of a page (150), scrolling |
| `syncState` | local | `{ key, lastModified, operations }` | every change while linked, sync, connect, create. Removed on disconnect |

Chapter id: `host--sourceId--chapter`, without spaces and brackets in the chapter (`createUrlId`). The server uses the same rule (`server/src/utils/keys.ts`).

Other storage:

| Where | Key | Meaning |
| --- | --- | --- |
| `localStorage` of popup and web app | `persisted-state_manga-list-filter` | `ALPHABET` (default) or `CHANGED` |
| same | `persisted-state_manga-list-type` | `CARD` (default) or `LIST` |
| `localStorage` of a manga page | `<series url>` | If it is `hidden`, the banner isn't shown. Nothing ever writes it |
| `localStorage` of Kenmei | `access` | Login token, only used by dead code |
| `sessionStorage` of every page | `hasMangaScout` = `1` | Written by the content script, never read |
| `sessionStorage` of a manga page | `<chapter id>` | How often the chapter was opened in this tab (up to 10) |
| `sessionStorage` of the web app | `MangaScoutLinkKey` | Account key of the extension or `unlinked`. Written by the content script, read by `LinkDetector` |
| Cache API of the web app | `version_<build time>` | See [service worker](#service-worker-of-the-web-app) |

Firebase messaging creates its own databases once a token is requested.

### Migrations

`init` runs under the `db` lock **every time a context starts**: each popup, tab and wake-up of a service worker.

| Old data | Result |
| --- | --- |
| `hiddenRegistry` and `hiddenChapters_<n>` (JSON strings, releases before 2.2.0), or a single `hiddenChapters` | Merged into `hidden`, old keys removed. Only if `hidden` doesn't exist |
| `sources` as an object, entries without id | Array without them |
| `urls` as an object, duplicate ids | Array, the entry with the highest `created` wins |
| Old Asura hosts and `/series/` paths | Normalized `url`, `mangaId`, `host`, `chapter` and chapter `id`. The keys in `hidden` are not changed, see [B12](#bugs) |
| `link` with `lastModified` | Still works, `lastModified` is ignored. The first sync loads the whole account |
| `uid` empty or `anon_` | New id |

### Locks

`src/common/lock.js` uses Web Locks (`manga-scout-db`, `manga-scout-sync`), which cover all contexts of an origin. Without them, for example on plain http, a queue covers the own context only.

- `db` protects every read-modify-write (`change()` in `db.js`).
- `sync` protects talking to the account. Code holding `sync` may take `db`, never the other way round.
- The locks can't be nested. Calling a `change()` function inside `change()` blocks forever; use `getRaw` and its helpers there.
- `link.create` holds `db` while it waits for the server (up to 30 s). Local changes wait that long.
- `setMaxOld` and `settings.local.set` don't use the lock.

## Data flow and timing

### Timers

| What | When | Where |
| --- | --- | --- |
| Refresh in popup and web tab | At once, then every 60 s | `store/atom.js:183` |
| Tick of the schedule | 100 ms, always | `common/schedule.js:18` |
| Refresh countdown | 50 ms, if there are new chapters | `RefreshTimer.jsx:33` |
| Alarm `urls` of the extension | 30 s after it was created, then every 5 min | `service-worker/sw.js:18` |
| Lock countdown | 30 s per locked row | `hooks/use-lock.js` |
| Request timeout | 30 s | `common/api.js` |
| Page detection | Up to 1.5 s after the script was injected | `content-script.js:62` |

### Opening the popup or the web app

1. `createAtom` reads `?link=` and `?impressum`, then replaces the path. An unknown path becomes `/feed`.
2. `createDB` runs `init`.
3. `initStore` fills the store from the storage. The cover is shown until then, its logo only after 300 ms.
4. The first refresh runs with `prune: true`. Later ones in the same page don't prune.

### Refresh (`src/common/sync.js`)

1. `sync({ force: true })`: if linked, `POST /api/links/:key/sync` with the pending operations.
2. Read all source ids. Without sources there is no chapter request.
3. `POST /api/urls/fetch` with `{ sources, date: hide, limit: maxOld, requiredPerSource: 2 }`. The full list is sent each time.
4. `importUrls` keeps the chapters of followed sources. With `prune` the response replaces the stored list, otherwise it is merged. It only writes if something changed.

If the sync fails, the chapters are still requested. The user doesn't see failed refreshes. Nothing stops two refreshes from overlapping.

### Local change, for example marking as read

1. `db.urls.hide` writes `hidden` and, if linked, appends the operation to `syncState` in the same write.
2. The change event updates the store and, in the extension, the badge.
3. The page calls `sync()`. In the extension the service worker does the same when `syncState` changes, in case the popup was closed. The `sync` lock makes sure that only one of them sends.
4. `confirmSync` removes the sent operations. If the server returned the account, the operations added in the meantime are applied on top of it.

### Answers of the sync

| Answer | Reaction |
| --- | --- |
| `valid` | Operations are removed, `payload` is stored |
| `unsupported` (404 without JSON) | `syncLegacy`: `GET`, apply locally, `PUT` |
| `unknown` | `PUT` with the local data restores the account |
| `deleted` | Disconnect, keep the data. `link` is in the synced storage, so this affects all browsers of the profile |
| `invalid`, error, timeout | Operations stay and are sent again next time |

If the account is empty on the first contact and there are local series, the local series are kept and uploaded.

### Service worker of the extension

| Trigger | Reaction |
| --- | --- |
| Any start | Create the alarm if it is missing, update the badge |
| Alarm | Refresh with `prune: true`, update the badge |
| `hide`, `hidden` or `urls` changed | Update the badge |
| `sources` changed | Refresh, if a series has no chapters |
| `syncState` changed | `sync()` |

The badge shows the number of new chapters that aren't locked, `99+` from 100. When a lock ends, the badge changes with the next alarm; the tab bar needs at most 30 s.

### Messages

All use `runtime.sendMessage`. The handlers are in `service-worker/message-handler.js`.

| Message | From → to | Answer |
| --- | --- | --- |
| `{ action: 'PAGE_MATCH', source }` | Content script → worker | `SHOW_BOOKMARK`; `TRACK_PROGRESS` with `url`, `source`; or `{}` |
| `{ action: 'SAVE_BOOKMARK', source }` | Banner → worker | `SAVE_BOOKMARK_SUCCESS` or `SAVE_BOOKMARK_ERROR` |
| `{ action: 'MARK_READ', url }` | Reading progress → worker | `MARK_READ_SUCCESS` or `MARK_READ_ERROR`; `{}` after an exception |
| `{ action: 'REQUEST_LINK' }` | Nobody sends it | `LINK_RESPONSE` |
| `{ type, id, title, url, chapter }` without `action` | `test-bookmark.js` → popup | None |
| `'CLEAR_MESSAGES'` (`postMessage`) | Web app → its service worker | Closes all notifications |

The detector calls the id of a series `id`; stored sources call it `mangaId`. The banners convert it.

## Content scripts

The script is injected into every http(s) page without `run_at`, so at `document_idle`. It detects the page **once**. Pages that change without a reload aren't detected again.

1. `extractSource()` chooses a detector and returns `{ type, id, title, url, chapter? }`, or nothing if one of the first four is missing. Errors are caught and logged.
2. `PAGE_MATCH` asks the service worker. A series is known if `getHost(url)` and the id match.
3. Unknown: show the banner. Known, and `chapter` equals the `chapter` of a new, unlocked chapter **as a string**: track the progress. Otherwise nothing happens.

On `manga.fochlac.com` and `localhost:43214` the script also writes the account key to the `sessionStorage`, see [B1](#bugs).

### Detectors

`page-scripts/extract-source.js` uses the first rule that fits, in this order.

| Rule | Detector | Id and URL | Chapter |
| --- | --- | --- | --- |
| Host contains `fanfox.net` | `test-fanfox.js` | Path `/manga/<id>/` | `Ch.` in `.reader-header-title-2`, one digit only |
| Host contains `webtoons.com` | `test-webtoon.js` | Id: `title_no`. URL: first 6 parts of the address | `episode_no` |
| HTML contains `Powered by Genkan.` | `test-genkan.js` | `/comics/<number>-<name>` | Last part of the path, if the last two parts are numbers |
| HTML contains `ts-breadcrumb bixbox`, or `.readingnavtop .backseries a`, `.headpost .allc a`, `#content .hentry .thumb img` exist | `test-mangastream.js` | URL: "back to series" link or second breadcrumb. Id: its last part | First number in `.chpnw` or the heading, else in the address |
| Host contains `leviatanscans.com` or `immortalupdates.com` | `test-leviathan.js` | `/manga/<id>` | Most frequent `data-chapter` |
| Host contains `mangadex.org` | `test-mangadex.js` | `/title/<id>`, or the link to the title. URL: `https://api.mangadex.org/manga/<id>` | `Ch. <n>` in `.chapter` |
| Host contains `reaperscans.com` | `test-reaper.js` | `/series/<id>` | First number in `main .fixed h1` |
| Host contains `asuracomic.net` or `asurascans.com` | `test-asura.js` | `/comics/<id>` or `/series/<id>`, else the third breadcrumb in the JSON-LD. The 8 character suffix is cut, the `-` stays | `/chapter/<n>`, else `og:title` |
| Everything else | `test-madara.js` | Id: most frequent value of several Madara elements. URL: first two parts of the path, needs a `/` after them | Most frequent `data-chapter` |

There is no separate rule for series pages and chapter pages: a page with a `chapter` counts as a chapter page. Titles come from the heading, breadcrumb or metadata.

### Relation to the server parsers

The detector's `type` chooses the parser on the server (`server/src/parser`). The `chapter` of both must be written the same way, otherwise reading progress doesn't work.

| Type | Server parser | Chapter on the server | Same format? |
| --- | --- | --- | --- |
| `asura` | yes | `[\d.]+` from the URL | Yes |
| `webtoon` | yes | `episode_no` | Yes |
| `genkan` | yes | Text of the list | Yes, if the text is only the number |
| `mangastream` | yes | `[\d.]+` | Whole numbers only |
| `reaper` | yes, but the server deletes these sources when it starts | `[\d.]+` | Whole numbers only |
| `mangadex` | yes | `attributes.chapter` | Whole numbers only |
| `madara` | yes | From the URL, `12-5` becomes `12.5` | Whole numbers only |
| `fanfox` | yes | `001`, or `1 (Vol. 2)` with a volume | See [B8](#bugs) |
| `leviathan` | **no** | | Following fails |
| none | `flame`, `mangagalaxy` | | Can't be created by a client |

Asura normalization exists twice: `src/common/utils.js` and `server/src/utils/parse.ts`. Keep them equal.

### Banner on manga pages

`bookmark-banner.js` adds a tab at the right edge, which opens on hover. "Track Updates" sends `SAVE_BOOKMARK` and shows an animation. After success the banner disappears. It can't be dismissed. The logo is loaded from the live server.

### Reading progress

`track-reading-progress.js` marks the chapter as read once, when one of these happens:

- A scroll event arrives while more than half of a page longer than 4 screens is scrolled. After each handled event all scroll events are ignored for 2 s.
- The 12th handled scroll event, so after at least 22 s.
- The 12th click.
- The chapter is opened for the 11th time in the same tab.

Then it shows "Marked … as read", which disappears 2.5 s after the next scroll event (or click, once there were more than 10).

### Kenmei migration

`migrate-kenmei.js` lists series and adds them to Kenmei by title. No file imports it, so it is in no bundle. It is the only user of `axios`, `axios-auth-refresh` and `qs`.

## User interface

Both clients render `Theme` and, inside `Cover`: `Header`, `LinkDetector`, `TabBar`, (popup: `BookmarkBanner`), `Router`, `Footer`.

### Routes

| Path | Key | View |
| --- | --- | --- |
| `/feed` and unknown paths | `URLS` | `MangaFeed` |
| `/stories` | `BOOKMARKS` | `MangaList` |
| `/settings` | `SETTINGS` | `MangaFeed`, no active tab. The settings don't open |
| `/impressum` | `IMPRESSUM` | `MangaFeed`, no active tab |

Settings and legal disclosure are overlays in `route.overlay` without a path. `?impressum` opens the legal disclosure. Browser back closes an overlay, because the event replaces `route`. The popup also changes its path: after a reload of `popup.html` in a tab the address `/feed` doesn't exist.

`Router` splits `RouteView` (subscribes only to `route.key`) and `OverlayView` (subscribes only to `route.overlay || null`), so opening/closing overlays does not re-render the active view and tab navigation does not double-render.

### What the user can do

| Place | Actions |
| --- | --- |
| Header | Logo: feed. Gear: open or close the settings |
| `LinkDetector` bar | Connect to the key from `?link=` or from the extension (polls `sessionStorage` briefly for late writes); close the bar. Only without a linked account |
| `BookmarkBanner` (popup) | Follow the series of the active tab, retry after an error |
| Tab bar | Feed, with the number of unlocked new chapters; Stories |
| Feed, "New Chapters" | One row per series with its oldest new chapter. `+N` (the number of all its new chapters) opens the others. Link: open and mark as read. Eye: mark as read. "Hide all". Countdown (1 s timer): refresh now |
| Feed, "Old Chapters" | Windowed list (`hooks/use-virtual-list.js`). Open a chapter. "Top ↑" after scrolling. Loads 100 more at the end |
| Stories | Filter by title (in `MangaList`), sort by title or last update, windowed cards or rows. Cards: open the details, the series, the oldest new chapter or the latest two; mark as read. Rows: open details or series, **unfollow without a question** |
| Details (`DetailView` in a `Dialog`) | Cover (resolved against `API_ADDRESS` in the extension), description, all chapters (windowed above 60 rows), open and mark as read (row stays visible), unfollow |
| Settings | Dark mode (controlled switch), link number with lazy-loaded QR code, connect, generate (shows error on failure), remove linking, reset, delete, supported pages (retries if previously failed). Warns if `?link=` has another key than the linked account |
| Footer | Legal disclosure |

- Chapter links in cards don't mark a chapter as read; links on new chapters in feed/detail rows do. Clicking already-read chapters does not re-mark or animate them.
- `ChapterRow`, `ChapterRowSimple`, `MangaCard` and `MangaRow` are memoized with stable callbacks; `MangaList` preserves per-source chapter array identities and keeps its scroll position when `DetailView` closes.
- Windowed containers use measured row heights, rAF-throttled scroll handling and `overflow-anchor: none` to avoid scroll jumping.
- The feed has no text for "nothing here". The refresh countdown is only shown if there are new chapters.
- Gear, close buttons of overlays and the `LinkDetector` react to `mousedown`, not `click`.
- Overlays slide out for 0.2 s (`OVERLAY_HIDE_TIMEOUT`) before they are removed.

### Locked chapters

`isLocked` compares `lockedUntil` with the clock. `useLock` shares a single 30 s timer across all mounted locked rows until no locks remain. `LockInfo` shows the lock and the remaining time and is only mounted when `lockedUntil > 0`. Opening a locked chapter doesn't mark it as read; the eye does.

### Themes

`constants/themes.js` has six base colors per theme. `utils/theme.js` returns precomputed CSS variables for light and dark themes. `Theme` writes them to `:root`. `settings.dark` chooses the theme; the setting of the operating system is ignored. Until the store is loaded, the light theme is used.

## Service worker of the web app

- Every page load registers `/sw.js` with `{ updateViaCache: 'none' }`.
- **Install precaching**: on `install`, the worker fetches and caches the app shell (`/`, `/index.css`, hashed `index.<hash>.js` and `qrcode.<hash>.js`, header icon, Montserrat fonts) using `cache: 'reload'` and checks `res.ok`, then calls `skipWaiting()`.
- **Activate cleanup**: on `activate`, all caches other than the current `version_<build time>` are deleted (B19), and `clients.claim()` takes control.
- **Fetch strategy (cache first)**:
  - Ignored: `localhost`, `/api/*`, `/sw.js`, `/stats` and `/stats.*`, non-GET methods, non-http(s) protocols.
  - Same-origin navigation requests (`mode === 'navigate'`) are served from cached `'/'` (falling back to network and storing `'/'` when `res.ok`), so offline start works even at addresses never loaded before (e.g. `/stories`).
  - Other GET requests are answered from cache or fetched from network and cached only when `res.ok` (B6).
- `static/web/index.css` declares `font-display: swap` on all Montserrat `@font-face` rules to eliminate FOIT.
- After a deployment, the browser checks `/sw.js`, installs and precaches the new version in the background, deletes the old cache, and serves the new release on the next load at the latest.

`static/web/site.webmanifest` makes the app installable.

## Invariants

A refactoring must keep these. See also [Accounts and sync](requirements.md#accounts-and-sync).

1. Every read-modify-write of sources, chapters, read marks, link or sync state runs inside `change()`. Lock order: `sync`, then `db`. Never nest the same lock.
2. A change and its operation are written in **one** `write`.
3. `confirmSync` removes exactly the operations that were sent and applies the remaining ones on top of the server state. It ignores answers for another key.
4. Operations can be repeated. Failed ones stay queued.
5. A sync never writes the series or `syncState` to the synced storage.
6. An empty account on first contact doesn't delete local series.
7. The server may answer with the id of another source (merged duplicates). `importUrls` must accept chapters whose source id wasn't requested.
8. A chapter is new if `created >= hide` and it isn't in `hidden`. `hide` becomes the highest `created` + 1, not the current time, and local actions never lower it. Connecting to an account replaces it.
9. Chapter ids are built the same way on server and clients. If the rule changes, migrate `urls` and `hidden`.
10. Locked chapters aren't counted, aren't tracked and aren't marked as read by opening them. They unlock without a request.
11. Following only adds a series after the server confirmed it. A failed refresh afterwards doesn't undo it.
12. Nobody but `createDB` writes the keys of the storage table. Other contexts learn about changes from `db.onChange`.
13. The listener in the popup must not return a promise or `true`, otherwise it answers messages for the service worker.
14. The message handler returns `true` to keep the channel open.
15. The service worker of the extension can stop at any time: listeners are registered synchronously at the start, the alarm is only created if it is missing.
16. Selectors don't depend on changing props, and list items are keyed by source id.
17. The stored formats (`urls` and `localSettings` as JSON strings) are read by released versions of the same profile.

## Notes for tests

Hints from reading the code, not tried with a real browser.

- The address of the live server is compiled into `popup.js` and `sw.js`. Replace it in a test build or redirect it. The banner loads its logo from there too.
- The service worker of the web app ignores `localhost`. Use `http://127.0.0.1:<port>` to test the cache.
- If `popup.html` is opened as a tab, it is the active tab itself, so the `BookmarkBanner` never appears. Send it a message like `test-bookmark.js` does.
- Don't reload that tab: its path is `/feed` after loading, which isn't a file of the extension. Open `popup.html` again instead.
- Wait at least 1.5 s for the content script.
- Detectors use the host of the page. Serve fixtures for the real host names through request interception.

## Bugs and oddities found

**Verified** means checked in the code; **run** means the code was also executed (jsdom, in-memory storage, webpack), not in a real browser. **Suspected** depends on something not checked.

### Bugs

| # | Where | Problem | State |
| --- | --- | --- | --- |
| B1 | `src/extension/content-script.js:43` | **Account key leak.** The check is `location.href.includes('manga.fochlac.com')`, not the host. Any page whose URL contains that text, for example `https://example.com/?manga.fochlac.com`, gets the account key in its `sessionStorage`. The key allows reading, changing and deleting the account | Verified |
| B2 | `src/web/components/molecules/NotificationsToggle.jsx:39` | The toggle calls `setNotifications()` without a value, so it always unsubscribes. Notifications can't be enabled | Verified |
| B3 | `src/web/components/molecules/ChapterRow.jsx` | Clicking an old chapter, or a chapter in the details, started the "remove" animation and left the row invisible | Fixed |
| B4 | `src/extension/service-worker/sw.js:25` | The alarm refreshes with `prune`, also while the popup is open. The chapters loaded for the open details disappear (44 → 4 rows in the test) and aren't loaded again | Run |
| B5 | `src/web/components/molecules/DetailView.jsx` | Relative `/images/…` covers now resolve against `API_ADDRESS` in the extension popup | Fixed |
| B6 | `src/web/sw/sw.js` | Responses are only cached when `res.ok` (both during precaching and fetch) | Fixed |
| B7 | `webpack.config.ff.js`, `zip-files.js`, `compare-source.js` | Firefox source package now includes `src/web`, fixes the popup entry, removes `Date.now()` from extension builds, and rebuilds identically | Fixed |
| B8 | `src/extension/page-scripts/test-fanfox.js:6` | The expression accepts one digit after the zeros: chapters from 10 on are never tracked. For 1–9 the server must have stored the number without zeros and volume | Run |
| B9 | `src/extension/page-scripts/extract-source.js:29-34` | Type `leviathan` has no parser on the server. Following on leviatanscans.com and immortalupdates.com always fails | Verified |
| B10 | `test-mangastream.js:22`, `test-reaper.js:4`, `test-mangadex.js:17`, `test-madara.js:35` in `src/extension/page-scripts` | Only the whole number is read. Reading 10.5 marks chapter 10 as read, if that is new | Run (all but mangadex) |
| B11 | `src/extension/page-scripts/test-mangastream.js:19-25` | Takes the first number of the heading, so "Solo 99 Chapter 4" is chapter 99. Series pages with a number in the title are detected as chapter pages | Run |
| B12 | `src/common/db.js:55-63` | When old Asura chapters get new ids, `hidden` keeps the old ones. Chapters newer than `hide` that were read become new again | Run |
| B13 | `src/extension/page-scripts/bookmark-banner.js:228` | `div.getElementById` doesn't exist. After an error only "Retry" appears, the explanation never does | Run |
| B14 | `bookmark-banner.js:204`, `track-reading-progress.js:80-102` in `src/extension/page-scripts` | Titles are inserted as HTML. The title in the second file comes from the server, where anyone can create sources. Whether a script would run depends on the page | Insertion run, attack suspected |
| B15 | `src/extension/page-scripts/track-reading-progress.js:79` | The class name is a random id. In 16 % of the cases it starts with a digit, the CSS is invalid and the "Marked as read" message is unstyled | Run |
| B16 | `src/web/components/molecules/LinkingSection.jsx` | Generating a link number now catches errors and shows an alert | Fixed |
| B17 | `src/web/components/molecules/SupportedHosts.jsx` | Supported hosts retry loading when `Settings` is reopened after an error | Fixed |
| B18 | `src/web/sw/sw.js:70-78` | Clicking a notification focuses the open window and also opens a new one | Verified |
| B19 | `src/web/sw/sw.js` | Old caches are deleted on service worker `activate` | Fixed |
| B20 | `src/common/db.js:131` | Chapters with the same date are sorted as text: 9, 8, 11, 10. This also affects which chapter counts as the oldest new one | Run |
| B21 | `src/web/components/views/MangaFeed.jsx:63-66`, `src/web/store/atom.js:145` | If there are no older chapters, scrolling at the end still raises `maxOld` by 100 per request, without a limit (150 → 650 after 5 calls) | Run |
| B22 | `src/web/store/atom.js:37` | Opening a second web tab resets the shared `maxOld` to 150 and prunes the chapters of the first tab | Verified |
| B23 | `src/web/components/molecules/LinkDetector.jsx` | Polls `sessionStorage` briefly for the extension key if written after initial render | Fixed |
| B24 | `src/web/components/views/MangaList.jsx` | "Last Update" defaults missing chapter timestamps to `0` instead of comparing with `NaN` | Fixed |

### Oddities

| # | Where | What | State |
| --- | --- | --- | --- |
| O1 | `src/common/db.js:139` | "Hide all" also marks locked chapters as read, so they don't show up when they unlock | Run |
| O2 | `src/extension/content-script.js:61-62` | The manifest has no `run_at`, so `DOMContentLoaded` is usually over when the script starts. Detection then always waits 1.5 s | Suspected |
| O3 | `src/extension/content-script.js` | Pages that navigate without a reload are detected only once | Verified |
| O4 | `src/common/sync.js:54` | An operation the server rejects as `invalid` stays queued and blocks all later ones | Run; no way to create one is known |
| O5 | `src/extension/page-scripts/track-reading-progress.js:13,24-31` | If marking as read fails, it isn't tried again on this page. Without an answer the callback throws | Verified |
| O6 | `src/extension/page-scripts/track-reading-progress.js:45-56` | Jumping to the end within 2 s after the first scroll event isn't noticed | Verified |
| O7 | `src/extension/page-scripts/extract-source.js:42-43` | The older Asura hosts of `ASURA_HOSTS` aren't detected | Run |
| O8 | `src/common/utils.js:58` | An Asura slug without a suffix loses a last word of 8 letters: `solo-leveling` becomes `solo-` | Run |
| O9 | `src/extension/page-scripts/test-leviathan.js:19` | Chooses the **least** frequent title. `server/src/parser/parse-madara.ts:171,190` does the same with id and title | Run (client) |
| O10 | `src/extension/page-scripts/test-madara.js:5,29-32` | `window.manga` isn't visible to content scripts, and the branch for reaperscans.com can't be reached | Verified |
| O11 | `src/extension/page-scripts/extract-source.js:56,59` | Logs a message on every website the user visits | Verified |
| O12 | `src/web/components/molecules/RefreshTimer.jsx:37` | Says "Refreshed" when a refresh starts, also if it fails | Verified |
| O13 | `src/web/components/molecules/DetailView.jsx:106` | Errors while loading all chapters are ignored | Run |
| O14 | `src/web/components/molecules/LinkDetector.jsx:35` | If connecting fails, the bar disappears without a message | Verified |
| O15 | `src/web/components/molecules/LinkingSection.jsx:39-57` | Typing into the second field fills the first one if it is empty. Incomplete numbers are padded with spaces and can pass the length check | Verified |
| O16 | `src/web/components/atoms/ToggleSwitch.jsx:34` | "Dark Mode" keeps its own state and is wrong after a reset or a change in another tab | Verified |
| O17 | `src/web/components/molecules/Router.jsx:14` | `useOverlayDelay` waits 0.2 ms, `Router` uses the same constant as seconds | Verified |
| O18 | `src/web/store/atom.js:160-178` | Listens to `pushState` and `replaceState`, which aren't browser events | Verified |
| O19 | `src/web/components/views/Impressum.jsx:10` | `instantVisible` is never true, the query is already removed from the address | Verified |
| O20 | `src/web/components/views/MangaList.jsx:104`, `MangaCard.jsx:107` | New chapters are listed before old ones, so "Latest Updates" and "Last Update" ignore newer chapters that were already read | Verified |
| O21 | `src/web/components/molecules/ChapterRow.jsx:78` | Opening a chapter with the middle mouse button doesn't mark it as read | Verified |
| O22 | `src/web/components/molecules/ChapterRow.jsx:67` | In the popup the new tab can close the popup before the read mark is stored | Suspected |
| O23 | `src/web/store/atom.js:99,145` | `setTheme` and `incrementMaxOld` read, change and write without a lock | Verified |
| O24 | `.circleci/config.yml` | Releases are published without running the tests | Verified |

Unused code: `Intro` in `src/extension/popup.js`, `views/Intro.jsx` (empty), `CardImage.jsx`, `CardList.jsx`, `CardTextShort`, `fadeAnimation`, `useActions`, the message `REQUEST_LINK`, `setInterval`/`setCallback`/`start`/`stop` of the schedule, `migrate-kenmei.js`. No client file or webpack config uses the packages `assert`, `core-js`, `html-webpack-plugin`, `mini-css-extract-plugin`, `nanoid`, `platform`, `save-as`, `space-router` and `url`.

## File map

| Files | Purpose |
| --- | --- |
| `src/common/api.js` | HTTP requests with timeout. `Urls` and `Source` throw on errors, the others return `{ valid, reason }` |
| `src/common/db.js`, `lock.js`, `operations.js`, `sync.js` | Storage, locks, operations, sync |
| `src/common/schedule.js` | Repeated refresh with the times for the countdown |
| `src/common/settings.js` | Reads the key from `?link=` |
| `src/common/utils.js`, `__tests__/utils.test.js` | Parsing, Asura normalization, ids, `isLocked`, helpers for the detectors |
| `src/extension/popup.js`, `popup/bookmark-banner.jsx`, `storage.js`, `constants.js` | Popup, its banner, storage adapter, server address |
| `src/extension/content-script.js`, `test-bookmark.js`, `page-scripts/*` | [Content scripts](#content-scripts) |
| `src/extension/service-worker/*` | Alarm, badge and messages |
| `src/web/index.js`, `storage.js`, `sw/sw.js` | Web app, storage adapter, service worker |
| `src/web/store/atom.js`, `utils/atom.js` | [Store](#store) |
| `src/web/utils/api-helper.js` | `fetchOnce`: keeps the first result of a function |
| `src/web/utils/events.js`, `query-params.js`, `time.js`, `theme.js` | Event wrappers, query, date formats, CSS variables |
| `src/web/utils/sw.js` | Firebase token and permission for notifications |
| `src/web/hooks/use-lock.js` | Renders again until a lock ends |
| `src/web/hooks/use-persisted-state.js`, `use-safe-state.js` | State in `localStorage`; state that ignores updates after unmounting |
| `src/web/constants/*` | Routes, themes |
| `src/web/components/atoms/*` | Styled elements. With logic: `ActionLink` (stops the event, `disabled`), `Link` (stops the event from bubbling, `newTab`), `ToggleSwitch`, `Cover`, `CssVariables` |
| `src/web/components/molecules/Router.jsx`, `Overlay.jsx`, `Dialog.jsx` | View and overlay, sliding panel, modal window |
| `src/web/components/molecules/Header.jsx`, `TabBar.jsx`, `Footer.jsx`, `LinkDetector.jsx`, `RefreshTimer.jsx` | Frame of the app |
| `src/web/components/molecules/ChapterRow.jsx`, `ChapterRowSimple.jsx`, `LockInfo.jsx` | Chapters |
| `src/web/components/molecules/MangaCard.jsx`, `MangaRow.jsx`, `DetailView.jsx` | Series |
| `src/web/components/molecules/LinkingSection.jsx`, `NotificationsToggle.jsx`, `SupportedHosts.jsx`, `InputField.jsx` | Parts of the settings, form fields |
| `src/web/components/views/*` | `MangaFeed`, `MangaList`, `Settings`, `Impressum`, `Intro` (empty) |
| `static/extension`, `static/extension_chrome`, `static/extension_firefox` | HTML, CSS, fonts, icons, privacy text, manifests |
| `static/web` | HTML, CSS, fonts, icons, web manifest |
