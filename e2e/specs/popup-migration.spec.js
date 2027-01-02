/*
 * Updates from older versions of the extension. The data is written like these versions did it, then the browser is
 * started again. The versions before 2.0 stored everything in the synced storage, this isn't supported anymore.
 */
const { test, expect, ACCOUNT, DAY, HOUR, createAccount, createChapter, createSource } = require('../support')
const { mangaSites, openReaderPages, waitForDetection } = require('../support/pages')

const aaa = createSource('aaa')
const bbb = createSource('bbb')
const sources = [aaa, bbb]
const chapters = [
    createChapter(aaa, 1, { age: 20 * DAY }),
    createChapter(aaa, 2, { age: 3 * HOUR }),
    createChapter(aaa, 3, { age: 2 * HOUR }),
    createChapter(bbb, 1, { age: 5 * HOUR }),
    createChapter(bbb, 2, { age: HOUR })
]
const [, aaa2, , bbb1] = chapters
const hide = Date.now() - DAY
const UNREAD = ['Story BBB - Ch. 2', 'Story AAA - Ch. 3']

// version 2.1: the read chapters are split into several keys
const splitHidden = {
    hiddenRegistry: JSON.stringify({ update: 1700000000000, list: ['hiddenChapters_0', 'hiddenChapters_1'] }),
    hiddenChapters_0: JSON.stringify({ [aaa2.id]: true }),
    hiddenChapters_1: JSON.stringify({ [bbb1.id]: true })
}

async function update (openBrowser, storage) {
    const old = await openBrowser()
    await old.closeWithStorage(storage)
    return openBrowser({ profile: old.profile })
}

async function expectData (browser) {
    const popup = await browser.openPopup()
    await expect.poll(async () => (await popup.unreadChapters()).sort()).toEqual([...UNREAD].sort())
    await expect.poll(async () => (await popup.chapters()).length).toBe(5)
    await expect.poll(browser.badge).toBe('2')
    await popup.showStories()
    await expect.poll(popup.stories).toEqual(['Story AAA', 'Story BBB'])
    return popup
}

test('version 2.1 with an account', async ({ server, api, openBrowser }) => {
    await server.start({ sources, chapters, accounts: [createAccount({ sources, hide, hiddenChapters: { [aaa2.id]: true, [bbb1.id]: true }, lastSeen: 0 })] })
    const before = await api.account()
    const browser = await update(openBrowser, {
        sync: { link: { key: ACCOUNT.key, lastModified: before.lastModified }, uid: ACCOUNT.key, hide },
        local: { sources, urls: JSON.stringify(chapters), ...splitHidden, localSettings: JSON.stringify({ dark: true }), maxOld: 250 }
    })
    const popup = await expectData(browser)
    expect((await popup.colors()).background).toBeLessThan(60)
    expect(await api.account()).toMatchObject({ sources: [{ id: 'aaa' }, { id: 'bbb' }], hide, hiddenChapters: before.hiddenChapters })

    // still connected
    await popup.unfollow('Story BBB')
    await expect.poll(api.followed).toEqual(['aaa'])
})

test('version 2.1 without account and server', async ({ server, openBrowser }) => {
    await server.start({ sources, chapters })
    await server.stop()
    const browser = await update(openBrowser, {
        // some versions stored an incomplete id
        sync: { uid: 'anon_', hide },
        local: { sources, urls: JSON.stringify(chapters), ...splitHidden }
    })
    const popup = await expectData(browser)
    await expect.poll(async () => (await browser.readStorage('sync')).uid).toMatch(/^anon_\w{20}$/)

    // the server and another start change nothing
    await server.start()
    await popup.close()
    await browser.close()
    await expectData(await openBrowser({ profile: browser.profile }))
})

