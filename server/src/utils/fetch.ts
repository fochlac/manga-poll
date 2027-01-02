import http from 'http'
import https from 'https'
import nodeFetch from 'node-fetch'

export const headers = {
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

// Connections are reused. Idle ones are closed after 3 seconds, before the sites do it (Apache after 5).
export function createAgent (options: https.AgentOptions = {}) {
    const httpAgent = new http.Agent({ keepAlive: true, timeout: 3000 })
    const httpsAgent = new https.Agent({ keepAlive: true, timeout: 3000, ...options })

    return ({ protocol }: { protocol: string }) => (protocol === 'http:' ? httpAgent : httpsAgent)
}

const defaultAgent = createAgent()

/*
 * Aborts the request if the headers don't arrive within the time limit, or if the body needs longer than that
 * afterwards. Reading the body rejects in this case.
 */
export async function fetch (url: string, options = {}, timeLimit = 15000) {
    const controller = new AbortController()
    const startTimer = () => setTimeout(() => controller.abort(), timeLimit)
    let timer = startTimer()

    try {
        const response = await nodeFetch(url, { agent: defaultAgent, ...options, signal: controller.signal })
        clearTimeout(timer)
        timer = startTimer()
        ;['end', 'error', 'close'].forEach((event) => response.body.once(event, () => clearTimeout(timer)))
        return response
    }
    catch (e) {
        clearTimeout(timer)
        throw e
    }
}
