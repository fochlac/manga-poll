/** @jest-environment node */
// The parsers with small versions of the real pages, and the requests of the worker: limits per host, broken sites and Cloudflare.
jest.mock('node-fetch', () => jest.fn())
jest.mock('../utils/timing', () => ({ pause: jest.fn(() => Promise.resolve()) }))
jest.mock('playwright-extra', () => ({ chromium: { use: () => null, launch: jest.fn() } }))
jest.mock('puppeteer-extra-plugin-stealth', () => () => null)

const { Readable } = require('stream')
const { Response } = jest.requireActual('node-fetch')
const fetch = require('node-fetch')
const { chromium } = require('playwright-extra')
const { checkSourceType } = require('../parser/types')
const { scrape } = require('../schedule-worker/scrape')
const { pause } = require('../utils/timing')

const HOUR = 60 * 60 * 1000
// answers by address: a text, a function of the options, { status, body } or an error, everything else is a 404
let pages

beforeEach(() => {
    jest.spyOn(console, 'log').mockImplementation(() => null)
    chromium.launch.mockReset()
    fetch.mockReset().mockImplementation(async (url, options) => {
        // each request needs a time limit and the check for internal addresses, also after a redirect
        expect(options.timeout).toBeGreaterThan(0)
        expect(() => options.agent({ href: 'http://127.0.0.1/' })).toThrow('not allowed')

        const page = typeof pages[url] === 'function' ? pages[url](options) : pages[url]
        if (page instanceof Error) throw page
        const { status = 200, body = page } = page === undefined ? { status: 404, body: '' } : page
        return new Response(Readable.from([Buffer.from(body)]), { status })
    })
})
afterEach(() => jest.restoreAllMocks())

const createSource = (id, type, url = `https://${id}.example/manga/${id}/`) => ({ id, type, url, title: 'Some Story', mangaId: id })
const createChapter = (id, chapter, values) => ({ [`${id}.example--${id}--${chapter}`]: { url: `https://${id}.example/${chapter}/`, ...values } })

async function scrapeAll (sources, { stored = {}, allowBrowser = false } = {}) {
    const results = {}
    await scrape(sources, stored, allowBrowser, (result) => {
        results[result.sourceId] = result
    })
    return results
}
const scrapeOne = async (source, options) => (await scrapeAll([source], options))[source.id]

// [number, url, age in hours]
const toList = ({ urls }) => urls.map(({ chapter, url, created }) => [chapter, url, Math.round((Date.now() - created) / HOUR)])

describe('madara', () => {
    const renderList = (chapters) => chapters.map(([url, date]) =>
        `<li class="wp-manga-chapter"><a href="${url}">Chapter</a><span class="chapter-release-date">${date}</span></li>`).join('')
    const getUrl = (slug) => `https://dark.example/manga/dark/${slug}/`
    const list = renderList([['chapter-5', '2 hours ago'], ['chapter-4-5', '01/02/2026'], ['chapter-3', '25/01/2026'], ['ch-2-the-end', 'January 2, 2026'], ['1', '']]
        .map(([slug, date]) => [getUrl(slug), date]))
    const source = { ...createSource('dark', 'madara'), mangaId: '17' }
    const expected = [['5', getUrl('chapter-5')], ['4.5', getUrl('chapter-4-5')], ['3', getUrl('chapter-3')], ['2', getUrl('ch-2-the-end')], ['1', getUrl('1')]]
    const info = '<meta name="description" content="About."><div class="summary_image"><img data-src="https://dark.example/cover.png"></div>'
    const ajaxUrl = 'https://dark.example/wp-admin/admin-ajax.php'

    it('should read the page of the series', async () => {
        pages = { [source.url]: `${info}<div class="post-title"><h1><span>HOT</span> New Title</h1></div><input class="rating-post-id" value="18">${list}` }
        const result = await scrapeOne(source)
        expect(toList(result).map(([chapter, url]) => [chapter, url])).toEqual(expected)
        // the other dates show that the day is first
        expect(result.urls.map(({ created }) => new Date(created).toDateString()).slice(1, 4)).toEqual(['Sun Feb 01 2026', 'Sun Jan 25 2026', 'Fri Jan 02 2026'])
        expect(result).toMatchObject({
            warnings: [],
            description: 'About.',
            imageUrl: 'https://dark.example/cover.png',
            update: { title: 'New Title', mangaId: '18' }
        })
    })

    it.each([
        ['admin-ajax.php', { [ajaxUrl]: ({ body }) => (/name="manga"\s+17\s/.test(body.getBuffer()) ? list : '') }],
        ['ajax/chapters', { [`${source.url}ajax/chapters`]: list }]
    ])('should load the list from %s', async (_name, answer) => {
        pages = { [source.url]: `${info}<div id="manga-chapters-holder" data-id="17"></div>`, ...answer }
        const result = await scrapeOne(source)
        expect(toList(result).map(([chapter, url]) => [chapter, url])).toEqual(expected)
        expect(result).toMatchObject({ description: 'About.', imageUrl: 'https://dark.example/cover.png' })
    })
})

