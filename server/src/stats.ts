import { getSources } from './source-storage'
import { getChapters } from './url-storage'
import { countUser, getUserCounts } from './user-history'
import { adminUrl } from './utils/authentication'
import { getHost } from './utils/parse'
import { addToBlacklist, DAY, getBlacklist, getSourceKey, getWarnings, toDay } from './warnings'

interface FailureRates {
    week: number
    day: number
}

interface HostStat {
    latest: number
    type: string
    sources: Record<string, {
        id: string
        title: string
        url: string
        created: number
        latest: number
        count: number
        // number of warnings per day
        warnings: Record<string, number>
    }>
    count: number
    // all warnings of the host and its sources
    warnings: WarningCollection
    url: string
    failureRate: FailureRates
}

const FETCH_INTERVAL = 10 * 60 * 1000
// warnings per fetch during the last week, and the number of chapters up to which a host is called unstable
const UNSTABLE_RATE = 0.2
const UNSTABLE_COUNT = 10

export { logWarning } from './warnings'

// Only left for the import in scheduler.ts, the statistics aren't cached anymore.
export function resetStatsCache () {
    return
}

export function createStatsEndpoints (app) {
    app.use((req, _res, next) => {
        countUser(req.headers.msuid)
        next()
    })

    app.get('/api/stats/users', (_req, res) => {
        res.status(200).json({ valid: true, payload: getUserCounts() })
    })

    app.get('/api/stats/sources', (_req, res) => {
        res.status(200).json({ valid: true, payload: getStats() })
    })

    app.post('/api/stats/warnings/blacklist', adminUrl, (req, res) => {
        const { message } = req.body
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

function sumWarnings (collections: WarningCollection[]) {
    const sum: WarningCollection = {}
    collections.forEach((collection) => Object.entries(collection).forEach(([time, { count, warnings }]) => {
        sum[time] = sum[time] || { count: 0, warnings: [] }
        sum[time].count += count
        sum[time].warnings.push(...warnings)
    }))
    return sum
}

// Warnings in relation to the number of times the sources should have been fetched, today and since the start of the day a week ago
function getFailureRate (warnings: WarningCollection, sourceCount: number): FailureRates {
    const now = Date.now()
    const getRate = (days: number) => {
        const start = toDay(now - days * DAY)
        const count = Object.keys(warnings).reduce((sum, time) => time >= start ? sum + warnings[time].count : sum, 0)
        return count / sourceCount / Math.max(Math.floor((days * DAY + now % DAY) / FETCH_INTERVAL), 1)
    }
    return { week: getRate(7), day: getRate(0) }
}

function getStats () {
    const stats: Record<string, HostStat> = {}

    Object.values(getSources()).forEach(({ id, title, url, type, created }) => {
        const host = getHost(url)
        const chapters = getChapters(id)
        const latest = chapters[0]?.created || 0
        const warnings = getWarnings(host).chapterWarnings[getSourceKey(host, id)] || {}
        const hostStats = stats[host] = stats[host] || {
            latest: 0,
            type,
            sources: {},
            count: 0,
            warnings: {},
            url: url.split('/').slice(0, 3).join('/'),
            failureRate: null
        }

        hostStats.latest = Math.max(hostStats.latest, latest)
        hostStats.count += chapters.length
        hostStats.sources[id] = {
            id,
            title,
            url,
            created,
            latest,
            count: chapters.length,
            warnings: Object.fromEntries(Object.keys(warnings).map((time) => [time, warnings[time].count]))
        }
    })

    Object.entries(stats).forEach(([host, hostStats]) => {
        const { warnings, chapterWarnings } = getWarnings(host)
        hostStats.warnings = sumWarnings([warnings, ...Object.values(chapterWarnings)])
        hostStats.failureRate = getFailureRate(hostStats.warnings, Object.keys(hostStats.sources).length)
    })
    return stats
}

export function getHosts () {
    const hosts = { stable: [], unstable: [] }
    Object.entries(getStats()).forEach(([name, { url, count, failureRate }]) => {
        const isUnstable = count <= UNSTABLE_COUNT || failureRate.week >= UNSTABLE_RATE
        hosts[isUnstable ? 'unstable' : 'stable'].push({ name, url, failureRate })
    })
    return hosts
}
