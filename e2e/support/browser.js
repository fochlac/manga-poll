// A browser profile with the production build of the extension.
const fs = require('fs')
const path = require('path')
const { chromium } = require('@playwright/test')
const { APP_HOST } = require('./gateway')
const { createAppPage } = require('./app-page')
const paths = require('./paths')
const { waitFor } = require('./wait')

const ACTION_TIMEOUT = 8000

// Newer versions than the one that belongs to this version of playwright work as well.
function findChromium () {
    const expected = chromium.executablePath()
    if (process.env.E2E_CHROMIUM || fs.existsSync(expected)) {
        return process.env.E2E_CHROMIUM || expected
    }
    const match = /^(.*[\\/])chromium-\d+([\\/].*)$/.exec(expected)
    const revisions = match && fs.existsSync(match[1])
        ? fs.readdirSync(match[1]).filter((name) => /^chromium-\d+$/.test(name)).sort((a, b) => b.split('-')[1] - a.split('-')[1])
        : []
    const candidates = revisions.flatMap((name) => [match[2], match[2].replace('chrome-win', 'chrome-win64'), match[2].replace('chrome-linux', 'chrome-linux64')]
        .map((file) => path.join(match[1], name, file)))
    const executable = candidates.find((file) => fs.existsSync(file))
    if (!executable) {
        throw new Error('Chromium is missing, run "npx playwright install chromium" or set E2E_CHROMIUM.')
    }
    return executable
}

/*
 * name: shown in error messages, profile: folder of a closed browser to start it again
 * sync: content of the synced storage before the extension is used, local: same for the local storage
 */
async function openBrowser ({ gateway, folder, name, profile, sync, local }) {
    profile = profile || fs.mkdtempSync(path.join(folder, 'profile-'))
    const context = await chromium.launchPersistentContext(profile, {
        executablePath: findChromium(),
        // the old headless mode doesn't support extensions
        headless: false,
        ignoreDefaultArgs: ['--disable-extensions'],
        args: [
            '--headless=new',
            '--no-proxy-server',
            `--disable-extensions-except=${paths.extension}`,
            `--load-extension=${paths.extension}`,
            `--host-resolver-rules=MAP *:* 127.0.0.1:${gateway.port}, EXCLUDE 127.0.0.1`,
            `--ignore-certificate-errors-spki-list=${gateway.spki}`
        ]
    })
    context.setDefaultTimeout(ACTION_TIMEOUT)
    const errors = []
    let isOpen = true
    let isOffline = false
    context.on('close', () => {
        isOpen = false
    })
    context.on('page', (page) => page.on('pageerror', (error) => {
        // Only happens while the server is stopped or the browser is offline. Current behaviour, probably a bug: scrolling to the end of the feed
        // loads more chapters, and nobody handles the error if this fails (incrementMaxOld in store/atom.js).
        if (!/ failed with status 502/.test(error.message) && !(isOffline && /Failed to fetch/.test(error.message))) {
            errors.push(`${name} ${page.url()}: ${error.stack || error}`)
        }
    }))

    const worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker', { timeout: 15000 })
    const extensionId = new URL(worker.url()).host
    // The worker is available before its script was executed. After that the extension creates its default values, it
    // would overwrite values which are written by a test before this is done.
    await waitFor(() => worker.evaluate(async () =>
        typeof chrome !== 'undefined' && chrome.storage && (await chrome.storage.sync.get('uid')).uid && (await chrome.alarms.getAll()).length > 0
    ), 'The extension didn\'t start.')

    async function open (url, { fakeClock = false, ...options }) {
        const page = await context.newPage()
        if (fakeClock) {
            await page.clock.install()
        }
        await page.setViewportSize(options.size)
        await page.goto(url)
        return createAppPage(page, url)
    }

    const browser = {
        name,
        context,
        profile,
        errors,
        extensionId,
        worker,
        get isOpen () {
            return isOpen
        },

        // The popup in its own tab, close it with popup.close(). fakeClock: see app.advance()
        openPopup: (options = {}) => open(`chrome-extension://${extensionId}/popup.html`, { size: { width: 600, height: 560 }, ...options }),

        // The popup like it's opened by the user while the given page is active
        async openPopupOver (page, { size = { width: 600, height: 560 } } = {}) {
            await page.bringToFront()
            const url = `chrome-extension://${extensionId}/popup.html`
            const [popup] = await Promise.all([
                context.waitForEvent('page'),
                worker.evaluate((url) => chrome.tabs.create({ url, active: false }).then(() => null), url)
            ])
            await popup.setViewportSize(size)
            return createAppPage(popup, url)
        },

        // The web app, e.g. openWeb('/?link=541234536789021')
        openWeb: (url = '/', options = {}) => open(`https://${APP_HOST}${url}`, { size: { width: 1000, height: 800 }, ...options }),

        // Any other page, e.g. of a fixture site. Returns the page of playwright.
        async openPage (url) {
            const page = await context.newPage()
            await page.goto(url)
            return page
        },

        // Like a new browser with browser sync: the key of the account arrives in the synced storage, everything else is missing.
        connect: (key, { hide = Date.now() - 3 * 24 * 60 * 60 * 1000 } = {}) =>
            browser.writeStorage('sync', { link: { key }, uid: key, hide }),

        // Number on the icon of the extension as text, empty without unread chapters
        badge: () => worker.evaluate(() => chrome.action.getBadgeText({})),

        readStorage: (area) => worker.evaluate((area) => chrome.storage[area].get(), area),
        writeStorage: (area, values) => worker.evaluate(([area, values]) => chrome.storage[area].set(values), [area, values]),

        // Text which is shown while the mouse is over the icon
        tooltip: () => worker.evaluate(() => chrome.action.getTitle({})),

        // Replaces the complete storage and closes the browser. Open it again with the same profile, then the extension
        // starts with this data like after an update.
        async closeWithStorage ({ sync = {}, local = {} }) {
            await worker.evaluate(async ([sync, local]) => {
                await Promise.all([chrome.storage.sync.clear(), chrome.storage.local.clear()])
                await Promise.all([chrome.storage.sync.set(sync), chrome.storage.local.set(local)])
            }, [sync, local])
            await browser.close()
        },

        // Runs all alarms of the extension now instead of waiting up to 5 minutes. Doesn't wait for the result.
        runAlarms: () => worker.evaluate(async () => {
            const alarms = await chrome.alarms.getAll()
            // not Date.now(), it might have been changed by advance()
            const when = performance.timeOrigin + performance.now()
            await Promise.all(alarms.map(({ name, periodInMinutes }) => chrome.alarms.create(name, { when, periodInMinutes })))
        }),

        // Pages lose their connection. Service workers don't, so stop the server as well.
        async setOffline (value) {
            isOffline = isOffline || value
            await context.setOffline(value)
        },

        // Skips time in the service worker, open pages aren't changed (see app.advance()).
        advance: (ms) => worker.evaluate((ms) => {
            const now = Date.now
            Date.now = () => now.call(Date) + ms
        }, ms),

        async close () {
            if (isOpen) await context.close()
        }
    }
    if (sync) await browser.writeStorage('sync', sync)
    if (local) await browser.writeStorage('local', local)
    return browser
}

module.exports = { openBrowser }
