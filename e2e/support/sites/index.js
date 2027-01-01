/*
 * Fixture manga sites. The pages are as small as possible, but they use the markup that is read by the parser of the
 * server and by the content script of the extension.
 */
const { html } = require('./html')

const HOUR = 60 * 60 * 1000

const types = [require('./madara'), require('./asura')]

const PIXEL = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64')

const MODES = {
    down: (_req, res) => res.destroy(),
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
        // ok, down (connection is closed), forbidden (403), cloudflare (challenge page), empty (page without content)
        mode: 'ok',
        // requested paths, in the order of the requests
        requests: [],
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
                url: `${site.baseUrl}${type.getSeriesPath(slug)}`,
                chapters: [],
                chapterUrl: (number) => `${site.baseUrl}${type.getChapterPath(slug, number)}`,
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

        handle (req, res, host) {
            site.requests.push(req.url)
            if (site.mode !== 'ok') {
                return MODES[site.mode](req, res)
            }
            if (/\.(png|jpg|ico)$/.test(req.url)) {
                return res.writeHead(200, { 'content-type': 'image/png' }).end(PIXEL)
            }
            const body = type.render({ site, path: new URL(req.url, site.baseUrl).pathname, host, method: req.method })
            if (!body) {
                return res.writeHead(404, { 'content-type': 'text/html' }).end(html('<h1>404 Not Found</h1>'))
            }
            res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(body)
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
