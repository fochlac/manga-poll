import { ASURA_HOST, getHost } from './utils'

// chapters which were found at the same time differ by a few milliseconds
const getTime = ({ created }) => Math.floor(created / 500)
const getNumber = ({ chapter }) => parseFloat(chapter) || -1

// Newest first, chapters with the same date are sorted by their number. If an id exists twice the first one is used.
export function sortUrls (urls) {
    const byId = new Map(urls.slice().reverse().map((url) => [url.id, url]))
    return Array.from(byId.values()).sort((url1, url2) =>
        getTime(url2) - getTime(url1) || getNumber(url2) - getNumber(url1) || url2.id.localeCompare(url1.id))
}

/*
 * Asura has changed its host, paths and the ids of series several times. The server only sends the current ones, this is
 * for data that was stored by older versions.
 */
const normalizeAsuraUrl = (url) => url
    .replace(/^https?:\/\/[^/]+/, `https://${ASURA_HOST}`)
    .replace('/series/', '/comics/')
    .replace(/(\/comics\/[^/?#]+)-[a-z0-9]{8}(?=\/?(?:[?#].*)?$)/i, '$1-')

export const normalizeSource = (source) => (source.type === 'asura'
    ? { ...source, url: normalizeAsuraUrl(source.url), mangaId: source.mangaId.replace(/-[a-z0-9]{8}$/, '-') }
    : source)

export function normalizeUrl (url) {
    if (getHost(url.url) !== ASURA_HOST) return url

    const chapter = url.url.match(/\/chapter\/([\d.]+)/)?.[1] || url.chapter
    return {
        ...url,
        url: normalizeAsuraUrl(url.url),
        host: ASURA_HOST,
        chapter,
        id: `${ASURA_HOST}--${url.sourceId}--${chapter.replace(/[\s()]/g, '')}`
    }
}

// hidden: { [id of the chapter]: true }, urls: chapters with their old ids
export function normalizeHidden (hidden, urls = []) {
    const newIds = new Map(urls.map((url) => [url.id, normalizeUrl(url).id]))
    const normalizeId = (id) => {
        const [host, ...rest] = id.split('--')
        return newIds.get(id) || (getHost(host) === ASURA_HOST ? [ASURA_HOST, ...rest].join('--') : id)
    }
    return Object.fromEntries(Object.keys(hidden).map((id) => [normalizeId(id), true]))
}
