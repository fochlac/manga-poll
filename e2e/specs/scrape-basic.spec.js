const { html, escape } = require('../support/sites/html')
const { test, expect, ACCOUNT, DAY, HOUR, createAccount } = require('../support')

const MINUTE = HOUR / 60
const numbers = async (api, { id }) => (await api.chapters(id)).map(({ chapter }) => chapter)
const isAbout = (time, expected) => Math.abs(time - expected) < MINUTE

test('madara: new chapters and changes of a series', async ({ server, api, sites }) => {
    await server.start({ accounts: [createAccount()] })
    const series = sites.madara.addSeries({
        slug: 'my-story',
        description: 'About a story.',
        image: 'https://madara.example/cover.png',
        chapters: [{ number: 1, age: 2 * DAY }, { number: 2, age: HOUR }]
    })
    const source = await api.follow(series.source)
    expect(source).toMatchObject({ title: 'My Story', url: series.url, mangaId: series.mangaId, type: 'madara' })
    // the next client gets the same one
    expect((await api.post('/sources', series.source)).payload.id).toBe(source.id)

    const [second, first] = await api.chapters(source.id)
    expect(second).toMatchObject({ chapter: '2', title: 'My Story', url: series.chapterUrl(2), host: 'madara.example', sourceId: source.id })
    // the release date of the page is used for the first chapters
    expect(isAbout(first.created, Date.now() - 2 * DAY)).toBe(true)
    await expect.poll(async () => (await api.account()).sources[0])
        .toMatchObject({ description: 'About a story.', imageUrl: `/images/img_${source.id}.png` })

    const { lastModified } = await api.account()
    series.title = 'New Title'
    series.chapters[1].url = `${series.url}ch-1/`
    series.addChapter({ number: 3, age: HOUR })
    await server.scrape()
    const [third, , changed] = await api.chapters(source.id)
    // later chapters get the time when they were found, which is 10 minutes ahead because of scrape()
    expect(third).toMatchObject({ chapter: '3', title: 'New Title' })
    expect(isAbout(third.created, Date.now() + 10 * MINUTE)).toBe(true)
    expect(changed).toEqual({ ...first, url: `${series.url}ch-1/` })
    // clients load the new title
    const account = await api.account()
    expect(account.sources[0].title).toBe('New Title')
    expect(account.lastModified).toBeGreaterThan(lastModified)
    // and nothing if there is no change
    await server.scrape()
    expect((await api.account()).lastModified).toBe(account.lastModified)
})

test('madara: chapters which are announced too early are added as soon as they can be read', async ({ server, api, sites }) => {
    await server.start({ accounts: [createAccount()] })
    const series = sites.madara.addSeries({ slug: 'my-story', chapters: [1, 2] })
    const source = await api.follow(series.source)

    series.addChapter(3)
    series.addChapter(4)
    sites.madara.answers['/manga/my-story/chapter-4/'] = (res) => res.end('Not published yet')
    await server.scrape()
    expect(await numbers(api, source)).toEqual(['3', '2', '1'])

    sites.madara.answers = {}
    await server.scrape()
    expect(await numbers(api, source)).toEqual(['4', '3', '2', '1'])
})

test('asura: new and locked chapters are found on the front page', async ({ server, api, sites }) => {
    await server.start({ accounts: [createAccount()] })
    const series = sites.asura.addSeries({ slug: 'sword-king', chapters: [{ number: 1, age: DAY }, { number: 2, age: HOUR, lockedFor: 5 * HOUR }] })
    const source = await api.follow(series.source)
    // the suffix changes regularly, so it isn't stored
    expect(source).toMatchObject({ url: 'https://asurascans.com/comics/sword-king-', mangaId: 'sword-king-' })
    const oldAddress = { ...series.source, url: 'https://asuracomic.net/series/sword-king-a1b2c3d4', mangaId: 'sword-king-a1b2c3d4' }
    expect((await api.post('/sources', oldAddress)).payload.id).toBe(source.id)

    const [locked, free] = await api.chapters(source.id)
    expect(locked).toMatchObject({ chapter: '2', url: series.chapterUrl(2), host: 'asurascans.com' })
    expect(isAbout(locked.lockedUntil, Date.now() + 5 * HOUR)).toBe(true)
    expect(free.lockedUntil).toBeUndefined()

    // released early
    series.chapters[0].lockedUntil = 0
    series.addChapter(3)
    await server.scrape()
    expect(await numbers(api, source)).toEqual(['3', '2', '1'])
    expect((await api.chapters(source.id))[1].lockedUntil).toBe(0)
    // all series are read with a single request per run
    expect(new Set(sites.asura.requests)).toEqual(new Set(['/']))
})

