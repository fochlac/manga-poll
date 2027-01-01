import localForage from 'localforage'
import { createDB } from '../common/db'

// used by the page and its service worker, the channel informs all other tabs and the service worker about changes
const channel = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel('manga-scout-storage')
const listeners = []

function notify (keys) {
    channel?.postMessage(keys)
    listeners.forEach((callback) => callback(keys))
}

export const db = createDB({
    async read (_namespace, defaults) {
        const entries = Object.entries(defaults).map(async ([key, fallback]) => [key, await localForage.getItem(key) ?? fallback])
        return Object.fromEntries(await Promise.all(entries))
    },
    async write (_namespace, values) {
        await Promise.all(Object.entries(values).map(([key, value]) => localForage.setItem(key, value)))
        notify(Object.keys(values))
    },
    async remove (_namespace, keys) {
        await Promise.all(keys.map((key) => localForage.removeItem(key)))
        notify(keys)
    },
    addListener (callback) {
        listeners.push(callback)
        channel?.addEventListener('message', ({ data }) => callback(data))
    }
})
