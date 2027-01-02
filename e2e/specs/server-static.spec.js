const http = require('http')
const { test, expect, ACCOUNT, createAccount } = require('../support')

test('pages of the web app and unknown addresses', async ({ server, api, request }) => {
    await server.start()
    const startPage = await (await request.get(server.url)).text()
    expect(startPage).toContain('<html')
    expect((await request.get(`${server.url}/stats.html`)).status()).toBe(200)
    expect(await (await request.get(`${server.url}/some/page`)).text()).toBe(startPage)
    // the service worker of the web app would store the start page instead of the missing file
    expect((await request.get(`${server.url}/old.js`)).status()).toBe(404)

    expect(await api.get('/unknown')).toMatchObject({ status: 404, body: { valid: false } })
    // clients notice missing endpoints by an answer without JSON
    expect(await api.post('/unknown', {})).toMatchObject({ status: 404, body: expect.any(String) })
})

test('account keys are not written to the log', async ({ server, api, request }) => {
    await server.start({ accounts: [createAccount()] })
    await api.get(`/links/${ACCOUNT.key}`, { msuid: ACCOUNT.key })
    await api.sync([{ type: 'read', id: 'a' }])
    await request.get(`${server.url}/unknown/page?link=${ACCOUNT.key}`)
    expect(server.log).toContain(`/api/links/<account ${ACCOUNT.id}>/sync`)
    expect(server.log).not.toContain(ACCOUNT.key)
})

test('series and covers are never loaded from internal addresses, and only images are stored', async ({ server, api, sites, request }) => {
    const requests = []
    const internal = http.createServer((req, res) => {
        requests.push(req.url)
        res.end()
    })
    await new Promise((resolve) => internal.listen(0, '127.0.0.1', resolve))
    const internalUrl = `http://127.0.0.1:${internal.address().port}/`

    await server.start({ accounts: [createAccount()] })
    expect((await api.post('/sources', { title: 'Internal', url: internalUrl, mangaId: '1', type: 'madara' })).status).toBe(500)
    expect((await api.post('/sources', { title: 'Old', url: 'https://reaperscans.com/series/old', mangaId: 'old', type: 'reaper' })).status).toBe(500)
    expect((await api.get('/sources')).payload).toEqual([])

    sites.madara.answers['/redirect.png'] = (res) => res.writeHead(302, { location: internalUrl }).end()
    sites.madara.answers['/script.png'] = (res) => res.writeHead(200, { 'content-type': 'image/png' }).end('<script>alert(1)</script>')
    const images = { internal: internalUrl, redirect: 'https://madara.example/redirect.png', script: 'https://madara.example/script.png', valid: 'https://madara.example/cover.png' }
    for (const [slug, image] of Object.entries(images)) {
        await api.follow(sites.madara.addSeries({ slug, image, description: 'About.', chapters: [1] }).source)
    }
    // the description is stored together with the result of the cover
    await expect.poll(async () => (await api.account()).sources.map(({ description }) => description)).toEqual(Array(4).fill('About.'))
    const imageUrls = (await api.account()).sources.map(({ imageUrl }) => imageUrl)
    expect(imageUrls).toEqual(['', '', '', expect.stringMatching(/^\/images\/img_.*\.png$/)])
    expect(sites.madara.requests).toContain('/redirect.png')
    expect(requests).toEqual([])
    internal.close()

    const cover = await request.get(server.url + imageUrls[3])
    expect(cover.headers()).toMatchObject({ 'content-type': 'image/png', 'x-content-type-options': 'nosniff', 'content-security-policy': 'default-src \'none\'; sandbox' })
})
