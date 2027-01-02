/** @jest-environment node */
import http from 'http'
import { Readable } from 'stream'
import { runInThisContext } from 'vm'
import { fetch } from '../fetch'

// this version of jest doesn't know it
global.AbortController = runInThisContext('AbortController')

describe('fetch', () => {
    const agent = new http.Agent()
    let server
    let requests
    let closed

    beforeEach(async () => {
        requests = 0
        server = http.createServer((req, res) => {
            requests++
            requests <= closed ? req.socket.destroy() : res.end('ok')
        })
        await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
    })

    afterEach(() => new Promise((resolve) => server.close(resolve)))

    const send = (options) => fetch(`http://127.0.0.1:${server.address().port}/`, { agent, ...options })

    test('sends a request again if the site closes the connection', async () => {
        closed = 1
        expect(await (await send()).text()).toBe('ok')
        expect(requests).toBe(2)
    })

    test('gives up after the second try', async () => {
        closed = 2
        await expect(send()).rejects.toThrow()
        expect(requests).toBe(2)
    })

    test('does not repeat a request with a stream', async () => {
        closed = 1
        await expect(send({ method: 'POST', body: Readable.from(['a']) })).rejects.toThrow()
        expect(requests).toBe(1)
    })
})
