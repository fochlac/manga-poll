import cheerio, { CheerioAPI } from 'cheerio'
import FormData from 'form-data'
import { getUrlKey } from '../utils/keys'
import { joinUrl, parseDate, parseNAgoDateString } from '../utils/parse'
import { compareChapters } from './compare-chapters'
import { fetchBody } from './request'
import { ChapterResult, SeriesParser, StoredChapters } from './types'

const CHAPTER_LINKS = 'li.wp-manga-chapter a[href*="/"]'
const NUMERIC_DATE = /^\D*(\d{1,2})\D(\d{1,2})\D(\d{4}|\d{2})\D*$/

// 01/02/2026 is ambiguous, isMonthFirst depends on the other dates of the page
function parseChapterDate (date: string, isMonthFirst: boolean): number {
    if (/\d.*ago/.test(date)) {
        return parseNAgoDateString(date)
    }
    const [, first, second, year] = date.match(NUMERIC_DATE) || []
    if (!year) {
        return parseDate(date)
    }
    const [day, month] = isMonthFirst ? [second, first] : [first, second]
    return new Date(Number(year.padStart(4, '20')), Number(month) - 1, Number(day)).getTime()
}

const getChapterNumber = (url: string) => url
    .match(/^https?:\/\/([^/]*)\/.*\/([^/\d]*hapter[^/\d]*|ch[^/\d]*|)([\d-_.]*\d)[^\d/]*[^/]*\/$/)?.[3]
    .replace(/[-_]+/g, '.')
    .replace(/\.\./g, '.')
    .replace(/(^\.|\.$)/, '')

// Some sites list chapters before they can be read. They are dropped, the next run finds them again.
async function removeUnavailableChapters (source: Source, { urls, warnings, ...result }: ChapterResult): Promise<ChapterResult> {
    const available: Partial<Url>[] = []
    for (const chapter of urls) {
        try {
            const $ = cheerio.load(await fetchBody(chapter.url))
            if (!$('#image-1, #wp-manga-current-chap').length) {
                throw new Error('link doesnt lead to chapter')
            }
            available.push(chapter)
        }
        catch (e) {
            warnings.push([
                getUrlKey(chapter, source.id),
                `Found url for "${source.title} - Chapter ${chapter.chapter}" but ${e.message}: ${chapter.url}`
            ])
        }
    }
    return { ...result, urls: available, warnings }
}

async function parseChapters ($: CheerioAPI, source: Source, stored: StoredChapters): Promise<ChapterResult> {
    const links = $(CHAPTER_LINKS).toArray().map((link) => ({
        url: $(link).attr('href'),
        date: $(link).closest('.wp-manga-chapter').find('.chapter-release-date').text()
    }))
    if (!links.length) {
        throw new Error('Recieved empty URL-List')
    }

    const isMonthFirst = links.some(({ date }) => Number(date.match(NUMERIC_DATE)?.[2]) > 12)
    const chapters = links.map(({ url, date }) => ({
        url,
        chapter: getChapterNumber(url),
        created: parseChapterDate(date, isMonthFirst)
    }))
    const result = compareChapters(chapters, source, stored)
    // more than a few are usually a new series, checking all of them would take too long
    return result.urls.length < 5 ? removeUnavailableChapters(source, result) : result
}

function getImageUrl ($: CheerioAPI): string | undefined {
    const image = $('.summary_image img')
    return ['data-srcset', 'srcset', 'data-src'].map((name) => image.attr(name)?.split(' ')[0]).find((url) => /https/.test(url)) ||
        image.attr('src')
}

export const madara: SeriesParser = async (source, stored) => {
    let pageError = 'Could not find chapter list in body.'
    const $ = cheerio.load(await fetchBody(source.url).catch((e) => {
        // without an answer, the other addresses don't work either
        if (e.name === 'FetchError') throw e
        pageError = e.message
        return ''
    }))
    const info = { imageUrl: getImageUrl($), description: $('meta[name="description"]').attr('content') }

    if ($(CHAPTER_LINKS).length) {
        const title = $('.post-title h1').contents().filter((_index, { nodeType }) => nodeType === 3).text().trim() ||
            $('.rate-title').attr('title')
        const mangaId = $('.rating-post-id').val() || $('#manga-chapters-holder').data('id')
        return {
            ...await parseChapters($, source, stored),
            ...info,
            update: { title: title || source.title, mangaId: String(mangaId || source.mangaId), url: source.url }
        }
    }

    // the list is loaded afterwards, in one of two ways
    const loadList = async (url: string, body?: FormData) => cheerio.load(await fetchBody(url, { method: 'post', body }))
    const formData = new FormData()
    formData.append('action', 'manga_get_chapters')
    formData.append('manga', source.mangaId)
    const $list = await loadList(joinUrl(new URL(source.url).origin, 'wp-admin/admin-ajax.php'), formData).catch((e) => {
        if (!$('#manga-chapters-holder').length) {
            throw new Error(`${pageError} + ${e.message}`)
        }
        return loadList(joinUrl(source.url, 'ajax/chapters'))
    })
    return { ...await parseChapters($list, source, stored), ...info }
}
