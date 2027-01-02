// Addresses of series and covers come from users and foreign pages, so they must not lead to internal services.
import dns from 'dns'
import http from 'http'
import https from 'https'
import * as net from 'net'

const MAX_LENGTH = 2000
const INTERNAL_NAMES = /(^|\.)(localhost|localdomain|local|internal|home\.arpa)$/

// the installed types are older than the class
const internalNetworks = new (net as any).BlockList()
;[
    ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12],
    ['192.0.0.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['224.0.0.0', 3]
].forEach(([address, prefix]) => internalNetworks.addSubnet(address, prefix))

/*
 * Checks everything that is visible in the address. A public name might still belong to an internal address, therefore
 * requests have to use publicAgent as well. IPv6 addresses don't contain a dot, so they are never allowed.
 */
export function isPublicUrl (url: unknown): url is string {
    // the strict start excludes everything that is understood differently by getHost() and new URL()
    if (typeof url !== 'string' || url.length > MAX_LENGTH || !/^https?:\/\/[^\s\\@/?#]+([/?#]|$)/i.test(url)) {
        return false
    }
    try {
        const host = new URL(url).hostname.replace(/\.$/, '')
        return host.includes('.') && !INTERNAL_NAMES.test(host) && !(net.isIP(host) && internalNetworks.check(host))
    }
    catch (e) {
        return false
    }
}

// Runs for each connection and its result is used for it, so the name can't change its address after the check.
export function publicLookup (hostname: string, options: dns.LookupOneOptions, callback: (...args: unknown[]) => void) {
    dns.lookup(hostname, options, (error, address, family) => {
        if (!error && internalNetworks.check(address)) {
            return callback(new Error(`"${hostname}" is an internal address.`))
        }
        callback(error, address, family)
    })
}

// with a family, only one address is requested
const agentOptions = { family: 4, lookup: publicLookup } as http.AgentOptions
const httpAgent = new http.Agent(agentOptions)
const httpsAgent = new https.Agent(agentOptions)

// For the option "agent" of node-fetch, which calls it again for each redirect.
export function publicAgent ({ href }: { href: string }) {
    if (!isPublicUrl(href)) {
        throw new Error(`Requests to "${href}" are not allowed.`)
    }
    return href.startsWith('https:') ? httpsAgent : httpAgent
}
