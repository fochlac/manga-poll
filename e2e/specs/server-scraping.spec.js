const { test, expect, ACCOUNT, DAY, HOUR, createAccount } = require('../support')

test.describe('scheduled scraping', () => {
    test('keeps created stable, updates changed chapter url and source title, and keeps removed chapters', async ({ server, api, sites }) => {
        await server.start({ accounts: [createAccount()] })
        const series = sites.madara.addSeries({
            slug: 'chronicle',
            title: 'Chronicle',
            chapters: [1, 2, 3, 4, 5]
        })
        const source = await api.follow(series.source)
        const initialCh1 = (await api.chapters(source.id)).find(({ chapter }) => chapter === '1')
        const beforeMod = (await api.account()).lastModified

        // Subsequent scrape with no changes keeps created identical
        await server.scrape()
        expect((await api.chapters(source.id)).find(({ chapter }) => chapter === '1').created).toBe(initialCh1.created)

        // Change chapter 1 URL, change series title, remove chapter 2
        const ch1Entry = series.chapters.find(({ number }) => number === 1)
        ch1Entry.url = `${sites.madara.baseUrl}/manga/${series.slug}/ch-1/`
        series.removeChapter(2)
        series.title = 'Chronicle Reborn'
        await server.scrape()

        // Add decimal chapter 5.5 on the following run (note: chapters found in the same run as a title change
        // still get the worker's pre-run source title, while subsequent runs use the updated title)
        series.addChapter({ number: 5.5, age: HOUR })
        await server.scrape()

        const chapters = await api.chapters(source.id)
        const updatedCh1 = chapters.find(({ chapter }) => chapter === '1')
        const removedCh2 = chapters.find(({ chapter }) => chapter === '2')
        const decimalCh = chapters.find(({ chapter }) => chapter === '5.5')

        expect(updatedCh1.url).toBe(`${sites.madara.baseUrl}/manga/${series.slug}/ch-1/`)
        expect(updatedCh1.created).toBe(initialCh1.created)
        // Old chapters keep the title from when they were found
        expect(updatedCh1.title).toBe('Chronicle')
        // Removed chapters stay stored
        expect(removedCh2).toBeDefined()
        // Decimal chapter is stored with the updated series title
        expect(decimalCh).toMatchObject({ chapter: '5.5', title: 'Chronicle Reborn' })
        // Source title update marks following accounts as changed
        const account = await api.account()
        expect(account.sources[0].title).toBe('Chronicle Reborn')
        expect(account.lastModified).toBeGreaterThan(beforeMod)
    })

    test('drops unavailable Madara chapter until published and skips check for 5+ new chapters', async ({ server, api, sites }) => {
        await server.start({ accounts: [createAccount()] })
        const series = sites.madara.addSeries({
            slug: 'delayed-story',
            chapters: [1, 2, 3, 4, 5]
        })
        // 5 initial chapters skip individual chapter page checks
        const source = await api.follow(series.source)
        expect(sites.madara.requests.some((req) => req.includes('/chapter-'))).toBe(false)

        // Add chapter 6 that is not published yet (no #wp-manga-current-chap or #image-0/#image-1)
        series.addChapter({ number: 6, available: false })
        await server.scrape()
        expect(sites.madara.requests).toContain('/manga/delayed-story/chapter-6/')
        expect((await api.chapters(source.id)).map(({ chapter }) => chapter)).not.toContain('6')

        // Once chapter 6 becomes available, next run stores it
        series.chapters[0].available = true
        await server.scrape()
        expect((await api.chapters(source.id)).map(({ chapter }) => chapter)).toContain('6')
    })

    test('scrapes only sources of accounts active within 7 days and skips unfollowed sources', async ({ server, api, sites }) => {
        const active = sites.madara.addSeries({ slug: 'active-story', chapters: [1, 2, 3, 4, 5] })
        const unfollowed = sites.madara.addSeries({ slug: 'orphan-story', chapters: [1, 2, 3, 4, 5] })
        await server.start({
            sources: [
                { id: 'active1111', created: 1, ...active.source },
                { id: 'orphan1111', created: 1, ...unfollowed.source }
            ],
            accounts: [createAccount({ sources: ['active1111'], lastSeen: Date.now() - 6 * DAY })]
        })
        await server.scraped()
        expect(sites.madara.requests).toContain('/manga/active-story/')
        expect(sites.madara.requests).not.toContain('/manga/orphan-story/')

        // After 2 more days without activity (8 days total), active-story stops being scraped
        await server.advance(2 * DAY)
        active.addChapter(6)
        const countBefore = sites.madara.requests.length
        await server.scrape()
        expect(sites.madara.requests.slice(countBefore)).toEqual([])
        expect((await api.chapters('active1111')).map(({ chapter }) => chapter)).not.toContain('6')

        // Client activity updates lastSeen and resumes scraping
        await api.get(`/links/${ACCOUNT.key}`)
        await server.scrape()
        expect((await api.chapters('active1111')).map(({ chapter }) => chapter)).toContain('6')
        expect(sites.madara.requests).not.toContain('/manga/orphan-story/')
    })

    test('ENVM=DEV scrapes inactive accounts too but still skips unfollowed sources', async ({ server, sites }) => {
        const inactive = sites.madara.addSeries({ slug: 'sleeping-story', chapters: [1, 2, 3, 4, 5] })
        const unfollowed = sites.madara.addSeries({ slug: 'nobody-follows', chapters: [1, 2, 3, 4, 5] })
        await server.start({
            sources: [
                { id: 'sleep11111', created: 1, ...inactive.source },
                { id: 'nobody1111', created: 1, ...unfollowed.source }
            ],
            accounts: [createAccount({ sources: ['sleep11111'], lastSeen: Date.now() - 30 * DAY })]
        }, { env: { ENVM: 'DEV' } })
        await server.scraped()

        expect(sites.madara.requests).toContain('/manga/sleeping-story/')
        expect(sites.madara.requests).not.toContain('/manga/nobody-follows/')
    })

    test('bug S10: keeps other new Madara chapters when one chapter page returns 404', async ({ server, api, sites }) => {
        // S10 (docs/server.md): a 404 on one new chapter throws in checkNewUrlAvailability and drops all new chapters.
        test.fail()
        await server.start({ accounts: [createAccount()] })
        const series = sites.madara.addSeries({ slug: 'partial-fail', chapters: [1, 2, 3, 4, 5] })
        const source = await api.follow(series.source)

        series.addChapter({ number: 6, available: true })
        series.addChapter({ number: 7, status: 404 })
        await server.scrape()

        expect((await api.chapters(source.id)).map(({ chapter }) => chapter)).toContain('6')
    })

    test('bug S11: picks the most frequent Madara title rather than the least frequent', async ({ server, api, sites }) => {
        // S11 (docs/server.md): parseMadaraPage sorts title counts ascending, so a 1x SEO headline beats a 2x real title.
        test.fail()
        await server.start({ accounts: [createAccount()] })
        const series = sites.madara.addSeries({
            slug: 'seo-story',
            title: 'Real Title',
            rateTitle: 'Real Title',
            ldHeadline: 'Real Title Manga - Read Free Online',
            chapters: [1, 2, 3, 4, 5]
        })
        const source = await api.follow(series.source)
        expect((await api.account()).sources.find(({ id }) => id === source.id).title).toBe('Real Title')
    })

    test('bug S16: does not repeatedly mark accounts changed when cover fails after description is stored', async ({ server, api, sites }) => {
        // S16 (docs/server.md): failed cover blacklists storeImage, but catch() still calls updateSource every run.
        test.fail()
        await server.start({ accounts: [createAccount()] })
        sites.madara.missingImages.push('/missing-cover.png')
        const series = sites.madara.addSeries({
            slug: 'no-cover-story',
            description: 'Has description but broken cover.',
            image: 'https://madara.example/missing-cover.png',
            chapters: [1, 2, 3, 4, 5]
        })
        await api.follow(series.source)
        await expect.poll(async () => (await api.account()).sources[0].description).toBe('Has description but broken cover.')
        const afterFirst = (await api.account()).lastModified

        await server.scrape()
        expect((await api.account()).lastModified).toBe(afterFirst)
    })

    test('bug S25: preserves Madara series URLs with more than two path segments', async ({ server, api, sites }) => {
        // S25 (docs/server.md): parseMadaraPage truncates /en/manga/deep-story/ to /en/manga/.
        test.fail()
        await server.start({ accounts: [createAccount()] })
        const deepUrl = 'https://madara.example/en/manga/deep-story/'
        const series = sites.madara.addSeries({
            slug: 'deep-story',
            url: deepUrl,
            chapters: [1, 2, 3, 4, 5]
        })
        const source = await api.follow(series.source)
        expect((await api.account()).sources.find(({ id }) => id === source.id).url).toBe(deepUrl)
    })
})