test('older formats: one list of read chapters, objects and duplicates', async ({ server, openBrowser }) => {
    await server.start({ sources, chapters })
    await server.stop()
    const outdated = { ...bbb1, created: bbb1.created - DAY, url: 'https://madara.example/outdated/' }
    const browser = await update(openBrowser, {
        sync: { uid: 'anon_0123456789abcdefghij', hide },
        local: {
            sources: { aaa, bbb, broken: null },
            urls: JSON.stringify({ ...Object.fromEntries(chapters.map((chapter) => [chapter.id, chapter])), outdated }),
            hiddenChapters: JSON.stringify({ [aaa2.id]: true, [bbb1.id]: true })
        }
    })
    const popup = await expectData(browser)
    await popup.showFeed()
    await expect(popup.chapterLink('Story BBB', 1)).toHaveAttribute('href', bbb1.url)
    expect((await browser.readStorage('sync')).uid).toBe('anon_0123456789abcdefghij')
})

test('the web app keeps the data of older releases', async ({ server, browser1 }) => {
    await server.start({ sources, chapters })
    // a page of the same origin without scripts
    const page = await browser1.openPage('https://manga.fochlac.com/site.webmanifest')
    // the same as localForage 1.9
    await page.evaluate((values) => new Promise((resolve, reject) => {
        const request = indexedDB.open('localforage', 2)
        request.onerror = () => reject(request.error)
        request.onupgradeneeded = () => ['keyvaluepairs', 'local-forage-detect-blob-support'].forEach((name) => request.result.createObjectStore(name))
        request.onsuccess = () => {
            const transaction = request.result.transaction('keyvaluepairs', 'readwrite')
            Object.entries(values).forEach(([key, value]) => transaction.objectStore('keyvaluepairs').put(value, key))
            transaction.oncomplete = () => resolve(request.result.close())
        }
    }), { link: null, uid: 'anon_0123456789abcdefghij', hide, sources, urls: JSON.stringify(chapters), ...splitHidden, localSettings: JSON.stringify({ dark: true }) })
    await page.close()

    const web = await browser1.openWeb()
    await expect.poll(async () => (await web.unreadChapters()).sort()).toEqual([...UNREAD].sort())
    expect((await web.colors()).background).toBeLessThan(60)
    await web.markRead('Story BBB', 2)
    await web.reload()
    await expect.poll(web.unreadChapters).toEqual(['Story AAA - Ch. 3'])
    await web.showStories()
    await expect.poll(web.stories).toEqual(['Story AAA', 'Story BBB'])
})

test('old data that arrives after the migration', async ({ server, api, openBrowser }) => {
    await server.start({ sources, chapters, accounts: [createAccount({ sources, hide, hiddenChapters: { [aaa2.id]: true }, lastSeen: 0 })] })
    const browser = await openBrowser()
    await browser.connect(ACCOUNT.key, { hide })
    await browser.runAlarms()
    await expect.poll(browser.badge).toBe('3')

    // another device has written the synced storage, and an older version was used here for a while
    const local = await browser.readStorage('local')
    expect(local.urlsVersion).toBeTruthy()
    await browser.closeWithStorage({
        sync: { link: { key: ACCOUNT.key, lastModified: 5 }, uid: 'anon_', hide: String(hide) },
        local: { ...local, hiddenRegistry: JSON.stringify(['hiddenChapters_0']), hiddenChapters_0: JSON.stringify({ [bbb1.id]: true }) }
    })
    const next = await openBrowser({ profile: browser.profile })
    const popup = await expectData(next)
    expect((await next.readStorage('sync')).uid).toBe(ACCOUNT.key)
    expect(Object.keys(await next.readStorage('local')).filter((key) => /^hidden./.test(key))).toEqual([])
    await popup.unfollow('Story BBB')
    await expect.poll(api.followed).toEqual(['aaa'])
})

