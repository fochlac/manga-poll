/*
 * Updates from older versions. The data is written like these versions did it, then the browser is started again. The
 * versions before 2.0 stored everything in the synced storage, this isn't supported anymore.
 */
const { test, expect, ACCOUNT, DAY, HOUR, createAccount, createChapter, createSource } = require('../support')
const { mangaSites, openPages } = require('../support/pages')

const sources = ['aaa', 'bbb'].map((id) => createSource(id))
const [aaa, bbb] = sources
const aaa2 = createChapter(aaa, 2, { age: 3 * HOUR })
const bbb1 = createChapter(bbb, 1, { age: 5 * HOUR })
// newest first
const chapters = [createChapter(bbb, 2, { age: HOUR }), createChapter(aaa, 3, { age: 2 * HOUR }), aaa2, bbb1, createChapter(aaa, 1, { age: 20 * DAY })]
const hide = Date.now() - DAY
const isDark = async (app) => (await app.brightness()) < 60

// the lists of 2.1, which split the read chapters into several keys
const local21 = {
    sources,
    urls: JSON.stringify(chapters),
    hiddenRegistry: JSON.stringify({ update: 1700000000000, list: ['hiddenChapters_0', 'hiddenChapters_1'] }),
    hiddenChapters_0: JSON.stringify({ [aaa2.id]: true }),
    hiddenChapters_1: JSON.stringify({ [bbb1.id]: true }),
    localSettings: JSON.stringify({ dark: true }),
    maxOld: 250
}
const local22 = {
    sources,
    urls: local21.urls,
    hidden: { [aaa2.id]: true, [bbb1.id]: true },
    localSettings: local21.localSettings,
    maxOld: 250,
    // not sent yet
    syncState: { key: ACCOUNT.key, lastModified: 5, operations: [{ type: 'read', id: bbb1.id }] }
}

async function update (openBrowser, storage) {
    const old = await openBrowser()
    await old.closeWithStorage(storage)
    return openBrowser({ profile: old.profile })
}

async function expectData (app) {
    await expect.poll(app.chapters).toEqual(['Story BBB - Ch. 2', 'Story AAA - Ch. 3', 'Story AAA - Ch. 2', 'Story BBB - Ch. 1', 'Story AAA - Ch. 1'])
    expect(await app.unreadChapters()).toEqual(['Story BBB - Ch. 2', 'Story AAA - Ch. 3'])
    expect(await isDark(app)).toBe(true)
}

for (const [version, { link, local, hiddenChapters }] of Object.entries({
    2.1: { link: { key: ACCOUNT.key, lastModified: 5 }, local: local21, hiddenChapters: local22.hidden },
    2.2: { link: { key: ACCOUNT.key }, local: local22, hiddenChapters: { [aaa2.id]: true } }
})) {
    test(`version ${version} with an account`, async ({ server, api, openBrowser }) => {
        await server.start({ sources, chapters, accounts: [createAccount({ sources, hide, hiddenChapters, lastSeen: 0 })] })
        const browser = await update(openBrowser, { sync: { link, uid: ACCOUNT.key, hide }, local })
        const popup = await browser.openPopup()
        await expectData(popup)
        await expect.poll(browser.badge).toBe('2')

        // still connected
        await popup.showStories()
        await popup.unfollow('Story BBB')
        await expect.poll(api.followed).toEqual(['aaa'])
        expect((await api.account()).hiddenChapters).toEqual(local22.hidden)
    })
}

test('the web app keeps the data of older releases', async ({ server, browser1 }) => {
    await server.start({ sources, chapters })
    // a page of the same origin without scripts
    const page = await browser1.openPage('https://manga.fochlac.com/site.webmanifest')
    // the same as localForage 1.9
    await page.evaluate((values) => new Promise((resolve) => {
        const request = indexedDB.open('localforage', 2)
        request.onupgradeneeded = () => ['keyvaluepairs', 'local-forage-detect-blob-support'].forEach((name) => request.result.createObjectStore(name))
        request.onsuccess = () => {
            const transaction = request.result.transaction('keyvaluepairs', 'readwrite')
            Object.entries(values).forEach(([key, value]) => transaction.objectStore('keyvaluepairs').put(value, key))
            transaction.oncomplete = () => resolve(request.result.close())
        }
    }), { ...local21, link: null, uid: 'anon_0123456789abcdefghij', hide })

    const web = await browser1.openWeb()
    await expectData(web)
    await web.markRead('Story BBB', 2)
    await web.reload()
    await expect.poll(web.unreadChapters).toEqual(['Story AAA - Ch. 3'])
})

test('old addresses of asura and older formats, without account and server', async ({ server, openBrowser }) => {
    await server.start({})
    await server.stop()
    // several hosts, and a suffix that changed with each build of the site
    const source = { id: 'asura', type: 'asura', title: 'Solo Hero', created: 1, mangaId: 'solo-hero-1a2b3c4d', url: 'https://asuracomic.net/series/solo-hero-1a2b3c4d' }
    const urls = [['asura.gg', 1], ['asuracomic.net', 2], ['asuracomic.net', 3]].map(([host, number]) => ({
        ...createChapter(source, number, { age: (5 - number) * HOUR }), host, id: `${host}--asura--${number}`, url: `https://${host}/series/solo-hero-1a2b3c4d/chapter/${number}`
    }))
    const browser = await update(openBrowser, {
        sync: { uid: 'anon_0123456789abcdefghij', hide },
        local: {
            sources: { asura: source, broken: null },
            // one of them is incomplete
            urls: JSON.stringify(Object.fromEntries([...urls, { id: 'broken' }].map((url) => [url.id, url]))),
            hiddenChapters: JSON.stringify({ [urls[0].id]: true })
        }
    })
    const popup = await browser.openPopup()
    await expect.poll(popup.chapters).toEqual(['Solo Hero - Ch. 2', 'Solo Hero - Ch. 1'])
    await expect.poll(browser.badge).toBe('2')
    await expect(popup.chapterLink('Solo Hero', 1)).toHaveAttribute('href', 'https://asurascans.com/comics/solo-hero-1a2b3c4d/chapter/1')

    // the pages of the site belong to the followed series
    const [{ read }] = await openPages(browser, [mangaSites.asura.chapter(3)])
    await expect.poll(() => read().then(browser.badge)).toBe('1')
})
