# E2E tests

They run the production build of the extension, the web app and the server against fixture manga sites. The specs only check what users, API clients and the stored data show, so they should survive a refactoring.

## Run

Needs `npm ci` in `./` and `./server`, and Chromium (`npx playwright install chromium`, or any other revision installed by playwright, or the path in `E2E_CHROMIUM`).

| Command | Effect |
| --- | --- |
| `npm run test:e2e` | Creates the build and runs all specs |
| `npm run test:e2e -- scrape-basic` | Only files with a matching name, `scrape-basic:83` runs the test in this line |
| `npm run test:e2e -- --no-build` | Uses the last build. In PowerShell the `--` gets lost, both options work anyway |
| `E2E_NO_BUILD=1`, `E2E_WORKERS=1` | The same as environment variable, number of parallel workers (default 3) |
| `E2E_TMP=e2e/.tmp/mine` | Other folder for build and results. **Necessary if two runs are active at the same time** in this folder, otherwise they delete each other's files |

All other arguments of `playwright test` work too, e.g. `-- -g "hide all" --repeat-each 5`. Use `--no-build` only if nothing in `src`, `static` or `server/src` was changed.

Everything is written to `e2e/.tmp`: `build` (`dist/` and `server/` of the repository are never changed), `results` (server log and screenshots of failed tests) and `workers` (databases and browser profiles).

## Write a spec

Create `e2e/specs/<name>.spec.js`:

```js
const { test, expect, ACCOUNT, HOUR, createAccount } = require('../support')

test('a new chapter is shown', async ({ server, api, sites, browser1 }) => {
    await server.start({ accounts: [createAccount()] })
    const series = sites.madara.addSeries({ slug: 'my-story', chapters: [{ number: 1, age: HOUR }] })
    await api.follow(series.source)

    await browser1.connect(ACCOUNT.key)
    const popup = await browser1.openPopup()
    await expect.poll(popup.unreadChapters).toEqual(['My Story - Ch. 1'])

    series.addChapter(2)
    await server.scrape()
    await browser1.runAlarms()
    await expect.poll(browser1.badge).toBe('2')
})
```

- Every test gets an empty database, new sites and new browser profiles. The server has to be started by the test.
- Never wait for a fixed time. Use `expect.poll(fn)` or `expect(locator)`. To check that something does *not* happen, wait for something that happens afterwards (e.g. the next request or `server.scrape()`).
- Test the current behaviour. If it looks odd, mark it with a comment.
- For a real bug of [docs/clients.md](../docs/clients.md) test the **correct** behaviour. Put its number into the title and call `test.fail()` right before the assertion that is wrong today, so an error in the preparation still makes the test fail. As soon as the bug is fixed the test reports "Expected to fail, but passed": remove `test.fail()`.
- Never check the number of elements in long lists, they may be virtualized. Use `scrollFeed()`, `scrollCards()`, `scrollStories()` and `scrollDetails()`, which return what was visible while scrolling.
- Pages in the background are slow (one frame per second). Call `page.bringToFront()` if a popup was covered by another tab.
- Only use `ACCOUNT` as account and never put real keys, hosts or data into a spec.

## Helpers

### `server`

| Call | Effect |
| --- | --- |
| `start(data, { env, pauseFactor })` | Writes `{ sources, chapters, accounts, duplicates }` to the database and starts the server. Without `data` the database isn't changed |
| `stop()`, `kill()`, `restart(data)` | Like a deployment, like a crash (loses changes of the last 500ms, for chapters, warnings and statistics 20s). Clients get a 502 until the next start |
| `scrape()` | Skips 10 minutes and waits until all sites were checked |
| `scraped()` | Waits until the scraper is idle. It also runs after each start |
| `advance(ms)` | Skips time on the server, each timer that is due runs once |
| `readDb('links')` | Content of a database file. Changes of accounts are written after at most 500ms, so use `expect.poll`. Chapters, warnings and statistics are written after 20s, use `readDbFlushed` for them |
| `log`, `url` | Output and local address |

Create data with `createAccount({ sources, hiddenChapters, hide, lastSeen })`, `createSource(id, values)` and `createChapter(source, number, { age, lockedUntil })`. Sources of `createSource` don't exist on the fixture site, so scraping doesn't change them. To seed a series that can be scraped use `{ id, created: 1, ...series.source }`.

### `api`

`get`, `post`, `put`, `delete` return `{ status, body, payload }`, the path starts after `/api`. Shortcuts: `account(key)`, `followed(key)`, `sync(operations, { key, lastModified })`, `follow(source, key)` and `chapters(sourceId)`.

### `sites`

`sites.madara` (`https://madara.example`) and `sites.asura` (`https://asurascans.com`).

| Call | Effect |
| --- | --- |
| `addSeries({ slug, title, mangaId, chapters, description, image })` | Returns the series. Chapters are `{ number, age, lockedFor }` or only numbers, which are released one hour after each other |
| `series.addChapter(3)`, `series.removeChapter(3)` | Changes the site, the server notices it with the next `scrape()`. Chapters found in the same run have almost the same time, so their order isn't defined |
| `series.source`, `series.url`, `series.chapterUrl(3)` | What clients send to follow it, addresses of its pages |
| `mode` | `ok`, `down`, `forbidden` (403), `cloudflare` or `empty` |
| `requests` | Requested paths |

To add a site type create `support/sites/<type>.js` with the same exports as `madara.js` and add it to the list in `support/sites/index.js`.

