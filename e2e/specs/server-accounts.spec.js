const { test, expect, ACCOUNT, WRONG_KEY, UNKNOWN_KEY, createAccount, createSource } = require('../support')

const OTHER_ACCOUNT = { key: '129876534321045', id: '9876543210', pw: '12345' }

test.describe('account keys, delays, and locking', () => {
    test('LINK_FAILURE_DELAY controls delay on wrong, unknown, and malformed keys while sync unknown is immediate', async ({ server, api }) => {
        await server.start({
            sources: [createSource('a')],
            accounts: [createAccount({ sources: ['a'] })]
        }, { env: { LINK_FAILURE_DELAY: '400' }, pauseFactor: 1 })

        // GET wrong pw, GET unknown id, GET malformed key, DELETE wrong pw are all delayed
        for (const call of [
            () => api.get(`/links/${WRONG_KEY}`),
            () => api.get(`/links/${UNKNOWN_KEY}`),
            () => api.get('/links/short'),
            () => api.delete(`/links/${WRONG_KEY}`)
        ]) {
            const start = Date.now()
            expect(await call()).toEqual({ status: 400, body: { valid: false }, payload: undefined })
            expect(Date.now() - start).toBeGreaterThanOrEqual(350)
        }

        // Oddity Q9 (docs/server.md): sync with unknown id returns 404 immediately without delay.
        const start = Date.now()
        expect(await api.sync([], { key: UNKNOWN_KEY })).toMatchObject({
            status: 404,
            body: { valid: false, reason: 'unknown' }
        })
        expect(Date.now() - start).toBeLessThan(350)
    })

    test('requests during the lock extend it, and a valid request does not reset the failure counter', async ({ server, api }) => {
        await server.start({
            sources: [createSource('a')],
            accounts: [
                createAccount({ sources: ['a'] }),
                createAccount({ id: OTHER_ACCOUNT.id, pw: OTHER_ACCOUNT.pw, sources: ['a'] })
            ]
        })

        // Two wrong passwords, then a valid request succeeds but does NOT reset the counter
        expect((await api.get(`/links/${WRONG_KEY}`)).status).toBe(400)
        expect((await api.get(`/links/${WRONG_KEY}`)).status).toBe(400)
        expect((await api.get(`/links/${ACCOUNT.key}`)).status).toBe(200)

        // Third wrong password triggers the 10-second lock
        expect((await api.get(`/links/${WRONG_KEY}`)).status).toBe(400)
        expect((await api.get(`/links/${ACCOUNT.key}`)).status).toBe(400)

        // Other account ID is not affected by the lock
        expect((await api.get(`/links/${OTHER_ACCOUNT.key}`)).status).toBe(200)

        // Trying again after 6s fails AND extends the 10s lock from that request
        await server.advance(6000)
        expect((await api.get(`/links/${ACCOUNT.key}`)).status).toBe(400)

        // 6s later (12s since 3rd failure, 6s since last attempt): still locked!
        await server.advance(6000)
        expect((await api.get(`/links/${ACCOUNT.key}`)).status).toBe(400)

        // 11s without attempts: lock expires
        await server.advance(11000)
        expect((await api.get(`/links/${ACCOUNT.key}`)).status).toBe(200)
    })

    test('lock state is in-memory only and clears after a server restart', async ({ server, api }) => {
        await server.start({
            sources: [createSource('a')],
            accounts: [createAccount({ sources: ['a'] })]
        })
        for (let i = 0; i < 3; i++) {
            expect((await api.get(`/links/${WRONG_KEY}`)).status).toBe(400)
        }
        expect((await api.get(`/links/${ACCOUNT.key}`)).status).toBe(400)

        await server.restart()
        expect((await api.get(`/links/${ACCOUNT.key}`)).status).toBe(200)
    })

    test('bug S2: rejects non-array sources on POST/PUT /api/links without breaking scraping', async ({ server, api, sites }) => {
        // S2 (docs/server.md): non-array sources stored via POST/PUT /api/links crashes getLinkSources in every scrape.
        test.fail()
        const series = sites.madara.addSeries({ slug: 'victim-story', chapters: [1, 2, 3, 4, 5] })
        await server.start({
            sources: [{ id: 'victim1111', created: 1, ...series.source }],
            accounts: [createAccount({ sources: ['victim1111'] })]
        })
        await server.scraped()

        const badPost = await api.post('/links', { sources: 'not-an-array', hiddenChapters: {}, hide: 0 })
        expect(badPost.status).toBe(400)

        series.addChapter(6)
        await server.scrape()
        expect((await api.chapters('victim1111')).map(({ chapter }) => chapter)).toContain('6')
    })
})
