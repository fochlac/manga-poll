const { test, expect, ACCOUNT, DAY, HOUR, createAccount, createChapter, createSource } = require('../support')

test.describe('admin source management', () => {
    test('requires admin password for edit, delete, and blacklist', async ({ server, api }) => {
        const src = createSource('admin11111')
        await server.start({ sources: [src] })

        const badHeaders = [{}, { authentication: 'wrong-password' }]
        for (const headers of badHeaders) {
            expect(await api.put(`/sources/${src.id}`, { title: 'Hacked', url: src.url }, headers)).toEqual({
                status: 401,
                body: { valid: false },
                payload: undefined
            })
            expect(await api.delete(`/sources/${src.id}`, headers)).toEqual({
                status: 401,
                body: { valid: false },
                payload: undefined
            })
            expect(await api.post('/stats/warnings/blacklist', { message: 'x' }, headers)).toEqual({
                status: 401,
                body: { valid: false },
                payload: undefined
            })
        }
        expect((await api.get('/sources')).payload).toEqual([src])
    })

    test('PUT /api/sources/:id edits title and url, fetches chapters, and bumps account lastModified', async ({ server, api, sites }) => {
        await server.start({ accounts: [createAccount()] })
        const oldSeries = sites.madara.addSeries({ slug: 'old-slug', title: 'Old Title', chapters: [1, 2, 3, 4, 5] })
        const newSeries = sites.madara.addSeries({ slug: 'new-slug', title: 'New Title', chapters: [1, 2, 3, 4, 5, 6] })
        const source = await api.follow(oldSeries.source)
        const beforeMod = (await api.account()).lastModified

        // Unknown id -> 400; missing field -> 500
        expect(await api.put('/sources/missing111', { title: 'X', url: newSeries.url }, api.adminHeaders())).toEqual({
            status: 400,
            body: { valid: false, payload: 'Bad Request' },
            payload: 'Bad Request'
        })
        expect(await api.put(`/sources/${source.id}`, { title: 'Only Title' }, api.adminHeaders())).toEqual({
            status: 500,
            body: { valid: false, payload: 'Internal Server Error' },
            payload: 'Internal Server Error'
        })

        // Edit to point to newSeries (keep mangaId from original source on page so parseMadaraPage matches)
        newSeries.mangaId = source.mangaId
        const edited = await api.put(`/sources/${source.id}`, { title: 'New Title', url: newSeries.url }, api.adminHeaders())
        expect(edited.status).toBe(200)
        expect(edited.payload).toMatchObject({
            id: source.id,
            title: 'New Title',
            url: newSeries.url,
            type: 'madara',
            mangaId: source.mangaId
        })
        expect((await api.chapters(source.id)).map(({ chapter }) => chapter)).toContain('6')
        expect((await api.account()).lastModified).toBeGreaterThan(beforeMod)
    })

    test('DELETE /api/sources/:id removes source, chapters, and account references while keeping cover file', async ({ server, api, sites }) => {
        await server.start({ accounts: [createAccount()] })
        const series = sites.madara.addSeries({
            slug: 'to-delete',
            description: 'Soon deleted.',
            image: 'https://madara.example/delete-cover.png',
            chapters: [1, 2, 3, 4, 5]
        })
        const source = await api.follow(series.source)
        await expect.poll(async () => (await api.account()).sources[0].imageUrl).toMatch(/^\/images\/img_/)
        const { imageUrl } = (await api.account()).sources[0]
        const beforeMod = (await api.account()).lastModified

        expect(await api.delete('/sources/missing111', api.adminHeaders())).toEqual({
            status: 400,
            body: { valid: false, payload: 'Bad Request' },
            payload: 'Bad Request'
        })

        const del = await api.delete(`/sources/${source.id}`, api.adminHeaders())
        expect(del).toEqual({ status: 200, body: { valid: true, payload: source.id }, payload: source.id })
        expect(await api.followed()).toEqual([])
        expect((await api.account()).lastModified).toBeGreaterThan(beforeMod)
        expect(await api.chapters(source.id)).toEqual([])
        // also without the filter, which would hide chapters without a source
        expect((await api.post('/urls/fetch', { date: 1, limit: 100 })).payload).toEqual([])
        // Cover stays served from /images
        expect((await api.raw('GET', imageUrl)).status).toBe(200)

        const storedSources = await server.readDbFlushed('sources')
        const storedUrls = server.readDb('urls')
        expect(storedSources[source.id]).toBeUndefined()
        expect(Object.values(storedUrls).some(({ sourceId }) => sourceId === source.id)).toBe(false)
    })
})

