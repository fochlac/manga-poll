// MangaStream theme: front page parser reading a.series:has(h4) entries on /.
const { escape, formatAgo, html } = require('./html')

const getSeriesPath = (slug) => `/manga/${slug}/`
const getChapterPath = (slug, number) => `/${slug}-chapter-${number}/`

function renderFrontPage (site) {
    const entries = Array.from(site.series.values()).map(({ url, title, chapters, chapterUrl }) => `
        <div class="luf">
            <a class="series" href="${url}" title="${escape(title)}"><h4>${escape(title)}</h4></a>
            <ul>${chapters.map(({ number, released, date, url: chUrl }) => `
                <li>
                    <a href="${chUrl || chapterUrl(number)}">Chapter ${number}</a>
                    <span>${escape(date || formatAgo(Date.now() - released))}</span>
                </li>`).join('')}
            </ul>
        </div>`).join('')
    return html(`<div class="listupd">${entries}</div>`, 'MangaStream')
}

module.exports = {
    type: 'mangastream',
    hosts: ['mangastream.example', 'www.mangastream.example'],
    getMangaId: (slug) => slug,
    getSeriesPath,
    getChapterPath,
    render ({ site, path }) {
        if (path === '/') {
            return renderFrontPage(site)
        }
    }
}
