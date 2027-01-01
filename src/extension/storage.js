import { createDB } from '../common/db'

const controller = typeof chrome === 'undefined' ? browser : chrome

const call = (namespace, method, argument) => new Promise((resolve, reject) => {
    controller.storage[namespace][method](argument, (result) => {
        const error = controller.runtime.lastError
        error ? reject(new Error(error.message)) : resolve(result)
    })
})

export const db = createDB({
    read: (namespace, defaults) => call(namespace, 'get', defaults),
    write: (namespace, values) => call(namespace, 'set', values),
    remove: (namespace, keys) => call(namespace, 'remove', keys),
    addListener: (callback) => controller.storage.onChanged.addListener((changes) => callback(Object.keys(changes)))
})
