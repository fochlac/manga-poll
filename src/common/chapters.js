// Pure functions for the stored lists of series, chapters and read marks
import { normalizeSource, normalizeUrl, normalizeUrlId } from './utils'

// chapters which were found at the same time differ by a few milliseconds
const SAME_TIME = 500

export const normalizeSources = (sources) => Object.values(sources || {}).filter((source) => source?.id).map(normalizeSource)

const getNumber = ({ chapter }) => {
    const number = parseFloat(chapter)
    return isNaN(number) ? -1 : number
}

const compareChapters = (url1, url2) => getNumber(url2) - getNumber(url1) ||
    String(url2.chapter).localeCompare(url1.chapter) ||
    String(url2.title).localeCompare(url1.title) ||
    String(url2.id).localeCompare(url1.id)

// Newest first, chapters with the same date are sorted by their number.
export function sortUrls (urls) {
    const getDifference = (url1, url2) => (url1.created || 0) - (url2.created || 0)
    const sorted = urls.slice().sort((url1, url2) => getDifference(url2, url1))
    let start = 0
    for (let index = 1; index <= sorted.length; index++) {
        if (index === sorted.length || getDifference(sorted[index - 1], sorted[index]) >= SAME_TIME) {
            if (index - start > 1) {
                sorted.splice(start, index - start, ...sorted.slice(start, index).sort(compareChapters))
            }
            start = index
        }
    }
    return sorted
}

// The result has the same order for the same chapters, so the stored text only changes if a chapter does.
export function normalizeUrls (urls) {
    const map = new Map()
    Object.values(urls || {}).forEach((rawUrl) => {
        const url = normalizeUrl(rawUrl)
        if (url?.id && (url.created || 0) >= (map.get(url.id)?.created || 0)) {
            map.set(url.id, url)
        }
    })
    return sortUrls(Array.from(map.values()))
}

// Chapters get new ids if their site moves, the read marks have to follow. rawUrls: chapters with their old ids
export function normalizeHidden (hidden, rawUrls = []) {
    const newIds = new Map(Object.values(rawUrls || {}).filter((url) => url?.id).map((url) => [url.id, normalizeUrl(url).id]))
    return Object.fromEntries(Object.entries(hidden || {}).map(([id, value]) => [newIds.get(id) || normalizeUrlId(id), value]))
}

function isEqual (object1, object2) {
    if (object1 === object2) return true
    if (!object1 || !object2) return false
    const keys = Object.keys(object1)
    return keys.length === Object.keys(object2).length && keys.every((key) => object1[key] === object2[key])
}

// These return the previous object if nothing has changed, so components can compare by identity.
export const reuseObject = (previous, next) => (isEqual(previous, next) ? previous : next)

export function reuseEntries (previous, next) {
    const byId = new Map(previous.map((entry) => [entry.id, entry]))
    return next.map((entry) => reuseObject(byId.get(entry.id), entry))
}

export const reuseList = (previous, next) =>
    (previous?.length === next.length && next.every((entry, index) => entry === previous[index]) ? previous : next)
