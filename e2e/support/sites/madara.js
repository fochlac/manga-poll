// Wordpress theme "Madara", used by most sites. The server reads the page of each series.
const { escape, formatAgo, html } = require('./html')

const getSeriesPath = (slug) => `/manga/${slug}/`
const getChapterPath = (slug, number) => `/manga/${slug}/chapter-${String(number).replace('.', '-')}/`

const renderChapterList = ({ chapters, chapterUrl }) => `<ul class="main version-chap">${chapters.map(({ number, released, date, url }) => `
            <li class="wp-manga-chapter">
                <a href="${url || chapterUrl(number)}">Chapter ${number}</a>
                <span class="chapter-release-date"><i>${date || formatAgo(Date.now() - released)}</i></span>
            </li>`).join('')}
        </ul>`

function renderSeries (series) {
    const { title, mangaId, description, image, chapterMode = 'inline', ldHeadline, rateTitle } = series
    return html(`
        <meta name="description" content="${escape(description)}">
        ${ldHeadline ? `<script type="application/ld+json">${JSON.stringify({ headline: ldHeadline })}</script>` : ''}
        <input type="hidden" class="rating-post-id" value="${mangaId}">
        <div class="post-title"><h1>${escape(title)}</h1></div>
        ${rateTitle ? `<div class="rate-title" title="${escape(rateTitle)}"></div>` : ''}
        ${image ? `<div class="summary_image"><img src="${image}"></div>` : ''}
        ${chapterMode === 'inline' ? renderChapterList(series) : `<div id="manga-chapters-holder" data-id="${mangaId}"></div>`}`, title)
}

function renderChapter ({ title, mangaId, url }, { number, pages = 2, available = true, status }) {
    if (status) {
        return { status, body: html(`<h1>HTTP ${status}</h1>`) }
    }
    if (!available) {
        return html('<h1>Chapter not published yet</h1>', `${title} - Chapter ${number}`)
    }
    return html(`
        <ol class="breadcrumb"><li><a href="/">Home</a></li><li><a href="${url}">${escape(title)}</a></li></ol>
        <h1 id="chapter-heading">${escape(title)} - Chapter ${number}</h1>
        <div id="manga-reading-nav-head" data-id="${mangaId}"></div>
        <input type="hidden" id="wp-manga-current-chap" data-chapter="chapter-${number}" value="chapter-${number}">
        ${Array(pages).fill().map((_, index) => `<div id="image-${index}" style="height: 3000px">Page ${index + 1}</div>`).join('')}
    `, `${title} - Chapter ${number}`)
}

module.exports = {
    type: 'madara',
    hosts: ['madara.example', 'www.madara.example'],
    getMangaId: (_slug, index) => String(1001 + index),
    getSeriesPath,
    getChapterPath,
    render ({ site, path, method, body }) {
        if (method === 'POST' && path === '/wp-admin/admin-ajax.php') {
            const mangaId = /name="manga"\r?\n\r?\n([^\r\n]+)/.exec(body || '')?.[1]
            const match = Array.from(site.series.values()).find((series) => String(series.mangaId) === String(mangaId))
            if (match?.chapterMode === 'admin-ajax') {
                return renderChapterList(match)
            }
            return { status: 500, body: html('<h1>Ajax error</h1>') }
        }
        for (const series of site.series.values()) {
            const seriesPath = new URL(series.url).pathname
            if (method === 'POST' && (path === `${seriesPath}ajax/chapters` || path === `${seriesPath}ajax/chapters/`)) {
                if (series.chapterMode === 'ajax-chapters') {
                    return renderChapterList(series)
                }
                return { status: 404, body: html('<h1>404</h1>') }
            }
            if (path === seriesPath) {
                return renderSeries(series)
            }
            const chapter = series.chapters.find((entry) => path === new URL(entry.url || series.chapterUrl(entry.number)).pathname)
            if (chapter) {
                return renderChapter(series, chapter)
            }
        }
    }
}
