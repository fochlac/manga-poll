/** @jest-environment node */
// Requests of the worker: limits per host, broken sites and Cloudflare.
jest.mock('node-fetch', () => jest.fn())
jest.mock('../utils/timing', () => ({ pause: jest.fn(() => Promise.resolve()) }))
const mockLaunch = jest.fn()
jest.mock('playwright-extra', () => ({ chromium: { use: () => null, launch: (...args) => mockLaunch(...args) } }))
jest.mock('puppeteer-extra-plugin-stealth', () => () => null)
// jest 26 doesn't pass it to the tests
global.AbortController = require('vm').runInThisContext('AbortController')

const { Response } = jest.requireActual('node-fetch')
const { Readable } = require('stream')
const createResponse = (body, options) => new Response(Readable.from([Buffer.from(body)]), options)
const CLOUDFLARE = '<html><head><title>Just a moment...</title></head></html>'
const createSource = (id, type, url = `https://site.example/manga/${id}/`) => ({ id, type, url, title: id, mangaId: id })

let fetch, scrape, cloudflare, pause

beforeEach(() => {
    jest.resetModules()
    jest.spyOn(console, 'log').mockImplementation(() => null)
    fetch = require('node-fetch')
    pause = require('../utils/timing').pause
    cloudflare = require('../parser/cloudflare')
    scrape = async (sources, stored = {}, options = {}) => {
        const results = {}
        await require('../schedule-worker/scrape').scrape(sources, stored, options, (result) => {
            results[result.sourceId] = result
        })
        return results
    }
})

afterEach(() => jest.restoreAllMocks())

it('should have a pause between two requests to the same host', async () => {
    fetch.mockImplementation(async () => createResponse('<html></html>'))
    await scrape(['a', 'b', 'c'].map((id) => createSource(id, 'genkan')))
    expect(fetch).toHaveBeenCalledTimes(3)
    const delays = pause.mock.calls.map(([delay]) => delay)
    expect(delays).toHaveLength(2)
    expect(delays[0]).toBeGreaterThan(400)
    expect(delays[1]).toBeGreaterThan(delays[0] + 400)
})

it('should skip a host after several timeouts, but report every series', async () => {
    const healthy = createSource('healthy', 'genkan', 'https://other.example/comics/healthy')
    fetch.mockImplementation(async (url) => {
        if (url === healthy.url) return createResponse('<html></html>')
        throw Object.assign(new Error('The user aborted a request.'), { name: 'AbortError' })
    })
    const sources = Array.from({ length: 20 }, (_, index) => createSource(`slow${index}`, 'genkan'))
    const results = await scrape([...sources, healthy])

    // up to 3 requests can already be active when the limit is reached
    expect(fetch.mock.calls.filter(([url]) => url !== healthy.url).length).toBeLessThanOrEqual(5)
    sources.forEach(({ id }) => expect(results[id].result.warnings[0][1]).toMatch(/Timeout|doesn't answer/))
    expect(results.healthy.result.warnings[0][1]).toMatch(/Invalid chapterlist/)
})

it('should report sources that can not be checked and continue with the others', async () => {
    fetch.mockImplementation(async () => createResponse('<html></html>'))
    const results = await scrape([
        createSource('unknown', 'leviathan'),
        createSource('inherited', 'constructor'),
        createSource('broken', 'madara', 5),
        createSource('healthy', 'genkan')
    ])
    expect(results.unknown.result.warnings).toEqual([['site.example', 'No parser for the type "leviathan" of unknown.', 0]])
    expect(results.inherited.result.warnings).toHaveLength(1)
    expect(results.broken.error).toBeDefined()
    expect(results.healthy.result).toBeDefined()
})

describe('pages behind Cloudflare', () => {
    const createBrowser = (body) => ({
        isConnected: () => true,
        close: jest.fn(async () => null),
        newContext: async () => ({
            close: async () => null,
            newPage: async () => ({ goto: async () => null, waitForFunction: async () => null, evaluate: async () => body })
        })
    })
    const sources = ['one', 'two'].map((name) => createSource(name, 'mangastream', `https://${name}.example/manga/${name}/`))

    it('should use the same browser for all pages of a run', async () => {
        fetch.mockImplementation(async () => createResponse(CLOUDFLARE, { status: 403 }))
        const browser = createBrowser(`<div>
            <a class="series" title="one" href="https://one.example/manga/one/"><h4></h4></a>
            <ul><li><a href="https://one.example/one-chapter-1/">Chapter 1</a><span>1 hour ago</span></li></ul>
        </div>`)
        mockLaunch.mockReset().mockResolvedValue(browser)
        cloudflare.allowBrowser(true)
        const results = await scrape(sources)
        await cloudflare.closeBrowser()

        expect(mockLaunch).toHaveBeenCalledTimes(1)
        expect(browser.close).toHaveBeenCalledTimes(1)
        expect(results.one.result.urls).toMatchObject([{ chapter: '1', url: 'https://one.example/one-chapter-1/' }])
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
        cloudflare.allowBrowser(true)
        await scrape(sources)
        expect(fetch.mock.calls.some(([url]) => isBrowserless(url))).toBe(false)

        await scrape([createSource('rizz', 'mangastream', 'https://rizzfables.com/series/rizz')])
        expect(fetch.mock.calls.filter(([url]) => isBrowserless(url))).toHaveLength(1)
    })
})
