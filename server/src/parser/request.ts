import { fetch, headers } from '../utils/fetch'
import { pause } from '../utils/timing'
import { testForCloudFlare } from './cloudflare'

// Minimum time between the start of two requests to the same host
const REQUEST_INTERVAL = 500
// the API of MangaDex allows 5 requests per second, and there is one for each series
const REQUEST_INTERVALS: Record<string, number> = { 'api.mangadex.org': 250 }
// a host is skipped until the end of the run after this many timeouts in a row
const MAX_TIMEOUTS = 3

interface Page {
    body: string
    status: number
}

const hosts: Record<string, { nextRequest: number; timeouts: number }> = {}

/*
 * Reading a page blocks the thread. If many answers arrive at the same time, only one is read after another, and the
 * other connections are handled in between. Otherwise they would reach their time limit, although the site answered.
 */
let turn: Promise<unknown> = Promise.resolve()
function waitForTurn () {
    turn = turn.then(() => new Promise((resolve) => setImmediate(resolve)))
    return turn
}

// Status and body are not checked.
export async function fetchPage (url: string, options: Record<string, unknown> = {}): Promise<Page> {
    const { host } = new URL(url)
    const state = hosts[host] = hosts[host] || { nextRequest: 0, timeouts: 0 }
    const delay = state.nextRequest - Date.now()
    state.nextRequest = Date.now() + Math.max(delay, 0) + (REQUEST_INTERVALS[host] || REQUEST_INTERVAL)
    if (delay > 0) {
        await pause(delay)
    }
    if (state.timeouts >= MAX_TIMEOUTS) {
        throw new Error(`Skipped, ${host} doesn't answer.`)
    }

    try {
        const response = await fetch(url, { ...options, headers: { ...headers, ...options.headers as Record<string, string> } })
        const body = await response.text()
        state.timeouts = 0
        await waitForTurn()
        return { body, status: response.status }
    }
    catch (e) {
        if (e?.name !== 'AbortError') throw e
        state.timeouts += 1
        throw new Error(`Timeout, no complete answer from ${host}.`)
    }
}

export function checkPage ({ body, status }: Page): string {
    testForCloudFlare(body, status)

    if (status >= 300) {
        throw new Error(`Unable to get chapter page with response code "${status}".`)
    }
    return body
}

export const fetchBody = async (url: string, options?: Record<string, unknown>) => checkPage(await fetchPage(url, options))

export const fetchJson = async (url: string) => JSON.parse(await fetchBody(url))
