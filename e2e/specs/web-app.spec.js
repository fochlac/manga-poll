// Web app: navigation, service worker with new releases, offline, several tabs
const fs = require('fs')
const path = require('path')
const { test, expect, ACCOUNT, HOUR, createAccount, createChapter, createSource } = require('../support')
const paths = require('../support/paths')

const sources = ['aaa', 'bbb'].map((id) => createSource(id))
const chapters = sources.flatMap((source) => [createChapter(source, 1, { age: 2 * HOUR }), createChapter(source, 2, { age: HOUR })])

async function openConnected ({ server, browser1 }) {
    await server.start({ sources, chapters, accounts: [createAccount({ sources, lastSeen: 0 })] })
    const web = await browser1.openWeb(`/?link=${ACCOUNT.key}`)
    await web.page.getByText('Click to connect').click()
    await expect.poll(web.tabBadge).toBe('4')
    // since the first visit the app is answered by its service worker
    await web.page.waitForFunction(() => navigator.serviceWorker.controller)
    return web
}

test('pages have their own address', async ({ server, browser1 }) => {
    const web = await openConnected({ server, browser1 })
    const { page } = web
    await web.showStories()
    await expect.poll(web.stories).toHaveLength(2)
    expect(page.url()).toBe('https://manga.fochlac.com/stories')
    await page.reload()
    await expect.poll(web.stories).toHaveLength(2)
    await web.showFeed()
    await expect.poll(web.unreadChapters).toHaveLength(2)
    await page.goBack()
    await expect.poll(web.stories).toHaveLength(2)

    await page.goto('https://manga.fochlac.com/?impressum')
    await expect(web.overlay('Legal Disclosure and Privacy Policy')).toBeVisible()
})

test('a new release is used, with current data', async ({ server, api, gateway, browser1 }) => {
    const { page, tabBadge } = await openConnected({ server, browser1 })
    const release = (file, text, replacement) => {
        const content = fs.readFileSync(path.join(paths.web, file), 'utf8')
        expect(content).toMatch(text)
        gateway.answer('GET', `/${file}`, { type: 'text/javascript', content: content.replace(text, replacement) })
    }
    release('sw.js', /version_\d+/, 'version_2')
    release('index.js', 'Designed and developed', 'Release 2')
    await api.sync([{ type: 'read', id: chapters[0].id }])

    // This load still shows the old release and fetches the new one. Loading a page in the moment in which the worker is
    // replaced can hang in Chromium, so this waits for the end.
    await page.reload()
    await expect(page.getByText('Designed and developed by Florian Riedel.')).toBeVisible()
    await expect.poll(tabBadge).toBe('3')
    await expect.poll(() => page.evaluate(async () =>
        `${await caches.keys()} ${(await navigator.serviceWorker.getRegistration()).active.state}`
    ), { timeout: 20000 }).toBe('version_2 activated')
    await page.reload()
    await expect(page.getByText('Release 2 by Florian Riedel.')).toBeVisible()
    await expect.poll(tabBadge).toBe('3')
})

test('the app starts without connection and sends the changes later', async ({ server, api, browser1 }) => {
    const web = await openConnected({ server, browser1 })
    await web.page.close()
    await server.stop()
    // only for pages, service workers would still reach the server
    await browser1.context.setOffline(true)

    const offline = await browser1.openWeb('/stories')
    await offline.showStories()
    await expect.poll(offline.stories).toEqual(['Story AAA', 'Story BBB'])
    await offline.unfollow('Story BBB')
    await offline.showFeed()
    await offline.markRead('Story AAA', 1)
    await expect.poll(offline.tabBadge).toBe('1')
    await offline.page.reload()
    await expect.poll(offline.tabBadge).toBe('1')

    await server.start()
    await browser1.context.setOffline(false)
    expect(await api.followed()).toEqual(['aaa', 'bbb'])
    await offline.refreshTimer.click()
    await expect.poll(api.followed).toEqual(['aaa'])
    expect((await api.account()).hiddenChapters).toEqual({ [chapters[0].id]: true })
})

test('changes are shown in all tabs', async ({ server, browser1 }) => {
    const first = await openConnected({ server, browser1 })
    const second = await browser1.openWeb()
    await expect.poll(second.tabBadge).toBe('4')
    await second.markRead('Story AAA', 1)
    await expect.poll(first.tabBadge).toBe('3')
    await second.openSettings()
    await second.toggleDarkMode()
    await expect.poll(first.brightness).toBeLessThan(60)
    await first.page.bringToFront()
    await first.showStories()
    await first.unfollow('Story BBB')
    await expect.poll(second.unreadChapters).toEqual(['Story AAA - Ch. 2'])
})
