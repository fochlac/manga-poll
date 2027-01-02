# E2E tests

They run the production build of the extension, the web app and the server against fixture manga sites. Nothing leaves the computer. The specs only check what users, API clients and the stored data show, so they should survive a refactoring.

A test earns its place if it fails for a fault that a user would notice, and if no other test already does. Extend an existing test instead of adding one with the same setup.

## Run

Needs `npm ci` in `./` and `./server`, and Chromium (`npx playwright install chromium`, other revisions work too).

| Command | Effect |
| --- | --- |
| `npm run test:e2e` | Creates the build and runs all specs |
| `npm run test:e2e -- popup-feed` | Only files with a matching name. All arguments of `playwright test` work, e.g. `-g "hide all"` |
| `npm run test:e2e -- --no-build` | Uses the last build, if nothing in `src`, `static` and `server/src` was changed |
| `E2E_WORKERS=1` | Number of parallel workers (default 3), each needs about 1 GB |

Everything is written to `e2e/.tmp`. After a failure `results` has the log of the server and screenshots. Don't run it twice at the same time in one folder.

## Write a spec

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

| Fixture | Use | Details in `support/` |
| --- | --- | --- |
| `server` | Start with data, stop, scrape, skip time, read the database. It has to be started by the test | `server.js`, `data.js` |
| `api` | Requests like those of the clients | `api.js` |
| `sites` | Manga sites which are read by the server | `sites/index.js` |
| `browser1`, `openBrowser()` | Browser with the extension: popup, web app, badge, alarms | `browser.js`, `app-page.js` (UI) |
| `gateway` | `sent()` returns what browsers have sent to the server, `answer()` replaces its answer | `gateway.js` |

`support/pages` has pages of manga sites only for the content script: `openPages(browser1, [mangaSites.madara.chapter(4)])`.

- Never wait for a fixed time, use `expect.poll(fn)` or `expect(locator)`. To check that something does *not* happen, wait for something that happens afterwards, e.g. `waitForDetection()` or `server.scrape()`.
- Chrome blocks requests of the extension after about three answers with 5xx, use 400 if there are more.
- Pages in the background are slow. Call `page.bringToFront()` if another tab was opened.
- Accounts with `lastSeen: 0` aren't scraped. Sources of `createSource()` don't exist on the fixture sites, so scraping doesn't change them.
- Only use `ACCOUNT`, never real keys or data.

## How it works

- **Network:** browsers and server send every request to `support/gateway.js`, the server because of `support/server-hook.js`. It answers as `https://manga.fochlac.com` or as a fixture site. Requests to other hosts and uncaught errors in the browser **make the test fail**.
- **Time:** the clock of the server can be skipped, and its pauses between 1 and 10 seconds are shortened to 1 %, see `support/clock.js`.
- **Scraper:** `scrape()` recognizes its start and end by the log messages in `support/server.js`.
