import { ChapterResult, ScrapeOptions, StoredChapters } from '../parser/types'

export interface ScrapeResult {
    sourceId: string
    // one of both
    result?: ChapterResult
    error?: string
}

// The sources are sent in small parts, because creating a message blocks the server.
export type WorkerRequest =
    | { type: 'SOURCES'; sources: Source[]; chapters: Record<string, StoredChapters> }
    | { type: 'START'; options: ScrapeOptions }

export type WorkerResponse = { type: 'RESULT'; result: ScrapeResult } | { type: 'DONE' }
