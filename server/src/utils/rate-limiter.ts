import { maskKeys } from './keys'

const DELAY = 5000

/*
 * From `slowDown` requests per period on, each request of this ip has to wait. Clients send most of their requests one
 * after another, so even several of them behind the same ip don't reach `block`.
 */
export function createRateLimiter ({ slowDown, block, seconds }: { slowDown: number; block: number; seconds: number }) {
    const requests = new Map<string, number>()
    setInterval(() => requests.clear(), seconds * 1000)

    return (req, res, next) => {
        const ip = String(req.headers.proxy_ip || req.socket.remoteAddress).replace('::ffff:', '')
        const count = (requests.get(ip) || 0) + 1
        requests.set(ip, count)

        if (count === slowDown || count === block) {
            console.log(`IP ${ip} exceeded rate limit with ${count} requests in ${seconds} seconds. ${count === block ? 'Blocking' : 'Slowing down'}.`)
        }
        if (count >= block) {
            return res.status(429).json({ valid: false, message: 'Too many requests.' })
        }
        console.log(`${req.method}-request from ip "${ip}" to ${maskKeys(req.originalUrl)}`)
        if (count >= slowDown) {
            return setTimeout(next, DELAY)
        }
        next()
    }
}
