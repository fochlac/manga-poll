const { test, expect, HOUR, DAY, createAccount } = require('../support')

async function verifyFollowAndScrape ({ server, api, series, expectedHost, initialNumbers, nextChapter, expectedNext, expectMeta = false }) {
    const source = await api.follow(series.source)
    expect(source.type).toBe(series.source.type)

    const initial = await api.chapters(source.id)
    expect(initial.map(({ chapter }) => chapter)).toEqual(initialNumbers)
    expect(initial.every(({ host, sourceId }) => host === expectedHost && sourceId === source.id)).toBe(true)

    series.addChapter(nextChapter)
    await server.scrape()

    const updated = await api.chapters(source.id)
    const nextNumber = expectedNext || String(typeof nextChapter === 'object' ? nextChapter.number : nextChapter)
    expect(updated.map(({ chapter }) => chapter)).toContain(nextNumber)

    if (expectMeta) {
        await expect.poll(async () => (await api.account()).sources[0]).toMatchObject({
            description: series.description,
            imageUrl: expect.stringMatching(/^\/images\/img_/)
        })
    }

    const storedSources = await server.readDbFlushed('sources')
    const storedUrls = server.readDb('urls')
    expect(storedSources[source.id]).toMatchObject({ id: source.id, type: series.source.type })
    const storedForSource = Object.values(storedUrls).filter(({ sourceId }) => sourceId === source.id)
    expect(storedForSource.length).toBeGreaterThanOrEqual(initialNumbers.length + 1)
    return { source, updated, storedSources, storedUrls }
}

