/** @jest-environment node */
import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

describe('db', () => {
    const folder = mkdtempSync(join(tmpdir(), 'manga-db-'))
    const path = join(folder, 'data.json')
    const read = (suffix = '') => JSON.parse(readFileSync(`${path}${suffix}`, 'utf-8'))
    let db

    beforeAll(() => {
        process.env.DB_PATH = folder
        db = require('../db')
    })

    it('should store all changes of a short time once and keep a backup', async () => {
        writeFileSync(path, '{"old":1}')
        const [data, save] = db.openFile('data.json')
        data.a = 1
        save()
        data.a = 2
        save()
        expect(read()).toEqual({ old: 1 })
        await wait(700)
        expect(read()).toEqual({ old: 1, a: 2 })
        expect(read('.backup')).toEqual({ old: 1 })
        expect(readdirSync(folder).sort()).toEqual(['data.json', 'data.json.backup'])
    })

    it('should store pending data on shutdown', () => {
        const [data, save] = db.openFile('data.json')
        data.a = 3
        save()
        db.flushWrites()
        expect(read()).toEqual({ old: 1, a: 3 })
    })

    it('should use the backup if the file is broken, and not replace it with the broken file', () => {
        writeFileSync(`${path}.backup`, '{"backup":true}')
        writeFileSync(path, '{"bro')
        const [data, save] = db.openFile('data.json')
        expect({ ...data }).toEqual({ backup: true })

        data.a = 1
        save()
        db.flushWrites()
        expect(read()).toEqual({ backup: true, a: 1 })
        expect(read('.backup')).toEqual({ backup: true })
    })

    it('should not know the names of methods', () => {
        expect(db.openFile('data.json')[0].constructor).toBeUndefined()
        expect(db.openFile('new.json')[0].constructor).toBeUndefined()
    })
})
