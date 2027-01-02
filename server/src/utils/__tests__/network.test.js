/** @jest-environment node */
import dns from 'dns'
import { createServer } from 'http'
import fetch from 'node-fetch'
import { isPublicUrl, publicAgent } from '../network'

describe('isPublicUrl', () => {
    it.each([
        'https://example.com', 'http://example.com:8080/manga/a/?b=c#d', 'https://www.site.co.uk/a@b', 'https://8.8.8.8/', 'https://[2606:4700::1111]/'
    ])('should allow %s', (url) => expect(isPublicUrl(url)).toBe(true))

    it.each([
        undefined, 5, '', 'example.com', 'ftp://example.com/', 'file:///etc/passwd', 'javascript:alert(1)//https://example.com',
        'http://localhost/', 'http://localhost./', 'http://redis:6379/', 'http://db.internal/', 'http://printer.local/',
        'http://127.0.0.1/', 'http://127.1/', 'http://2130706433/', 'http://0x7f.0.0.1/', 'http://0.0.0.0/', 'http://10.1.2.3/', 'http://172.20.0.1/',
        'http://192.168.0.1/', 'http://169.254.169.254/latest/meta-data/', 'http://100.64.0.1/', 'http://[::1]/', 'http://[::]/',
        'http://[::ffff:127.0.0.1]/', 'http://[fd00::1]/', 'http://[fe80::1]/', 'http://[64:ff9b::7f00:1]/',
        'http://example.com@127.0.0.1/', 'http://127.0.0.1\\@example.com/', `https://example.com/${'a'.repeat(3000)}`
    ])('should reject %s', (url) => expect(isPublicUrl(url)).toBe(false))
})

describe('publicAgent', () => {
    let server, port, requests
    const resolveTo = (...addresses) => jest.spyOn(dns, 'lookup').mockImplementation((_host, _options, callback) =>
        process.nextTick(callback, null, addresses.map((address) => ({ address, family: address.includes(':') ? 6 : 4 }))))

    beforeEach(async () => {
        requests = 0
        server = createServer((_req, res) => {
            requests++
            res.end('secret')
        })
        await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
        port = server.address().port
    })
    afterEach(() => {
        jest.restoreAllMocks()
        return new Promise((resolve) => server.close(resolve))
    })

    it('should not connect to a public name with an internal address', async () => {
        resolveTo('127.0.0.1', '::1')
        await expect(fetch(`http://example.com:${port}/`, { agent: publicAgent })).rejects.toThrow('"example.com" is an internal address')
        await expect(fetch(`http://127.0.0.1:${port}/`, { agent: publicAgent })).rejects.toThrow('not allowed')
        expect(requests).toBe(0)
    })
})
