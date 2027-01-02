// Which pages are recognized by the extension and how a series is followed from there.
const { test, expect, ACCOUNT, HOUR, createAccount, createChapter, createSource } = require('../support')
const { mangaSites, variants, html, createReaderPage, openPages, waitForDetection } = require('../support/pages')

const sites = Object.values(mangaSites)
const pagesByKind = {
    series: sites.map(({ source, series }) => ({ ...series, source })),
    chapters: sites.map(({ source, chapter }) => ({ ...chapter(4), source })),
    'pages with another structure': variants
}

for (const [kind, pages] of Object.entries(pagesByKind)) {
    test(`${kind} of all supported sites are recognized`, async ({ server, gateway, browser1 }) => {
        await server.start({})
        // Only the sent data matters. Not 500, Chrome blocks requests of extensions after a few of them.
        gateway.answer('POST', '/api/sources', { status: 400 })
        for (const { source, ...page } of pages) {
            const [{ follow, retry }] = await openPages(browser1, [page])
            await follow()
            await expect(retry, page.url).toBeAttached()
            expect(gateway.sent('POST', '/api/sources').pop(), page.url).toEqual(source)
        }
    })
}

test('nothing is shown on ordinary pages', async ({ server, browser1 }) => {
    await server.start({})
    const readers = await openPages(browser1, [
        {
            url: 'https://blog.example/manga/best-of-2026/chapter-5/',
            html: html(`
                <ol class="breadcrumb"><li><a href="/">Home</a></li><li><a href="/manga/">Manga</a></li></ol>
                <h1 class="entry-title">The best manga of 2026 - Chapter 5</h1><p>Read it on asurascans.com</p><button class="bookmark">Bookmark</button>`)
        },
        {
            // like a mangastream site
            url: 'https://blog.example/2026/my-post-7/',
            html: html('<div id="content"><article class="hentry"><div class="thumb"><img title="My post"></div></article></div>')
        },
        { url: 'https://asurascans.com/', html: html('<h1>Latest Updates</h1><a href="/comics/solo-hero-c987e2a8">Solo Hero</a>') },
        { url: 'https://fanfox.net/', html: html('<a href="/manga/solo_hero/">Solo Hero</a>') }
    ])
    await waitForDetection(browser1)
    for (const { page, banner } of readers) {
        await expect(banner, page.url()).toHaveCount(0)
    }
})

test('a series is followed on its page, also after an error', async ({ server, api, sites, browser1 }) => {
    await server.start({ accounts: [createAccount()] })
    await browser1.connect(ACCOUNT.key)
    const series = sites.madara.addSeries({ slug: 'my-story', chapters: [1, 2] })
    const page = await browser1.context.newPage()
    await page.goto(series.url)
    const { banner, retry, follow, repeat } = createReaderPage(page)
    await banner.waitFor({ state: 'attached' })
    await server.stop()
    await follow()
    await expect(page.getByText(/^Unable to create bookmark/)).toBeAttached()
    await server.start()
    expect(await api.followed()).toEqual([])

    await repeat()
    await expect(retry).toHaveCount(0)
    await expect.poll(async () => (await api.account()).sources.map(({ title }) => title)).toEqual(['My Story'])
    await expect.poll(browser1.badge).toBe('2')

    await page.reload()
    await waitForDetection(browser1)
    await expect(banner).toHaveCount(0)
})

test('the popup offers to follow the series of the current page', async ({ server, api, gateway, browser1 }) => {
    const madara = { id: 'madara', created: 1, ...mangaSites.madara.source }
    await server.start({ sources: [madara], chapters: [createChapter(madara, 1, { age: HOUR })], accounts: [createAccount({ lastSeen: 0 })] })
    await browser1.connect(ACCOUNT.key)
    const [{ page }] = await openPages(browser1, [mangaSites.madara.series])
    const popup = await browser1.openPopupOver(page)
    await expect(popup.page.getByText('Do you want to start tracking "Solo Hero"?')).toBeVisible()
    await popup.page.bringToFront()

    gateway.answer('POST', '/api/sources', { status: 500 })
    await popup.page.getByText('Follow', { exact: true }).click()
    await expect(popup.page.getByText('Unable to track "Solo Hero".')).toBeVisible()
    gateway.restore()
    await popup.page.getByText('Retry', { exact: true }).click()
    await expect(popup.page.getByText('"Solo Hero"')).toBeHidden()
    await expect.poll(popup.unreadChapters).toEqual(['Solo Hero - Ch. 1'])
    await expect.poll(api.followed).toEqual(['madara'])
})

test('a page can neither insert HTML with its title nor follow itself', async ({ server, gateway, browser1 }) => {
    await server.start({})
    const title = 'Solo <i id="injected">Hero</i>'
    const [{ page, banner }] = await openPages(browser1, [{
        url: 'https://www.webtoons.com/en/fantasy/other/list?title_no=99',
        html: html(`<div id="container"><div class="info"><h1 class="subj">${title.replace(/</g, '&lt;')}</h1></div></div>`)
    }])
    await banner.waitFor({ state: 'attached' })
    // on the page and in the banner
    await expect(page.getByText(title, { exact: true })).toHaveCount(2)
    await expect(page.locator('#injected')).toHaveCount(0)

    await page.evaluate(() => [...document.querySelectorAll('div')].find(({ textContent }) => textContent === 'Track Updates').click())
    // it changes at once if a click is accepted
    await expect(banner).toBeAttached()
    expect(gateway.sent('POST', '/api/sources')).toEqual([])
})

test('the key of the account is only given to the web app', async ({ server, browser1 }) => {
    await server.start({ sources: [createSource('aaa')], accounts: [createAccount({ sources: ['aaa'] })] })
    await browser1.connect(ACCOUNT.key)
    const readStorage = (page) => page.evaluate(() => JSON.stringify({ ...sessionStorage, ...localStorage }))
    const web = await browser1.openWeb()
    await expect.poll(() => readStorage(web.page)).toContain(ACCOUNT.key)

    const readers = await openPages(browser1, [
        'https://manhua.example/manga/solo-hero/?from=https://manga.fochlac.com/',
        'https://manga.fochlac.com.example/manga/solo-hero/',
        'https://other.manga.fochlac.com/manga/solo-hero/',
        'http://manga.fochlac.com/manga/solo-hero/'
    ].map((url) => ({ url, html: mangaSites.madara.series.html })))
    for (const { page, banner } of readers) {
        // the content script is done
        await expect(banner, page.url()).toBeAttached()
        expect(await readStorage(page), page.url()).toBe('{}')
    }
})