describe('parsers', () => {
    const cases = {
        fanfox: {
            source: createSource('fox', 'fanfox', 'https://fanfox.net/manga/fox/'),
            pages: {
                'https://fanfox.net/manga/fox/': ({ headers }) => headers.cookie === 'isAdult=1;' && `
                    <img class="detail-info-cover-img" src="https://fanfox.net/cover.jpg"><div class="detail-info-right"><p class="fullcontent">About.</p></div>
                    <div id="chapterlist"><ul class="detail-main-list">
                        <li><a href="/manga/fox/v03/c012/1.html"><p class="title3">Vol.03 Ch.012 - Title</p><p class="title2">${new Date(Date.now() - HOUR)}</p></a></li>
                        <li><a href="/manga/fox/c011.5/1.html"><p class="title3">Ch.011.5</p><p class="title2">${new Date(Date.now() - 48 * HOUR)}</p></a></li>
                    </ul></div>`
            },
            list: [['012 (Vol. 3)', 'https://fanfox.net/manga/fox/v03/c012/1.html', 1], ['011.5', 'https://fanfox.net/manga/fox/c011.5/1.html', 48]],
            info: { description: 'About.', imageUrl: 'https://fanfox.net/cover.jpg' }
        },
        genkan: {
            source: createSource('genkan', 'genkan'),
            pages: {
                'https://genkan.example/manga/genkan/': `<meta name="description" content="About.">
                    <div class="media-comic-card"><a class="media-content" style="background-image:url(/cover.png)"></a></div>
                    <div id="content"><div class="container"><div class="row"><div class="col-lg-9"><div class="card">
                        <div class="list-item"><span>2</span><a href="https://genkan.example/2"></a><div class="item-company">1 hour ago</div></div>
                        <div class="list-item"><span>1</span><a href="https://genkan.example/1"></a><div class="item-company">2 days ago</div></div>
                    </div></div></div></div></div>`
            },
            list: [['2', 'https://genkan.example/2', 1], ['1', 'https://genkan.example/1', 48]],
            info: { description: 'About.', imageUrl: 'https://genkan.example/cover.png' }
        },
        webtoon: {
            source: createSource('95', 'webtoon', 'https://www.webtoons.com/en/fantasy/story'),
            pages: {
                'https://www.webtoons.com/en/fantasy/story/rss?title_no=95': `<rss><channel>
                    <description>About.</description><image><url>https://www.webtoons.com/cover.jpg</url></image>
                    <item><link>https://www.webtoons.com/viewer?title_no=95&amp;episode_no=12</link><pubDate>${new Date(Date.now() - HOUR).toUTCString()}</pubDate></item>
                </channel></rss>`
            },
            list: [['12', 'https://www.webtoons.com/viewer?title_no=95&episode_no=12', 1]],
            info: { description: 'About.', imageUrl: 'https://www.webtoons.com/cover.jpg' }
        },
        mangastream: {
            source: createSource('stream', 'mangastream'),
            pages: {
                'https://stream.example': `<div><a class="series" href="https://stream.example/manga/stream/" title="New Title"><h4></h4></a>
                    <ul><li><a href="https://stream.example/story-2/">Chapter 2</a><span>1 hour ago</span></li></ul></div>`
            },
            list: [['2', 'https://stream.example/story-2/', 1]],
            info: { update: { title: 'New Title', mangaId: 'stream', url: 'https://stream.example/manga/stream/' } }
        },
        flame: {
            source: createSource('flame', 'flame'),
            pages: {
                // the address has changed, the title is the same
                'https://flame.example': `<div><div class="info"><a href="https://flame.example/series/new/" title="Some Story"></a></div>
                    <div class="chapter-list"><a href="https://flame.example/2/"><span class="epxs">Chapter 2</span><span class="epxdate">1 hour ago</span></a></div></div>`
            },
            list: [['2', 'https://flame.example/2/', 1]],
            info: { update: { title: 'Some Story', mangaId: 'new', url: 'https://flame.example/series/new/' } }
        },
        mangagalaxy: {
            source: createSource('galaxy', 'mangagalaxy'),
            pages: {
                'https://galaxy.example': `<section><div><h1>Latest Update</h1></div><div class="grid"><div>
                    <a href="https://galaxy.example/manga/galaxy/"><div><img alt="Cover of Some Story"></div></a>
                    <a href="https://galaxy.example/chapter-2/"><span class="chapterName">Chapter 2</span><time>1 hour ago</time></a>
                </div></div></section>`
            },
            list: [['2', 'https://galaxy.example/chapter-2/', 1]],
            info: { update: { title: 'Some Story', mangaId: 'galaxy', url: 'https://galaxy.example/manga/galaxy/' } }
        },
        'asura-novel': {
            source: createSource('novel', 'asura-novel', 'https://asurascans.com/novels/novel'),
            pages: {
                'https://asurascans.com/novels/novel': `<meta property="og:image" content="https://cdn.example/a.webp"><meta name="description" content="About.">
                    <astro-island props="{&quot;chapters&quot;:[1,[[0,{&quot;number&quot;:[0,1],&quot;date&quot;:[0,&quot;2w ago&quot;],&quot;free&quot;:[0,true]}],
                    [0,{&quot;number&quot;:[0,2],&quot;date&quot;:[0,&quot;5h ago&quot;],&quot;free&quot;:[0,false]}]]],&quot;totalChapters&quot;:[0,2]}"></astro-island>`
            },
            list: [['1', 'https://asurascans.com/novels/novel/chapter/1', 14 * 24], ['2', 'https://asurascans.com/novels/novel/chapter/2', 5]],
            info: { urls: [{ lockedUntil: 0 }, { lockedUntil: 8.64e15 }], description: 'About.', imageUrl: 'https://cdn.example/a.webp' }
        },
        // without the locks, e2e/specs/scrape-basic.spec.js contains them
        asura: {
            source: createSource('story-', 'asura', 'https://asurascans.com/comics/story-'),
            pages: {
                'https://asurascans.com': `<astro-island props="{&quot;early_access_until&quot;: broken"><div class="grid grid-cols-12">
                    <a class="font-bold" href="/comics/story-c987e2a8">Some Story</a><a href="/comics/story-c987e2a8/chapter/2.5"><time>1 hour ago</time></a>
                </div></astro-island>`
            },
            list: [['2.5', 'https://asurascans.com/comics/story-c987e2a8/chapter/2.5', 1]],
            info: { update: { title: 'Some Story', mangaId: 'story-', url: 'https://asurascans.com/comics/story-' } }
        }
    }

    it.each(Object.keys(cases))('should read %s', async (type) => {
        const { source, list, info } = cases[type]
        pages = cases[type].pages
        expect(checkSourceType(type)).toBe(true)
        const result = await scrapeOne(source)
        expect(toList(result)).toEqual(list)
        expect(result).toMatchObject({ warnings: [], ...info })
    })

    it('should read all pages of mangadex', async () => {
        const createEntry = (number, id = `id-${number}`) => ({ id, attributes: { chapter: number && String(number), publishAt: new Date(Date.now() - HOUR) } })
        const entries = [createEntry(null), ...Array.from({ length: 501 }, (_, index) => createEntry(index + 1))]
        const getFeedUrl = (offset) => `https://api.mangadex.org/manga/dex/feed?limit=500&offset=${offset}&translatedLanguage[]=en`
        pages = Object.fromEntries(Object.entries({
            [getFeedUrl(0)]: { total: 502, data: entries.slice(0, 500) },
            [getFeedUrl(500)]: { total: 502, data: entries.slice(500) },
            'https://api.mangadex.org/manga/dex': { data: { attributes: { description: { en: 'About.' } }, relationships: [{ type: 'cover_art', id: 'cover' }] } },
            'https://api.mangadex.org/cover/cover': { data: { attributes: { fileName: 'a.jpg' } } }
        }).map(([url, data]) => [url, JSON.stringify(data)]))

        const result = await scrapeOne(createSource('dex', 'mangadex', 'https://mangadex.org/title/dex'))
        expect(result.urls).toHaveLength(501)
        expect(toList(result)[500]).toEqual(['501', 'https://mangadex.org/chapter/id-501/1', 1])
        expect(result).toMatchObject({ description: 'About.', imageUrl: 'https://uploads.mangadex.org/covers/dex/a.jpg.256.jpg', warnings: [] })
    })
})

