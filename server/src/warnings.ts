import { getSource, getSources } from './source-storage'
import { createWrite, getDbPath, readFile } from './utils/db'
import { getUrlKey } from './utils/keys'
import { getHost } from './utils/parse'

declare global {
    interface WarningEntry {
        count: number
        // a few examples, count is the real number
        warnings: string[]
    }

    // the keys are hours or days in UTC, e.g. "2027-01-02T14:00"
    type WarningCollection = Record<string, WarningEntry>

    interface HostWarnings {
        warnings: WarningCollection
        // the keys are "<host>--<source id>--"
        chapterWarnings: Record<string, WarningCollection>
    }
}

export const HOUR = 60 * 60 * 1000
export const DAY = 24 * HOUR
// maximum number of different messages per day
const SOURCE_EXAMPLES = 3
const HOST_EXAMPLES = 20

const warningsPath = getDbPath('warnings.json')
const blacklistPath = getDbPath('warnings-blacklist.json')
const writeWarnings = createWrite(warningsPath, 20 * 1000)
const writeBlacklist = createWrite(blacklistPath)

const blacklist = readFile<boolean>(blacklistPath)
const warnings = readFile<HostWarnings>(warningsPath, cleanWarnings, writeWarnings)

export const getWarnings = (host: string): HostWarnings | undefined => warnings[host]

export const getBlacklist = () => blacklist

export function addToBlacklist (message: string) {
    if (!blacklist[message]) {
        blacklist[message] = true
        writeBlacklist(blacklist)
    }
}

// These are functions instead of constants, because they are used while the file is read.
export function toHour (time: number) {
    return `${new Date(time).toISOString().slice(0, 13)}:00`
}

export function toDay (time: number) {
    return `${new Date(time).toISOString().slice(0, 10)}T00:00`
}

export function parseTime (key: string) {
    return Date.parse(`${key}Z`)
}

export function getSourceKey (host: string, sourceId: string) {
    return getUrlKey({ host, chapter: '' }, sourceId)
}

function addEntry (collection: WarningCollection, time: string, { count, warnings }: WarningEntry, examples: number) {
    const entry = collection[time] = collection[time] || { count: 0, warnings: [] }
    entry.count += count

    const day = time.slice(0, 10)
    const stored = Object.keys(collection).filter((key) => key.startsWith(day)).flatMap((key) => collection[key].warnings)
    for (const message of warnings) {
        if (stored.length >= examples) break
        if (!stored.includes(message)) {
            entry.warnings.push(message)
            stored.push(message)
        }
    }
}

// Ids of sources and hosts (xn--...) can contain the separator too, so prefer an id that exists.
function splitChapterKey (key: string): [host: string, sourceId?: string] {
    for (const { index } of key.matchAll(/--/g)) {
        const sourceId = key.slice(index + 2, index + 12)
        if (key.startsWith('--', index + 12) && getSource(sourceId)) {
            return [key.slice(0, index), sourceId]
        }
    }
    const [host, sourceId] = key.split('--')
    return [host, sourceId]
}

/*
 * The key is a host or the id of a chapter. Every warning is counted, but only a few different messages are stored per
 * day. A positive limit replaces their maximum number.
 */
export function storeWarning (key: string, message: string, limit = 0) {
    const text = message.replace(/(created.{0,3}:\s?)\d+/, '$10')
    if (blacklist[message] || blacklist[text]) return

    const [host, sourceId] = splitChapterKey(key)
    const entry = warnings[host] = warnings[host] || { warnings: {}, chapterWarnings: {} }
    let collection = entry.warnings
    let examples = HOST_EXAMPLES
    if (sourceId !== undefined) {
        const sourceKey = getSourceKey(host, sourceId)
        collection = entry.chapterWarnings[sourceKey] = entry.chapterWarnings[sourceKey] || {}
        examples = SOURCE_EXAMPLES
    }
    addEntry(collection, toHour(Date.now()), { count: 1, warnings: [text] }, limit > 0 ? limit : examples)
    writeWarnings(warnings)
}

/*
 * Removes old entries and hosts without sources, and merges the hours before yesterday into days. Older versions stored
 * every message for each chapter, they are reduced to the examples too. Returns true if something has changed.
 */
function cleanWarnings (warnings: Record<string, HostWarnings>) {
    const hosts = new Set(Object.values(getSources()).map(({ url }) => getHost(url)))
    const oldest = Date.now() - 8 * DAY
    const yesterday = parseTime(toDay(Date.now() - DAY))
    let modified = false

    const addAll = (target: WarningCollection, source: WarningCollection = {}, examples: number) =>
        Object.keys(source).sort().forEach((key) => {
            const time = parseTime(key)
            const newKey = time < yesterday ? toDay(time) : key
            if (time >= oldest) {
                addEntry(target, newKey, source[key], examples)
            }
            modified = modified || newKey !== key || !(time >= oldest)
        })

    Object.keys(warnings).forEach((host) => {
        const cleaned: HostWarnings = { warnings: {}, chapterWarnings: {} }
        if (hosts.has(host)) {
            addAll(cleaned.warnings, warnings[host]?.warnings, HOST_EXAMPLES)
            Object.entries(warnings[host]?.chapterWarnings || {}).forEach(([key, collection]) => {
                const sourceKey = getSourceKey(host, splitChapterKey(key)[1])
                const target = cleaned.chapterWarnings[sourceKey] = cleaned.chapterWarnings[sourceKey] || {}
                addAll(target, collection, SOURCE_EXAMPLES)
                if (!Object.keys(target).length) {
                    delete cleaned.chapterWarnings[sourceKey]
                }
                modified = modified || sourceKey !== key
            })
        }
        else {
            console.log(`Found deprecated host "${host}". Deleting ...`)
        }

        if (Object.keys(cleaned.warnings).length || Object.keys(cleaned.chapterWarnings).length) {
            warnings[host] = cleaned
        }
        else {
            delete warnings[host]
            modified = true
        }
    })
    return modified
}

setInterval(() => {
    if (cleanWarnings(warnings)) {
        writeWarnings(warnings)
    }
}, HOUR)
