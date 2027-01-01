// Wordpress theme "Madara", used by most sites. The server reads the page of each series.
const { escape, formatAgo, html } = require('./html')

const getSeriesPath = (slug) => `/manga/${slug}/`
const getChapterPath = (slug, number) => `/manga/${slug}/chapter-${String(number).replace('.', '-')}/`

function renderSeries ({ title, mangaId, description, image, chapters, chapterUrl }) {
    return html(`
        <meta name="description" content="${escape(description)}">
        <input type="hidden" class="rating-post-id" value="${mangaId}">
        <div class="post-title"><h1>${escape(title)}</h1></div>
        ${image ? `<div class="summary_image"><img src="${image}"></div>` : ''}
        <ul class="main version-chap">${chapters.map(({ number, released, date }) => `
            <li class="wp-manga-chapter">
                <a href="${chapterUrl(number)}">Chapter ${number}</a>
                <span class="chapter-release-date"><i>${date || formatAgo(Date.now() - released)}</i></span>
            </li>`).join('')}
        </ul>`, title)
}

function renderChapter ({ title, mangaId, url }, { number, pages = 2 }) {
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
    render ({ site, path }) {
        for (const series of site.series.values()) {
            if (path === getSeriesPath(series.slug)) {
                return renderSeries(series)
            }
            const chapter = series.chapters.find(({ number }) => path === getChapterPath(series.slug, number))
            if (chapter) {
                return renderChapter(series, chapter)
            }
        }
    }
}
