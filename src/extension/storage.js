import { createDB } from '../common/db'

const call = (namespace, method, argument) => new Promise((resolve, reject) => {
    chrome.storage[namespace][method](argument, (result) => {
        const error = chrome.runtime.lastError
        error ? reject(new Error(error.message)) : resolve(result)
    })
})

export const db = createDB({
    read: (namespace, defaults) => call(namespace, 'get', defaults),
    write: (namespace, values) => call(namespace, 'set', values),
    remove: (namespace, keys) => call(namespace, 'remove', keys),
    addListener: (callback) => chrome.storage.onChanged.addListener((changes) => callback(Object.keys(changes)))
})
