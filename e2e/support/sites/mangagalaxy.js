// MangaGalaxy theme: front page parser reading "Latest Update" grid on /.
const { escape, formatAgo, html } = require('./html')

const getSeriesPath = (slug) => `/series/${slug}/`
const getChapterPath = (slug, number) => `/series/${slug}/chapter-${number}/`

function renderFrontPage (site) {
    const cards = Array.from(site.series.values()).map(({ url, title, chapters, chapterUrl }) => `
        <div>
            <a href="${url}"><div><img src="/cover.png" alt="Cover of ${escape(title)}"></div></a>
            ${chapters.map(({ number, released, date, url: chUrl }) => `
                <a href="${chUrl || chapterUrl(number)}">
                    <span class="chapterName">Chapter ${number}</span>
                    <time>${escape(date || formatAgo(Date.now() - released))}</time>
                </a>`).join('')}
        </div>`).join('')
    return html(`
        <section>
            <div><h1>Latest Update</h1></div>
            <div class="grid">${cards}</div>
        </section>`, 'MangaGalaxy')
}

module.exports = {
    type: 'mangagalaxy',
    hosts: ['mangagalaxy.example', 'www.mangagalaxy.example'],
    getMangaId: (slug) => slug,
    getSeriesPath,
    getChapterPath,
    render ({ site, path }) {
        if (path === '/') {
            return renderFrontPage(site)
        }
    }
}
