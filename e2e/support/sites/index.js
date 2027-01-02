/*
 * Fixture manga sites. The pages are as small as possible, but they use the markup that is read by the parser of the
 * server and by the content script of the extension.
 */
const { html } = require('./html')

const HOUR = 60 * 60 * 1000

const types = [
    require('./madara'),
    require('./asura'),
    require('./fanfox'),
    require('./mangadex'),
    require('./mangastream'),
    require('./mangagalaxy'),
    require('./genkan'),
    require('./webtoon'),
    require('./reaper'),
    require('./flame')
]

const PIXEL = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64')

const MODES = {
    down: (_req, res) => res.destroy(),
    hang: () => {},
    forbidden: (_req, res) => res.writeHead(403, { 'content-type': 'text/html' }).end(html('<h1>403 Forbidden</h1>')),
    cloudflare: (_req, res) => res.writeHead(403, { 'content-type': 'text/html' })
        .end('<!DOCTYPE html><html><head><title>Just a moment...</title></head><body><div id="challenge-error-text">Enable JavaScript and cookies to continue</div></body></html>'),
    empty: (_req, res) => res.writeHead(200, { 'content-type': 'text/html' }).end(html(''))
}

function createSite (type) {
    const series = new Map()
    const site = {
        type: type.type,
        hosts: type.hosts,
        baseUrl: `https://${type.hosts[0]}`,
        // ok, down (connection is closed), hang (never responds), forbidden (403), cloudflare (challenge page), empty (page without content)
        mode: 'ok',
        // requested paths, in the order of the requests
        requests: [],
        // optional list of image paths that should return 404
        missingImages: [],
        // optional async hook (req, res, host) => boolean to intercept requests
        onRequest: null,
        series,

        /*
         * { slug, title, mangaId, chapters: [1, { number: 2, age: HOUR, lockedFor: HOUR }], description, image }
         * age: time since the release (plain numbers: one hour between two chapters), lockedFor: remaining time of the early access (asura only)
         */
        addSeries ({ slug, chapters = [], ...values }) {
            const entry = {
                slug,
                title: slug.split('-').map((word) => word[0].toUpperCase() + word.slice(1)).join(' '),
                mangaId: type.getMangaId(slug, series.size),
                description: '',
                image: '',
                ...values,
                url: values.url || `${site.baseUrl}${type.getSeriesPath(slug)}`,
                chapters: [],
                chapterUrl: (number) => (type.getChapterUrl ? type.getChapterUrl(slug, number, site) : `${site.baseUrl}${type.getChapterPath(slug, number)}`),
                addChapter (chapter) {
                    const { number, age = 0, lockedFor = 0, ...rest } = typeof chapter === 'object' ? chapter : { number: chapter }
                    entry.chapters.unshift({ number, released: Date.now() - age, lockedUntil: lockedFor ? Date.now() + lockedFor : 0, ...rest })
                },
                removeChapter (number) {
                    entry.chapters = entry.chapters.filter((chapter) => String(chapter.number) !== String(number))
                },
                // what clients send to follow this series
                get source () {
                    const { title, mangaId, url } = entry
                    return { title, mangaId, url: type.getSourceUrl ? type.getSourceUrl(entry, site) : url, type: type.type }
                }
            }
            // plain numbers are released one hour after each other, the order of chapters with the same time isn't defined
            chapters.forEach((chapter, index) => entry.addChapter(typeof chapter === 'object' ? chapter : { number: chapter, age: (chapters.length - 1 - index) * HOUR }))
            series.set(slug, entry)
            return entry
        },

        async handle (req, res, host) {
            site.requests.push(req.url)
            if (site.onRequest && await site.onRequest(req, res, host)) {
                return
            }
            if (site.mode !== 'ok') {
                return MODES[site.mode](req, res)
            }
            const url = new URL(req.url, site.baseUrl)
            if (/\.(png|jpg|ico)$/.test(url.pathname)) {
                if (site.missingImages.includes(url.pathname)) {
                    return res.writeHead(404, { 'content-type': 'text/html' }).end(html('<h1>404 Not Found</h1>'))
                }
                return res.writeHead(200, { 'content-type': 'image/png' }).end(PIXEL)
            }
            const reqBody = req.method === 'POST' ? Buffer.concat(await req.toArray()).toString() : ''
            const result = await type.render({ site, path: url.pathname, url, host, method: req.method, headers: req.headers, body: reqBody })
            if (!result) {
                return res.writeHead(404, { 'content-type': 'text/html' }).end(html('<h1>404 Not Found</h1>'))
            }
            if (typeof result === 'string') {
                return res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(result)
            }
            res.writeHead(result.status || 200, { 'content-type': result.contentType || 'text/html; charset=utf-8', ...result.headers }).end(result.body ?? '')
        }
    }
    return site
}

function createSites () {
    const list = types.map(createSite)
    return {
        ...Object.fromEntries(list.map((site) => [site.type, site])),
        find: (host) => list.find(({ hosts }) => hosts.includes(host))
    }
}

module.exports = { createSites }
