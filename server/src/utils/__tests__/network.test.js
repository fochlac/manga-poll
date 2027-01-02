/** @jest-environment node */
import dns from 'dns'
import { createServer } from 'http'
import fetch from 'node-fetch'
import { isPublicUrl, publicAgent } from '../network'

describe('isPublicUrl', () => {
    it.each(['https://example.com', 'http://example.com:8080/manga/a/?b=c#d', 'https://8.8.8.8/'])('should allow %s', (url) =>
        expect(isPublicUrl(url)).toBe(true))

    it.each([
        undefined, '/series/some-story', 'file:///etc/passwd', 'http://localhost/', 'http://redis:6379/', 'http://printer.local/',
        'http://127.0.0.1/', 'http://127.1/', 'http://2130706433/', 'http://10.1.2.3/', 'http://172.20.0.1/', 'http://192.168.0.1/',
        'http://169.254.169.254/latest/meta-data/', 'http://[::1]/', 'http://[::ffff:127.0.0.1]/',
        'http://example.com@127.0.0.1/', 'http://127.0.0.1\\@example.com/'
    ])('should reject %s', (url) => expect(isPublicUrl(url)).toBe(false))
})

it('should not connect to a public name with an internal address', async () => {
    const onRequest = jest.fn((_req, res) => res.end())
    const server = createServer(onRequest)
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
    jest.spyOn(dns, 'lookup').mockImplementation((_host, _options, callback) => process.nextTick(callback, null, '127.0.0.1', 4))

    await expect(fetch(`http://example.com:${server.address().port}/`, { agent: publicAgent })).rejects.toThrow('"example.com" is an internal address')
    expect(onRequest).not.toHaveBeenCalled()
    await new Promise((resolve) => server.close(resolve))
})
