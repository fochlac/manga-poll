// Chapters are marked as read while the user reads them on the page of the site.
const { test, expect, ACCOUNT, DAY, HOUR, createAccount, createChapter } = require('../support')
const { mangaSites, html, images, createReaderPage, openReaderPage, openReaderPages, waitForDetection } = require('../support/pages')

// pages don't notice every scroll event, so it's repeated often
const POLL = { intervals: [150] }
const sourceOf = (type) => ({ id: type, created: 1, ...mangaSites[type].source })
const chapterOf = (type, number, values) => createChapter(sourceOf(type), number, { url: mangaSites[type].chapter(number).url, ...values })

// Chapters 3, 4, 5 of each series are new. lastSeen: nothing is scraped
function startServer (server, types, { chapters = [3, 4, 5], values = {}, ...account } = {}) {
    return server.start({
        sources: types.map(sourceOf),
        chapters: types.flatMap((type) => chapters.map((number, index) => chapterOf(type, number, { age: DAY - index * HOUR, ...values[number] }))),
        accounts: [createAccount({ sources: types, lastSeen: 0, ...account })]
    })
}

async function connect (browser, badge) {
    await browser.connect(ACCOUNT.key)
    await browser.runAlarms()
    await expect.poll(browser.badge).toBe(String(badge))
}
const readChapters = async (api) => Object.keys((await api.account()).hiddenChapters).sort()

test('reading marks the right chapter on each site', async ({ server, api, browser1 }) => {
    // reaper: see the next test
    const types = Object.keys(mangaSites).filter((type) => type !== 'reaper')
    await startServer(server, types)
    await connect(browser1, types.length * 3)
    const pages = await openReaderPages(browser1, types.map((type) => mangaSites[type].chapter(4)))

    await expect.poll(async () => {
        for (const page of pages) {
            if (!await page.marked()) await page.read()
        }
        return Promise.all(pages.map(({ marked }) => marked()))
    }, { ...POLL, timeout: 15000 }).toEqual(types.map(() => 'Solo Hero - Ch. 4'))
    await expect.poll(() => readChapters(api)).toEqual(types.map((type) => chapterOf(type, 4).id).sort())
    await expect.poll(browser1.badge).toBe(String(types.length * 2))
})

// The server deletes series of this site when it starts, so this only works with data the browser still has
async function openReaperBrowser (openBrowser, chapters) {
    const browser = await openBrowser({
        sync: { hide: 1 },
        local: { sources: [sourceOf('reaper')], urls: JSON.stringify(chapters.map((number) => chapterOf('reaper', number))) }
    })
    await expect.poll(browser.badge).toBe(String(chapters.length))
    return browser
}

test('reading on reaperscans.com', async ({ server, openBrowser }) => {
    await server.start({})
    const browser = await openReaperBrowser(openBrowser, [3, 4, 5])
    const page = await openReaderPage(browser, mangaSites.reaper.chapter(4))
    await expect.poll(() => page.read().then(page.marked), POLL).toBe('Solo Hero - Ch. 4')
    await expect.poll(browser.badge).toBe('2')
})

test('chapters with a decimal number', async ({ server, api, browser1 }) => {
    const types = ['asura', 'genkan']
    await startServer(server, types, { chapters: [10, 10.5, 11] })
    await connect(browser1, 6)
    const pages = await openReaderPages(browser1, types.map((type) => mangaSites[type].chapter(10.5)))
    await expect.poll(async () => {
        for (const page of pages) await page.read()
        return Promise.all(pages.map(({ marked }) => marked()))
    }, POLL).toEqual(types.map(() => 'Solo Hero - Ch. 10.5'))
    await expect.poll(() => readChapters(api)).toEqual(types.map((type) => chapterOf(type, 10.5).id).sort())
})

for (const type of ['mangastream', 'mangadex', 'madara', 'reaper']) {
    test(`B10: reading chapter 10.5 does not mark chapter 10 as read: ${type}`, async ({ server, openBrowser }) => {
        const chapters = [10, 10.5, 11]
        let browser
        if (type === 'reaper') {
            await server.start({})
            browser = await openReaperBrowser(openBrowser, chapters)
        }
        else {
            await startServer(server, [type], { chapters })
            browser = await openBrowser()
            await connect(browser, 3)
        }
        const page = await openReaderPage(browser, mangaSites[type].chapter(10.5))
        let marked
        await expect.poll(async () => {
            await page.read()
            marked = await page.marked()
            return marked
        }, POLL).not.toBe('')
        expect(marked).toBe('Solo Hero - Ch. 10.5')
    })
}

