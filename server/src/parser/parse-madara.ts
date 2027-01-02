import cheerio, { Cheerio, CheerioAPI, Element } from 'cheerio'
import FormData from 'form-data'
import { getUrlKey } from '../utils/keys'
import { getHost, getStartOfDay, joinUrl, parseNAgoDateString } from '../utils/parse'
import { pause } from '../utils/timing'
import { compareChapters } from './compare-chapters'
import { checkPage, fetchBody, fetchPage } from './request'
import { createEmptyListResult, createSeriesParser, getSourceInfo } from './series-parser'
import { ChapterResult, SourceInfo, StoredChapters, Warning } from './types'

const CHAPTER_LINKS = 'li.wp-manga-chapter a[href*="/"]'
const SERIES_ELEMENTS = [
    'meta[name="description"]',
    'script[type="application/ld+json"]',
    '.summary_image img',
    '.rating-post-id',
    '.wp-manga-action-button[data-post]',
    '.chapter-selection[data-manga]',
    '#manga-chapters-holder',
    '#manga-reading-nav-head',
    '#manga-reading-nav-foot',
    '#chapter-heading',
    '.post-title h1',
    '.rate-title'
].join()

// finds elements that are part of SERIES_ELEMENTS
type Find = (selector: string) => Cheerio<Element>

// --- dates ---
const dateMonthFirst = /^[^\d]*(1[012]|0\d|\d)[^\d](3[0,1]|[012]\d|\d)[^\d](\d{2}|\d{4})[^\d]*$/
const dateDayFirst = /^[^\d]*(3[0,1]|[012]\d|\d)[^\d](1[012]|0\d|\d)[^\d](\d{2}|\d{4})[^\d]*$/
const monthWritten = /^[^\d]*[A-Za-z]{2,10}.{1,2}(3[0,1]|[012]\d|\d)[^\d]{1,3}\d{2}|\d{4}[^\d]*$/

type DateType = 'dateMonthFirst' | 'dateDayFirst' | 'monthWritten' | 'unparsable'

// 01/02/2026 is ambiguous, so the format that fits to most dates of the page is used
function getDateType (dates: string[]): DateType {
    const counts: Partial<Record<DateType, number>> = {}
    const count = (type: DateType) => {
        counts[type] = (counts[type] || 0) + 1
    }
    dates.forEach((date) => {
        const isMonthFirst = dateMonthFirst.test(date)
        const isDayFirst = dateDayFirst.test(date)
        if (isMonthFirst) count('dateMonthFirst')
        if (isDayFirst) count('dateDayFirst')
        if (!isMonthFirst && !isDayFirst) count(monthWritten.test(date) ? 'monthWritten' : 'unparsable')
    })

    return (Object.keys(counts) as DateType[])
        .reduce((type1, type2) => (counts[type1] > counts[type2] ? type1 : type2), 'unparsable')
}

function parseChapterDate (date: string, type: DateType): number {
    const text = date.trim()
    if (/\d+.*ago/.test(date)) {
        return parseNAgoDateString(date)
    }
    if (type === 'monthWritten') {
        return new Date(text).getTime() || getStartOfDay()
    }
    if (type === 'dateDayFirst' || type === 'dateMonthFirst') {
        const [, first, second, year] = text.match(type === 'dateDayFirst' ? dateDayFirst : dateMonthFirst) || []
        if (year) {
            const [day, month] = type === 'dateDayFirst' ? [first, second] : [second, first]
            return new Date(Number(year.length === 2 ? `20${year}` : year), Number(month) - 1, Number(day)).getTime()
        }
    }
    return getStartOfDay()
}

// --- new chapters ---
/*
 * Some sites list chapters before they can be read. Up to 4 new chapters are opened, and dropped if they can't be read.
 * The next run finds them again.
 */
async function removeUnavailableChapters (source: Source, chapters: Partial<Url>[]): Promise<Pick<ChapterResult, 'urls' | 'warnings'>> {
    const warnings: Warning[] = []
    if (!chapters.length || chapters.length >= 5) {
        return { urls: chapters, warnings }
    }

    const urls: Partial<Url>[] = []
    const unavailable: string[] = []
    let isBlocked = false
    for (const chapter of chapters) {
        if (isBlocked) {
            unavailable.push(chapter.chapter)
            continue
        }
        if (chapter !== chapters[0]) {
            await pause(5000)
        }
        let problem = 'link doesnt lead to chapter'
        try {
            const $ = cheerio.load(await fetchBody(chapter.url))
            if (($('#image-0').length && $('#image-1').length) || $('#wp-manga-current-chap').length) {
                urls.push(chapter)
                continue
            }
        }
        catch (e) {
            problem = `it can't be opened (${e?.message})`
            isBlocked = /Cloudflare/.test(e?.message)
        }
        unavailable.push(chapter.chapter)
        warnings.push([
            getUrlKey(chapter, source.id),
            `Found url for "${source.title} - Chapter ${chapter.chapter}" but ${problem}: ${chapter.url}`,
            0
        ])
    }

    if (unavailable.length) {
        const isPlural = unavailable.length !== 1
        warnings.push([
            chapters[0].host,
            `Found url${isPlural ? 's' : ''} for chapter${isPlural ? 's' : ''} "${unavailable.join(', ')}" but ${
                isPlural ? 'those urls are' : 'that url is'
            } not published.`,
            -1
        ])
    }
    return { urls, warnings }
}