test.describe('asura', () => {
    // Everything that was stored by older versions: several hosts, and a suffix that changed with each build of the site
    const host = 'asuracomic.net'
    const oldSource = {
        id: 'asura', type: 'asura', title: 'Solo Hero', created: 1, mangaId: 'solo-hero-1a2b3c4d', url: 'https://asuracomic.net/series/solo-hero-1a2b3c4d'
    }
    const oldChapter = (number, age, oldHost = host) => ({
        id: `${oldHost}--asura--${number}`, sourceId: 'asura', title: 'Solo Hero', host: oldHost, chapter: String(number), created: Date.now() - age,
        url: `https://${oldHost}/series/solo-hero-1a2b3c4d/chapter/${number}`
    })
    const oldChapters = [oldChapter(1, 20 * DAY, 'asura.gg'), oldChapter(2, 4 * HOUR), oldChapter(3, 3 * HOUR), oldChapter(4, 2 * HOUR)]
    const storage = { sync: { uid: 'anon_0123456789abcdefghij', hide }, local: { sources: [oldSource], urls: JSON.stringify(oldChapters) } }

    test('old addresses are replaced', async ({ server, openBrowser }) => {
        // the server migrates the same data
        await server.start({ sources: [oldSource], chapters: oldChapters })
        const browser = await update(openBrowser, storage)
        const popup = await browser.openPopup()
        await expect.poll(popup.unreadChapters).toEqual(['Solo Hero - Ch. 2'])
        await expect.poll(browser.badge).toBe('3')
        await expect.poll(popup.chapters).toHaveLength(2)
        for (const number of [1, 2]) {
            await expect(popup.chapterLink('Solo Hero', number)).toHaveAttribute('href', `https://asurascans.com/comics/solo-hero-1a2b3c4d/chapter/${number}`)
        }
        await popup.showCards()
        await expect(popup.card('Solo Hero').locator('[data-title="Open Manga on asurascans.com"]')).toHaveAttribute('href', mangaSites.asura.source.url)

        // the pages of the site belong to the followed series
        const [series, chapter] = await openReaderPages(browser, [mangaSites.asura.series, mangaSites.asura.chapter(3)])
        await waitForDetection(browser)
        await expect(series.banner).toHaveCount(0)
        await expect.poll(() => chapter.read().then(chapter.marked)).toBe('Solo Hero - Ch. 3')
        await expect.poll(browser.badge).toBe('2')
    })

    test('B12: read chapters stay read', async ({ server, openBrowser }) => {
        await server.start({ sources: [oldSource], chapters: oldChapters })
        const browser = await update(openBrowser, { ...storage, local: { ...storage.local, hiddenChapters: JSON.stringify({ [oldChapters[1].id]: true }) } })
        const popup = await browser.openPopup()
        await expect.poll(popup.chapters).toContain('Solo Hero - Ch. 1')
        expect(await popup.unreadChapters()).toEqual(['Solo Hero - Ch. 3'])
    })

    test('read chapters of an older version on another device', async ({ server, api, openBrowser }) => {
        const current = oldChapters.map((chapter) => ({ ...chapter, id: chapter.id.replace(/^[^-]+/, 'asurascans.com'), host: 'asurascans.com' }))
        await server.start({
            sources: [{ ...oldSource, ...mangaSites.asura.source }], chapters: current, accounts: [createAccount({ sources: [oldSource], hide, lastSeen: 0 })]
        })
        const browser = await openBrowser()
        await browser.connect(ACCOUNT.key, { hide })
        await browser.runAlarms()
        await expect.poll(browser.badge).toBe('3')

        // it replaces the lists of the account, and its link in the synced storage has a date
        await api.put(`/links/${ACCOUNT.key}`, { hiddenChapters: { [oldChapters[1].id]: true } })
        await browser.writeStorage('sync', { link: { key: ACCOUNT.key, lastModified: Date.now() } })
        await browser.runAlarms()
        await expect.poll(browser.badge).toBe('2')
        const popup = await browser.openPopup()
        await expect.poll(popup.unreadChapters).toEqual(['Solo Hero - Ch. 3'])
    })
})
