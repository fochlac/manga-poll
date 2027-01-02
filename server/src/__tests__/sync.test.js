/** @jest-environment node */
// Runs the real client code against the real server code.
import { mkdtempSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import express from 'express'
import fetch from 'node-fetch'
import AbortController from 'abort-controller'

const KEY = '541234536789021'
const ID = '1234567890'
const HIDE = Date.now() - 1000 * 60 * 60 * 24
const IDS = ['a', 'b', 'c', 'd', 'e', 'f']
const createSource = (id) => ({ id, title: `Story ${id}`, type: 'madara', mangaId: id, url: `https://example.com/manga/${id}/`, created: 1 })
const chapter = (sourceId, nr, created = HIDE + nr * 1000) =>
    ({ id: `example.com--${sourceId}--${nr}`, sourceId, title: `Story ${sourceId}`, chapter: String(nr), host: 'example.com', url: `https://example.com/manga/${sourceId}/${nr}`, created })
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

let server, baseUrl, links, sources, latency, isLegacy, offline, requests

beforeAll(async () => {
    const dbPath = mkdtempSync(join(tmpdir(), 'manga-sync-'))
    const urls = IDS.flatMap((id) => [chapter(id, 1), chapter(id, 2)])
    const write = (name, data) => writeFileSync(join(dbPath, name), JSON.stringify(data))
    write('sources.json', Object.fromEntries([...IDS, 'x'].map((id) => [id, createSource(id)])))
    write('urls.json', Object.fromEntries(urls.map((url) => [url.id, url])))
    write('duplicates.json', { 'a-old': 'a-newer', 'a-newer': 'a', 'b-old': createSource('b') })
    write('links.json', {})
    process.env.DB_PATH = dbPath
    process.env.LINK_FAILURE_DELAY = '10'

    links = require('../link-storage')
    sources = require('../source-storage')
    const app = express()
    app.use(express.json({ limit: '2mb' }), (req, res, next) => {
        requests.push(`${req.method} ${req.path.replace(KEY, 'KEY')}`)
        if (isLegacy && req.path.endsWith('/sync')) return res.status(404).send('Cannot POST')
        // delays request and response, so that changes can happen while a request is running
        const json = res.json.bind(res)
        res.json = (body) => {
            const text = JSON.stringify(body)
            setTimeout(() => res.type('json').send(text), latency)
        }
        setTimeout(next, latency)
        return json
    })
    require('../link-controller').linksController(app)
    require('../url-controller').urlController(app)
    await new Promise((resolve) => {
        server = app.listen(0, resolve)
    })
    baseUrl = `http://localhost:${server.address().port}`
    global.AbortController = AbortController
    global.fetch = (...args) => offline ? Promise.reject(new Error('offline')) : fetch(...args)
})

afterAll(() => new Promise((resolve) => server.close(resolve)))

beforeEach(() => {
    latency = 0
    isLegacy = offline = false
    requests = []
    const link = links.getLink(ID) || links.createLink({}, ID, '54321')
    Object.assign(link, { sources: [...IDS], hiddenChapters: {}, hide: HIDE, lastModified: link.lastModified + 1 })
    delete link.deleted
})

const serverSources = () => links.getLink(ID).sources
const localSources = async ({ db }) => (await db.sources.read()).map(({ id }) => id)

// A browser with a local storage and a sync storage, which can be shared with other browsers.
function createBrowser (syncArea = {}, localArea = {}) {
    const areas = { sync: syncArea, local: localArea }
    const listeners = []
    const copy = (value) => value === undefined ? value : JSON.parse(JSON.stringify(value))
    const notify = (keys) => listeners.forEach((callback) => setTimeout(() => callback(keys)))
    let modules
    let failingArea = null
    jest.isolateModules(() => {
        modules = { ...require('../../../src/common/db'), ...require('../../../src/common/sync'), ...require('../../../src/common/api') }
    })
    const open = () => {
        const db = modules.createDB({
            read: async (area, defaults) => Object.fromEntries(
                Object.entries(defaults).map(([key, fallback]) => [key, copy(areas[area][key]) ?? fallback])
            ),
            write: async (area, values) => {
                if (area === failingArea) throw new Error('quota exceeded')
                Object.assign(areas[area], copy(values))
                notify(Object.keys(values))
            },
            remove: async (area, keys) => {
                keys.forEach((key) => delete areas[area][key])
                notify(keys)
            },
            addListener: (callback) => listeners.push(callback)
        })
        return { db, api: modules.API(baseUrl, db), ...modules.createSync(db, modules.API(baseUrl, db)) }
    }
    return { areas, open, failWrites: (area) => { failingArea = area } }
}

async function createLinkedBrowser (syncArea) {
    const browser = createBrowser(syncArea)
    const context = browser.open()
    await context.connect(KEY)
    await context.refresh()
    return { ...browser, ...context }
}

describe('a full synced storage', () => {
    it('should not lose the read chapters while marking everything as read', async () => {
        const client = await createLinkedBrowser()
        await client.db.urls.hide('example.com--a--1')
        client.failWrites('sync')
        await expect(client.db.urls.hideAll()).rejects.toThrow('quota')
        await wait(20)
        expect(client.areas.local.hidden).toEqual({ 'example.com--a--1': true })
    })
})

describe('unfollowing stories', () => {
    it('should not count as loaded if it happens during a refresh', async () => {
        const client = await createLinkedBrowser()
        latency = 30
        const refresh = client.refresh()
        await wait(150)
        await client.db.sources.delete('a')
        await refresh
        expect(client.areas.local.lastRefresh.sourceIds).toEqual(['b', 'c', 'd', 'e', 'f'])
    })

    it('should remove the story and its chapters everywhere', async () => {
        const client = await createLinkedBrowser()
        await client.db.sources.delete('a')
        await client.sync()

        expect(serverSources()).toEqual(['b', 'c', 'd', 'e', 'f'])
        expect(await localSources(client)).toEqual(['b', 'c', 'd', 'e', 'f'])
        await client.refresh()
        const { newUrls, oldUrls } = await client.db.urls.read()
        expect([...newUrls, ...oldUrls].filter(({ sourceId }) => sourceId === 'a')).toEqual([])
    })

    it('should survive another browser with outdated data and the same synced storage', async () => {
        const syncArea = {}
        const client1 = await createLinkedBrowser(syncArea)
        const client2 = await createLinkedBrowser(syncArea)
        await client1.db.sources.delete('a')
        await client1.sync()

        const serviceWorker = client2.open()
        await serviceWorker.refresh()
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
        expect((await client.db.sources.read()).find(({ id }) => id === 'c').title).toBe('New Title')
    })

    it('should not bring chapters back, if they are fetched while unfollowing', async () => {
        const client = await createLinkedBrowser()
        await client.db.sources.delete('a')
        await client.db.urls.import([chapter('a', 1), chapter('b', 1)], { requestedIds: IDS })
        const { newUrls, oldUrls } = await client.db.urls.read()
        expect([...newUrls, ...oldUrls].some(({ sourceId }) => sourceId === 'a')).toBe(false)
    })

    it('should handle many quick changes from popup and service worker with few requests', async () => {
        const client = await createLinkedBrowser()
        const serviceWorker = client.open()
        serviceWorker.db.onChange((keys) => keys.includes('syncState') && serviceWorker.sync())
        requests = []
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
        expect(requests.length).toBeLessThanOrEqual(4)
    })

    it('should be sent later, if the client is offline', async () => {
        const client = await createLinkedBrowser()
        offline = true
        await client.db.sources.delete('a')
        expect(await client.sync()).toBe(false)
        expect(serverSources()).toEqual(IDS)

        offline = false
        // e.g. browser restart
        const serviceWorker = client.open()
        await serviceWorker.refresh()
        expect(serverSources()).toEqual(['b', 'c', 'd', 'e', 'f'])
        expect(await localSources(client)).toEqual(['b', 'c', 'd', 'e', 'f'])
    })

    it('should remove stories which are stored with the id of a duplicate', async () => {
        const client = await createLinkedBrowser()
        links.getLink(ID).sources = ['a-old', 'a', 'b-old']
        links.getLink(ID).lastModified++
        await client.refresh()
        expect(await localSources(client)).toEqual(['a', 'b'])
        await client.db.sources.delete('a')
        await client.sync()
        expect(serverSources()).toEqual(['b'])
    })

    it('should be possible for the last story', async () => {
        links.getLink(ID).sources = ['a']
        const client = await createLinkedBrowser()
        await client.db.sources.delete('a')
        await client.sync()
        await client.refresh()
        expect(serverSources()).toEqual([])
        expect(await localSources(client)).toEqual([])
    })
})

describe('data loss', () => {
    it('should load the account into a new browser instead of clearing it', async () => {
        const syncArea = {}
        await createLinkedBrowser(syncArea)
        const newBrowser = createBrowser(syncArea).open()
        await newBrowser.sync()
        await newBrowser.refresh()
        expect(serverSources()).toEqual(IDS)
        expect(await localSources(newBrowser)).toEqual(IDS)
    })

    it('should ignore an empty list from old extension versions', async () => {
        const client = await createLinkedBrowser()
        const { valid } = await client.api.Link.update(KEY, { sources: [], hide: HIDE })
        expect(valid).toBe(true)
        expect(serverSources()).toEqual(IDS)
        await client.api.Link.update(KEY, { sources: ['a'] })
        expect(serverSources()).toEqual(['a'])
    })

    it('should restore an account from the first client after an update, if the server lost its stories', async () => {
        links.getLink(ID).sources = []
        const client = createBrowser(
            { link: { key: KEY, lastModified: 5 }, uid: KEY, hide: HIDE },
            { sources: [createSource('a'), null, createSource('b')], hiddenRegistry: '{"list":["hiddenChapters_0","hiddenChapters_1"]}', hiddenChapters_0: '{"example.com--a--1":true}', hiddenChapters_1: '{"example.com--b--1":true}' }
        )
        const context = client.open()
        expect((await context.db.sync.getAccountData()).hiddenChapters).toEqual({ 'example.com--a--1': true, 'example.com--b--1': true })
        expect(Object.keys(client.areas.local).sort()).toEqual(['hidden', 'sources', 'urls'].filter((key) => key in client.areas.local))
        await context.refresh()
        expect(serverSources()).toEqual(['a', 'b'])
        expect(await localSources(context)).toEqual(['a', 'b'])
    })

    it('should stop syncing but keep the stories, if the account was deleted', async () => {
        const client = await createLinkedBrowser()
        const other = await createLinkedBrowser()
        expect((await other.api.Link.delete(KEY)).valid).toBe(true)
        await client.refresh()
        expect(await client.db.link.read()).toBe(null)
        expect(await localSources(client)).toEqual(IDS)
        const link = links.getLink(ID)
        expect(link.deleted).toBe(true)
    })
})

describe('reading chapters', () => {
    it('should combine the read chapters of all clients', async () => {
        const client1 = await createLinkedBrowser()
        const client2 = await createLinkedBrowser()
        await client1.db.urls.hide('example.com--a--1')
        await client2.db.urls.hide('example.com--b--1')
        await Promise.all([client1.sync(), client2.sync()])
        await Promise.all([client1.refresh(), client2.refresh()])
        for (const { db } of [client1, client2]) {
            expect((await db.urls.read()).oldUrls.map(({ id }) => id).sort()).toEqual(['example.com--a--1', 'example.com--b--1'])
        }
    })

    it('should mark everything as read', async () => {
        const client1 = await createLinkedBrowser()
        const client2 = await createLinkedBrowser()
        await client1.db.urls.hide('example.com--a--1')
        await client1.db.urls.hideAll()
        await client1.sync()
        expect(links.getLink(ID).hiddenChapters).toEqual({})
        await client2.refresh()
        expect((await client2.db.urls.read()).newUrls).toEqual([])
    })

    it('should work with a history which is larger than 100kb', async () => {
        links.getLink(ID).hiddenChapters = Object.fromEntries(Array.from({ length: 5000 }, (_, i) => [`example.com--source--${i}`, true]))
        const client = await createLinkedBrowser()
        await client.db.urls.hide('example.com--a--1')
        expect(await client.sync()).toBe(true)
        expect(links.getLink(ID).hiddenChapters['example.com--a--1']).toBe(true)
        expect(Object.keys(links.getLink(ID).hiddenChapters).length).toBe(5001)
    })
})

describe('accounts', () => {
    it('should create an account from the local data', async () => {
        const client = createBrowser().open()
        await client.db.sources.add(createSource('a'))
        await client.create()
        const { key } = await client.db.link.read()
        await client.db.sources.add(createSource('x'))
        await client.sync()
        const other = createBrowser().open()
        await other.connect(key)
        expect(await localSources(other)).toEqual(['a', 'x'])
    })

    it('should reject wrong keys and invalid operations', async () => {
        const { api } = createBrowser().open()
        const operations = [{ type: 'unfollow', id: 'a' }]
        expect((await api.Link.sync('641234536789021', { operations })).valid).toBe(false)
        expect((await api.Link.sync(KEY, { operations: [{ type: 'drop' }] })).valid).toBe(false)
        expect((await api.Link.sync(KEY, {})).valid).toBe(false)
        expect((await api.Link.sync('111111111111111', { operations })).reason).toBe('unknown')
        expect(serverSources()).toEqual(IDS)
    })

    it('should lock an account after too many wrong keys', async () => {
        const { api } = createBrowser().open()
        for (let i = 0; i < 3; i++) await api.Link.read('641234536789021')
        expect((await api.Link.read(KEY)).valid).toBe(false)
        const now = jest.spyOn(Date, 'now').mockReturnValue(Date.now() + 60000)
        expect((await api.Link.read(KEY)).valid).toBe(true)
        now.mockRestore()
    })

    it('should not return chapters of other stories, if none of the stories is known', async () => {
        const { api } = createBrowser().open()
        expect(await api.Urls.read(['unknown'], 25, HIDE, 2)).toEqual([])
    })
})

describe('server without sync endpoint', () => {
    it('should apply the changes to the current state of the account', async () => {
        isLegacy = true
        const client1 = await createLinkedBrowser()
        const client2 = await createLinkedBrowser()
        await client1.db.sources.delete('a')
        await client1.db.urls.hide('example.com--b--1')
        await client1.sync()
        await client2.db.sources.delete('b')
        await client2.sync()
        expect(serverSources()).toEqual(['c', 'd', 'e', 'f'])
        expect(links.getLink(ID).hiddenChapters).toEqual({ 'example.com--b--1': true })
        await client1.refresh()
        expect(await localSources(client1)).toEqual(['c', 'd', 'e', 'f'])
    })
})
