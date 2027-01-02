/** @jest-environment node */
// Runs the real client code against the real server code: several browsers, changes at the same time and wrong keys.
import { mkdtempSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import express from 'express'
import fetch from 'node-fetch'
import { locks } from 'worker_threads'

const KEY = '541234536789021'
const WRONG_KEY = '641234536789021'
const ID = '1234567890'
const HIDE = Date.now() - 1000 * 60 * 60 * 24
const IDS = ['a', 'b', 'c', 'd', 'e', 'f']
const createSource = (id) => ({ id, title: `Story ${id}`, type: 'madara', mangaId: id, url: `https://example.com/manga/${id}/`, created: 1 })
const createChapter = (sourceId) =>
    ({ id: `example.com--${sourceId}--1`, sourceId, title: `Story ${sourceId}`, chapter: '1', host: 'example.com', url: `https://example.com/manga/${sourceId}/1`, created: HIDE + 1000 })
const byId = (list) => Object.fromEntries(list.map((entry) => [entry.id, entry]))
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

let server, baseUrl, links, sources, latency, offline, requests

beforeAll(async () => {
    const dbPath = mkdtempSync(join(tmpdir(), 'manga-sync-'))
    const files = {
        'sources.json': byId(IDS.map(createSource)),
        'urls.json': byId(IDS.map(createChapter)),
        'duplicates.json': { 'a-old': 'a-newer', 'a-newer': 'a' }
    }
    Object.entries(files).forEach(([name, data]) => writeFileSync(join(dbPath, name), JSON.stringify(data)))
    process.env.DB_PATH = dbPath
    process.env.LINK_FAILURE_DELAY = '10'
    jest.spyOn(console, 'log').mockImplementation(() => null)

    links = require('../link-storage')
    sources = require('../source-storage')
    const app = express()
    app.use(express.json(), (_req, res, next) => {
        requests++
        // delays request and response, so that changes can happen while a request is running
        res.json = (body) => void setTimeout(() => res.type('json').send(JSON.stringify(body)), latency)
        setTimeout(next, latency)
    })
    require('../link-controller').linksController(app)
    require('../url-controller').urlController(app)
    await new Promise((resolve) => {
        server = app.listen(0, resolve)
    })
    baseUrl = `http://localhost:${server.address().port}`
    // available in browsers, but not in this environment of jest
    global.AbortSignal = {}
    global.navigator = { locks }
    global.fetch = (...args) => offline ? Promise.reject(new Error('offline')) : fetch(...args)
})

afterAll(() => new Promise((resolve) => server.close(resolve)))

beforeEach(() => {
    latency = 0
    offline = false
    requests = 0
    const link = links.getLink(ID) || links.createLink({}, ID, '54321')
    Object.assign(link, { sources: [...IDS], hiddenChapters: {}, hide: HIDE, lastModified: link.lastModified + 1 })
})

const serverSources = () => links.getLink(ID).sources
const localSources = async ({ db }) => (await db.sources.read()).map(({ id }) => id)

// A browser with a local storage and a sync storage, which can be shared with other browsers.
function createBrowser (syncArea = {}) {
    const areas = { sync: syncArea, local: {} }
    const listeners = []
    const copy = (value) => value === undefined ? value : JSON.parse(JSON.stringify(value))
    const notify = (keys) => listeners.forEach((callback) => setTimeout(() => callback(keys)))
    let modules
    jest.isolateModules(() => {
        modules = { ...require('../../../src/common/db'), ...require('../../../src/common/sync'), ...require('../../../src/common/api') }
    })
    // popup and service worker use the same storage
    return () => {
        const db = modules.createDB({
            read: async (area, defaults) => Object.fromEntries(
                Object.entries(defaults).map(([key, fallback]) => [key, copy(areas[area][key]) ?? fallback])
            ),
            write: async (area, values) => {
                Object.assign(areas[area], copy(values))
                notify(Object.keys(values))
            },
            remove: async (area, keys) => {
                keys.forEach((key) => delete areas[area][key])
                notify(keys)
            },
            addListener: (callback) => listeners.push(callback)
        })
        const api = modules.API(baseUrl, db)
        return { db, api, ...modules.createSync(db, api) }
    }
}

async function createLinkedBrowser (syncArea) {
    const open = createBrowser(syncArea)
    const client = open()
    await client.db.link.connect(await client.api.Link.read(KEY))
    await client.refresh()
    return { open, ...client }
}

describe('unfollowing stories', () => {
    it('should survive another browser with outdated data and the same synced storage', async () => {
        const syncArea = {}
        const client1 = await createLinkedBrowser(syncArea)
        const client2 = await createLinkedBrowser(syncArea)
        await client1.db.sources.delete('a')
        await client1.sync()

        await client2.open().refresh()
        await client2.db.sources.delete('b')
        await client2.sync()

        expect(serverSources()).toEqual(['c', 'd', 'e', 'f'])
        expect(await localSources(client2)).toEqual(['c', 'd', 'e', 'f'])
        await client1.refresh()
        expect(await localSources(client1)).toEqual(['c', 'd', 'e', 'f'])
    })

    it('should not be reverted by a sync which is already running', async () => {
        const client = await createLinkedBrowser()
        sources.updateSource('c', { ...createSource('c'), title: 'New Title' })
        latency = 50
        const refresh = client.refresh()
        await wait(75)
        await client.db.sources.delete('a')
        await refresh
        await client.sync()

        expect(serverSources()).toEqual(['b', 'c', 'd', 'e', 'f'])
        expect(await localSources(client)).toEqual(['b', 'c', 'd', 'e', 'f'])
        expect((await client.db.sources.read())[1].title).toBe('New Title')
        const { newUrls, oldUrls } = await client.db.urls.read()
        expect([...newUrls, ...oldUrls].map(({ sourceId }) => sourceId)).not.toContain('a')
    })

    it('should handle many quick changes from popup and service worker with few requests', async () => {
        const client = await createLinkedBrowser()
        const serviceWorker = client.open()
        serviceWorker.db.onChange((keys) => keys.includes('syncState') && serviceWorker.sync())
        requests = 0
        latency = 20
        const syncs = []
        for (const id of ['a', 'b', 'c', 'd']) {
            await client.db.sources.delete(id)
            syncs.push(client.sync())
            await wait(10)
        }
        await Promise.all(syncs)
        await wait(100)

        expect(serverSources()).toEqual(['e', 'f'])
        expect(await localSources(client)).toEqual(['e', 'f'])
        expect(requests).toBeLessThanOrEqual(4)
    })

    it('should be sent after a restart, if the client is offline', async () => {
        const client = await createLinkedBrowser()
        offline = true
        await client.db.sources.delete('a')
        await expect(client.sync()).rejects.toThrow('offline')

        offline = false
        await client.open().refresh()
        expect(serverSources()).toEqual(['b', 'c', 'd', 'e', 'f'])
        expect(await localSources(client)).toEqual(['b', 'c', 'd', 'e', 'f'])
    })

    it('should be possible for the last story, also if it is stored with the id of a duplicate', async () => {
        links.getLink(ID).sources = ['a-old', 'a']
        const client = await createLinkedBrowser()
        expect(await localSources(client)).toEqual(['a'])
        await client.db.sources.delete('a')
        await client.sync()
        await client.refresh()
        expect(serverSources()).toEqual([])
        expect(await localSources(client)).toEqual([])
    })
})

it('should load the account into a new browser instead of clearing it', async () => {
    const syncArea = {}
    await createLinkedBrowser(syncArea)
    const newBrowser = createBrowser(syncArea)()
    await newBrowser.sync()
    await newBrowser.refresh()
    expect(serverSources()).toEqual(IDS)
    expect(await localSources(newBrowser)).toEqual(IDS)
})

it('should combine the read chapters of all clients', async () => {
    const clients = [await createLinkedBrowser(), await createLinkedBrowser()]
    await clients[0].db.urls.hide('example.com--a--1')
    await clients[1].db.urls.hide('example.com--b--1')
    await Promise.all(clients.map(({ sync }) => sync()))
    await Promise.all(clients.map(({ refresh }) => refresh()))
    for (const { db } of clients) {
        expect((await db.urls.read()).oldUrls.map(({ id }) => id).sort()).toEqual(['example.com--a--1', 'example.com--b--1'])
    }

    await clients[0].db.urls.hideAll()
    await clients[0].sync()
    expect(links.getLink(ID).hiddenChapters).toEqual({})
    await clients[1].refresh()
    expect((await clients[1].db.urls.read()).newUrls).toEqual([])
})

describe('keys', () => {
    it('should reject wrong keys and invalid operations', async () => {
        const { api } = createBrowser()()
        const operations = [{ type: 'unfollow', id: 'a' }]
        expect((await api.Link.sync(WRONG_KEY, { operations })).valid).toBe(false)
        expect((await api.Link.sync('abc', { operations })).valid).toBe(false)
        expect((await api.Link.sync('111111111111111', { operations })).reason).toBe('unknown')
        expect((await api.Link.sync(KEY, { operations: [...operations, { type: 'drop' }] })).reason).toBe('invalid')
        expect(serverSources()).toEqual(IDS)
    })

    it('should lock an account after too many wrong keys', async () => {
        const { api } = createBrowser()()
        for (let i = 0; i < 3; i++) await expect(api.Link.read(WRONG_KEY)).rejects.toThrow()
        await expect(api.Link.read(KEY)).rejects.toThrow()
        const now = jest.spyOn(Date, 'now').mockReturnValue(Date.now() + 60000)
        expect((await api.Link.read(KEY)).key).toBe(KEY)
        now.mockRestore()
    })
})
