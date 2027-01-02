// Which pages are recognized by the content script and what the user can follow from there.
const { test, expect, ACCOUNT, createAccount, createSource } = require('../support')
const { mangaSites, variants, ordinaryPages, html, openReaderPage, openReaderPages, waitForDetection } = require('../support/pages')

const SOURCES = '/api/sources'
const types = Object.keys(mangaSites)
// The server deletes all series of reaperscans.com when it starts, so they can't be followed from its database
const serverTypes = types.filter((type) => type !== 'reaper')
const sourceOf = (type) => ({ id: type, created: 1, ...mangaSites[type].source })

// The server already knows all series, so it doesn't have to load the pages of the sites. lastSeen: nothing is scraped.
const startServer = (server, followed = []) => server.start({
    sources: serverTypes.map(sourceOf),
    accounts: [createAccount({ sources: followed, lastSeen: 0 })]
})
const bySourceType = (list) => Object.fromEntries(list.map((source) => [source.type, source]))

for (const kind of ['series', 'chapter']) {
    test(`following on a ${kind} page of each supported site`, async ({ server, api, traffic, browser1 }) => {
        await startServer(server)
        // everything else is answered by the server, it only knows a series if address and id are the same
        traffic.answer('POST', SOURCES, (body) => body.type === 'reaper' &&
            { status: 200, json: { valid: true, payload: { ...body, id: 'reaper', created: 1 } } })
        await browser1.connect(ACCOUNT.key)
        const pages = await openReaderPages(browser1, types.map((type) => (kind === 'series' ? mangaSites[type].series : mangaSites[type].chapter(4))))
        for (const { page, banner, follow } of pages) {
            await expect(banner, page.url()).toBeAttached()
            // the banner shows what will be followed
            await expect(page.locator('div').filter({ has: banner }).getByText('Solo Hero', { exact: true })).toBeAttached()
            await follow()
        }

        await expect.poll(() => traffic.sent('POST', SOURCES).length).toBe(types.length)
        expect(bySourceType(traffic.sent('POST', SOURCES))).toEqual(bySourceType(types.map((type) => mangaSites[type].source)))

        await expect.poll(async () => (await api.followed()).sort()).toEqual([...serverTypes].sort())
        for (const { page, banner, retry } of pages) {
            await expect(banner, page.url()).toBeHidden()
            await expect(retry, page.url()).toHaveCount(0)
        }
    })
}

test('pages with another structure lead to the same series', async ({ server, traffic, browser1 }) => {
    await startServer(server)
    // not 500: Chrome blocks requests of extensions after a few of them
    traffic.fail('POST', SOURCES, 400)
    const readers = await openReaderPages(browser1, Object.values(variants).map(({ page }) => page))
    for (const [index, { source }] of Object.values(variants).entries()) {
        const name = Object.keys(variants)[index]
        await expect(readers[index].banner, name).toBeAttached()
        await readers[index].follow()
        await expect(readers[index].retry, name).toBeAttached()
        expect(traffic.sent('POST', SOURCES).pop(), name).toEqual(source)
    }
})

test('nothing happens on ordinary pages', async ({ server, traffic, browser1 }) => {
    await startServer(server)
    await browser1.worker.evaluate(() => {
        self.receivedMessages = []
        chrome.runtime.onMessage.addListener((message, { url }) => {
            self.receivedMessages.push(`${url} ${JSON.stringify(message)}`)
        })
    })
    const names = Object.keys(ordinaryPages)
    const pages = await openReaderPages(browser1, Object.values(ordinaryPages))
    await waitForDetection(browser1)

    for (const [index, { page, banner }] of pages.entries()) {
        await expect(banner, names[index]).toHaveCount(0)
        const isUnchanged = await page.evaluate((html) =>
            new DOMParser().parseFromString(html, 'text/html').documentElement.outerHTML === document.documentElement.outerHTML
        , ordinaryPages[names[index]].html)
        expect(isUnchanged, `${names[index]} is unchanged`).toBe(true)
    }
    // only the page which was opened by waitForDetection()
    const messages = await browser1.worker.evaluate(() => self.receivedMessages)
    expect(messages.filter((message) => !message.startsWith('https://later.example/'))).toEqual([])
    expect(messages).not.toEqual([])
    expect(traffic.sent('POST', SOURCES)).toEqual([])
})