test('asura: a paid chapter of a novel is new again when it becomes free', async ({ server, api, sites }) => {
    const wrap = (values) => [0, Object.fromEntries(Object.entries(values).map(([key, value]) => [key, [0, value]]))]
    const show = (...chapters) => {
        const props = { chapters: [1, chapters.map(([number, date, free]) => wrap({ number, date, free }))], totalChapters: [0, 3] }
        sites.asura.answers['/novels/my-novel'] = (res) => res.end(html(`<astro-island props="${escape(JSON.stringify(props))}"></astro-island>`))
    }
    await server.start({ accounts: [createAccount()] })
    show([1, '3w ago', true], [2, '2w ago', false], [3, '1d ago', false])
    const source = await api.follow({ type: 'asura-novel', title: 'My Novel', mangaId: 'my-novel', url: 'https://asurascans.com/novels/my-novel' })
    expect((await api.chapters(source.id)).map(({ chapter, lockedUntil }) => [chapter, lockedUntil])).toEqual([['3', 8.64e15], ['2', 8.64e15], ['1', undefined]])

    show([1, '3w ago', true], [2, '2w ago', true], [3, '1d ago', false])
    await server.scrape()
    const [freed, paid] = await api.chapters(source.id)
    expect(freed).toMatchObject({ chapter: '2', lockedUntil: 0 })
    expect(isAbout(freed.created, Date.now() + 10 * MINUTE)).toBe(true)
    expect(paid).toMatchObject({ chapter: '3', lockedUntil: 8.64e15 })
})

for (const [broken, healthy] of [['madara', 'asura'], ['asura', 'madara']]) {
    test(`problems of ${broken} don't affect known chapters and other sites`, async ({ server, api, sites }) => {
        await server.start({ accounts: [createAccount()] })
        const series = sites[broken].addSeries({ slug: 'broken-story', chapters: [1] })
        const other = sites[healthy].addSeries({ slug: 'other-story', chapters: [1] })
        const source = await api.follow(series.source)
        const otherSource = await api.follow(other.source)

        series.addChapter(2)
        for (const [index, mode] of ['down', 'forbidden', 'cloudflare', 'empty'].entries()) {
            sites[broken].mode = mode
            other.addChapter(index + 2)
            await server.scrape()
            expect(await numbers(api, source)).toEqual(['1'])
            expect((await numbers(api, otherSource))[0]).toBe(String(index + 2))
        }

        sites[broken].mode = 'ok'
        await server.scrape()
        expect(await numbers(api, source)).toEqual(['2', '1'])
    })
}

test('a scraper that hangs is stopped and the next run works again', async ({ server, api, sites }) => {
    await server.start({ accounts: [createAccount()] })
    const series = sites.madara.addSeries({ slug: 'my-story', chapters: [1] })
    const source = await api.follow(series.source)
    await server.scraped()

    sites.madara.mode = 'hang'
    sites.madara.requests.length = 0
    await server.advance(10 * MINUTE)
    const response = api.post('/sources', sites.madara.addSeries({ slug: 'new-story', chapters: [1] }).source)
    await expect.poll(() => sites.madara.requests).toHaveLength(2)
    await server.advance(HOUR)
    expect((await response).status).toBe(500)
    expect((await api.get('/sources')).payload).toHaveLength(1)

    sites.madara.mode = 'ok'
    series.addChapter(2)
    await server.scrape()
    expect(await numbers(api, source)).toEqual(['2', '1'])
})

test('only series of accounts which were active during the last week are read', async ({ server, api, sites }) => {
    const [active, inactive, unfollowed] = ['active', 'inactive', 'unfollowed'].map((slug) => sites.madara.addSeries({ slug, chapters: [1] }))
    await server.start({
        sources: [active, inactive, unfollowed].map(({ slug, source }) => ({ id: slug, created: 1, ...source })),
        accounts: [
            createAccount({ sources: ['active'], lastSeen: Date.now() - 6 * DAY }),
            createAccount({ id: '1111111111', sources: ['inactive'], lastSeen: Date.now() - 8 * DAY })
        ]
    })
    await server.scraped()
    expect(sites.madara.requests).toEqual(['/manga/active/', '/manga/active/chapter-1/'])

    await server.advance(2 * DAY)
    await server.scraped()
    sites.madara.requests.length = 0
    await server.scrape()
    expect(sites.madara.requests).toEqual([])

    await api.get(`/links/${ACCOUNT.key}`)
    await server.scrape()
    expect(sites.madara.requests).toEqual(['/manga/active/'])
})