it('should only return new, changed and invalid chapters', async () => {
    const render = (chapters) => chapters.map(([chapter, url]) => `<a href="${url}">${chapter}</a>`)
    const links = render([['Chapter 1', 'https://known.example/1/'], ['Chapter 2', 'https://known.example/new/'], ['Chapter 3', 'https://known.example/3/'], ['Notice', 'https://known.example/x/']])
    pages = { 'https://known.example': `<div><a class="series" href="https://known.example/manga/known/" title="A"><h4></h4></a>${links.map((link) => `<li>${link}</li>`).join('')}</div>` }
    const stored = { ...createChapter('known', 1), ...createChapter('known', 2) }
    const { urls, oldUrls, warnings } = await scrapeOne(createSource('known', 'mangastream'), { stored })
    expect(urls).toMatchObject([{ chapter: '3' }])
    expect(oldUrls).toMatchObject([{ chapter: '2', url: 'https://known.example/new/' }])
    expect(warnings).toEqual([[expect.any(String), expect.stringContaining('Invalid url found for Some Story')]])
})

it('should have a pause between two requests to the same host', async () => {
    pages = {}
    pause.mockClear()
    await scrapeAll(['a', 'b', 'c'].map((id) => createSource(id, 'genkan', `https://pause.example/${id}`)))
    const [first, second, third] = pause.mock.calls.map(([delay]) => delay)
    expect(first).toBeLessThanOrEqual(0)
    expect(second).toBeGreaterThan(400)
    expect(third).toBeGreaterThan(second + 400)
})