test.describe('parsers', () => {
    test('madara inline with dd/mm/yyyy and mm/dd/yyyy dates', async ({ server, api, sites }) => {
        await server.start({ accounts: [createAccount()] })
        const series = sites.madara.addSeries({
            slug: 'date-story',
            description: 'Madara inline description.',
            image: 'https://madara.example/date-cover.png',
            chapters: [
                { number: 1, date: '15/01/2026' },
                { number: 2, date: '20/01/2026' },
                { number: 3, date: '25/01/2026' },
                { number: 4, date: '28/01/2026' },
                { number: 5, date: '01/02/2026' }
            ]
        })
        const { updated } = await verifyFollowAndScrape({
            server,
            api,
            series,
            expectedHost: 'madara.example',
            initialNumbers: ['5', '4', '3', '2', '1'],
            nextChapter: { number: 6, date: '02/02/2026' },
            expectMeta: true
        })
        const ch5 = updated.find(({ chapter }) => chapter === '5')
        // Ambiguous 01/02/2026 parsed as day-first (Feb 1, 2026) because other rows are day-first
        expect(new Date(ch5.created).getMonth()).toBe(1)
        expect(new Date(ch5.created).getDate()).toBe(1)
    })

    test('madara POST /wp-admin/admin-ajax.php fallback', async ({ server, api, sites }) => {
        await server.start({ accounts: [createAccount()] })
        const series = sites.madara.addSeries({
            slug: 'ajax-story',
            chapterMode: 'admin-ajax',
            description: 'Loaded via admin-ajax.',
            image: 'https://madara.example/ajax.png',
            chapters: [1, 2, 3, 4, 5]
        })
        await verifyFollowAndScrape({
            server,
            api,
            series,
            expectedHost: 'madara.example',
            initialNumbers: ['5', '4', '3', '2', '1'],
            nextChapter: 6,
            expectMeta: true
        })
        expect(sites.madara.requests).toContain('/wp-admin/admin-ajax.php')
    })

    test('madara POST <url>/ajax/chapters fallback', async ({ server, api, sites }) => {
        await server.start({ accounts: [createAccount()] })
        const series = sites.madara.addSeries({
            slug: 'chapters-ajax',
            chapterMode: 'ajax-chapters',
            description: 'Loaded via ajax/chapters.',
            image: 'https://madara.example/chapters-ajax.png',
            chapters: [1, 2, 3, 4, 5]
        })
        await verifyFollowAndScrape({
            server,
            api,
            series,
            expectedHost: 'madara.example',
            initialNumbers: ['5', '4', '3', '2', '1'],
            nextChapter: 6,
            expectMeta: true
        })
        expect(sites.madara.requests).toContain('/wp-admin/admin-ajax.php')
        expect(sites.madara.requests.some((req) => req.includes('/manga/chapters-ajax/ajax/chapters'))).toBe(true)
    })

    test('fanfox with adult cookie, volumes, and cover/description', async ({ server, api, sites }) => {
        await server.start({ accounts: [createAccount()] })
        const series = sites.fanfox.addSeries({
            slug: 'fox-tale',
            description: 'A FanFox story.',
            image: 'https://fanfox.net/cover.jpg',
            chapters: [
                { number: 1, age: 2 * DAY },
                { number: 12, volume: 3, age: HOUR }
            ]
        })
        const { source, updated } = await verifyFollowAndScrape({
            server,
            api,
            series,
            expectedHost: 'fanfox.net',
            initialNumbers: ['12 (Vol. 3)', '1'],
            nextChapter: { number: 13, volume: 3 },
            expectedNext: '13 (Vol. 3)',
            expectMeta: true
        })
        expect(sites.fanfox.lastHeaders.cookie).toContain('isAdult=1')
        expect(updated.find(({ chapter }) => chapter === '12 (Vol. 3)').id).toBe(`fanfox.net--${source.id}--12Vol.3`)
    })

    test('covers from fmcdn.mfcdn.net are not used', async ({ server, api, sites }) => {
        await server.start({ accounts: [createAccount()] })
        const series = sites.fanfox.addSeries({
            slug: 'fox-cover',
            description: 'A FanFox story.',
            image: 'https://fmcdn.mfcdn.net/store/manga/1/cover.jpg',
            chapters: [1, 2]
        })
        const source = await api.follow(series.source)
        const { lastModified } = await api.account()
        await server.scrape()
        // a request to this host would make the test fail
        expect(await api.account()).toMatchObject({ lastModified, sources: [{ id: source.id, description: '', imageUrl: '' }] })
    })

    test('mangadex with pagination, English filter, dedup, and cover/description', async ({ server, api, sites }) => {
        await server.start({ accounts: [createAccount()] })
        const chapters = Array.from({ length: 102 }, (_, index) => ({
            number: index + 1,
            age: (105 - index) * HOUR
        }))
        const series = sites.mangadex.addSeries({
            slug: 'dex-hero',
            description: 'A MangaDex adventure.',
            coverFileName: 'dex-hero.jpg',
            chapters,
            extraFeedItems: [
                // Non-English chapter should be ignored
                { id: 'fr-ch', type: 'chapter', attributes: { chapter: '999', translatedLanguage: 'fr', publishAt: new Date().toISOString() } },
                // Duplicate English chapter 1 should be deduplicated
                { id: 'dup-ch-1', type: 'chapter', attributes: { chapter: '1', translatedLanguage: 'en', publishAt: new Date().toISOString() } }
            ]
        })
        const source = await api.follow(series.source)
        const initial = await api.chapters(source.id)
        expect(initial).toHaveLength(102)
        expect(initial.some(({ chapter }) => chapter === '999')).toBe(false)
        expect(initial.find(({ chapter }) => chapter === '102').url).toBe('https://mangadex.org/chapter/dex-hero-ch-102/1')
        expect(sites.mangadex.requests.some((req) => req.includes('offset=100'))).toBe(true)

        await expect.poll(async () => (await api.account()).sources[0]).toMatchObject({
            description: 'A MangaDex adventure.',
            imageUrl: expect.stringMatching(/^\/images\/img_.*\.png$/)
        })

        // later runs only read the newest chapters
        const before = sites.mangadex.requests.length
        series.addChapter(103)
        await server.scrape()
        expect((await api.chapters(source.id)).map(({ chapter }) => chapter)).toContain('103')
        await server.scrape()
        expect(sites.mangadex.requests.slice(before)).toHaveLength(3)

        // a replaced older chapter is found at the latest after 6 hours
        series.chapters.find(({ number }) => number === 50).id = 'new-translation'
        await server.advance(6 * HOUR)
        await server.scraped()
        expect((await api.chapters(source.id)).find(({ chapter }) => chapter === '50').url).toBe('https://mangadex.org/chapter/new-translation/1')

        const storedUrls = await server.readDbFlushed('urls')
        expect(Object.values(storedUrls).filter(({ sourceId }) => sourceId === source.id)).toHaveLength(103)
    })

    test('genkan series parser with cover and description', async ({ server, api, sites }) => {
        await server.start({ accounts: [createAccount()] })
        const series = sites.genkan.addSeries({
            slug: '101-dungeon-lord',
            description: 'A Genkan dungeon story.',
            image: '/covers/dungeon.png',
            chapters: [{ number: 1, age: 2 * DAY }, { number: 2, age: HOUR }]
        })
        await verifyFollowAndScrape({
            server,
            api,
            series,
            expectedHost: 'genkan.example',
            initialNumbers: ['2', '1'],
            nextChapter: 3,
            expectMeta: true
        })
    })

    test('webtoon RSS parser with cover and description', async ({ server, api, sites }) => {
        await server.start({ accounts: [createAccount()] })
        const series = sites.webtoon.addSeries({
            slug: 'tower-story',
            description: 'A Webtoons fantasy.',
            image: 'https://www.webtoons.com/cover.jpg',
            chapters: [{ number: 1, age: 2 * DAY }, { number: 2, age: HOUR }]
        })
        await verifyFollowAndScrape({
            server,
            api,
            series,
            expectedHost: 'webtoons.com',
            initialNumbers: ['2', '1'],
            nextChapter: 3,
            expectMeta: true
        })
    })

    test('reaper series can not be followed, the site is not supported anymore', async ({ server, api, sites }) => {
        await server.start({ accounts: [createAccount()] })
        const series = sites.reaper.addSeries({ slug: 'reaper-lord', chapters: [1, 2] })
        expect((await api.post('/sources', series.source)).status).toBe(500)
        expect((await api.get('/sources')).payload).toEqual([])
        expect(sites.reaper.requests).toEqual([])
    })

    for (const [siteName, host, slug] of [
        ['mangastream', 'mangastream.example', 'stream-sage'],
        ['mangagalaxy', 'mangagalaxy.example', 'galaxy-knight'],
        ['flame', 'flame.example', 'flame-emperor'],
        ['asura', 'asurascans.com', 'asura-blade']
    ]) {
        test(`${siteName} front page parser`, async ({ server, api, sites }) => {
            await server.start({ accounts: [createAccount()] })
            const series = sites[siteName].addSeries({
                slug,
                chapters: [{ number: 1, age: 2 * DAY }, { number: 2, age: HOUR }]
            })
            await verifyFollowAndScrape({
                server,
                api,
                series,
                expectedHost: host,
                initialNumbers: ['2', '1'],
                nextChapter: 3
            })
        })
    }
})
