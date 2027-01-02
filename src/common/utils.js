export const pad = (number, length = 2) => String(number).padStart(length, '0')

export const ASURA_HOST = 'asurascans.com'
const OLD_ASURA_HOSTS = ['asura.gg', 'nacm.xyz', 'asuratoon.com', 'asuracomics.gg', 'asuracomic.net']

export function getHost (url) {
    const host = url.replace(/https?:\/\//, '').split('/')[0].split('.').slice(-2).join('.')
    return OLD_ASURA_HOSTS.includes(host) ? ASURA_HOST : host
}

// Some hosts publish chapters for paying users first.
// PAID: has to be bought, the end isn't known (the same value as in server/src/parser/compare-chapters.ts)
export const PAID = 8.64e15
export const isLocked = (chapter) => chapter?.lockedUntil > Date.now()

export function randomId (length = 20) {
    const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789'
    return Array.from({ length }, () => alphabet[Math.floor(Math.random() * alphabet.length)]).join('')
}

export function extractMostFrequentValue (values) {
    const counts = {}
    values.filter(Boolean).forEach((value) => {
        counts[value] = (counts[value] || 0) + 1
    })
    return Object.keys(counts).sort((value1, value2) => counts[value2] - counts[value1])[0]
}

// "Chapter 10.5", "chapter-10-5" and "12" -> "10.5", "10.5" and "12", the same format as the parsers of the server
export function findChapterNumber (text = '') {
    const match = /chapter[-_\s]*(\d+(?:[-_.]\d+)?)/i.exec(text) || /(\d+(?:[-_.]\d+)?)/.exec(text)
    return match?.[1].replace(/[-_]/, '.')
}

// The same series of a website, they have different ids on pages and on the server
export const isSameSource = (source1, source2) =>
    getHost(source1.url) === getHost(source2.url) && String(source1.mangaId) === String(source2.mangaId)
