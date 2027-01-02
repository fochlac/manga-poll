import { customAlphabet } from 'nanoid'
import { checkForDuplicate } from './duplicates'
import { getUrls } from './url-storage'
import { createWrite, getDbPath, readFile } from './utils/db'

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

const MAX_SOURCES = 10000

const isObject = (value: unknown): value is Record<string, unknown> =>
    typeof value === 'object' && value !== null && !Array.isArray(value)

// They return null, if the value has the wrong type. Broken entries of a list were always ignored when it was read.
const parsers = {
    sources: (value: unknown) => Array.isArray(value) ? value.filter((id) => typeof id === 'string') as string[] : null,
    hiddenChapters: (value: unknown) => isObject(value) ? value as Record<string, boolean> : null,
    hide: (value: unknown) => ['number', 'string'].includes(typeof value) && Number.isFinite(Number(value)) ? Number(value) : null
}
const fields = Object.keys(parsers) as (keyof LinkData)[]

// Checks the data sent by a client and returns only the known fields, or null if it can't be stored.
export function parseLinkData (body: unknown): Partial<LinkData> | null {
    const data: Partial<LinkData> = Object.fromEntries(fields.filter((field) => body?.[field]).map((field) => [field, parsers[field](body[field])]))
    return Object.values(data).includes(null) || data.sources?.length > MAX_SOURCES ? null : data
}

// older versions stored everything that was sent by clients
function repairLinks (links: Record<string, Link>) {
    let modified = false
    Object.entries(links).forEach(([id, link]) => {
        if (!isObject(link)) {
            delete links[id]
            modified = true
            return
        }
        const repaired = {
            sources: parsers.sources(link.sources) || [],
            hiddenChapters: parsers.hiddenChapters(link.hiddenChapters) || {},
            hide: parsers.hide(link.hide) || 0
        }
        if (fields.some((field) => JSON.stringify(link[field]) !== JSON.stringify(repaired[field]))) {
            console.log(`Repaired the data of account ${id}.`)
            Object.assign(link, repaired)
            modified = true
        }
    })
    return modified
}

const linksPath = getDbPath('links.json')
const writeLinks = createWrite(linksPath)
const links = readFile<Link>(linksPath, repairLinks, writeLinks)

const save = () => writeLinks(links)

// clients detect changes by comparing this value, so it has to be different after each change
function touch (link: Link) {
    link.lastModified = Math.max(Date.now(), link.lastModified + 1)
}

function touchAll (changedLinks: Link[]) {
    changedLinks.forEach(touch)
    if (changedLinks.length) {
        save()
    }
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

export function deleteLink (link: Link) {
    links[link.id] = {
        deleted: true,
        lastModified: Date.now(),
        id: link.id,
        pw: link.pw,
        hiddenChapters: {},
        hide: 0,
        sources: []
    }
    save()
}

// Used by clients which send complete lists instead of operations.
export function replaceLinkData (link: Link, { hiddenChapters, hide, sources }: Partial<LinkData>) {
    let hasChanges = false
    // Those clients also send an empty list, if they lost their data - this must not delete the last copy.
    if (sources && (sources.length || !link.sources?.length)) {
        link.sources = sources
        hasChanges = true
    }
    if (hiddenChapters) {
        link.hiddenChapters = hiddenChapters
        hasChanges = true
    }
    if (hide) {
        link.hide = hide
        hasChanges = true
    }
    if (hasChanges) {
        touch(link)
        save()
    }
}

export function applyLinkOperations (link: Link, operations: LinkOperation[]) {
    if (!operations.length) return

    const sources = new Set((link.sources || []).map(checkForDuplicate))
    link.hiddenChapters = link.hiddenChapters || {}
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
    touch(link)
    save()
}

export function getLinkSources (): string[] {
    const cutoff = Date.now() - WEEK
    const isDev = process.env.ENVM?.trim() === 'DEV'
    const activeLinks = Object.values(links).filter((link) => isDev || link.lastSeen > cutoff)

    return Array.from(new Set(activeLinks.flatMap((link) => (link.sources || []).map(checkForDuplicate))))
}

export function deleteSourcesFromLinks (sourceIds: string[]) {
    touchAll(Object.values(links).filter((link) => {
        const sources = (link.sources || []).filter((id) => !sourceIds.includes(id))
        const hasChanged = sources.length !== (link.sources || []).length
        link.sources = sources
        return hasChanged
    }))
}

export function markLinksWithSourceChanged (sourceId: string) {
    touchAll(Object.values(links).filter((link) =>
        link.sources?.some((id) => id === sourceId || checkForDuplicate(id) === sourceId)
    ))
}
