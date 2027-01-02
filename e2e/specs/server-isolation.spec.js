const { test, expect, createAccount, createSource } = require('../support')

test.describe('isolation of failures', () => {
    test('broken, forbidden, cloudflare, and empty sites do not affect healthy sites in the same run', async ({ server, api, sites }) => {
        const healthyMadara = sites.madara.addSeries({ slug: 'healthy-madara', chapters: [1, 2, 3, 4, 5] })
        const healthyFlame = sites.flame.addSeries({ slug: 'healthy-flame', chapters: [1, 2] })
        const downGenkan = sites.genkan.addSeries({ slug: 'down-genkan', chapters: [1] })
        const forbiddenFanfox = sites.fanfox.addSeries({ slug: 'forbidden-fox', chapters: [1] })
        const cloudflareAsura = sites.asura.addSeries({ slug: 'cf-asura', chapters: [1] })
        const emptyStream = sites.mangastream.addSeries({ slug: 'empty-stream', chapters: [1] })

        const sources = [
            { id: 'madara1111', created: 1, ...healthyMadara.source },
            { id: 'flame11111', created: 1, ...healthyFlame.source },
            { id: 'genkan1111', created: 1, ...downGenkan.source },
            { id: 'fanfox1111', created: 1, ...forbiddenFanfox.source },
            { id: 'asura11111', created: 1, ...cloudflareAsura.source },
            { id: 'stream1111', created: 1, ...emptyStream.source }
        ]

        await server.start({
            sources,
            accounts: [createAccount({ sources })]
        })
        await server.scraped()

        sites.genkan.mode = 'down'
        sites.fanfox.mode = 'forbidden'
        sites.asura.mode = 'cloudflare'
        sites.mangastream.mode = 'empty'

        healthyMadara.addChapter(6)
        healthyFlame.addChapter(3)
        await server.scrape()

        expect((await api.chapters('madara1111')).map(({ chapter }) => chapter)).toContain('6')
        expect((await api.chapters('flame11111')).map(({ chapter }) => chapter)).toContain('3')

        const warnings = await server.readDbFlushed('warnings')
        expect(warnings['genkan.example']).toBeDefined()
        expect(warnings['fanfox.net']).toBeDefined()
    })

    test('a hanging Madara site times out without blocking other sites', async ({ server, api, sites }) => {
        const hangingMadara = sites.madara.addSeries({ slug: 'slow-madara', chapters: [1, 2, 3, 4, 5] })
        const healthyGenkan = sites.genkan.addSeries({ slug: 'fast-genkan', chapters: [1, 2] })
        const sources = [
            { id: 'madara1111', created: 1, ...hangingMadara.source },
            { id: 'genkan1111', created: 1, ...healthyGenkan.source }
        ]
        await server.start({ sources, accounts: [createAccount({ sources })] })
        await server.scraped()

        sites.madara.mode = 'hang'
        healthyGenkan.addChapter(3)
        await server.scrape()

        expect((await api.chapters('genkan1111')).map(({ chapter }) => chapter)).toContain('3')
        const warnings = await server.readDbFlushed('warnings')
        expect(warnings['madara.example']).toBeDefined()
    })

    test('a followed source with an unknown parser type should not stop scraping other series', async ({ server, api, sites }) => {
        const healthy = sites.madara.addSeries({ slug: 'good-story', chapters: [1, 2, 3, 4, 5] })
        const unknown = createSource('unknown111', { type: 'leviathan', url: 'https://madara.example/manga/old/' })
        const sources = [unknown, { id: 'madara1111', created: 1, ...healthy.source }]

        await server.start({ sources, accounts: [createAccount({ sources })] })
        await expect.poll(async () => (await api.chapters('madara1111')).length, { timeout: 3000 }).toBe(5)
    })

    test('deleting a source while a scrape is in flight should not crash the server', async ({ server, api, sites }) => {
        await server.start({ accounts: [createAccount()] })
        const series = sites.madara.addSeries({ slug: 'raced-story', chapters: [1, 2, 3, 4, 5] })
        const source = await api.follow(series.source)

        series.title = 'Updated In Flight'
        let holdReached
        let releaseSite
        const reached = new Promise((resolve) => {
            holdReached = resolve
        })
        const release = new Promise((resolve) => {
            releaseSite = resolve
        })
        sites.madara.onRequest = async (req) => {
            if (req.url === '/manga/raced-story/') {
                sites.madara.onRequest = null
                holdReached()
                await release
            }
            return false
        }

        const scrapePromise = server.scrape()
        await reached
        expect((await api.delete(`/sources/${source.id}`, api.adminHeaders())).status).toBe(200)
        releaseSite()
        await scrapePromise.catch(() => null)

        // Server should still be alive and responding
        expect(server.isRunning).toBe(true)
        expect((await api.get('/sources')).status).toBe(200)
        expect(await api.chapters(source.id)).toEqual([])
    })

    test('a hanging non-Madara site should time out without blocking healthy sites', async ({ server, api, sites }) => {
        const hangingGenkan = sites.genkan.addSeries({ slug: 'hang-genkan', chapters: [1] })
        const healthyMadara = sites.madara.addSeries({ slug: 'ok-madara', chapters: [1, 2, 3, 4, 5] })
        const sources = [
            { id: 'genkan1111', created: 1, ...hangingGenkan.source },
            { id: 'madara1111', created: 1, ...healthyMadara.source }
        ]
        sites.genkan.mode = 'hang'
        await server.start({ sources, accounts: [createAccount({ sources })] })

        // Results are stored every 30 seconds while the other site is still pending
        await expect.poll(async () => {
            await server.advance(30 * 1000)
            return (await api.chapters('madara1111')).length
        }).toBe(5)

        await server.scraped()
        const warnings = await server.readDbFlushed('warnings')
        expect(warnings['genkan.example']).toBeDefined()
    })

    test('a dead scraper is noticed at once', async ({ server, api, sites }) => {
        await server.start({ accounts: [createAccount()] })
        const series = sites.madara.addSeries({ slug: 'my-story', chapters: [1, 2, 3, 4, 5] })
        const crashDuringRequest = async () => {
            await new Promise((resolve) => {
                sites.madara.onRequest = async () => {
                    resolve()
                    return true
                }
            })
            await server.crashScraper()
            sites.madara.onRequest = null
        }

        const [{ status }] = await Promise.all([api.post('/sources', series.source), crashDuringRequest()])
        expect(status).toBe(500)
        expect((await api.get('/sources')).payload).toEqual([])

        const source = await api.follow(series.source)
        series.addChapter(6)
        // the run ends, the next one works again
        await Promise.all([server.scrape(), crashDuringRequest()])
        expect(await api.chapters(source.id)).toHaveLength(5)
        await server.scrape()
        expect(await api.chapters(source.id)).toHaveLength(6)
    })
})
