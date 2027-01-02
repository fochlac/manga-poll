import { openFile } from './utils/db'
import { getUrlKey } from './utils/keys'

declare global {
    // The keys are days in UTC, e.g. "2027-01-02T00:00". Older versions also stored hours.
    type WarningCollection = Record<string, {
        count: number
        // a few examples, count is the real number
        warnings: string[]
    }>

    interface HostWarnings {
        warnings: WarningCollection
        // the keys are "<host>--<source id>--"
        chapterWarnings: Record<string, WarningCollection>
    }
}

export const DAY = 24 * 60 * 60 * 1000
const MAX_AGE = 8 * DAY
const MAX_EXAMPLES = 10

// during a run new warnings arrive all the time
const [warnings, saveWarnings] = openFile<HostWarnings>('warnings.json', 60 * 1000)
const [blacklist, saveBlacklist] = openFile<boolean>('warnings-blacklist.json')

export const getWarnings = (host: string): HostWarnings => warnings[host] || { warnings: {}, chapterWarnings: {} }

export const getBlacklist = () => blacklist

export function addToBlacklist (message: string) {
    blacklist[message] = true
    saveBlacklist()
}

export const toDay = (time: number) => `${new Date(time).toISOString().slice(0, 10)}T00:00`

export const getSourceKey = (host: string, sourceId: string) => getUrlKey({ host, chapter: '' }, sourceId)

// The key is a host or the id of a chapter, whose warnings are stored for its source.
export function logWarning (key: string, message: string) {
    if (blacklist[message]) return

    const [host, sourceId] = key.split('--')
    const hostWarnings = warnings[host] = getWarnings(host)
    let collection = hostWarnings.warnings
    if (sourceId) {
        const sourceKey = getSourceKey(host, sourceId)
        collection = hostWarnings.chapterWarnings[sourceKey] = hostWarnings.chapterWarnings[sourceKey] || {}
    }
    const today = toDay(Date.now())
    const entry = collection[today] = collection[today] || { count: 0, warnings: [] }
    entry.count += 1
    if (entry.warnings.length < MAX_EXAMPLES && !entry.warnings.includes(message)) {
        entry.warnings.push(message)
    }
    saveWarnings()
}

function removeOldWarnings () {
    const oldest = toDay(Date.now() - MAX_AGE)
    const filter = (collection: WarningCollection) =>
        Object.fromEntries(Object.entries(collection).filter(([time]) => time >= oldest))

    Object.values(warnings).forEach((host) => {
        host.warnings = filter(host.warnings)
        host.chapterWarnings = Object.fromEntries(
            Object.entries(host.chapterWarnings)
                .map(([key, collection]) => [key, filter(collection)] as const)
                .filter(([, collection]) => Object.keys(collection).length)
        )
    })
    saveWarnings()
}

removeOldWarnings()
setInterval(removeOldWarnings, DAY)