test.describe('stats, warnings, and blacklist', () => {
    test('GET /api/stats/users tracks distinct anon and linked users across daily window and allTime', async ({ server, api }) => {
        await server.start()

        await api.get('/sources', { msuid: 'anon_user_1' })
        await api.get('/sources', { msuid: 'anon_user_1' })
        await api.get('/sources', { msuid: 'anon_user_2' })
        await api.get('/sources', { msuid: ACCOUNT.key })

        const res = await api.get('/stats/users', { msuid: '' })
        expect(res.status).toBe(200)
        expect(res.body).toEqual({
            valid: true,
            payload: {
                daily: { anon: 2, linked: 1 },
                allTime: { anon: 2, linked: 1 }
            }
        })

        // Advance 25 hourly buckets so daily empties while allTime retains historical users
        for (let i = 0; i < 25; i++) {
            await server.advance(HOUR)
        }
        const afterDay = await api.get('/stats/users', { msuid: '' })
        expect(afterDay.payload).toEqual({
            daily: { anon: 0, linked: 0 },
            allTime: { anon: 2, linked: 1 }
        })
    })

    test('GET /api/stats/sources and /api/sources/hosts expose exact fields used by stats page and clients', async ({ server, api }) => {
        const stableSrc = createSource('stable1111')
        const unstableSrc = createSource('unstab1111', {
            type: 'genkan',
            url: 'https://genkan.example/comics/one',
            mangaId: '2001'
        })
        const stableChapters = Array.from({ length: 11 }, (_, i) => createChapter(stableSrc, i + 1, { age: (12 - i) * HOUR }))
        const unstableChapter = createChapter(unstableSrc, 1, { age: HOUR })
        await server.start({
            sources: [stableSrc, unstableSrc],
            chapters: [...stableChapters, unstableChapter]
        })

        const statsRes = await api.get('/stats/sources')
        expect(statsRes.status).toBe(200)
        const madaraStats = statsRes.payload['madara.example']
        // Exact fields read by src/web/stats/render-stats.js & warning-dialog.js
        expect(madaraStats).toMatchObject({
            latest: stableChapters[10].created,
            type: 'madara',
            count: 11,
            url: 'https://madara.example',
            warnings: {},
            chapterWarnings: {},
            failureRate: { week: 0, day: 0, hour: 0 },
            sources: {
                [stableSrc.id]: {
                    id: stableSrc.id,
                    title: stableSrc.title,
                    url: stableSrc.url,
                    created: stableSrc.created,
                    latest: stableChapters[10].created,
                    count: 11,
                    warnings: {}
                }
            }
        })

        // Host list classifies >10 chapters with 0% failure as stable, <=10 chapters as unstable
        await expect.poll(async () => (await api.get('/sources/hosts')).payload.stable.length).toBe(1)
        const hosts = (await api.get('/sources/hosts')).payload
        expect(hosts.stable.map(({ name }) => name)).toEqual(['madara.example'])
        expect(hosts.unstable.map(({ name }) => name)).toEqual(['genkan.example'])
    })

    test('hosts with 10 chapters or 10% failures per week are unstable', async ({ server, api, sites }) => {
        const hour = `${new Date().toISOString().slice(0, 14)}00`
        const createHost = (name, chapterCount, warningCount) => {
            const source = createSource(name.padEnd(10, '1'), { url: `https://${name}.example/manga/a/` })
            return {
                source,
                chapters: Array.from({ length: chapterCount }, (_, index) => createChapter(source, index + 1, { age: HOUR })),
                warnings: [`${name}.example`, { warnings: { [hour]: { count: warningCount, warnings: ['Err'] } }, chapterWarnings: {} }]
            }
        }
        const series = sites.madara.addSeries({ slug: 'few-story', chapters: Array.from({ length: 10 }, (_, index) => index + 1) })
        // A week has 2016 to 2304 periods of 5 minutes. They are used for this limit, independent of the displayed rate.
        const hosts = [createHost('few', 10, 0), createHost('enough', 11, 0), createHost('working', 11, 190), createHost('failing', 11, 240)]
        await server.start({
            sources: hosts.map(({ source }) => source),
            chapters: hosts.flatMap(({ chapters }) => chapters),
            warnings: Object.fromEntries(hosts.map(({ warnings }) => warnings)),
            accounts: [createAccount()]
        })
        const getNames = async () => {
            const { stable, unstable } = (await api.get('/sources/hosts')).payload
            return [stable, unstable].map((list) => list.map(({ name }) => name).sort())
        }
        await expect.poll(getNames).toEqual([['enough.example', 'working.example'], ['failing.example', 'few.example']])

        // the list changes with new chapters
        await api.follow(series.source)
        await expect.poll(getNames).toEqual([['enough.example', 'working.example'], ['failing.example', 'few.example', 'madara.example']])
        series.addChapter(11)
        await server.scrape()
        await expect.poll(getNames).toEqual([['enough.example', 'madara.example', 'working.example'], ['failing.example', 'few.example']])
    })

    test('records host and chapter warnings, respects blacklist, and cleans old/deprecated warnings', async ({ server, api, sites }) => {
        const now = Date.now()
        const oldDay = `${new Date(now - 10 * DAY).toISOString().slice(0, 14)}00`
        const threeDaysAgoA = `${new Date(now - 3 * DAY).toISOString().slice(0, 11)}10:00`
        const threeDaysAgoB = `${new Date(now - 3 * DAY).toISOString().slice(0, 11)}15:00`
        const mergedDay = `${new Date(threeDaysAgoA).toISOString().slice(0, 11)}00:00`

        const series = sites.madara.addSeries({ slug: 'warn-story', chapters: [1, 2, 3, 4, 5] })
        const seededSource = { id: 'warn111111', created: 1, ...series.source }
        await server.start({
            sources: [seededSource],
            accounts: [createAccount({ sources: ['warn111111'] })],
            warnings: {
                'deprecated.example': { warnings: { [threeDaysAgoA]: { count: 2, warnings: ['Old host'] } }, chapterWarnings: {} },
                'madara.example': {
                    warnings: {
                        [oldDay]: { count: 5, warnings: ['Too old'] },
                        [threeDaysAgoA]: { count: 2, warnings: ['Earlier'] },
                        [threeDaysAgoB]: { count: 3, warnings: ['Later'] }
                    },
                    chapterWarnings: {}
                }
            }
        })
        await server.scraped()

        // Cleanup ran at startup: deprecated host and >8-day warnings removed, >2-day hours merged into day bucket
        const afterCleanup = (await api.get('/stats/sources')).payload
        expect(afterCleanup['deprecated.example']).toBeUndefined()
        expect(afterCleanup['madara.example'].warnings[oldDay]).toBeUndefined()
        expect(afterCleanup['madara.example'].warnings[mergedDay].count).toBe(5)

        // Trigger a chapter warning (unavailable Madara chapter) and a host warning (empty site)
        series.addChapter({ number: 6, available: false })
        await server.scrape()
        // Empty page triggers host warning
        sites.madara.mode = 'empty'
        await server.scrape()

        const warningsDb = await server.readDbFlushed('warnings')
        const madaraEntry = warningsDb['madara.example']
        const chKeys = Object.keys(madaraEntry.chapterWarnings)
        // stored per source, the message contains the chapter
        expect(chKeys).toEqual(['madara.example--warn111111--'])
        expect(Object.values(madaraEntry.chapterWarnings[chKeys[0]])[0].warnings[0]).toContain('Warn Story - Chapter 6')
        const hostBucket = Object.values(madaraEntry.warnings).find(({ warnings }) =>
            warnings.some((msg) => msg.includes('Recieved empty URL-List'))
        )
        expect(hostBucket.count).toBeGreaterThanOrEqual(1)
        const exactMessage = hostBucket.warnings.find((msg) => msg.includes('Recieved empty URL-List'))

        // Restart, blacklist the exact message, and verify count does not increase on another empty scrape
        await server.start()
        await server.scraped()
        expect((await api.post('/stats/warnings/blacklist', {}, api.adminHeaders())).status).toBe(400)
        const blRes = await api.post('/stats/warnings/blacklist', { message: exactMessage }, api.adminHeaders())
        expect(blRes).toEqual({ status: 200, body: { valid: true, payload: { [exactMessage]: true } }, payload: { [exactMessage]: true } })

        const countBefore = Object.values((await server.readDbFlushed('warnings'))['madara.example'].warnings)
            .reduce((sum, entry) => sum + entry.count, 0)
        await server.start()
        await server.scraped()
        const countAfter = Object.values((await server.readDbFlushed('warnings'))['madara.example'].warnings)
            .reduce((sum, entry) => sum + entry.count, 0)
        expect(countAfter).toBe(countBefore)
    })

    test('reduces many stored warnings to a few examples without changing their number', async ({ server, api }) => {
        const src = createSource('many111111')
        const other = createSource('other11111')
        const hours = [1, 2, 3].map((age) => `${new Date(Date.now() - 4 * DAY).toISOString().slice(0, 11)}0${age}:00`)
        const day = `${hours[0].slice(0, 11)}00:00`
        const createWarnings = (source, number) => [
            `madara.example--${source.id}--${number}`,
            Object.fromEntries(hours.map((hour) => [hour, { count: 7, warnings: [`${source.title} ${number} ${hour}`, 'Same message'] }]))
        ]
        await server.start({
            sources: [src, other],
            warnings: {
                'madara.example': {
                    warnings: { [hours[0]]: { count: 1000, warnings: Array.from({ length: 100 }, (_, i) => `Host ${i}`) } },
                    chapterWarnings: Object.fromEntries([
                        ...Array.from({ length: 50 }, (_, number) => createWarnings(src, number)),
                        createWarnings(other, 1)
                    ])
                }
            }
        })
        const stats = (await api.get('/stats/sources')).payload['madara.example']
        expect(Object.keys(stats.warnings)).toEqual([day])
        expect(stats.warnings[day].count).toBe(1000 + 51 * 3 * 7)
        expect(stats.chapterWarnings[day].count).toBe(51 * 3 * 7)
        expect(stats.sources[src.id].warnings).toEqual({ [day]: 50 * 3 * 7 })
        expect(stats.sources[other.id].warnings).toEqual({ [day]: 3 * 7 })

        const stored = (await server.readDbFlushed('warnings'))['madara.example']
        expect(stored.warnings[day].warnings).toHaveLength(20)
        expect(Object.keys(stored.chapterWarnings)).toEqual([`madara.example--${src.id}--`, `madara.example--${other.id}--`])
        expect(stored.chapterWarnings[`madara.example--${src.id}--`][day].warnings).toHaveLength(3)
    })

    test('weekly failure rate should be based on 10-minute scrape intervals, not 5-minute intervals', async ({ server, api }) => {
        const src = createSource('rate111111')
        const hourKey = `${new Date().toISOString().slice(0, 14)}00`
        await server.start({
            sources: [src],
            warnings: {
                'madara.example': {
                    warnings: { [hourKey]: { count: 100, warnings: ['Err'] } },
                    chapterWarnings: {}
                }
            }
        })
        const { failureRate } = (await api.get('/stats/sources')).payload['madara.example']
        // With 10-min intervals: 100 / (1008 + dayFetches) is in (0.085, 0.10). Current 5-min bug gives < 0.05.
        expect(failureRate.week).toBeGreaterThan(0.08)
    })
})
