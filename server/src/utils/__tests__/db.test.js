/** @jest-environment node */
import { existsSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { createWrite, flushWrites, readFile } from '../db'

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const waitFor = async (fn) => {
    while (!fn()) await wait(5)
}

jest.setTimeout(30000)

describe('db', () => {
    let path
    const read = (suffix = '') => JSON.parse(readFileSync(`${path}${suffix}`, 'utf-8'))
    beforeEach(() => {
        path = join(mkdtempSync(join(tmpdir(), 'manga-db-')), 'data.json')
        writeFileSync(path, '{"old":true}')
    })

    it('should store the latest data once and keep a backup', async () => {
        const write = createWrite(path, 50)
        write({ a: 1 })
        write({ a: 2 })
        await wait(10)
        expect(read()).toEqual({ old: true })
        await waitFor(() => read().a === 2)
        expect(read('.backup')).toEqual({ old: true })

        write({ a: 3 })
        await waitFor(() => read().a === 3)
        expect(read('.backup')).toEqual({ a: 2 })
        expect(readdirSync(join(path, '..')).sort()).toEqual(['data.json', 'data.json.backup'])
    })

    it('should use the shortest delay', async () => {
        const write = createWrite(path, 60000)
        write({ a: 1 })
        write({ a: 2 }, 10)
        write({ a: 3 })
        await waitFor(() => read().a === 3)
    })

    it('should store pending data on shutdown', () => {
        createWrite(path)({ a: 3 })
        flushWrites()
        expect(read()).toEqual({ a: 3 })
    })

    it('should write the same as JSON.stringify', async () => {
        const data = { ...Object.fromEntries(Array.from({ length: 5000 }, (_, i) => [`"key" ${i} ä\n`, { text: 'ü'.repeat(100), i }])), skipped: undefined, empty: null }
        createWrite(path, 1)(data)
        await waitFor(() => !read().old)
        expect(readFileSync(path, 'utf-8')).toBe(JSON.stringify(data))
        createWrite(path, 1)({})
        await waitFor(() => !read().empty && !read('.backup').old)
        expect(readFileSync(path, 'utf-8')).toBe('{}')
    })

    it('should store the newest data if the shutdown happens while writing', async () => {
        const data = Object.fromEntries(Array.from({ length: 50000 }, (_, i) => [i, { text: 'x'.repeat(100) }]))
        const write = createWrite(path, 1)
        // different progress of the running job
        for (let i = 0; i <= 10; i++) {
            data.version = i
            write(data)
            // or it's already finished
            await waitFor(() => existsSync(`${path}.tmp`) || read().version === i)
            await wait(i * 3)
            data.version = `${i}-final`
            write(data)
            flushWrites()
            expect(read().version).toBe(`${i}-final`)
            expect(read('.backup')).toBeDefined()
            // nothing of the cancelled job may replace it afterwards
            await wait(30)
            expect(readFileSync(path, 'utf-8') === JSON.stringify(data)).toBe(true)
        }
    })

    it('should write changes which happen while writing', async () => {
        const data = Object.fromEntries(Array.from({ length: 50000 }, (_, i) => [i, { text: 'x'.repeat(100) }]))
        const write = createWrite(path, 1)
        write(data)
        await waitFor(() => existsSync(`${path}.tmp`) || read()[0])
        data[0] = 'changed'
        delete data[49999]
        write(data)
        await waitFor(() => read()[0] === 'changed')
        expect(readFileSync(path, 'utf-8') === JSON.stringify(data)).toBe(true)
    })

    it('should use the backup if the file is broken, and keep it until the data is stored', async () => {
        writeFileSync(`${path}.backup`, '{"backup":true}')
        writeFileSync(path, '{"bro')
        expect(readFile(path)).toEqual({ backup: true })

        createWrite(path)({ a: 1 })
        flushWrites()
        expect(read()).toEqual({ a: 1 })
        expect(read('.backup')).toEqual({ backup: true })
    })
})
