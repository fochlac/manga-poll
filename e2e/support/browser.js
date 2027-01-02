// A browser profile with the production build of the extension.
const fs = require('fs')
const path = require('path')
const { chromium } = require('@playwright/test')
const { APP_HOST } = require('./gateway')
const { createAppPage } = require('./app-page')
const paths = require('./paths')
const { waitFor } = require('./wait')

const DAY = 24 * 60 * 60 * 1000

// The newest Chromium that was installed by any version of playwright
function findChromium () {
    const [, folder, file] = /^(.*)[\\/]chromium-\d+(.*)$/.exec(chromium.executablePath())
    const [newest] = fs.readdirSync(folder).filter((name) => name.startsWith('chromium-'))
        .sort((a, b) => b.localeCompare(a, 'en', { numeric: true }))
    const executable = path.join(folder, newest, file)
    return fs.existsSync(executable) ? executable : executable.replace(/chrome-(win|linux)/, '$&64')
}

// profile: folder of a closed browser to start it again
async function openBrowser ({ gateway, profile = fs.mkdtempSync(path.join(paths.workers, 'profile-')) }) {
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
    context.setDefaultTimeout(8000)
    const errors = []
    context.on('page', (page) => page.on('pageerror', (error) => errors.push(`${page.url()}: ${error.stack || error}`)))

    const worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker', { timeout: 15000 })
    // The extension creates its default values when it starts, they would overwrite values which are written by a test before this is done.
    await waitFor(() => worker.evaluate(async () =>
        typeof chrome !== 'undefined' && chrome.storage && (await chrome.storage.sync.get('uid')).uid && (await chrome.alarms.getAll()).length > 0
    ), 'The extension didn\'t start.')
    const popupUrl = `chrome-extension://${new URL(worker.url()).host}/popup.html`

    async function open (url, size, { fakeClock } = {}) {
        const page = await context.newPage()
        if (fakeClock) {
            await page.clock.install()
        }
        await page.setViewportSize(size)
        await page.goto(url)
        return createAppPage(page, url)
    }

    return {
        context,
        profile,
        errors,
        worker,

        // The popup in its own tab. fakeClock: see app.advance()
        openPopup: (options) => open(popupUrl, { width: 600, height: 560 }, options),

        // The popup like it's opened by the user while the given page is active
        async openPopupOver (page) {
            await page.bringToFront()
            const [popup] = await Promise.all([
                context.waitForEvent('page'),
                worker.evaluate((url) => chrome.tabs.create({ url, active: false }).then(() => null), popupUrl)
            ])
            return createAppPage(popup, popupUrl)
        },

        // The web app, e.g. openWeb('/?link=541234536789021')
        openWeb: (url = '/') => open(`https://${APP_HOST}${url}`, { width: 1000, height: 800 }),

        // Any other page, e.g. of a fixture site. Returns the page of playwright.
        async openPage (url) {
            const page = await context.newPage()
            await page.goto(url)
            return page
        },

        // Like a new browser with browser sync: the key of the account arrives in the synced storage, everything else is missing.
        connect: (key) => worker.evaluate((values) => chrome.storage.sync.set(values), { link: { key }, uid: key, hide: Date.now() - 3 * DAY }),

        // Number on the icon of the extension as text, empty without unread chapters
        badge: () => worker.evaluate(() => chrome.action.getBadgeText({})),

        // Replaces the complete storage and closes the browser. Open it again with the same profile, then the extension
        // starts with this data like after an update.
        async closeWithStorage ({ sync, local }) {
            await worker.evaluate(async ([sync, local]) => {
                await Promise.all([chrome.storage.sync.clear(), chrome.storage.local.clear()])
                await Promise.all([chrome.storage.sync.set(sync), chrome.storage.local.set(local)])
            }, [sync, local])
            await context.close()
        },

        // Runs all alarms of the extension now instead of waiting up to 5 minutes. Doesn't wait for the result.
        runAlarms: () => worker.evaluate(async () => {
            const alarms = await chrome.alarms.getAll()
            // not Date.now(), it might have been changed by advance()
            const when = performance.timeOrigin + performance.now()
            await Promise.all(alarms.map(({ name, periodInMinutes }) => chrome.alarms.create(name, { when, periodInMinutes })))
        }),

        // Skips time in the service worker, open pages aren't changed (see app.advance()).
        advance: (ms) => worker.evaluate((ms) => {
            const now = Date.now
            Date.now = () => now.call(Date) + ms
        }, ms)
    }
}

module.exports = { openBrowser }
