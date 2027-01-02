// Flame theme: front page parser reading .info a[href*="/series/"] and .chapter-list a on /.
const { escape, formatAgo, html } = require('./html')

const getSeriesPath = (slug) => `/series/${slug}/`
const getChapterPath = (slug, number) => `/series/${slug}/chapter-${number}/`

function renderFrontPage (site) {
    const cards = Array.from(site.series.values()).map(({ url, title, chapters, chapterUrl }) => `
        <div class="bs">
            <div class="info"><a href="${url}" title="${escape(title)}">${escape(title)}</a></div>
            <div class="chapter-list">${chapters.map(({ number, released, date, url: chUrl }) => `
                <a href="${chUrl || chapterUrl(number)}">
                    <span class="epxs">Chapter ${number}</span>
                    <span class="epxdate">${escape(date || formatAgo(Date.now() - released))}</span>
                </a>`).join('')}
            </div>
        </div>`).join('')
    return html(`<div class="latest">${cards}</div>`, 'Flame')
}

module.exports = {
    type: 'flame',
    hosts: ['flame.example', 'www.flame.example'],
    getMangaId: (slug) => slug,
    getSeriesPath,
    getChapterPath,
    render ({ site, path }) {
        if (path === '/') {
            return renderFrontPage(site)
        }
    }
}
