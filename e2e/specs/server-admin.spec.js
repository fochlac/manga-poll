const { test, expect, APP_HOST, DAY, createAccount, createChapter, createSource } = require('../support')

const toDay = (time) => `${new Date(time).toISOString().slice(0, 10)}T00:00`

test('only the admin can edit and delete series', async ({ server, api, sites }) => {
    await server.start({ accounts: [createAccount()] })
    const [series, moved] = ['old-story', 'moved-story'].map((slug, index) => sites.madara.addSeries({ slug, chapters: [index + 1] }))
    const source = await api.follow(series.source)
    const { title, url } = moved

    for (const headers of [{}, { authentication: 'wrong' }]) {
        expect((await api.put(`/sources/${source.id}`, { title, url }, headers)).status).toBe(401)
        expect((await api.delete(`/sources/${source.id}`, headers)).status).toBe(401)
        expect((await api.post('/stats/warnings/blacklist', { message: 'x' }, headers)).status).toBe(401)
    }
    expect((await api.get('/sources')).payload).toMatchObject([{ id: source.id, title: 'Old Story' }])

    const { lastModified } = await api.account()
    expect((await api.put(`/sources/${source.id}`, { title, url }, api.adminHeaders())).payload).toMatchObject({ id: source.id, title, url })
    expect((await api.chapters(source.id)).map(({ url }) => url)).toContain(moved.chapterUrl(2))
    const changed = await api.account()
    expect(changed.lastModified).toBeGreaterThan(lastModified)

    expect((await api.delete(`/sources/${source.id}`, api.adminHeaders())).body).toEqual({ valid: true, payload: source.id })
    // otherwise clients keep the series
    expect((await api.account()).lastModified).toBeGreaterThan(changed.lastModified)
    await server.restart()
    expect((await api.get('/sources')).payload).toEqual([])
    expect(await api.followed()).toEqual([])
    expect(await api.chapters(source.id)).toEqual([])
})

test('statistics and warnings', async ({ server, api, sites }) => {
    const createHost = (name, chapterCount) => {
        const source = createSource(name, { url: `https://${name}.example/manga/a/` })
        return { source, chapters: Array.from({ length: chapterCount }, (_, index) => createChapter(source, index + 1)) }
    }
    const series = sites.madara.addSeries({ slug: 'my-story', chapters: [1] })
    const hosts = [createHost('stable', 11), createHost('few', 10), createHost('failing', 11)]
    const yesterday = toDay(Date.now() - DAY)
    await server.start({
        sources: [{ id: 'mystory', ...series.source }, ...hosts.map(({ source }) => source)],
        chapters: hosts.flatMap(({ chapters }) => chapters),
        accounts: [createAccount({ sources: ['mystory'] })],
        warnings: {
            'failing.example': {
                // the limit is 20% of one fetch every 10 minutes, a week has 1008 to 1152
                warnings: { [yesterday]: { count: 240, warnings: ['Error'] }, [toDay(Date.now() - 10 * DAY)]: { count: 1, warnings: ['Too old'] } },
                // older versions stored them for each chapter
                chapterWarnings: { 'failing.example--failing--1': { [`${yesterday.slice(0, 11)}15:00`]: { count: 5, warnings: ['Error'] } } }
            }
        }
    })
    await server.scraped()
    sites.madara.mode = 'empty'
    await server.scrape()

    const { payload } = await api.get('/stats/sources')
    expect(payload['stable.example']).toMatchObject({ count: 11, type: 'madara', url: 'https://stable.example', warnings: {}, failureRate: { week: 0, day: 0 } })
    expect(Object.values(payload['failing.example'].warnings).map(({ count }) => count)).toEqual([240, 5])
    const [{ count, warnings: [message] }] = Object.values(payload['madara.example'].warnings)
    expect([count, message]).toEqual([1, expect.stringContaining('My Story')])

    const { stable, unstable } = (await api.get('/sources/hosts')).payload
    expect(stable).toEqual([{ name: 'stable.example', url: 'https://stable.example', failureRate: { week: 0, day: 0 } }])
    expect(unstable.map(({ name }) => name).sort()).toEqual(['failing.example', 'few.example', 'madara.example'])

    // hidden warnings aren't counted anymore
    await api.post('/stats/warnings/blacklist', { message }, api.adminHeaders())
    await server.scrape()
    expect(Object.values((await api.get('/stats/sources')).payload['madara.example'].warnings)[0].count).toBe(1)

    await api.get('/sources', { msuid: 'anon_1' })
    expect((await api.get('/stats/users')).payload).toEqual({ daily: { anon: 1, linked: 1 }, allTime: { anon: 1, linked: 1 } })
})

test('the stats page shows foreign text without running it and hides warnings', async ({ server, api, openBrowser }) => {
    const attack = '<img src=x onerror="window.attack=1">"\'><script>window.attack=1</script>'
    // only those can be hidden
    const message = `Invalid url found for ${attack}`
    const source = createSource('attack', { title: attack, url: `https://madara.example/manga/${attack}` })
    await server.start({
        sources: [source, createSource('link', { title: 'Link', url: 'javascript:window.attack=1//.madara.example/' })],
        warnings: { 'madara.example': { warnings: { [toDay(Date.now())]: { count: 2, warnings: [message] } }, chapterWarnings: {} } }
    })
    const page = await (await openBrowser()).openPage(`https://${APP_HOST}/stats.html`)
    const host = page.locator('.host[data-id="madara.example"]')
    await expect(host.locator('.titletext')).toHaveText('madara.example\u00a0(1)')
    await expect(host.locator('.chtitle a')).toContainText(attack)
    await expect(page.locator('a[href^="javascript"]')).toHaveCount(0)

    await host.locator('.title .warning').click()
    await expect(page.locator('#warnings .message')).toContainText(message)
    await expect(page.locator('#stats img, #stats script, #warnings img')).toHaveCount(0)
    expect(await page.evaluate(() => window.attack)).toBeUndefined()

    await page.locator('#warnings .stop').click()
    await page.locator('#passcode-input').fill(server.adminPassword())
    await page.locator('#passcode-button').click()
    await expect(page.locator('#warnings .stop')).toHaveCount(0)
    expect((await api.get('/stats/warnings/blacklist')).payload).toEqual({ [message]: true })
})