test('the banner opens with the mouse and is not shown for followed series', async ({ server, api, browser1 }) => {
    await startServer(server)
    await browser1.connect(ACCOUNT.key)
    const { page, banner } = await openReaderPage(browser1, mangaSites.madara.series)
    await banner.waitFor({ state: 'attached' })
    await expect(banner).not.toBeInViewport()
    const { width } = page.viewportSize()
    await page.mouse.move(width - 10, 80)
    await expect(banner).toBeInViewport()
    await banner.click()
    await expect(banner).toBeHidden()
    await expect.poll(api.followed).toEqual(['madara'])

    const [series, chapter] = await openReaderPages(browser1, [mangaSites.madara.series, mangaSites.madara.chapter(4)])
    await waitForDetection(browser1)
    await expect(series.banner).toHaveCount(0)
    await expect(chapter.banner).toHaveCount(0)
})

test('following can be repeated after an error', async ({ server, api, traffic, browser1 }) => {
    await startServer(server)
    await browser1.connect(ACCOUNT.key)
    traffic.fail('POST', SOURCES)
    const { banner, follow, repeat, retry } = await openReaderPage(browser1, mangaSites.madara.series)
    await banner.waitFor({ state: 'attached' })
    await follow()
    await expect(retry).toBeAttached()
    await repeat()
    await expect.poll(() => traffic.sent('POST', SOURCES)).toHaveLength(2)
    await expect(retry).toBeAttached()
    expect(await api.followed()).toEqual([])

    traffic.restore()
    await repeat()
    await expect(retry).toBeHidden()
    await expect.poll(api.followed).toEqual(['madara'])
})

test('scripts of the page can not follow a series', async ({ server, api, traffic, browser1 }) => {
    await startServer(server)
    await browser1.connect(ACCOUNT.key)
    const { page, banner, follow } = await openReaderPage(browser1, mangaSites.madara.series)
    await banner.waitFor({ state: 'attached' })
    await page.evaluate(() => {
        const button = [...document.querySelectorAll('div')].find(({ textContent }) => textContent === 'Track Updates')
        button.click()
        button.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    })
    await page.waitForTimeout(500)
    expect(traffic.sent('POST', SOURCES)).toEqual([])
    await follow()
    await expect.poll(api.followed).toEqual(['madara'])
})

test('B13: an error while following is explained', async ({ server, traffic, browser1 }) => {
    await startServer(server)
    traffic.fail('POST', SOURCES)
    const { page, banner, follow, retry } = await openReaderPage(browser1, mangaSites.madara.series)
    await banner.waitFor({ state: 'attached' })
    await follow()
    await expect(retry).toBeAttached()
    await expect(page.getByText(/Unable to/)).toBeAttached({ timeout: 1000 })
})

test('B14: the title is not inserted as HTML into the page', async ({ server, browser1 }) => {
    await startServer(server)
    const title = 'Solo <i id="injected">Hero</i>'
    const { page, banner } = await openReaderPage(browser1, {
        url: 'https://www.webtoons.com/en/fantasy/other/list?title_no=99',
        html: html(`<div id="container"><div class="info"><h1 class="subj">${title.replace(/</g, '&lt;')}</h1></div></div>`)
    })
    await banner.waitFor({ state: 'attached' })
    // on the page and in the banner
    await expect(page.getByText(title, { exact: true })).toHaveCount(2)
    expect(await page.locator('#injected').count()).toBe(0)
})

test('B1: the key of the account is only given to the web app', async ({ server, browser1 }) => {
    await server.start({ sources: [createSource('aaa')], accounts: [createAccount({ sources: ['aaa'] })] })
    await browser1.connect(ACCOUNT.key)
    const readKeys = (page) => page.evaluate(() => JSON.stringify({ ...sessionStorage, ...localStorage }))
    const web = await browser1.openWeb()
    await expect.poll(() => readKeys(web.page)).toContain(ACCOUNT.key)

    const foreignPages = [
        'https://manhua.example/manga/solo-hero/?from=manga.fochlac.com',
        'https://manhua.example/manga/manga.fochlac.com/',
        'https://manhua.example/manga/solo-hero/?url=https://manga.fochlac.com/&other=http://localhost:43214',
        'https://manga.fochlac.com.example.com/manga/solo-hero/',
        'https://manga.fochlac.com.example/manga/solo-hero/',
        'https://other.manga.fochlac.com/manga/solo-hero/',
        'http://manga.fochlac.com:8080/manga/solo-hero/'
    ]
    const readers = await openReaderPages(browser1, foreignPages.map((url) => ({ url, html: mangaSites.madara.series.html })))
    for (const { page, banner } of readers) {
        // the content script is done
        await expect(banner, page.url()).toBeAttached()
        expect(await readKeys(page), page.url()).not.toContain(ACCOUNT.key)
        expect(await page.evaluate(() => Object.keys(sessionStorage)), page.url()).toEqual([])
    }
})
