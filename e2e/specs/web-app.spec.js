// Web app: navigation, start with its service worker, new releases, offline, several tabs
const { test, expect, ACCOUNT, DAY, HOUR, createAccount, createChapter, createSource } = require('../support')

const sources = ['aaa', 'bbb'].map((id) => createSource(id))
const chapters = sources.flatMap((source, index) => [1, 2].map((number) => createChapter(source, number, { age: (3 - number) * HOUR - index * 1000 })))
const UNREAD = ['Story BBB - Ch. 1', 'Story AAA - Ch. 1']
const startServer = (server) => server.start({ sources, chapters, accounts: [createAccount({ sources, lastSeen: 0 })] })

async function openConnected (browser, unread = '4') {
    const web = await browser.openWeb(`/?link=${ACCOUNT.key}`)
    await web.page.getByText('Click to connect').click()
    await expect.poll(web.tabBadge).toBe(unread)
    return web
}

// Wait until the service worker is installed and controlling the page
async function installWorker ({ page }) {
    await page.evaluate(async () => {
        await navigator.serviceWorker.ready
        if (!navigator.serviceWorker.controller) {
            await new Promise((resolve) => navigator.serviceWorker.addEventListener('controllerchange', resolve, { once: true }))
        }
    })
}

test('pages have their own address', async ({ server, browser1 }) => {
    await startServer(server)
    const web = await openConnected(browser1)
    const { page } = web
    await web.showStories()
    await expect.poll(web.stories).toHaveLength(2)
    expect(new URL(page.url()).pathname).toBe('/stories')
    await page.reload()
    await expect.poll(web.stories).toHaveLength(2)
    await web.showFeed()
    await expect.poll(async () => (await web.unreadChapters()).sort()).toEqual([...UNREAD].sort())
    await page.goBack()
    await expect.poll(web.stories).toHaveLength(2)

    await page.goto('https://manga.fochlac.com/?impressum')
    await expect(web.overlay('Legal Disclosure and Privacy Policy')).toBeVisible()
    await web.closeOverlay('Legal Disclosure and Privacy Policy')
    await expect(web.overlay('Legal Disclosure and Privacy Policy')).toBeHidden()
    await page.goto('https://manga.fochlac.com/unknown')
    await expect.poll(web.unreadChapters).toHaveLength(2)
    await web.openSettings()
    await web.toggleDarkMode()
    await expect.poll(async () => (await web.colors()).background).toBeLessThan(60)
})

test('the second and later loads show current data', async ({ server, api, browser1 }) => {
    await startServer(server)
    const web = await openConnected(browser1)
    await installWorker(web)
    await api.sync([{ type: 'read', id: chapters[0].id }])
    await web.reload()
    await expect.poll(web.tabBadge).toBe('3')
    await web.markRead('Story BBB', 1)
    await expect.poll(async () => Object.keys((await api.account()).hiddenChapters)).toHaveLength(2)
    await web.reload()
    await expect.poll(web.tabBadge).toBe('2')
})

test('a new release is used', async ({ server, traffic, browser1 }) => {
    await startServer(server)
    const web = await openConnected(browser1)
    await installWorker(web)
    await expect(web.page.getByText('Designed and developed by Florian Riedel.')).toBeVisible()

    const getVersions = () => web.page.evaluate(() => caches.keys())
    const oldVersions = await getVersions()
    traffic.releaseWeb('Release 2')
    // the first load still shows the old release and fetches the new one. Loading a page in the moment in which the
    // worker is replaced can hang in Chromium (O25), so this waits for the end.
    await web.page.reload()
    await expect.poll(async () => {
        const versions = await getVersions()
        const state = await web.page.evaluate(async () => (await navigator.serviceWorker.getRegistration()).active.state)
        return versions.length === 1 && !oldVersions.includes(versions[0]) && state
    }, { timeout: 20000 }).toBe('activated')
    await web.page.reload()
    await expect(web.page.getByText('Release 2 by Florian Riedel.')).toBeVisible()
    await expect.poll(web.tabBadge).toBe('4')

    // and it stays, and old caches are removed (B19)
    await web.page.reload()
    await expect(web.page.getByText('Release 2 by Florian Riedel.')).toBeVisible()
    expect(await web.page.evaluate(() => caches.keys())).toHaveLength(1)
})

