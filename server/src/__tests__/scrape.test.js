/** @jest-environment node */
// Requests of the worker: limits per host, broken sites and Cloudflare.
jest.mock('node-fetch', () => jest.fn())
jest.mock('../utils/timing', () => ({ pause: jest.fn(() => Promise.resolve()) }))
const mockLaunch = jest.fn()
jest.mock('playwright-extra', () => ({ chromium: { use: () => null, launch: (...args) => mockLaunch(...args) } }))
jest.mock('puppeteer-extra-plugin-stealth', () => () => null)

const { Response } = jest.requireActual('node-fetch')
const { Readable } = require('stream')
const createResponse = (body, options) => new Response(Readable.from([Buffer.from(body)]), options)
const CLOUDFLARE = '<html><head><title>Just a moment...</title></head></html>'
const createSource = (id, type, url = `https://site.example/manga/${id}/`) => ({ id, type, url, title: id, mangaId: id })

let fetch, pause

async function scrape (sources, allowBrowser = false) {
    const results = {}
    await require('../schedule-worker/scrape').scrape(sources, {}, allowBrowser, (result) => {
        results[result.sourceId] = result
    })
    return results
}

beforeEach(() => {
    jest.resetModules()
    jest.spyOn(console, 'log').mockImplementation(() => null)
    fetch = require('node-fetch')
    pause = require('../utils/timing').pause
})

afterEach(() => jest.restoreAllMocks())

it('should have a pause between two requests to the same host', async () => {
    fetch.mockImplementation(async () => createResponse('<html></html>'))
    await scrape(['a', 'b', 'c'].map((id) => createSource(id, 'genkan')))
    expect(fetch).toHaveBeenCalledTimes(3)
    const [first, second, third] = pause.mock.calls.map(([delay]) => delay)
    expect(first).toBeLessThanOrEqual(0)
    expect(second).toBeGreaterThan(400)
    expect(third).toBeGreaterThan(second + 400)
})

it('should skip a host after several timeouts, but report every series', async () => {
    const healthy = createSource('healthy', 'genkan', 'https://other.example/comics/healthy')
    fetch.mockImplementation(async (url) => {
        if (url === healthy.url) return createResponse('<html></html>')
        throw Object.assign(new Error('network timeout'), { type: 'request-timeout' })
    })
    const sources = Array.from({ length: 20 }, (_, index) => createSource(`slow${index}`, 'genkan'))
    const results = await scrape([...sources, healthy])

    // up to 3 requests can already be active when the limit is reached
    expect(fetch.mock.calls.filter(([url]) => url !== healthy.url).length).toBeLessThanOrEqual(5)
    sources.forEach(({ id }) => expect(results[id].warnings[0][1]).toMatch(/timeout|doesn't answer/))
    expect(results.healthy.warnings[0][1]).toMatch(/Recieved empty URL-List/)
})

describe('pages behind Cloudflare', () => {
    const PAGE = `<div>
        <a class="series" title="one" href="https://one.example/manga/one/"><h4></h4></a>
        <ul><li><a href="https://one.example/one-chapter-1/">Chapter 1</a><span>1 hour ago</span></li></ul>
    </div>`
    const sources = ['one', 'two'].map((name) => createSource(name, 'mangastream', `https://${name}.example/manga/${name}/`))

    it('should be read with one browser after another', async () => {
        fetch.mockImplementation(async () => createResponse(CLOUDFLARE, { status: 403 }))
        let active = 0
        let maxActive = 0
        mockLaunch.mockReset().mockImplementation(async () => {
            maxActive = Math.max(maxActive, ++active)
            return {
                newPage: async () => ({ goto: async () => null, waitForFunction: async () => null, content: async () => PAGE }),
                close: async () => active--
            }
        })
        const results = await scrape(sources, true)

        expect(mockLaunch).toHaveBeenCalledTimes(2)
        expect([active, maxActive]).toEqual([0, 1])
        expect(results.one.urls).toMatchObject([{ chapter: '1', url: 'https://one.example/one-chapter-1/' }])
    })

    it('should not start a browser in other runs', async () => {
        fetch.mockImplementation(async () => createResponse(CLOUDFLARE, { status: 403 }))
        mockLaunch.mockReset()
        expect(await scrape(sources)).toEqual({})
        expect(mockLaunch).not.toHaveBeenCalled()
    })

    it('should only use browserless for rizzfables', async () => {
        const isBrowserless = (url) => url.includes('browserless')
        fetch.mockImplementation(async (url) => (isBrowserless(url) ? createResponse('{"content":""}') : createResponse(CLOUDFLARE, { status: 403 })))
        mockLaunch.mockReset().mockRejectedValue(new Error('blocked'))
        const results = await scrape(sources, true)
        expect(results.two.warnings).toEqual([['two.example', 'Error fetching frontpage for two.example: blocked']])
        expect(fetch.mock.calls.some(([url]) => isBrowserless(url))).toBe(false)

        await scrape([createSource('rizz', 'mangastream', 'https://rizzfables.com/series/rizz')], true)
        expect(fetch.mock.calls.filter(([url]) => isBrowserless(url))).toHaveLength(1)
    })
})
