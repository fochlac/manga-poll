// Used by the main process as well, so this file must not import anything heavy.

// the types with a parser, see schedule-worker/scrape.ts
const SOURCE_TYPES = ['asura', 'asura-novel', 'fanfox', 'flame', 'genkan', 'madara', 'mangadex', 'mangagalaxy', 'mangastream', 'webtoon']

export const checkSourceType = (type: string) => SOURCE_TYPES.includes(type)

export interface ChapterResult {
    sourceId: string
    // new chapters
    urls: Partial<Url>[]
    // known chapters with a new address or lock
    oldUrls?: Partial<Url>[]
    // [host or chapter id, message]
    warnings?: [string, string][]
    // current values of the site
    update?: Partial<Pick<Source, 'title' | 'url' | 'mangaId'>>
    imageUrl?: string
    description?: string
}

// by id, of all sources
export type StoredChapters = Record<string, Url>

export type SeriesParser = (source: Source, stored: StoredChapters) => Promise<ChapterResult>

// allowBrowser: start Chromium for pages behind Cloudflare
export type FrontPageParser = (sources: Source[], stored: StoredChapters, allowBrowser: boolean) => Promise<ChapterResult[]>
