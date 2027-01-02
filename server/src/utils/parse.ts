const ASURA_HOSTS = ['asura.gg', 'nacm.xyz', 'asuratoon.com', 'asuracomics.gg', 'asuracomic.net', 'asurascans.com']

export function isAsuraHost (host = '') {
    return ASURA_HOSTS.includes(String(host).replace(/^www\./, ''))
}

export function normalizeAsuraUrl (url?: string) {
    if (!url) {
        return url
    }

    return String(url).trim()
        .replace(new RegExp(`https?://(www\\.)?(${ASURA_HOSTS.join('|')})`, 'i'), 'https://asurascans.com')
        .replace(/\/series\//i, '/comics/')
        .replace(/(https?:\/\/asurascans\.com\/comics\/[^/?#]+)-([a-z0-9]{8})(?=\/?([?#].*)?$)/i, '$1-')
}

export function normalizeAsuraMangaId (mangaId?: string) {
    if (!mangaId) {
        return mangaId
    }

    return String(mangaId).replace(/-([a-z0-9]{8})$/, '-')
}

export function normalizeAsuraChapter (url?: string, chapter?: string) {
    const chapterFromUrl = String(url || '').match(/\/chapter\/([\d.]+)/)?.[1]
    return chapterFromUrl || chapter
}

export function getHost (url) {
    const host = url.replace(/https?:\/\//, '').split('/')[0]?.split('.').slice(-2).join('.')

    if (isAsuraHost(host)) {
        return 'asurascans.com'
    }
    return host
}

export function getStartOfDay () {
    return new Date().setHours(0, 0, 0, 0)
}

// Returns today at 0:00, if the text isn't a date
export function parseDate (text: string) {
    const time = new Date(text).getTime()
    return isNaN(time) ? getStartOfDay() : time
}

const MINUTE = 60 * 1000
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR
// parts of the names, because the first letter can be upper case
const UNITS = { econd: 1000, inut: MINUTE, hour: HOUR, day: DAY, week: 7 * DAY }

export function parseNAgoDateString (dateString: string) {
    const amount = Number(dateString.match(/\d+/)?.[0])
    if (isNaN(amount)) {
        return getStartOfDay()
    }
    const unit = Object.keys(UNITS).find((name) => dateString.includes(name))
    if (unit) {
        return Date.now() - amount * UNITS[unit]
    }
    const date = new Date()
    if (dateString.includes('onth')) {
        return date.setMonth(date.getMonth() - amount)
    }
    if (dateString.includes('ear')) {
        return date.setFullYear(date.getFullYear() - amount)
    }
    return getStartOfDay()
}

export function joinUrl (...parts: string[]) {
    const [protocol, ...segments] = (parts.join('/') + '/').split(/\/+/g)

    return `${protocol}//${segments.filter((segment) => segment.length).join('/')}`
}

export function getLastPathSegment (url?: string) {
    return url?.split('/').filter((segment) => segment.trim().length).pop()
}
