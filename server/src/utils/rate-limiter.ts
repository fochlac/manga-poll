import { maskKeys } from './keys'

// Far more than one client with popup, service worker and web app needs, because it waits for most of the answers.
const SLOW_DOWN = 50
const BLOCK = 300
const PERIOD = 30 * 1000
const DELAY = 5000

const requests = new Map<string, number>()
setInterval(() => requests.clear(), PERIOD)

export function rateLimiter (req, res, next) {
    const ip = req.headers.proxy_ip || req.socket.remoteAddress
    const count = (requests.get(ip) || 0) + 1
    requests.set(ip, count)

    if (count >= BLOCK) {
        return res.status(429).json({ valid: false, message: 'Too many requests.' })
    }
    console.log(`${req.method}-request ${count} from ip "${ip}" to ${maskKeys(req.originalUrl)}`)
    count >= SLOW_DOWN ? setTimeout(next, DELAY) : next()
}
