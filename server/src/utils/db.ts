import { copyFileSync, existsSync, readFileSync, renameSync, writeFileSync } from 'fs'
import { resolve } from 'path'

const WRITE_DELAY = 500
const dbFolder = process.env.DB_PATH || resolve(__dirname, '../../db')

// files with changes which aren't stored yet
const pending = new Set<() => void>()

export function flushWrites () {
    pending.forEach((write) => write())
}

// Clients send the ids, without a prototype "constructor" is as unknown as any other wrong id.
const parseFile = (path: string) => Object.setPrototypeOf(JSON.parse(readFileSync(path, 'utf-8')), null)

function readFile (path: string) {
    const backup = `${path}.backup`
    let data
    try {
        return parseFile(path)
    }
    catch (e) {
        console.log(`Error reading file "${path}". Trying to use backup...`)
    }
    try {
        data = parseFile(backup)
    }
    catch (e) {
        console.log(`Error reading file "${backup}". Reinitializing DB`)
        if (existsSync(backup)) {
            copyFileSync(backup, `${backup}_${Date.now()}`)
        }
        return Object.create(null)
    }
    // otherwise the next write would replace the backup with the broken file
    copyFileSync(backup, path)
    return data
}

/*
 * Returns the content of the file, and a function which stores it together with all changes of the next 500 ms. The file
 * gets replaced in one step, so a crash can't leave a partially written file.
 */
export function openFile<T> (name: string): [data: Record<string, T>, save: () => void] {
    const path = resolve(dbFolder, name)
    const data = readFile(path)
    let timeout: NodeJS.Timeout

    function write () {
        clearTimeout(timeout)
        pending.delete(write)
        try {
            writeFileSync(`${path}.tmp`, JSON.stringify(data))
            if (existsSync(path)) {
                copyFileSync(path, `${path}.backup`)
            }
            renameSync(`${path}.tmp`, path)
        }
        catch (e) {
            console.error(`Could not write "${path}".`, e?.message)
        }
    }

    return [data, () => {
        if (!pending.has(write)) {
            pending.add(write)
            timeout = setTimeout(write, WRITE_DELAY)
        }
    }]
}
