import makeAtom from 'tiny-atom'
import { API } from '../../common/api'
import { hasOpenPage, registerPage } from '../../common/lock'
import { createSync } from '../../common/sync'
import { routeList, URL_LIST, routes, IMPRESSUM } from '../constants/routes'

const REFRESH_INTERVAL = 60 * 1000
// how many old chapters are added at the end of the list
const PAGE_SIZE = 100

// values of the store and the storage keys they are made of
const STORED_VALUES = {
    urls: ['urls', 'hidden', 'hide'],
    sources: ['sources'],
    settings: ['localSettings'],
    link: ['link']
}

const getRouteKey = () => routeList.find(([path]) => path === location.pathname)?.[1] || URL_LIST

export const createAtom = (db, baseUrl) => {
    const api = API(baseUrl, db)
    const sync = createSync(db, api)
    // failed changes stay queued and are sent with the next refresh
    const pushChanges = () => sync.sync().catch(console.error)

    const query = new URLSearchParams(location.search)
    const initialKey = getRouteKey()
    history.replaceState(null, '', routes[initialKey])

    // the last refresh has shown that the server has older chapters
    let hasMore = false
    let isLoadingMore = false

    const atom = makeAtom(
        {
            isLoading: true,
            externalKey: query.get('link')?.replace(/-/g, '').match(/^\d{15}$/)?.[0],
            route: { key: initialKey, overlay: query.has('impressum') ? IMPRESSUM : null }
        },
        {
            navigate ({ set }, key) {
                history.pushState(null, '', routes[key])
                set({ route: { key, overlay: null } })
            },
            overlay ({ set, get }, overlay) {
                set({ route: { ...get().route, overlay } })
            },
            triggerFetch: () => refresh(),
            async connectToLink (_atom, key) {
                await pushChanges()
                await db.link.connect(await api.Link.read(key))
                refresh()
            },
            createNewLink: () => db.link.create(api.Link.insert),
            async fetchHosts ({ set }) {
                set({ hosts: await api.Hosts.read() })
            },
            async unlinkAccount () {
                await pushChanges()
                await db.link.remove()
            },
            async reset () {
                await pushChanges()
                await db.reset()
            },
            async resetAndDeleteAccount () {
                const link = await db.link.read()
                if (link) {
                    await api.Link.delete(link.key)
                }
                await db.reset()
            },
            async fetchSourceChapters (_atom, sourceId) {
                const urls = await api.Urls.read([sourceId], undefined, undefined, 10000)
                await db.urls.import(urls, { requestedIds: [sourceId] })
            },
            setTheme: (_atom, dark) => db.settings.set({ dark }),
            followSource: (_atom, source) => sync.follow(source),
            async deleteSource (_atom, id) {
                await db.sources.delete(id)
                pushChanges()
            },
            async hideChapter (_atom, id) {
                await db.urls.hide(id)
                pushChanges()
            },
            async hideAll () {
                await db.urls.hideAll()
                pushChanges()
            },
            async incrementMaxOld ({ get }) {
                // called for every scroll event at the end of the list
                if (isLoadingMore || !hasMore) return
                isLoadingMore = true
                await refresh({ limit: get().urls.oldUrls.length + PAGE_SIZE })
                isLoadingMore = false
            }
        }
    )

    addEventListener('popstate', () => atom.set({ route: { key: getRouteKey(), overlay: null } }))

    const readers = {
        urls: db.urls.read,
        sources: async () => Object.fromEntries((await db.sources.read()).map((source) => [source.id, source])),
        settings: db.settings.read,
        link: db.link.read
    }
    async function load (names) {
        const entries = names.map(async (name) => [name, await readers[name]()])
        atom.set(Object.fromEntries(await Promise.all(entries)))
    }

    // one after another, otherwise older values might replace newer ones
    let loading = load(Object.keys(STORED_VALUES)).then(() => atom.set({ isLoading: false }))
    db.onChange((keys) => {
        const changed = Object.keys(STORED_VALUES).filter((name) => STORED_VALUES[name].some((key) => keys.includes(key)))
        loading = loading.then(() => load(changed)).catch(console.error)
    })

    async function refresh (options) {
        const lastPing = Date.now()
        atom.set({ fetchTime: { lastPing, nextPing: lastPing + REFRESH_INTERVAL } })
        try {
            hasMore = await sync.refresh(options)
        }
        catch (e) {
            console.error(e)
        }
    }

    async function start () {
        // Chapters which are missing in the answer are only dropped now, later they might be visible in this or another page.
        const prune = !await hasOpenPage()
        registerPage()
        refresh({ prune })
        const refreshIfDue = () => {
            if (!document.hidden && Date.now() >= atom.get().fetchTime.nextPing) refresh()
        }
        setInterval(refreshIfDue, 1000)
        document.addEventListener('visibilitychange', refreshIfDue)
    }
    start()

    return atom
}
