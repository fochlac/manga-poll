const { test, expect, ACCOUNT, DAY, HOUR, createAccount } = require('../support')

const MINUTE = HOUR / 60
const numbers = async (api, source) => (await api.chapters(source.id)).map(({ chapter }) => chapter)

test.describe('madara', () => {
    test('new chapters appear in the API and the popup', async ({ server, api, sites, browser1 }) => {
        await server.start({ accounts: [createAccount()] })
        const series = sites.madara.addSeries({
            slug: 'my-story',
            description: 'About a story.',
            image: 'https://madara.example/cover.png',
            chapters: [{ number: 1, age: 2 * DAY }, { number: 2, age: HOUR }]
        })
        const source = await api.follow(series.source)
        expect(source).toMatchObject({ title: 'My Story', url: series.url, mangaId: series.mangaId, type: 'madara' })
        const chapters = await api.chapters(source.id)
        expect(chapters).toMatchObject([
            { chapter: '2', title: 'My Story', url: series.chapterUrl(2), host: 'madara.example', sourceId: source.id },
            { chapter: '1', title: 'My Story', url: series.chapterUrl(1) }
        ])
        // the release date of the page is used for the first chapters
        expect(Math.abs(Date.now() - 2 * DAY - chapters[1].created)).toBeLessThan(MINUTE)

        await browser1.connect(ACCOUNT.key)
        const popup = await browser1.openPopup()
        await expect.poll(popup.unreadChapters).toEqual(['My Story - Ch. 1'])
        await expect.poll(browser1.badge).toBe('2')

        series.addChapter({ number: 3, age: HOUR })
        await server.scrape()
        expect(await numbers(api, source)).toEqual(['3', '2', '1'])
        // later chapters get the time when they were found, which is 10 minutes ahead because of scrape()
        expect(Math.abs(Date.now() + 10 * MINUTE - (await api.chapters(source.id))[0].created)).toBeLessThan(MINUTE)

        await browser1.runAlarms()
        await expect.poll(browser1.badge).toBe('3')
        await expect.poll(popup.tabBadge).toBe('3')
        await popup.expand('My Story')
        await expect.poll(popup.unreadChapters).toEqual(['My Story - Ch. 3', 'My Story - Ch. 2', 'My Story - Ch. 1'])

        // image and description were stored with the first scrape
        expect((await api.account()).sources[0]).toMatchObject({ description: 'About a story.', imageUrl: expect.stringMatching(/^\/images\/.*\.png$/) })
    })

    for (const mode of ['down', 'forbidden', 'cloudflare', 'empty']) {
        test(`chapters are kept while the site is unavailable: ${mode}`, async ({ server, api, sites }) => {
            await server.start({ accounts: [createAccount()] })
            const series = sites.madara.addSeries({ slug: 'my-story', chapters: [1, 2] })
            const source = await api.follow(series.source)
            series.addChapter(3)

            sites.madara.mode = mode
            const before = sites.madara.requests.length
            await server.scrape()
            expect(sites.madara.requests.length).toBeGreaterThan(before)
            expect(await numbers(api, source)).toEqual(['2', '1'])

            sites.madara.mode = 'ok'
            await server.scrape()
            expect(await numbers(api, source)).toEqual(['3', '2', '1'])
        })
    }

    test('series without an active client are not scraped', async ({ server, sites }) => {
        const active = sites.madara.addSeries({ slug: 'active', chapters: [1] })
        const inactive = sites.madara.addSeries({ slug: 'inactive', chapters: [1] })
        const sources = [active, inactive].map(({ slug, source }) => ({ id: slug, created: 1, ...source }))
        await server.start({
            sources,
            accounts: [
                createAccount({ sources: ['active'], lastSeen: Date.now() - 6 * DAY }),
                createAccount({ id: '1111111111', sources: ['inactive'], lastSeen: Date.now() - 8 * DAY })
            ]
        })
        await server.scraped()
        expect(sites.madara.requests).toContain('/manga/active/')
        expect(sites.madara.requests).not.toContain('/manga/inactive/')
    })
})

test.describe('asura', () => {
    test('new chapters are found on the front page', async ({ server, api, sites }) => {
        await server.start({ accounts: [createAccount()] })
        const series = sites.asura.addSeries({ slug: 'sword-king', chapters: [{ number: 1, age: 2 * DAY }, { number: 2, age: DAY }] })
        const source = await api.follow(series.source)
        // the suffix of the url changes regularly, so it isn't stored
        expect(source).toMatchObject({ url: 'https://asurascans.com/comics/sword-king-', mangaId: 'sword-king-' })
        expect(await api.chapters(source.id)).toMatchObject([
            { chapter: '2', url: series.chapterUrl(2), host: 'asurascans.com' },
            { chapter: '1', url: series.chapterUrl(1) }
        ])

        series.addChapter(3)
        await server.scrape()
        expect(await numbers(api, source)).toEqual(['3', '2', '1'])
        // all series are read with a single request per run
        expect(sites.asura.requests.every((path) => path === '/')).toBe(true)
    })

    test('locked chapters are shown with the remaining time until the lock ends', async ({ server, api, sites, browser1 }) => {
        await server.start({ accounts: [createAccount()] })
        const series = sites.asura.addSeries({
            slug: 'sword-king',
            chapters: [{ number: 1, age: 2 * DAY }, { number: 2, age: HOUR, lockedFor: 5 * HOUR }]
        })
        const source = await api.follow(series.source)
        const [locked, free] = await api.chapters(source.id)
        expect(Math.abs(locked.lockedUntil - Date.now() - 5 * HOUR)).toBeLessThan(MINUTE)
        expect(free.lockedUntil || 0).toBeLessThan(Date.now())

        await browser1.connect(ACCOUNT.key)
        const popup = await browser1.openPopup({ fakeClock: true })
        // listed, but not counted
        await expect.poll(popup.tabBadge).toBe('1')
        await expect.poll(browser1.badge).toBe('1')
        await popup.expand('Sword King')
        await expect(popup.lock('Sword King', 2)).toHaveText(/^(4h 5\dm|5h 00m)$/)
        await expect(popup.lock('Sword King', 1)).toHaveCount(0)

        // opening a locked chapter doesn't mark it as read
        await popup.chapterLink('Sword King', 2).click()
        await popup.page.bringToFront()
        await popup.markRead('Sword King', 1)
        await expect.poll(popup.unreadChapters).toEqual(['Sword King - Ch. 2'])
        await expect.poll(browser1.badge).toBe('')
        await expect.poll(async () => Object.keys((await api.account()).hiddenChapters)).toEqual([free.id])

        // no request to the server is necessary to unlock it
        await server.stop()
        await popup.advance(6 * HOUR)
        await expect(popup.lock('Sword King', 2)).toHaveCount(0)
        await expect.poll(popup.tabBadge).toBe('1')
        await browser1.advance(6 * HOUR)
        await browser1.runAlarms()
        await expect.poll(browser1.badge).toBe('1')
    })

    test('a changed lock is updated', async ({ server, api, sites }) => {
        await server.start({ accounts: [createAccount()] })
        const series = sites.asura.addSeries({ slug: 'sword-king', chapters: [{ number: 1, lockedFor: 5 * HOUR }] })
        const source = await api.follow(series.source)
        expect((await api.chapters(source.id))[0].lockedUntil).toBeGreaterThan(Date.now() + 4 * HOUR)

        // released early
        series.chapters[0].lockedUntil = 0
        await server.scrape()
        expect((await api.chapters(source.id))[0].lockedUntil).toBeLessThan(Date.now())
    })
})
