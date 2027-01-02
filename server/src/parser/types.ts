// Used by the main process as well, so this file must not import anything heavy.

// the types with a parser, see schedule-worker/scrape.ts
export const SOURCE_TYPES = [
    'asura',
    'fanfox',
    'flame',
    'genkan',
    'madara',
    'mangadex',
    'mangagalaxy',
    'mangastream',
    'webtoon'
] as const

export type SourceType = typeof SOURCE_TYPES[number]

export function checkSourceType (type: string): boolean {
    return SOURCE_TYPES.includes(type as SourceType)
}

// [host or chapter id, message, limit]
export type Warning = [string, string, number]

export interface SourceInfo {
    imageUrl?: string
    description?: string
    update?: Pick<Source, 'title' | 'url' | 'mangaId'>
}

export interface ChapterResult {
    // new chapters
    urls: Partial<Url>[]
    // known chapters with a new address or lock
    oldUrls?: Partial<Url>[]
    sourceInfo?: SourceInfo
    warnings?: Warning[]
}

export interface SourceResult extends ChapterResult {
    source: Source
}

export interface ScrapeOptions {
    // read complete lists, even if the newest chapters are already known
    readAll?: boolean
    // start Chromium for pages behind Cloudflare
    allowBrowser?: boolean
}

// stored chapters of one source by id
export type StoredChapters = Record<string, Url>

export interface SeriesParser {
    fetchSeries: (source: Source, stored: StoredChapters, options: ScrapeOptions) => Promise<ChapterResult>
}

export interface FrontPageParser {
    // stored: chapters by source id
    fetchFrontPage: (sources: Source[], stored: Record<string, StoredChapters>) => Promise<SourceResult[]>
}

export type Parser = SeriesParser | FrontPageParser
