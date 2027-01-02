// Reaper Scans (reaperscans.com): front page parser reading /latest/comics.
const { escape, formatAgo, html } = require('./html')

const getSeriesPath = (slug) => `/series/${slug}`
const getChapterPath = (slug, number) => `/series/${slug}/chapter-${number}`

function renderFrontPage (site) {
    const entries = Array.from(site.series.values()).map(({ slug, title, chapters }) => `
        <div class="flex">
            <a href="${getSeriesPath(slug)}"><h5>${escape(title)}</h5></a>
            ${chapters.map(({ number, released, date }) => `
                <a href="${getChapterPath(slug, number)}">
                    <span>Chapter ${number}</span>
                    <span>${escape(date || formatAgo(Date.now() - released))}</span>
                </a>`).join('')}
        </div>`).join('')
    return html(`
        <section>
            <h1>Latest updates on comics</h1>
            <div class="grid">${entries}</div>
        </section>`, 'Reaper Scans')
}

module.exports = {
    type: 'reaper',
    hosts: ['reaperscans.com', 'www.reaperscans.com'],
    getMangaId: (slug) => slug,
    getSeriesPath,
    getChapterPath,
    render ({ site, path }) {
        if (path === '/latest/comics') {
            return renderFrontPage(site)
        }
    }
}