### `browser1`, `openBrowser()`

`browser1` is one browser with the extension, `await openBrowser()` opens more of them. `openBrowser({ profile: browser1.profile })` starts a closed browser again, `sync` and `local` fill its storage.

| Call | Effect |
| --- | --- |
| `openPopupOver(page)` | Popup like it's opened while `page` is active, the only way to get its "Do you want to start tracking" banner |
| `connect(key)` | The key arrives through the browser sync, like in a new browser |
| `openPopup()`, `openWeb('/?link=...')` | Popup (in a tab) and web app, return the helper below |
| `openPage(url)` | Any other page, e.g. `series.url`, returns the page of playwright |
| `badge()`, `tooltip()` | Number on the icon as text, text while the mouse is over it |
| `runAlarms()` | Runs the 5 minute alarm now, doesn't wait for the result |
| `advance(ms)` | Skips time in the service worker, call `runAlarms()` afterwards |
| `setOffline(true)` | Pages lose their connection, service workers don't. Stop the server as well |
| `closeWithStorage({ sync, local })` | Replaces the complete storage and closes the browser. Start it again with its `profile` to test an update from an older version |
| `readStorage('local')`, `writeStorage('sync', values)`, `worker`, `context` | Direct access |

The UI of popup and web app is the same, see `support/app-page.js` for all helpers:

| Part | Helpers |
| --- | --- |
| Feed | `showFeed`, `unreadChapters`, `chapters`, `chapter`, `chapterLink`, `openChapter`, `lock`, `expand`, `markRead`, `hideAll`, `tabBadge`, `scrollFeed`, `refreshTimer`, `isReadable` |
| Stories as list | `showStories`, `stories`, `scrollStories`, `unfollow`, `openDetails` |
| Stories as cards (default) | `showCards`, `cards`, `card`, `scrollCards`, `markReadInCard` |
| Both | `search`, `sortBy` |
| Details | `details`, `detailChapters`, `detailRow`, `scrollDetails`, `unfollowInDetails`, `closeDetails` |
| Settings | `openSettings`, `connect`, `submitKey`, `linkNumber`, `clickButton`, `toggleDarkMode`, `colors`, `overlay`, `closeOverlay` |
| Page | `reload`, `close`, `page`. With `openPopup({ fakeClock: true })` `popup.advance(ms)` skips time in the page |

The buttons of the content script are outside of the visible area until the mouse is over them, use `page.getByText('Track Updates').dispatchEvent('click')`.

### `traffic`

Requests from browsers to `manga.fochlac.com`. Only active if a test uses this fixture.

| Call | Effect |
| --- | --- |
| `sent('POST', '/api/sources')` | Bodies of the answered requests, the path may be a RegExp |
| `operations()` | All operations that were sent to accounts |
| `fail(method, path, status)` | The server isn't asked and the request fails. Chrome blocks requests of the extension after three answers with 5xx, use 400 if there are more |
| `answer(method, path, fn)` | `fn(body)` returns `{ status, json }`, or nothing to ask the server |
| `restore()` | Ends `fail` and `answer` |
| `releaseWeb('Release 2')` | Publishes a new release of the web app which shows this name in the footer. It replaces the build time in the service worker, so adapt it if this changes |

### Pages of other websites

`support/pages` has small pages which are only served to the browser (`page.route`), for tests of the content script: `mangaSites` (series and chapter page for each detector), `variants` and `ordinaryPages`. Use `support/sites` if the server has to read them too.

```js
const { mangaSites, openReaderPage, waitForDetection } = require('../support/pages')

const reader = await openReaderPage(browser1, mangaSites.madara.chapter(4))
await expect.poll(() => reader.read().then(reader.marked)).toBe('Solo Hero - Ch. 4')
```

| Call | Effect |
| --- | --- |
| `banner`, `follow()`, `retry` | "Track Updates" and what it shows after an error |
| `read()` | Scrolls in the second half of the page. Has to be repeated until the extension notices it |
| `marked()` | Chapter in the message "Marked ... as read" |
| `waitForDetection(browser)` | Until all pages which were opened before have been checked. Use it before checking that nothing happened |

## How it works

- **Network:** browsers (`--host-resolver-rules`) and server (`support/server-hook.js`, loaded with `NODE_OPTIONS=--require`) send every request to the gateway of the worker (`support/gateway.js`). It answers as `https://manga.fochlac.com`, which is a proxy to the tested server like nginx, or as a fixture site. Its certificates are created at runtime. All other requests are rejected and **make the test fail**, except for requests of Chromium itself, which are only rejected. Uncaught errors in the browser make the test fail too, except for failed requests while the server is stopped.
- **Time:** see `support/clock.js`. Pauses between 1 and 10 seconds are shortened to 1% on the server (`pauseFactor`), e.g. the 5 seconds before a new chapter is checked. Everything from 20 seconds on waits for the real time or `advance()`.
- **Rate limit:** every test has its own IP.
- **Scraper:** `scrape()` recognizes the start and the end of the scraper by the log messages in `support/server.js`. If they change, adapt the two expressions there.
- **Node 24:** the package `esm` which loads the scraper crashes with it. The hook replaces it with the normal `require`, so the tests don't notice if the real server isn't able to scrape because of its Node version.
- **Server browser:** the server starts its own Chromium for Cloudflare pages. This always fails here, as it would ignore the gateway.
