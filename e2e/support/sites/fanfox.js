// FanFox (fanfox.net): series page with adult cookie, optional volume numbers in chapter labels.
const { escape, html } = require('./html')

const getSeriesPath = (slug) => `/manga/${slug}/`
const getChapterPath = (slug, number) => `/manga/${slug}/c${number}/1.html`

function renderSeries ({ slug, title, description, image, chapters }) {
    return html(`
        <div class="detail-info">
            ${image ? `<img class="detail-info-cover-img" src="${image}">` : ''}
            <div class="detail-info-right">
                <span class="detail-info-right-title-font">${escape(title)}</span>
                <p class="fullcontent">${escape(description)}</p>
            </div>
        </div>
        <div id="chapterlist">
            <ul class="detail-main-list">${chapters.map(({ number, volume, released, date, url, label }) => {
        const href = url || getChapterPath(slug, number)
        const text = label || `${volume ? `Vol.${volume} ` : ''}Ch.${number} - Episode ${number}`
        return `
                <li>
                    <a href="${href}">
                        <p class="title3">${escape(text)}</p>
                        <p class="title2">${escape(date || new Date(released).toUTCString())}</p>
                    </a>
                </li>`
    }).join('')}
            </ul>
        </div>`, title)
}

module.exports = {
    type: 'fanfox',
    hosts: ['fanfox.net', 'www.fanfox.net'],
    getMangaId: (slug) => slug,
    getSeriesPath,
    getChapterPath,
    render ({ site, path, headers }) {
        site.lastHeaders = headers
        for (const series of site.series.values()) {
            if (path === getSeriesPath(series.slug)) {
                return renderSeries(series)
            }
            const chapter = series.chapters.find(({ number }) => path === getChapterPath(series.slug, number))
            if (chapter) {
                return html(`<h1>${escape(series.title)} Ch.${chapter.number}</h1>`, `${series.title} Ch.${chapter.number}`)
            }
        }
    }
}
