// Webtoons (webtoons.com): HTTPS RSS feed per series.
const { escape } = require('./html')

const getSeriesPath = (slug) => `/en/fantasy/${slug}`
const getChapterPath = (slug, number) => `/en/fantasy/${slug}/ep-${number}/viewer?episode_no=${number}`

function renderRss ({ title, description, image, chapters, chapterUrl }) {
    return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0">
    <channel>
        <title>${escape(title)}</title>
        <description>${escape(description)}</description>
        ${image ? `<image><url>${escape(image)}</url></image>` : ''}
        ${chapters.map(({ number, released, url }) => `
        <item>
            <title>Episode ${escape(number)}</title>
            <link>${escape(url || chapterUrl(number))}</link>
            <pubDate>${escape(new Date(released).toUTCString())}</pubDate>
        </item>`).join('')}
    </channel>
</rss>`
}

module.exports = {
    type: 'webtoon',
    hosts: ['www.webtoons.com', 'webtoons.com'],
    getMangaId: (_slug, index) => String(3001 + index),
    getSeriesPath,
    getChapterPath,
    render ({ site, path, url }) {
        for (const series of site.series.values()) {
            if (path === `${getSeriesPath(series.slug)}/rss` && url.searchParams.get('title_no') === String(series.mangaId)) {
                return { contentType: 'application/xml; charset=utf-8', body: renderRss(series) }
            }
        }
    }
}
