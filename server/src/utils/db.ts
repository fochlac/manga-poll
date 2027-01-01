import { copyFileSync, readFileSync, renameSync, writeFileSync } from 'fs'
import { resolve } from 'path'

const WRITE_DELAY = 500
const dbFolder = process.env.DB_PATH || resolve(__dirname, '../../db')

export const getDbPath = (name: string) => resolve(dbFolder, name)

const pendingWrites = new Set<() => void>()

export function flushWrites () {
    pendingWrites.forEach((flush) => flush())
}

// Creates a function, which stores the latest passed data at most every 500ms. The file gets replaced in one step, so a
// crash can't leave a partially written file.
export function createWrite (path: string) {
    let timeout = null
    let current = null

    const flush = () => {
        clearTimeout(timeout)
        timeout = null
        pendingWrites.delete(flush)
        try {
            writeFileSync(`${path}.tmp`, JSON.stringify(current, null, 2))
            try {
                copyFileSync(path, `${path}.backup`)
            }
            catch (e) {
                console.error('Could not create backup.', e?.message)
            }
            renameSync(`${path}.tmp`, path)
        }
        catch (e) {
            console.error(`Could not write "${path}".`, e?.message)
        }
    }

    return (data) => {
        current = data
        if (!timeout) {
            pendingWrites.add(flush)
            timeout = setTimeout(flush, WRITE_DELAY)
        }
    }
}

export function readFile<T = any> (
    path: string,
    modificationCallback?: (data: Record<string, T>) => boolean | Promise<boolean>,
    write?: (data: Record<string, T>) => unknown
): Record<string, T> {
    let data: Record<string, T> = {}
    try {
        data = JSON.parse(readFileSync(path, { encoding: 'utf-8' }))
    }
    catch (e) {
        console.log(`Error reading file "${path}". Trying to use backup...`)
        try {
            data = JSON.parse(readFileSync(`${path}.backup`, { encoding: 'utf-8' }))
        }
        catch (e) {
            console.log(`Error reading file "${path}.backup". Reinitializing DB`)
            try {
                copyFileSync(`${path}.backup`, `${path}.backup_${Date.now()}`)
            }
            catch (e) {
                console.log(`Error creating permanant backup file of "${path}.backup".`)
            }
        }
    }
    if (typeof modificationCallback === 'function' && modificationCallback(data) && typeof write === 'function') {
        write(data)
    }
    return data
}
