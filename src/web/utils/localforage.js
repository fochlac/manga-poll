// Lightweight IndexedDB wrapper drop-in for localforage using the exact same database & store name.
const DB_NAME = 'localforage'
const STORE_NAME = 'keyvaluepairs'
let dbPromise = null

function openDB () {
    if (!dbPromise) {
        dbPromise = new Promise((resolve, reject) => {
            const req = indexedDB.open(DB_NAME)
            req.onupgradeneeded = () => {
                if (!req.result.objectStoreNames.contains(STORE_NAME)) {
                    req.result.createObjectStore(STORE_NAME)
                }
            }
            req.onsuccess = () => {
                const db = req.result
                db.onversionchange = () => {
                    db.close()
                    dbPromise = null
                }
                db.onclose = () => {
                    dbPromise = null
                }
                if (db.objectStoreNames.contains(STORE_NAME)) {
                    return resolve(db)
                }
                const nextVersion = db.version + 1
                db.close()
                const upgradeReq = indexedDB.open(DB_NAME, nextVersion)
                upgradeReq.onupgradeneeded = () => {
                    if (!upgradeReq.result.objectStoreNames.contains(STORE_NAME)) {
                        upgradeReq.result.createObjectStore(STORE_NAME)
                    }
                }
                upgradeReq.onsuccess = () => resolve(upgradeReq.result)
                upgradeReq.onerror = () => {
                    dbPromise = null
                    reject(upgradeReq.error)
                }
            }
            req.onerror = () => {
                dbPromise = null
                reject(req.error)
            }
        })
    }
    return dbPromise
}

async function getItem (key) {
    const db = await openDB()
    return new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readonly')
        const req = tx.objectStore(STORE_NAME).get(key)
        req.onsuccess = () => resolve(req.result === undefined ? null : req.result)
        req.onerror = () => reject(req.error)
    })
}

async function setItem (key, value) {
    const db = await openDB()
    return new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readwrite')
        tx.objectStore(STORE_NAME).put(value, key)
        tx.oncomplete = () => resolve(value)
        // also called after errors, and alone if the disk is full
        tx.onabort = () => reject(tx.error)
    })
}

async function removeItem (key) {
    const db = await openDB()
    return new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readwrite')
        tx.objectStore(STORE_NAME).delete(key)
        tx.oncomplete = () => resolve()
        // also called after errors, and alone if the disk is full
        tx.onabort = () => reject(tx.error)
    })
}

export default { getItem, setItem, removeItem }