function getChapterNumber (url: string): string | undefined {
    return String(url)
        .match(/^https?:\/\/([^/]*)\/.*\/([^/\d]*hapter[^/\d]*|ch[^/\d]*|)([\d-_.]*\d)[^\d/]*[^/]*\/$/)?.[3]
        .replace(/[-_]+/g, '.')
        .replace(/\.\./g, '.')
        .replace(/(^\.|\.$)/, '')
}

async function parseChapters ($: CheerioAPI, source: Source, stored: StoredChapters, sourceInfo?: SourceInfo): Promise<ChapterResult> {
    const host = getHost(source.url)
    const links = $(CHAPTER_LINKS).toArray()
    if (!links.length) {
        return createEmptyListResult(source)
    }

    const getDate = (link) => $(link).closest('.wp-manga-chapter').find('.chapter-release-date').text()
    let dateType: DateType
    const chapters = links.map((link) => {
        const url = $(link).attr('href')
        return {
            host,
            chapter: getChapterNumber(url),
            url,
            getCreated: () => {
                dateType = dateType || getDateType(links.map(getDate))
                return parseChapterDate(getDate(link), dateType)
            }
        }
    })
    const { urls, oldUrls, warnings } = compareChapters(chapters, source, stored)
    const available = await removeUnavailableChapters(source, urls)

    return { urls: available.urls, oldUrls, warnings: [...warnings, ...available.warnings], sourceInfo }
}

// --- series ---
// the first one if several values are equally frequent
function getMostFrequent (values: unknown[]): string | undefined {
    const counts = new Map<string, number>()
    values.forEach((value) => {
        const text = String(value ?? '').trim()
        if (text) counts.set(text, (counts.get(text) || 0) + 1)
    })
    return Array.from(counts.keys()).reduce((best, value) => (counts.get(value) > (counts.get(best) || 0) ? value : best), undefined)
}

function readHeadline (json: string): unknown {
    try {
        return JSON.parse(json)?.headline
    }
    catch (e) {
        return undefined
    }
}

// Removes tags and resolves entities, for texts that don't come from the page itself
function toPlainText (text?: unknown): string | undefined {
    if (typeof text !== 'string' || !/[<&]/.test(text)) {
        return text as string
    }
    const withoutTags = text
        .replace(/<script[^>]*>([\S\s]*?)<\/script>/gim, '')
        .replace(/<\/?\w(?:[^"'>]|"[^"]*"|'[^']*')*>/gim, '')
    return cheerio.load(`<div>${withoutTags}</div>`)('div').text()
}

// Title and id of the site, if they are different. The address isn't on the page.
function getSourceUpdate (find: Find, html: string, source: Source): SourceInfo['update'] | undefined {
    const mangaId = getMostFrequent([
        ...Array.from(html.matchAll(/["']?manga_id["']?:\s?["']?(\d{2,10})["']?/g), ([, id]) => id),
        find('.rating-post-id').val(),
        find('.wp-manga-action-button[data-post]').first().data('post'),
        find('.chapter-selection[data-manga]').first().data('manga'),
        find('#manga-chapters-holder').data('id'),
        find('#manga-reading-nav-head').data('id'),
        find('#manga-reading-nav-foot').data('id')
    ])
    const title = getMostFrequent([
        find('script[type="application/ld+json"]').map((_index, script) => readHeadline(cheerio.text([script]))).toArray().find((headline) => headline),
        find('#chapter-heading').text().split(' - ')[0],
        find('.post-title h1').contents().filter((_index, { nodeType }) => nodeType === 3).text(),
        find('.rate-title').attr('title')
    ].map(toPlainText))

    return mangaId && title && (mangaId !== String(source.mangaId) || title !== source.title)
        ? { mangaId, title, url: source.url }
        : undefined
}

function getImageUrl (find: Find): string | undefined {
    const image = find('.summary_image img')
    const getFirst = (name: string) => image.attr(name)?.split(' ')[0]

    return [getFirst('data-srcset'), getFirst('srcset'), image.attr('data-src')].find((url) => /https/.test(url)) || image.attr('src')
}

// The chapters are either part of the page, or loaded afterwards in one of two ways.
export const madara = createSeriesParser(async (source, stored) => {
    const page = await fetchPage(source.url)
    let pageError = 'Could not find chapter list in body.'
    let html: string
    try {
        html = checkPage(page)
    }
    catch (e) {
        pageError = String(e)
    }

    const $ = cheerio.load(html || '')
    // every search visits the complete page, so there is only one for all of them
    const elements = $<Element, string>(SERIES_ELEMENTS)
    const find: Find = (selector) => elements.filter(selector)
    const sourceInfo = getSourceInfo(source, getImageUrl(find), find('meta[name="description"]').attr('content'))
    if ($(CHAPTER_LINKS).length) {
        const update = getSourceUpdate(find, html, source)
        return parseChapters($, source, stored, update ? { ...sourceInfo, update } : sourceInfo)
    }

    const loadList = async (url: string, options = {}) => cheerio.load(await fetchBody(url, { method: 'post', ...options }))
    let $list: CheerioAPI
    try {
        const formData = new FormData()
        formData.append('action', 'manga_get_chapters')
        formData.append('manga', source.mangaId)
        $list = await loadList(joinUrl(new URL(source.url).origin, 'wp-admin/admin-ajax.php'), { body: formData })
    }
    catch (ajaxError) {
        const message = `${pageError} + ${ajaxError?.message || ajaxError}`
        if (!find('#manga-chapters-holder').length) {
            throw new Error(message)
        }
        $list = await loadList(joinUrl(source.url, '/ajax/chapters/')).catch((e) => {
            throw new Error(`${message} + ${e?.message || e}`)
        })
    }
    return parseChapters($list, source, stored, sourceInfo)
})