it('should skip a host after several timeouts, but check the others and report every series', async () => {
    const getTimeout = () => Object.assign(new Error('network timeout'), { type: 'request-timeout' })
    const slow = Array.from({ length: 20 }, (_, index) => createSource(`slow${index}`, 'genkan', `https://slow.example/${index}`))
    pages = Object.fromEntries(slow.map(({ url }) => [url, getTimeout()]))
    const results = await scrapeAll([...slow, createSource('healthy', 'genkan')])

    // the healthy one, 3 timeouts and up to 2 requests that were already active
    expect(fetch.mock.calls.length).toBeLessThanOrEqual(6)
    slow.forEach(({ id }) => expect(results[id].warnings[0][1]).toMatch(/timeout|doesn't answer/))
    expect(results.healthy.warnings[0][1]).toContain('404')
})

describe('pages behind Cloudflare', () => {
    const CLOUDFLARE = { status: 403, body: '<title>Just a moment...</title>' }
    const sources = ['one', 'two'].map((id) => createSource(id, 'mangastream'))
    beforeEach(() => {
        pages = { 'https://one.example': CLOUDFLARE, 'https://two.example': CLOUDFLARE }
    })

    it('should be read with one browser after another, but not in each run', async () => {
        const page = `<div><a class="series" href="https://one.example/manga/one/"><h4></h4></a>
            <li><a href="https://one.example/1/">Chapter 1</a></li></div>`
        let active = 0
        chromium.launch.mockImplementation(async () => {
            expect(++active).toBe(1)
            return {
                newPage: async () => ({ goto: async () => null, waitForFunction: async () => null, content: async () => page }),
                close: async () => active--
            }
        })
        expect(await scrapeAll(sources)).toEqual({})
        expect(chromium.launch).not.toHaveBeenCalled()

        const results = await scrapeAll(sources, { allowBrowser: true })
        expect(chromium.launch).toHaveBeenCalledTimes(2)
        expect(active).toBe(0)
        expect(results.one.urls).toMatchObject([{ chapter: '1', url: 'https://one.example/1/' }])
    })

    it('should cause a warning if the browser is blocked', async () => {
        chromium.launch.mockRejectedValue(new Error('blocked'))
        const results = await scrapeAll(sources, { allowBrowser: true })
        expect(results.two.warnings).toEqual([['two.example', 'Error fetching frontpage for two.example: blocked']])
    })
})
