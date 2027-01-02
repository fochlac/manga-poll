import { getSources, registerSourceChangeCallback } from './source-storage'
import { getSortedUrlKeysForSource, getUrls } from './url-storage'
import { createUserHistory } from './user-history'
import { adminUrl } from './utils/authentication'
import { getHost } from './utils/parse'
import { debounce } from './utils/timing'
import {
    addToBlacklist,
    DAY,
    getBlacklist,
    getSourceKey,
    getWarnings,
    HOUR,
    parseTime,
    storeWarning,
    toDay,
    toHour
} from './warnings'

declare global {
    interface FailureRates {
        week: number
        day: number
        hour: number
    }

    interface HostInfo {
        name: string
        url: string
        failureRate: FailureRates
    }

    interface SourceStat {
        id: string
        title: string
        url: string
        created: number
        latest: number
        count: number
        // number of warnings per hour or day
        warnings: Record<string, number>
    }

    interface HostStat {
        latest: number
        type: string
        sources: Record<string, SourceStat>
        count: number
        // all warnings including chapterWarnings
        warnings: WarningCollection
        chapterWarnings: WarningCollection
        url: string
        failureRate: FailureRates
    }

    type Stats = Record<string, HostStat>
}

const FETCH_INTERVAL = 10 * 60 * 1000
const CACHE_TIME = 60 * 1000
// warnings per fetch during the last week, and the number of chapters up to which a host is called unstable
const UNSTABLE_RATE = 0.2
const UNSTABLE_COUNT = 10

export function createStatsEndpoints (app) {
    const users = createUserHistory()

    app.use((req, _res, next) => {
        users.add(req.headers.msuid)
        next()
    })

    app.get('/api/stats/users', (_req, res) => {
        res.status(200).json({ valid: true, payload: users.count() })
    })

    app.get('/api/stats/sources', (_req, res) => {
        res.status(200).json({ valid: true, payload: getStats() })
    })

    app.post('/api/stats/warnings/blacklist', adminUrl, (req, res) => {
        const { message } = req.body || {}
        if (!message || typeof message !== 'string') {
            return res.status(400).json({ valid: false })
        }
        addToBlacklist(message)
        res.status(200).json({ valid: true, payload: getBlacklist() })
    })

    app.get('/api/stats/warnings/blacklist', (_req, res) => {
        res.status(200).json({ valid: true, payload: getBlacklist() })
    })
}

export function logWarning (key: string | number, message: string | number, limit?: number) {
    storeWarning(String(key), String(message), limit)
    resetStatsCache()
}

// Combines the warnings of many sources, each message is only contained once per hour or day.
function createWarningSum () {
    const entries: Record<string, { count: number; messages: Set<string> }> = {}
    return {
        add (collection: WarningCollection = {}) {
            Object.keys(collection).forEach((time) => {
                const { count, warnings } = collection[time]
                const entry = entries[time] = entries[time] || { count: 0, messages: new Set() }
                entry.count += count
                warnings.forEach((message) => entry.messages.add(message))
            })
        },
        get: (): WarningCollection => Object.fromEntries(
            Object.keys(entries).map((time) => [time, { count: entries[time].count, warnings: Array.from(entries[time].messages) }])
        )
    }
}

// Warnings in relation to the number of times the sources should have been fetched since the start of each period
function getFailureRate (warnings: WarningCollection, sourceCount: number): FailureRates {
    const now = Date.now()
    const getRate = (start: number) => {
        const count = Object.keys(warnings).reduce((sum, time) => parseTime(time) >= start ? sum + warnings[time].count : sum, 0)
        return count / sourceCount / Math.max(Math.floor((now - start) / FETCH_INTERVAL), 1)
    }

    const today = parseTime(toDay(now))
    return { week: getRate(today - 7 * DAY), day: getRate(today), hour: getRate(parseTime(toHour(now))) }
}

function createStats (): Stats {
    const urls = getUrls()
    const stats: Stats = {}
    const chapterWarnings: Record<string, ReturnType<typeof createWarningSum>> = {}

    Object.values(getSources()).forEach(({ id, title, url, type, created }) => {
        const host = getHost(url)
        const keys = getSortedUrlKeysForSource(id)
        const latest = Number(urls[keys[0]]?.created || 0)
        const warnings = getWarnings(host)?.chapterWarnings[getSourceKey(host, id)] || {}
        chapterWarnings[host] = chapterWarnings[host] || createWarningSum()
        chapterWarnings[host].add(warnings)
        const hostStats = stats[host] = stats[host] || {
            latest: 0,
            type,
            sources: {},
            count: 0,
            warnings: {},
            chapterWarnings: {},
            url: url.split('/').slice(0, 3).join('/'),
            failureRate: null
        }

        hostStats.latest = Math.max(hostStats.latest, latest)
        hostStats.count += keys.length
        hostStats.sources[id] = {
            id,
            title,
            url,
            created,
            latest,
            count: keys.length,
            warnings: Object.fromEntries(Object.keys(warnings).map((time) => [time, warnings[time].count]))
        }
    })

    Object.entries(stats).forEach(([host, hostStats]) => {
        const allWarnings = createWarningSum()
        hostStats.chapterWarnings = chapterWarnings[host].get()
        allWarnings.add(getWarnings(host)?.warnings)
        allWarnings.add(hostStats.chapterWarnings)
        hostStats.warnings = allWarnings.get()
        hostStats.failureRate = getFailureRate(hostStats.warnings, Object.keys(hostStats.sources).length)
    })
    return stats
}

let cache: { stats: Stats; time: number } | null = null

export function getStats (): Stats {
    // the failure rates depend on the time
    if (!cache || Math.abs(Date.now() - cache.time) > CACHE_TIME) {
        cache = { stats: createStats(), time: Date.now() }
    }
    return cache.stats
}

export function resetStatsCache () {
    cache = null
    updateHosts()
}

registerSourceChangeCallback(resetStatsCache)

let hosts: { stable: HostInfo[]; unstable: HostInfo[] } = { stable: [], unstable: [] }

export const getHosts = () => hosts

export const updateHosts = debounce(() => {
    hosts = { stable: [], unstable: [] }
    Object.entries(getStats()).forEach(([name, { url, count, failureRate }]) => {
        const isUnstable = count <= UNSTABLE_COUNT || failureRate.week >= UNSTABLE_RATE
        hosts[isUnstable ? 'unstable' : 'stable'].push({ name, url, failureRate })
    })
}, 500)

updateHosts()
