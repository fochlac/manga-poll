/** @jest-environment node */
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { createWrite, flushWrites, readFile } from '../db'

describe('db', () => {
    let path
    beforeEach(() => {
        path = join(mkdtempSync(join(tmpdir(), 'manga-db-')), 'data.json')
        writeFileSync(path, '{"old":true}')
    })

    it('should store the latest data once and keep a backup', () => {
        jest.useFakeTimers()
        const write = createWrite(path)
        write({ a: 1 })
        write({ a: 2 })
        expect(readFile(path)).toEqual({ old: true })
        jest.advanceTimersByTime(500)
        expect(readFile(path)).toEqual({ a: 2 })
        expect(JSON.parse(readFileSync(`${path}.backup`, 'utf-8'))).toEqual({ old: true })
        expect(existsSync(`${path}.tmp`)).toBe(false)
        jest.useRealTimers()
    })

    it('should store pending data on shutdown', () => {
        createWrite(path)({ a: 3 })
        flushWrites()
        expect(readFile(path)).toEqual({ a: 3 })
    })

    it('should use the backup if the file is broken', () => {
        writeFileSync(`${path}.backup`, '{"backup":true}')
        writeFileSync(path, '{"bro')
        expect(readFile(path)).toEqual({ backup: true })
    })
})
