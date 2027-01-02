/*
 * Fixture manga sites, one of each kind: madara has a page for each series, asura lists the chapters of all series on its
 * front page. They use the markup that is read by the parser of the server and by the content script of the extension.
 * The other parsers are tested in server/src/__tests__/scrape.test.js.
 */
const { html } = require('./html')

const HOUR = 60 * 60 * 1000
const PIXEL = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64')

const MODES = {
    // the connection is closed
    down: (res) => res.destroy(),
    hang: () => {},
    forbidden: (res) => res.writeHead(403).end(html('403 Forbidden')),
    cloudflare: (res) => res.writeHead(403).end('<html><head><title>Just a moment...</title></head></html>'),
    empty: (res) => res.end(html(''))
}

function createSite (type) {
    const baseUrl = `https://${type.host}`
    const site = {
        host: type.host,
        // ok or one of MODES
        mode: 'ok',
        // requested paths, in the order of the requests
        requests: [],
        // other answers for single paths: { '/cover.png': (res) => res.end('text') }
        answers: {},
        series: [],

        /*
         * { slug, title, chapters: [1, { number: 2, age: HOUR, lockedFor: HOUR }], description, image }
         * age: time since the release (plain numbers: one hour between two chapters), lockedFor: remaining time of the early access (asura only)
         */
        addSeries ({ slug, chapters, ...values }) {
            const series = {
                slug,
                title: slug.split('-').map((word) => word[0].toUpperCase() + word.slice(1)).join(' '),
                mangaId: type.getMangaId(slug, site.series.length),
                description: '',
                image: '',
                url: baseUrl + type.getSeriesPath(slug),
                chapters: [],
                chapterUrl: (number) => baseUrl + type.getChapterPath(slug, number),
                addChapter (chapter) {
                    const { number, age = 0, lockedFor } = typeof chapter === 'object' ? chapter : { number: chapter }
                    series.chapters.unshift({ number, url: series.chapterUrl(number), released: Date.now() - age, lockedUntil: lockedFor ? Date.now() + lockedFor : 0 })
                },
                // what clients send to follow this series
                get source () {
                    const { title, mangaId, url } = series
                    return { title, mangaId, url, type: type.type }
                },
                ...values
            }
            // the order of chapters with the same time isn't defined
            chapters.forEach((chapter, index) => series.addChapter(typeof chapter === 'object' ? chapter : { number: chapter, age: (chapters.length - 1 - index) * HOUR }))
            site.series.push(series)
            return series
        },

        handle (req, res) {
            site.requests.push(req.url)
            if (site.mode !== 'ok') return MODES[site.mode](res)
            if (site.answers[req.url]) return site.answers[req.url](res)
            if (/\.(png|ico)$/.test(req.url)) return res.writeHead(200, { 'content-type': 'image/png' }).end(PIXEL)

            const page = type.render(site, req.url)
            res.writeHead(page ? 200 : 404, { 'content-type': 'text/html; charset=utf-8' }).end(page || html('404 Not Found'))
        }
    }
    return site
}

function createSites () {
    const sites = { madara: createSite(require('./madara')), asura: createSite(require('./asura')) }
    return { ...sites, find: (host) => Object.values(sites).find((site) => site.host === host) }
}

module.exports = { createSites }
