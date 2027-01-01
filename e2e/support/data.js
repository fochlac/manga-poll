// Test data in the format of the database and of the API.
const HOUR = 60 * 60 * 1000
const DAY = 24 * HOUR

// made-up account, never use a real one
const ACCOUNT = { key: '541234536789021', id: '1234567890', pw: '54321' }
const WRONG_KEY = '991234536789099'
const UNKNOWN_KEY = '541111136789021'

// A followed story. It belongs to the madara fixture site, but it's unknown there, so scraping it changes nothing.
const createSource = (id, values) => ({
    id,
    title: `Story ${id.toUpperCase()}`,
    type: 'madara',
    mangaId: id,
    url: `https://madara.example/manga/${id}/`,
    created: 1,
    ...values
})

// age: time since the release in ms
function createChapter (source, number, { age = 0, ...values } = {}) {
    const host = new URL(source.url).host.split('.').slice(-2).join('.')
    return {
        id: `${host}--${source.id}--${number}`,
        sourceId: source.id,
        title: source.title,
        chapter: String(number),
        host,
        url: `${source.url}chapter-${number}/`,
        created: Date.now() - age,
        ...values
    }
}

// The stored account ACCOUNT. sources: list of sources or ids. Without lastSeen its sources aren't scraped.
const createAccount = ({ sources = [], ...values } = {}) => ({
    id: ACCOUNT.id,
    pw: ACCOUNT.pw,
    sources: sources.map((source) => source.id || source),
    hiddenChapters: {},
    hide: Date.now() - 3 * DAY,
    lastModified: Date.now() - 1000,
    lastSeen: Date.now(),
    ...values
})

const byId = (list = []) => Object.fromEntries(list.map((entry) => [entry.id, entry]))

// { sources: [], chapters: [], accounts: [], duplicates: {} } -> content of the files of the database
const toDatabase = ({ sources, chapters, accounts, duplicates = {}, ...files }) => ({
    sources: byId(sources),
    urls: byId(chapters),
    links: byId(accounts),
    duplicates,
    ...files
})

module.exports = { ACCOUNT, WRONG_KEY, UNKNOWN_KEY, HOUR, DAY, createSource, createChapter, createAccount, toDatabase }
