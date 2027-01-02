import { customAlphabet } from 'nanoid'
import { checkForDuplicate } from './duplicates'
import { getUrls } from './url-storage'
import { openFile } from './utils/db'

declare global {
    interface Link {
        id: string
        pw: string
        deleted?: boolean
        hiddenChapters: Record<string, boolean>
        hide: number
        sources: string[]
        lastModified: number
        lastSeen?: number
    }

    interface LinkOperation {
        type: 'follow' | 'unfollow' | 'read' | 'readAll'
        id?: string
        until?: number
    }

    type LinkData = Pick<Link, 'hiddenChapters' | 'hide' | 'sources'>
}

const HOUR = 60 * 60 * 1000
const WEEK = 7 * 24 * HOUR

const idGen = customAlphabet('0123456789', 10)
const pwGen = customAlphabet('0123456789', 5)

const [links, save] = openFile<Link>('links.json')

// Older versions stored what was sent, also if something was missing. One broken list would stop the scraper for all accounts.
Object.values(links).forEach((link) => {
    link.sources = Array.isArray(link.sources) ? link.sources : []
    link.hiddenChapters = link.hiddenChapters || {}
})

// Checks the data sent by a client and returns only the known fields, or null if it can't be stored.
export function parseLinkData ({ sources, hiddenChapters, hide }: Record<string, any>): Partial<LinkData> | null {
    const isValid = (!sources || Array.isArray(sources)) &&
        (!hiddenChapters || typeof hiddenChapters === 'object' && !Array.isArray(hiddenChapters)) &&
        Number.isFinite(Number(hide || 0))

    return isValid ? { sources: sources?.filter((id) => typeof id === 'string'), hiddenChapters, hide: Number(hide || 0) } : null
}

// clients detect changes by comparing this value, so it has to be different after each change
function saveChange (link: Link) {
    link.lastModified = Math.max(Date.now(), link.lastModified + 1)
    save()
}

export const getLink = (id: string): Link | undefined => links[id]

export function markSeen (link: Link) {
    const isOutdated = !link.lastSeen || Date.now() - link.lastSeen > HOUR
    link.lastSeen = Date.now()
    if (isOutdated) {
        save()
    }
}

export function createLink ({ hiddenChapters, hide, sources }: Partial<LinkData>, id?: string, pw = pwGen()): Link {
    while (!id || links[id]) {
        id = idGen()
    }
    links[id] = {
        hiddenChapters: hiddenChapters || {},
        hide: hide || 0,
        sources: sources || [],
        id,
        pw,
        lastModified: Date.now(),
        lastSeen: Date.now()
    }
    save()
    return links[id]
}

export function deleteLink ({ id, pw }: Link) {
    links[id] = {
        deleted: true,
        lastModified: Date.now(),
        id,
        pw,
        hiddenChapters: {},
        hide: 0,
        sources: []
    }
    save()
}

// Used by clients which send complete lists instead of operations.
export function replaceLinkData (link: Link, { hiddenChapters, hide, sources }: Partial<LinkData>) {
    // Those clients also send an empty list, if they lost their data - this must not delete the last copy.
    link.sources = sources?.length ? sources : link.sources
    link.hiddenChapters = hiddenChapters || link.hiddenChapters
    link.hide = hide || link.hide
    saveChange(link)
}

export function applyLinkOperations (link: Link, operations: LinkOperation[]) {
    if (!operations.length) return

    const sources = new Set(link.sources.map(checkForDuplicate))
    operations.forEach(({ type, id, until }) => {
        if (type === 'follow') {
            sources.add(checkForDuplicate(id))
        }
        else if (type === 'unfollow') {
            sources.delete(checkForDuplicate(id))
        }
        else if (type === 'read') {
            link.hiddenChapters[id] = true
        }
        else if (type === 'readAll' && until > (Number(link.hide) || 0)) {
            const urls = getUrls()
            link.hide = until
            // newer chapters might have been read on another client
            link.hiddenChapters = Object.fromEntries(
                Object.entries(link.hiddenChapters).filter(([id]) => urls[id]?.created >= until)
            )
        }
    })
    link.sources = Array.from(sources)
    saveChange(link)
}

export function getLinkSources (): string[] {
    const cutoff = Date.now() - WEEK
    const isDev = process.env.ENVM?.trim() === 'DEV'
    const activeLinks = Object.values(links).filter((link) => isDev || link.lastSeen > cutoff)

    return Array.from(new Set(activeLinks.flatMap(({ sources }) => sources.map(checkForDuplicate))))
}

export function deleteSourceFromLinks (sourceId: string) {
    Object.values(links).filter(({ sources }) => sources.includes(sourceId)).forEach((link) => {
        link.sources = link.sources.filter((id) => id !== sourceId)
        saveChange(link)
    })
}

export function markLinksWithSourceChanged (sourceId: string) {
    Object.values(links)
        .filter(({ sources }) => sources.some((id) => id === sourceId || checkForDuplicate(id) === sourceId))
        .forEach(saveChange)
}
