// MangaDex JSON API (api.mangadex.org + uploads.mangadex.org).
const getSeriesPath = (slug) => `/manga/${slug}`
const getChapterPath = (slug, number) => `/chapter/${slug}-ch-${number}/1`
const getChapterUrl = (slug, number) => `https://mangadex.org${getChapterPath(slug, number)}`

const json = (data, status = 200) => ({ status, contentType: 'application/json; charset=utf-8', body: JSON.stringify(data) })

module.exports = {
    type: 'mangadex',
    hosts: ['api.mangadex.org', 'uploads.mangadex.org', 'mangadex.org'],
    getMangaId: (slug) => slug,
    getSeriesPath,
    getChapterPath,
    getChapterUrl,
    render ({ site, path, url }) {
        for (const series of site.series.values()) {
            const { slug, mangaId, description, image, coverFileName, chapters, extraFeedItems = [] } = series
            if (path === `/manga/${mangaId}/feed`) {
                const limit = Number(url.searchParams.get('limit')) || 100
                const offset = Number(url.searchParams.get('offset')) || 0
                const languages = url.searchParams.getAll('translatedLanguage[]')
                const items = [
                    ...chapters.slice().reverse().map(({ id, number, released, language = 'en' }) => ({
                        id: id || `${slug}-ch-${number}`,
                        type: 'chapter',
                        attributes: {
                            chapter: number === null ? null : String(number),
                            translatedLanguage: language,
                            publishAt: new Date(released).toISOString()
                        }
                    })),
                    ...extraFeedItems
                ].filter(({ attributes }) => !languages.length || languages.includes(attributes.translatedLanguage))
                if (url.searchParams.get('order[publishAt]') === 'desc') {
                    items.sort((a, b) => Date.parse(b.attributes.publishAt) - Date.parse(a.attributes.publishAt))
                }
                return json({ result: 'ok', total: items.length, data: items.slice(offset, offset + limit) })
            }
            if (path === `/manga/${mangaId}`) {
                const relationships = image || coverFileName ? [{ id: `cover-${slug}`, type: 'cover_art' }] : []
                return json({
                    result: 'ok',
                    data: {
                        id: mangaId,
                        attributes: { description: { en: description } },
                        relationships
                    }
                })
            }
            if (path === `/cover/cover-${slug}`) {
                return json({
                    result: 'ok',
                    data: {
                        id: `cover-${slug}`,
                        attributes: { fileName: coverFileName || `${slug}.jpg` }
                    }
                })
            }
        }
    }
}