test('the app starts without connection and sends the changes later', async ({ server, api, browser1 }) => {
    await startServer(server)
    const web = await openConnected(browser1)
    await installWorker(web)
    await web.close()
    await server.stop()
    await browser1.setOffline(true)

    const offline = await browser1.openWeb('/stories')
    await expect.poll(offline.tabBadge).toBe('4')
    await offline.showFeed()
    await offline.markRead('Story AAA', 1)
    await expect.poll(offline.tabBadge).toBe('3')
    await offline.showStories()
    await expect.poll(offline.stories).toEqual(['Story AAA', 'Story BBB'])
    await offline.unfollow('Story BBB')
    await expect.poll(offline.stories).toEqual(['Story AAA'])
    await offline.page.reload()
    await expect.poll(offline.tabBadge).toBe('1')
    await expect(offline.page.locator('h1')).toHaveText('Manga-Scout')

    await server.start()
    await browser1.setOffline(false)
    expect(await api.followed()).toEqual(['aaa', 'bbb'])
    await offline.showFeed()
    await offline.refreshTimer.click()
    await expect.poll(api.followed).toEqual(['aaa'])
    expect((await api.account()).hiddenChapters).toEqual({ [chapters[0].id]: true })
})

test('changes are shown in all tabs', async ({ server, api, browser1 }) => {
    await startServer(server)
    const first = await openConnected(browser1)
    const second = await browser1.openWeb()
    await expect.poll(second.tabBadge).toBe('4')

    await second.markRead('Story AAA', 1)
    await expect.poll(first.tabBadge).toBe('3')
    await first.page.bringToFront()
    await first.showStories()
    await first.unfollow('Story BBB')
    await expect.poll(second.unreadChapters).toEqual(['Story AAA - Ch. 2'])
    await second.page.bringToFront()
    await second.openSettings()
    await second.toggleDarkMode()
    await expect.poll(async () => (await first.colors()).background).toBeLessThan(60)
    await second.clickButton('Remove Linking')
    await first.page.bringToFront()
    await first.openSettings()
    await expect.poll(first.linkNumber).toBe('Unlinked')
    expect(await api.followed()).toEqual(['aaa'])
})

test('B22: a second tab does not remove the chapters of the first one', async ({ server, traffic, browser1 }) => {
    const [aaa, bbb] = sources
    const old = Array.from({ length: 300 }, (_, index) => createChapter(aaa, index + 1, { age: 10 * DAY + (300 - index) * HOUR }))
    await server.start({ sources, chapters: [...old, createChapter(bbb, 1, { age: HOUR })], accounts: [createAccount({ sources, lastSeen: 0 })] })
    const first = await openConnected(browser1, '1')
    const seen = new Set()
    await expect.poll(async () => {
        (await first.scrollFeed()).forEach((name) => seen.add(name))
        return seen.size
    }).toBe(301)
    expect(await first.scrollFeed()).toContain('Story AAA - Ch. 1')

    // a new tab doesn't load everything again within a minute
    await first.page.evaluate(() => new Promise((resolve) => {
        indexedDB.open('localforage').onsuccess = ({ target: { result } }) => {
            result.transaction('keyvaluepairs', 'readwrite').objectStore('keyvaluepairs').delete('lastRefresh').onsuccess = () => resolve(result.close())
        }
    }))
    const count = traffic.sent('POST', '/api/urls/fetch').length
    const second = await browser1.openWeb()
    await expect.poll(() => traffic.sent('POST', '/api/urls/fetch').length).toBeGreaterThan(count)
    // the first tab gets this change after those of the refresh
    await second.markRead('Story BBB', 1)
    await expect.poll(first.tabBadge).toBe('')
    await first.page.bringToFront()
    expect(await first.scrollFeed()).toContain('Story AAA - Ch. 1')
})

test('B6: an error page is not kept', async ({ server, traffic, browser1 }) => {
    await startServer(server)
    const web = await openConnected(browser1)
    await installWorker(web)
    traffic.fail('GET', '/site.webmanifest')
    expect(await web.page.evaluate(() => fetch('/site.webmanifest').then((r) => r.status))).toBe(500)
    traffic.restore()
    expect(await web.page.evaluate(() => fetch('/site.webmanifest').then((r) => r.status))).toBe(200)
})
