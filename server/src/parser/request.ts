import fetch from 'node-fetch'
import { publicAgent } from '../utils/network'
import { pause } from '../utils/timing'

// For the headers and again for the body. Parsing blocks the worker, so big pages take much longer than the site needs.
const TIME_LIMIT = 30 * 1000
// minimum time between the start of two requests to the same host
const REQUEST_INTERVAL = 500
// a host is skipped until the end of the run after this many timeouts in a row
const MAX_TIMEOUTS = 3

const headers = {
    accept:
        'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,image/apng,*/*;q=0.8,application/signed-exchange;v=b3;q=0.9',
    'accept-encoding': 'gzip, deflate, br',
    'accept-language': 'en-US,en;q=0.9',
    dnt: '1',
    'sec-ch-ua': '"Chromium";v="92", " Not A;Brand";v="99", "Google Chrome";v="92"',
    'sec-ch-ua-mobile': '?0',
    'sec-fetch-dest': 'document',
    'sec-fetch-mode': 'navigate',
    'sec-fetch-site': 'none',
    'sec-fetch-user': '?1',
    'upgrade-insecure-requests': '1',
    'user-agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/92.0.4515.159 Safari/537.36'
}

// Cloudflare shows these pages instead of the requested one
export const CLOUDFLARE_PAGE = new RegExp([
    '<title>(Please Wait\\.\\.\\. \\| Cloudflare|Just a moment\\.\\.\\.|Attention Required! \\| Cloudflare)</title>',
    'id="(challenge-form|cf-bubbles)"',
    'Access denied[^]*Cloudflare'
].join('|'))

const nextRequests: Record<string, number> = {}
const timeouts: Record<string, number> = {}

export async function fetchBody (url: string, options: Record<string, unknown> = {}): Promise<string> {
    const { host } = new URL(url)
    const start = Math.max(Date.now(), nextRequests[host] || 0)
    nextRequests[host] = start + REQUEST_INTERVAL
    await pause(start - Date.now())
    if (timeouts[host] >= MAX_TIMEOUTS) {
        throw new Error(`Skipped, ${host} doesn't answer.`)
    }

    try {
        const response = await fetch(url, {
            agent: publicAgent,
            timeout: TIME_LIMIT,
            ...options,
            headers: { ...headers, ...options.headers as Record<string, string> }
        })
        const body = await response.text()
        timeouts[host] = 0
        if (CLOUDFLARE_PAGE.test(body)) {
            throw new Error('Cloudflare page detected.')
        }
        if (!response.ok) {
            throw new Error(`Unable to get chapter page with response code "${response.status}".`)
        }
        return body
    }
    catch (e) {
        // "request-timeout" or "body-timeout"
        if (e.type?.includes('timeout')) {
            timeouts[host] = (timeouts[host] || 0) + 1
        }
        throw e
    }
}

export const fetchJson = async (url: string) => JSON.parse(await fetchBody(url))