test('B8: reading a chapter with several digits on fanfox', async ({ server, browser1 }) => {
    await startServer(server, ['fanfox', 'madara'], { chapters: [111, 112, 113] })
    await connect(browser1, 6)
    const [fanfox, madara] = await openReaderPages(browser1, [mangaSites.fanfox.chapter(112), mangaSites.madara.chapter(112)])
    // the other page shows when reading is noticed
    await expect.poll(async () => {
        await fanfox.read()
        await madara.read()
        return madara.marked()
    }, POLL).toBe('Solo Hero - Ch. 112')
    await expect.poll(() => fanfox.read().then(fanfox.marked), { ...POLL, timeout: 2500 }).toBe('Solo Hero - Ch. 112')
})

test('leading zeros and volumes on fanfox', async ({ server, openBrowser }) => {
    await server.start({})
    const chapters = ['007 (Vol. 1)', '008 (Vol. 1)', '008 (Vol. 2)'].map((number) => chapterOf('fanfox', number))
    const browser = await openBrowser({ sync: { hide: 1 }, local: { sources: [sourceOf('fanfox')], urls: JSON.stringify(chapters) } })
    await expect.poll(browser.badge).toBe('3')
    // chapter 8 exists twice, so nobody knows which one was read
    const [ambiguous, unique] = await openReaderPages(browser, [mangaSites.fanfox.chapter(8), mangaSites.fanfox.chapter(7)])
    await expect.poll(async () => {
        await ambiguous.read()
        await unique.read()
        return unique.marked()
    }, POLL).toBe('Solo Hero - Ch. 007 (Vol. 1)')
    expect(await ambiguous.marked()).toBe('')
    await expect.poll(browser.badge).toBe('2')
})

test('B14: the title is not inserted as HTML into the page of a chapter', async ({ server, browser1 }) => {
    // everybody can create series on the server
    const source = { ...sourceOf('madara'), title: 'Solo <i id="injected">Hero</i>' }
    await server.start({
        sources: [source],
        chapters: [4, 5].map((number) => createChapter(source, number, { age: HOUR })),
        accounts: [createAccount({ sources: [source], lastSeen: 0 })]
    })
    await connect(browser1, 2)
    const page = await openReaderPage(browser1, mangaSites.madara.chapter(4))
    await expect.poll(() => page.read().then(page.marked), POLL).toBe(`${source.title} - Ch. 4`)
    expect(await page.page.locator('#injected').count()).toBe(0)
})

test('B11: reading a series with a number in its title', async ({ server, browser1 }) => {
    const title = 'Solo 99'
    const source = { ...sourceOf('mangastream'), title, mangaId: 'solo-99', url: 'https://stream.example/manga/solo-99/' }
    const chapterPage = mangaSites.mangastream.chapter(4, title, 'solo-99')
    const seriesPage = { url: source.url, html: html(`
        <div class="ts-breadcrumb"></div>
        ${/<div class="ts-breadcrumb[\s\S]*?<\/div>/.exec(chapterPage.html)[0]}<h1 itemprop="name">${title}</h1>${images()}`) }
    await server.start({
        sources: [source],
        chapters: [4, 5, 99].map((number) => createChapter(source, number, { age: HOUR })),
        accounts: [createAccount({ sources: [source], lastSeen: 0 })]
    })
    await connect(browser1, 3)
    const pages = await openReaderPages(browser1, [chapterPage, seriesPage])
    const marked = new Set()
    await expect.poll(async () => {
        for (const page of pages) {
            await page.read()
            marked.add(await page.marked())
        }
        return marked.size
    }, POLL).toBeGreaterThan(1)
    expect([...marked].sort()).toEqual(['', 'Solo 99 - Ch. 4'])
})

test('only new and unlocked chapters of followed series are marked', async ({ server, api, traffic, browser1 }) => {
    const { madara, asura, genkan, webtoon } = mangaSites
    const source = { id: 'asura', created: 1, ...asura.source }
    await server.start({
        sources: [source, ...['madara', 'genkan'].map(sourceOf)],
        chapters: [
            ...[3, 4, 5].map((number) => chapterOf('madara', number, { age: HOUR })),
            chapterOf('asura', 4, { age: HOUR, lockedUntil: Date.now() + HOUR }),
            chapterOf('genkan', 4, { age: HOUR }),
            chapterOf('genkan', 5, { age: 10 * DAY })
        ],
        // genkan: 4 was read before, 5 is older than everything that is new
        accounts: [createAccount({ sources: ['asura', 'madara', 'genkan'], hiddenChapters: { [chapterOf('genkan', 4).id]: true }, lastSeen: 0 })]
    })
    await connect(browser1, 3)
    const ignored = await openReaderPages(browser1, [asura.chapter(4), genkan.chapter(4), genkan.chapter(5), webtoon.chapter(4), madara.chapter(99)])
    await waitForDetection(browser1)
    const [followed] = await openReaderPages(browser1, [madara.chapter(4)])

    await expect.poll(async () => {
        for (const page of ignored) await page.read()
        await followed.read()
        return followed.marked()
    }, POLL).toBe('Solo Hero - Ch. 4')
    await expect.poll(traffic.operations).toEqual([{ type: 'read', id: chapterOf('madara', 4).id }])
    expect(await Promise.all(ignored.map(({ marked }) => marked()))).toEqual(ignored.map(() => ''))
    expect(await readChapters(api)).toEqual([chapterOf('genkan', 4).id, chapterOf('madara', 4).id])
})

