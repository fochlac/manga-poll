const { test, expect, ACCOUNT, WRONG_KEY, UNKNOWN_KEY, DAY, HOUR, createAccount, createSource } = require('../support')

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

    test('rejects data with wrong types and repairs stored data, so one account can\'t stop scraping', async ({ server, api, sites }) => {
        const series = sites.madara.addSeries({ slug: 'victim-story', chapters: [1, 2, 3, 4, 5] })
        await server.start({
            sources: [{ id: 'victim1111', created: 1, ...series.source }],
            accounts: [
                createAccount({ sources: ['victim1111'] }),
                // stored by older versions
                createAccount({ id: OTHER_ACCOUNT.id, pw: OTHER_ACCOUNT.pw, sources: [], hiddenChapters: 'text', hide: 'abc' }),
                { ...createAccount({ id: '1111111111' }), sources: 'not-an-array' }
            ]
        })
        await server.scraped()
        expect((await api.get(`/links/${OTHER_ACCOUNT.key}`)).payload).toMatchObject({ sources: [], hiddenChapters: {}, hide: 0 })

        const before = await api.account()
        for (const data of [
            { sources: 'not-an-array' },
            { sources: { length: 1 } },
            { sources: Array(10001).fill('a') },
            { hiddenChapters: ['a'] },
            { hiddenChapters: 'text' },
            { hide: 'tomorrow' },
            { hide: {} }
        ]) {
            const invalid = { status: 400, body: { valid: false }, payload: undefined }
            expect(await api.post('/links', { sources: [], hiddenChapters: {}, hide: 0, ...data })).toEqual(invalid)
            expect(await api.put(`/links/${ACCOUNT.key}`, data)).toEqual(invalid)
            expect(await api.put(`/links/${UNKNOWN_KEY}`, data)).toEqual(invalid)
        }
        expect(await api.account()).toEqual(before)
        expect((await api.sync([], { key: UNKNOWN_KEY })).status).toBe(404)
        expect((await api.sync([{ type: 'follow', id: 'x'.repeat(501) }])).body).toEqual({ valid: false, reason: 'invalid' })

        // entries which can't be used are dropped
        const created = await api.post('/links', { sources: ['victim1111', null, 5], hiddenChapters: null, hide: '5' })
        expect(created.payload).toMatchObject({ sources: [{ id: 'victim1111' }], hiddenChapters: {}, hide: 5 })

        series.addChapter(6)
        await server.scrape()
        expect((await api.chapters('victim1111')).map(({ chapter }) => chapter)).toContain('6')
    })
})

test.describe('stored accounts', () => {
    test('new accounts and replaced data survive a restart', async ({ server, api }) => {
        const [one, two] = [createSource('one1111111'), createSource('two1111111')]
        await server.start({ sources: [one, two] })
        const { key } = (await api.post('/links', { sources: [one.id], hiddenChapters: { a: true }, hide: 5 })).payload
        await server.restart()
        expect(await api.account(key)).toMatchObject({ key, sources: [{ id: one.id }], hiddenChapters: { a: true }, hide: 5 })

        await api.put(`/links/${key}`, { sources: [two.id], hiddenChapters: { b: true }, hide: 6 })
        // an unknown account is created with its key
        await api.put(`/links/${UNKNOWN_KEY}`, { sources: [one.id], hiddenChapters: {}, hide: 7 })
        await server.restart()
        expect(await api.account(key)).toMatchObject({ key, sources: [{ id: two.id }], hiddenChapters: { b: true }, hide: 6 })
        expect(await api.account(UNKNOWN_KEY)).toMatchObject({ key: UNKNOWN_KEY, sources: [{ id: one.id }], hide: 7 })
    })

    test('an inactive account is active again after sync and PUT', async ({ server, api, sites }) => {
        const series = ['sync', 'put'].map((name) => sites.madara.addSeries({ slug: `${name}-story`, chapters: [1, 2, 3, 4, 5] }))
        const sources = series.map(({ source }, index) => ({ id: `inactive1${index}`, created: 1, ...source }))
        const lastSeen = Date.now() - 8 * DAY
        await server.start({
            sources,
            accounts: [
                createAccount({ sources: [sources[0]], lastSeen }),
                createAccount({ id: OTHER_ACCOUNT.id, pw: OTHER_ACCOUNT.pw, sources: [sources[1]], lastSeen })
            ]
        })
        await server.scraped()
        expect(sites.madara.requests).toEqual([])

        // nothing else is changed
        await api.sync([])
        await api.put(`/links/${OTHER_ACCOUNT.key}`, {})
        await server.restart()
        await server.scraped()
        for (const { id } of sources) {
            expect(await api.chapters(id)).toHaveLength(5)
        }
    })

    test('lastModified increases with each change, also within the same millisecond', async ({ server, api }) => {
        // a time in the future is the same as several changes at once
        const lastModified = Date.now() + HOUR
        await server.start({ accounts: [createAccount({ lastModified })] })
        for (let change = 1; change <= 3; change++) {
            expect((await api.sync([{ type: 'read', id: String(change) }])).body.lastModified).toBe(lastModified + change)
        }
        expect((await api.put(`/links/${ACCOUNT.key}`, { hide: 5 })).payload.lastModified).toBe(lastModified + 4)
    })
})
