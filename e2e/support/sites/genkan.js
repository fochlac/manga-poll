// Genkan theme: series page with background-image cover and list-item chapters.
const { escape, formatAgo, html } = require('./html')

const getSeriesPath = (slug) => `/comics/${slug}`
const getChapterPath = (slug, number) => `/comics/${slug}/en/1/${number}`

function renderSeries ({ title, description, image, noCover, chapters, chapterUrl }) {
    const coverStyle = `background-image: url(${image || '/cover.png'})`
    return html(`
        <meta name="description" content="${escape(description)}">
        <meta property="og:title" content="${escape(title)}">
        ${noCover ? '' : `<div class="media-comic-card"><a class="media-content" style="${coverStyle}"></a></div>`}
        <div id="content"><div class="container"><div class="row"><div class="col-lg-9"><div class="card">${chapters.map(({ number, released, date, url }) => `
            <div class="list-item">
                <span>${escape(number)}</span>
                <a href="${url || chapterUrl(number)}">Chapter ${escape(number)}</a>
                <div class="item-company">${escape(date || formatAgo(Date.now() - released))}</div>
            </div>`).join('')}
        </div></div></div></div></div>`, title)
}

module.exports = {
    type: 'genkan',
    hosts: ['genkan.example', 'www.genkan.example'],
    getMangaId: (_slug, index) => String(2001 + index),
    getSeriesPath,
    getChapterPath,
    render ({ site, path }) {
        for (const series of site.series.values()) {
            if (path === getSeriesPath(series.slug)) {
                return renderSeries(series)
            }
        }
    }
}
