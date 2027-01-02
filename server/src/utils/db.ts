import { copyFileSync, linkSync, readFileSync, renameSync, rmSync, writeFileSync } from 'fs'
import { open, rm } from 'fs/promises'
import { resolve } from 'path'

// clients got a confirmation for most of the changes, so they have to be stored soon
const WRITE_DELAY = 500
const RETRY_DELAY = 20 * 1000
const CHUNK_SIZE = 256 * 1024
const dbFolder = process.env.DB_PATH || resolve(__dirname, '../../db')

export const getDbPath = (name: string) => resolve(dbFolder, name)

interface Writer {
    delay: number
    flush: () => void
}

// files with changes which aren't stored yet
const pending = new Set<Writer>()
// files which couldn't be read, their backup is the only copy until the next write is finished
const brokenFiles = new Set<string>()

// Stores all changes synchronously, those which are confirmed to clients first.
export function flushWrites () {
    Array.from(pending).sort((a, b) => a.delay - b.delay).forEach(({ flush }) => flush())
}

// The backup is replaced in one step too, so there is always at least one complete file.
function createBackup (path: string) {
    const next = `${path}.backup.tmp`
    try {
        rmSync(next, { force: true })
        try {
            // costs nothing, the current file isn't changed but replaced afterwards
            linkSync(path, next)
        }
        catch (e) {
            if (e?.code === 'ENOENT') return
            copyFileSync(path, next)
        }
        renameSync(next, `${path}.backup`)
    }
    catch (e) {
        console.error('Could not create backup.', e?.message)
    }
}

// Has to stay synchronous: a shutdown can't interrupt it, and nothing of it can happen after the shutdown wrote newer data.
function replaceFile (path: string, newFile: string) {
    if (!brokenFiles.has(path)) {
        createBackup(path)
    }
    renameSync(newFile, path)
    brokenFiles.delete(path)
}

// Same result as JSON.stringify(data), but in small parts to keep the server responsive.
function * stringify (data: Record<string, unknown>) {
    let chunk = '{'
    let separator = ''
    for (const key of Object.keys(data)) {
        const value = JSON.stringify(data[key])
        // removed in the meantime
        if (value !== undefined) {
            chunk += `${separator}${JSON.stringify(key)}:${value}`
            separator = ','
        }
        if (chunk.length >= CHUNK_SIZE) {
            yield chunk
            chunk = ''
        }
    }
    yield `${chunk}}`
}

/*
 * Returns a function which stores the passed data after the delay, together with all changes until then. It can be called
 * with a shorter delay for a single change. The data may be changed while it is written, if the function is called
 * afterwards. The file gets replaced in one step, so a crash can't leave a partially written file.
 */
export function createWrite (path: string, defaultDelay = WRITE_DELAY) {
    let current: Record<string, unknown> = null
    let timeout: NodeJS.Timeout = null
    let due = Infinity
    let hasChanges = false
    let job: { isCancelled: boolean } = null

    const writer: Writer = { delay: defaultDelay, flush }

    function clearTimer () {
        clearTimeout(timeout)
        timeout = null
        due = Infinity
    }

    function flush () {
        clearTimer()
        if (job) {
            job.isCancelled = true
        }
        try {
            // not the file of a running job, it might still be written to
            writeFileSync(`${path}.flush.tmp`, JSON.stringify(current))
            replaceFile(path, `${path}.flush.tmp`)
            hasChanges = false
            pending.delete(writer)
        }
        catch (e) {
            console.error(`Could not write "${path}".`, e?.message)
        }
    }

    async function write () {
        clearTimer()
        // starts again as soon as the running one is finished
        if (job) return

        let retryDelay = defaultDelay
        const currentJob = job = { isCancelled: false }
        hasChanges = false
        try {
            const file = await open(`${path}.tmp`, 'w')
            try {
                for (const chunk of stringify(current)) {
                    await file.writeFile(chunk)
                    if (currentJob.isCancelled) break
                }
                await file.datasync()
            }
            finally {
                await file.close()
            }
            if (currentJob.isCancelled) {
                return await rm(`${path}.tmp`, { force: true })
            }
            replaceFile(path, `${path}.tmp`)
        }
        catch (e) {
            console.error(`Could not write "${path}".`, e?.message)
            hasChanges = hasChanges || !currentJob.isCancelled
            retryDelay = RETRY_DELAY
        }
        finally {
            job = null
            if (!hasChanges) {
                pending.delete(writer)
            }
            else if (!timeout) {
                schedule(retryDelay)
            }
        }
    }

    function schedule (delay: number) {
        if (Date.now() + delay < due) {
            clearTimeout(timeout)
            due = Date.now() + delay
            timeout = setTimeout(write, delay)
        }
    }

    return (data: Record<string, unknown>, delay = defaultDelay) => {
        current = data
        hasChanges = true
        pending.add(writer)
        schedule(delay)
    }
}

function parseFile (path: string) {
    const data = JSON.parse(readFileSync(path, { encoding: 'utf-8' }))
    if (typeof data !== 'object' || !data) {
        throw new Error('Unexpected content.')
    }
    return data
}

// migrate changes the data and returns true, if the result has to be stored with the passed function
export function readFile<T = any> (
    path: string,
    migrate?: (data: Record<string, T>) => boolean,
    write?: (data: Record<string, T>) => unknown
): Record<string, T> {
    let data: Record<string, T> = {}
    try {
        data = parseFile(path)
    }
    catch (e) {
        brokenFiles.add(path)
        console.log(`Error reading file "${path}". Trying to use backup...`)
        try {
            data = parseFile(`${path}.backup`)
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
    if (migrate?.(data)) {
        write?.(data)
    }
    return data
}
