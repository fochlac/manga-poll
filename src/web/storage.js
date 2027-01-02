import { createDB } from '../common/db'

// created by localForage in older releases, the names must not change
const DATABASE = 'localforage'
const STORE = 'keyvaluepairs'

// Informs all tabs about changes. A channel doesn't receive its own messages, so this tab needs two of them.
const CHANNEL = 'manga-scout-storage'
const sender = new BroadcastChannel(CHANNEL)
const receiver = new BroadcastChannel(CHANNEL)

const database = new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE)
    request.onupgradeneeded = () => request.result.createObjectStore(STORE)
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
})

// Everything happens in one transaction, so other tabs never see a part of a change.
async function transaction (mode, fn) {
    const access = (await database).transaction(STORE, mode)
    const result = fn(access.objectStore(STORE))
    await new Promise((resolve, reject) => {
        access.oncomplete = resolve
        access.onabort = () => reject(access.error)
    })
    return result
}

async function change (keys, fn) {
    await transaction('readwrite', (store) => keys.forEach((key) => fn(store, key)))
    sender.postMessage(keys)
}

export const db = createDB({
    async read (_namespace, defaults) {
        const keys = Object.keys(defaults)
        const requests = await transaction('readonly', (store) => keys.map((key) => store.get(key)))
        return Object.fromEntries(keys.map((key, index) => [key, requests[index].result ?? defaults[key]]))
    },
    write: (_namespace, values) => change(Object.keys(values), (store, key) => store.put(values[key], key)),
    remove: (_namespace, keys) => change(keys, (store, key) => store.delete(key)),
    addListener: (callback) => receiver.addEventListener('message', ({ data }) => callback(data))
})