test('scrolling less than half is not enough', async ({ server, browser1 }) => {
    await startServer(server, ['madara', 'genkan'])
    await connect(browser1, 6)
    const page = await openReaderPage(browser1, mangaSites.madara.chapter(4))
    const other = await openReaderPage(browser1, mangaSites.genkan.chapter(4))
    let percent = 35
    await expect.poll(async () => {
        percent = percent === 35 ? 45 : 35
        await page.scrollTo(percent)
        await other.read()
        return other.marked()
    }, POLL).toBe('Solo Hero - Ch. 4')
    expect(await page.marked()).toBe('')
    await page.page.bringToFront()
    await expect.poll(() => page.read().then(page.marked), POLL).toBe('Solo Hero - Ch. 4')

    // the message disappears after the next scroll event
    await expect.poll(() => page.read().then(page.marked), POLL).toBe('')
})

// All of them take long because of the pauses of the extension, so they run in one test at the same time.
test('a short chapter is read after 10 scroll events, clicks or visits', async ({ server, api, browser1 }) => {
    test.setTimeout(60 * 1000)
    const types = ['madara', 'genkan', 'asura']
    await startServer(server, types)
    await connect(browser1, 9)
    // not longer than 4 screens
    const [scrolled, clicked, visited] = await openReaderPages(browser1, types.map((type) => {
        const { url, html } = mangaSites[type].chapter(4)
        return { url, html: html.replace(/height: \d+px/, 'height: 2000px') }
    }))
    await waitForDetection(browser1)
    const isUnread = async (type) => !(await readChapters(api)).includes(chapterOf(type, 4).id)

    async function scroll () {
        const start = Date.now()
        await expect.poll(() => scrolled.read().then(scrolled.marked), { timeout: 40000, intervals: [100] }).toBe('Solo Hero - Ch. 4')
        // events are counted at most every 2 seconds, so it takes about 22s. A single movement must not be enough.
        expect(Date.now() - start).toBeGreaterThan(10000)
    }
    async function click () {
        for (let count = 0; count < 9; count++) {
            await clicked.page.mouse.click(50, 300)
        }
        expect(await clicked.marked()).toBe('')
        expect(await isUnread('genkan')).toBe(true)
        // currently 12 clicks are necessary
        for (let count = 0; count < 3; count++) {
            await clicked.page.mouse.click(50, 300)
        }
        await expect.poll(clicked.marked).toBe('Solo Hero - Ch. 4')
    }
    async function visit () {
        // the extension reports each visit to its service worker
        await browser1.worker.evaluate((url) => {
            self.visits = 0
            chrome.runtime.onMessage.addListener((_message, sender) => {
                if (sender.url === url) self.visits++
            })
        }, visited.page.url())
        // it was already opened once
        let visits = 1
        while (!await visited.marked() && visits < 15) {
            await visited.page.reload()
            await expect.poll(() => browser1.worker.evaluate(() => self.visits), { intervals: [100] }).toBeGreaterThanOrEqual(visits)
            visits++
            if (visits >= 11) await visited.page.getByText(/^Marked/).waitFor({ timeout: 1000 }).catch(() => null)
        }
        // currently it's the 11th visit
        expect(visits).toBeGreaterThanOrEqual(10)
        expect(visits).toBeLessThanOrEqual(12)
    }
    await Promise.all([scroll(), click(), visit()])
    await expect.poll(() => readChapters(api)).toEqual(types.map((type) => chapterOf(type, 4).id).sort())
})

test('a chapter that was read while the server is down is sent later', async ({ server, api, sites, browser1 }) => {
    // on a site that exists for the server, because it's scraped after the restart
    await server.start({ accounts: [createAccount()] })
    const series = sites.madara.addSeries({ slug: 'solo-hero', chapters: [3, 4, 5] })
    const { id } = await api.follow(series.source)
    await connect(browser1, 3)
    const page = createReaderPage(await browser1.openPage(series.chapterUrl(4)))
    await server.stop()
    await expect.poll(() => page.read().then(page.marked), POLL).toBe('Solo Hero - Ch. 4')
    await expect.poll(browser1.badge).toBe('2')

    await server.start()
    expect(await readChapters(api)).toEqual([])
    await browser1.runAlarms()
    await expect.poll(() => readChapters(api)).toEqual([`madara.example--${id}--4`])
    await expect.poll(browser1.badge).toBe('2')
})
