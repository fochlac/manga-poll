// Addresses of series and covers come from users and foreign pages, so they must not lead to internal services.
import dns from 'dns'
import http from 'http'
import https from 'https'
import * as net from 'net'

const MAX_LENGTH = 2000
const INTERNAL_NAMES = /(^|\.)(localhost|localdomain|local|internal|home\.arpa)$/
const INTERNAL_NETWORKS: [string, number][] = [
    ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12],
    ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['198.51.100.0', 24],
    ['203.0.113.0', 24], ['224.0.0.0', 4], ['240.0.0.0', 4],
    // the last three contain IPv4 addresses
    ['100::', 64], ['2001:db8::', 32], ['fc00::', 7], ['fe80::', 10], ['fec0::', 10], ['ff00::', 8],
    ['::', 96], ['64:ff9b::', 96], ['2002::', 16]
]

const family = (address: string) => net.isIP(address) === 6 ? 'ipv6' : 'ipv4'

// the installed types are older than the class
const blockList = new (net as any).BlockList()
INTERNAL_NETWORKS.forEach(([address, prefix]) => blockList.addSubnet(address, prefix, family(address)))

// IPv4 addresses inside of IPv6 (::ffff:127.0.0.1) are checked with the networks for IPv4
const isPublicAddress = (address: string): boolean => net.isIP(address) > 0 && !blockList.check(address, family(address))

/*
 * Checks everything that is visible in the address. A public name might still belong to an internal address, therefore
 * requests have to use publicAgent as well.
 */
export function isPublicUrl (url: unknown): url is string {
    // the strict start excludes everything that is understood differently by getHost() and new URL()
    if (typeof url !== 'string' || url.length > MAX_LENGTH || !/^https?:\/\/[^\s\\@/?#]+([/?#]|$)/i.test(url)) {
        return false
    }
    try {
        const host = new URL(url).hostname.replace(/^\[|\]$|\.$/g, '')
        return net.isIP(host) ? isPublicAddress(host) : host.includes('.') && !INTERNAL_NAMES.test(host)
    }
    catch (e) {
        return false
    }
}

// Runs for each connection and its result is used for it, so the name can't change its address after the check.
export function publicLookup (hostname: string, options: dns.LookupOptions, callback: (...args: unknown[]) => void) {
    dns.lookup(hostname, { ...options, all: true }, (error, addresses) => {
        if (error) {
            return callback(error)
        }
        const allowed = addresses.filter(({ address }) => isPublicAddress(address))
        if (!allowed.length) {
            return callback(new Error(`"${hostname}" is an internal address.`))
        }
        options.all ? callback(null, allowed) : callback(null, allowed[0].address, allowed[0].family)
    })
}

const agentOptions = { lookup: publicLookup } as http.AgentOptions
const httpAgent = new http.Agent(agentOptions)
const httpsAgent = new https.Agent(agentOptions)

// For the option "agent" of node-fetch, which calls it again for each redirect.
export function publicAgent ({ href }: { href: string }) {
    if (!isPublicUrl(href)) {
        throw new Error(`Requests to "${href}" are not allowed.`)
    }
    return href.startsWith('https:') ? httpsAgent : httpAgent
}
