import { createDB } from '../common/db'

// created by localForage in older releases, the names must not change
const DATABASE = 'localforage'
const STORE = 'keyvaluepairs'

// informs all other tabs about changes
const channel = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel('manga-scout-storage')
const listeners = []
let connection = null

function notify (keys) {
    channel?.postMessage(keys)
    listeners.forEach((callback) => callback(keys))
}

function open (version) {
    return new Promise((resolve, reject) => {
        const request = indexedDB.open(DATABASE, version)
        request.onupgradeneeded = () => {
            if (!request.result.objectStoreNames.contains(STORE)) {
                request.result.createObjectStore(STORE)
            }
        }
        request.onerror = () => reject(request.error)
        request.onsuccess = () => {
            const database = request.result
            const reset = () => {
                connection = null
            }
            // another tab deletes or upgrades the database, it's opened again with the next access
            database.onversionchange = () => {
                database.close()
                reset()
            }
            database.onclose = reset
            if (database.objectStoreNames.contains(STORE)) {
                return resolve(database)
            }
            database.close()
            resolve(open(database.version + 1))
        }
    })
}

function connect () {
    if (!connection) {
        connection = open()
        connection.catch(() => {
            connection = null
        })
    }
    return connection
}

// Everything happens in one transaction, so other tabs never see a part of a change. fn returns the requests by name.
async function transaction (mode, fn) {
    const database = await connect()
    return new Promise((resolve, reject) => {
        const access = database.transaction(STORE, mode)
        const requests = fn(access.objectStore(STORE))
        access.oncomplete = () => resolve(Object.fromEntries(Object.entries(requests).map(([key, { result }]) => [key, result])))
        access.onerror = access.onabort = () => reject(access.error)
    })
}

const forEachKey = (keys, fn) => Object.fromEntries(keys.map((key) => [key, fn(key)]))

export const db = createDB({
    async read (_namespace, defaults) {
        const values = await transaction('readonly', (store) => forEachKey(Object.keys(defaults), (key) => store.get(key)))
        return forEachKey(Object.keys(defaults), (key) => values[key] ?? defaults[key])
    },
    async write (_namespace, values) {
        const keys = Object.keys(values)
        await transaction('readwrite', (store) => forEachKey(keys, (key) => store.put(values[key], key)))
        notify(keys)
    },
    async remove (_namespace, keys) {
        await transaction('readwrite', (store) => forEachKey(keys, (key) => store.delete(key)))
        notify(keys)
    },
    addListener (callback) {
        listeners.push(callback)
        channel?.addEventListener('message', ({ data }) => callback(data))
    }
})
