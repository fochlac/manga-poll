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

const linksPath = getDbPath('links.json')
const links = readFile<Link>(linksPath)
const writeLinks = createWrite(linksPath)

const save = () => writeLinks(links)

// clients detect changes by comparing this value, so it has to be different after each change
function touch (link: Link) {
    link.lastModified = Math.max(Date.now(), link.lastModified + 1)
}

export const getLink = (id: string): Link | undefined => links[id]

export function markSeen (link: Link) {
    const isOutdated = !link.lastSeen || Date.now() - link.lastSeen > HOUR
    link.lastSeen = Date.now()
    if (isOutdated) {
        save()
    }
}

export function createLink ({ hiddenChapters, hide, sources }: LinkData, id?: string, pw = pwGen()): Link {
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
    Object.values(links).forEach((link) => {
        const sources = (link.sources || []).filter((id) => !sourceIds.includes(id))
        if (sources.length !== (link.sources || []).length) {
            link.sources = sources
            touch(link)
        }
    })
    save()
}

export function markLinksWithSourceChanged (sourceId: string) {
    Object.values(links).forEach((link) => {
        if (link.sources?.some((id) => id === sourceId || checkForDuplicate(id) === sourceId)) {
            touch(link)
        }
    })
    save()
}
