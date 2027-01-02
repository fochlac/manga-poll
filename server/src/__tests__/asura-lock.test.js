/** @jest-environment node */
// Chapters on Asura are only available for subscribers during the first 6 hours.
import { mkdtempSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { Readable } from 'stream'

// not hoisted by the transform, the modules have to be required afterwards
jest.mock('node-fetch', () => jest.fn())
// jest 26 doesn't pass it to the tests
global.AbortController = require('vm').runInThisContext('AbortController')

const HOUR = 60 * 60 * 1000
const PATH = '/comics/some-story-c987e2a8'
const source = { id: 'story', type: 'asura', title: 'Some Story', mangaId: 'some-story-', url: 'https://asurascans.com/comics/some-story-' }

const { Response } = jest.requireActual('node-fetch')
let fetch, parser, storage

beforeAll(() => {
    process.env.DB_PATH = mkdtempSync(join(tmpdir(), 'manga-asura-'))
    fetch = require('node-fetch')
    parser = require('../parser/parse-asura').asura
    storage = require('../url-storage')
})

const wrap = (object) => Object.fromEntries(Object.entries(object).map(([key, value]) => [key, [0, value]]))
const chapter = (number, lockedUntil, isPremium = lockedUntil > Date.now()) => wrap({
    number,
    comic_public_url: PATH,
    is_premium: isPremium,
    ...(lockedUntil ? { early_access_until: new Date(lockedUntil).toISOString() } : {})
})
const createPage = (numbers, props) => `
    <astro-island props="${props.replace(/"/g, '&quot;')}">
        <div class="grid grid-cols-12"><div>
            <a href="${PATH}" class="font-bold">Some Story</a>
            ${numbers.map((number) => `<a href="${PATH}/chapter/${number}"><span>Chapter ${number}</span><time>1 hour ago</time></a>`).join('')}
        </div></div>
    </astro-island>`

// the same steps as in the scheduler
async function scrape (chapters, props = JSON.stringify({ chapters: [1, chapters.map((entry) => [0, entry])] })) {
    const body = createPage(chapters.map(({ number }) => number[1]), props)
    fetch.mockResolvedValue(new Response(Readable.from([Buffer.from(body)])))
    const [{ urls, oldUrls }] = await parser.fetchFrontPage([source], { [source.id]: storage.getUrlsOfSources([source.id]) })
    oldUrls.forEach((url) => storage.updateUrl(source, url))
    urls.forEach(storage.addUrl(source))
    return { added: urls.length, updated: oldUrls.length }
}
const getLock = (number) => storage.getUrls()[`asurascans.com--story--${number}`].lockedUntil

it('should store until when a chapter is locked', async () => {
    const lockedUntil = Date.now() + 5 * HOUR
    expect(await scrape([chapter(3, lockedUntil), chapter(2, Date.now() - HOUR), chapter(1)])).toEqual({ added: 3, updated: 0 })
    expect(getLock(3)).toBe(lockedUntil)
    expect(getLock(2)).toBe(undefined)
    expect(getLock(1)).toBe(undefined)

    expect(await scrape([chapter(3, lockedUntil), chapter(2, Date.now() - HOUR), chapter(1)])).toEqual({ added: 0, updated: 0 })
})

it('should update chapters which are already known', async () => {
    await scrape([chapter(10)])
    const lockedUntil = Date.now() + HOUR
    expect(await scrape([chapter(10, lockedUntil)])).toEqual({ added: 0, updated: 1 })
    expect(getLock(10)).toBe(lockedUntil)

    // released earlier
    expect(await scrape([chapter(10, lockedUntil, false)])).toEqual({ added: 0, updated: 1 })
    expect(getLock(10)).toBe(0)
})

it('should still find chapters without lock data and keep known locks', async () => {
    const lockedUntil = Date.now() + HOUR
    await scrape([chapter(20, lockedUntil)])
    const log = jest.spyOn(console, 'log').mockImplementation(() => null)
    expect(await scrape([chapter(21), chapter(20)], '{"early_access_until": broken')).toEqual({ added: 1, updated: 0 })
    log.mockRestore()
    expect(getLock(20)).toBe(lockedUntil)
})
