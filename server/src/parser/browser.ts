// Reads pages behind Cloudflare. Only loaded if it's necessary, because importing Playwright is slow.
import fetch from 'node-fetch'
import { chromium } from 'playwright-extra'
import StealthPlugin from 'puppeteer-extra-plugin-stealth'
import { getHost } from '../utils/parse'
import { CLOUDFLARE_PAGE } from './request'

chromium.use(StealthPlugin())

async function fetchWithChromium (url: string): Promise<string> {
    const browser = await chromium.launch({ headless: true })
    try {
        const page = await browser.newPage()
        await page.goto(url)
        // the requested page follows, unless the browser is blocked
        await page.waitForFunction(
            // eslint-disable-next-line no-undef
            (pattern) => !new RegExp(pattern).test(document.documentElement.outerHTML),
            CLOUDFLARE_PAGE.source,
            { timeout: 10000 }
        )
        return await page.content()
    }
    finally {
        await browser.close()
    }
}

const token = '2Sl6GiQ2V23ZH1Sbbd7cc026a265656e96d293e8b49126ef9'
async function fetchWithBrowserless (url: string): Promise<string> {
    const response = await fetch(`https://production-sfo.browserless.io/unblock?token=${token}&proxy=residential`, {
        method: 'post',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
            url,
            browserWSEndpoint: false,
            cookies: false,
            content: true,
            screenshot: false,
            waitForSelector: { selector: 'a.series:has(h4)', timeout: 10000 }
        }),
        timeout: 60 * 1000
    }).catch(() => {
        // the original message contains the token, and warnings are public
        throw new Error('browserless doesn\'t answer.')
    })
    if (!response.ok) {
        throw new Error(`browserless answered with ${response.status}: ${await response.text()}`)
    }
    return (await response.json()).content
}

// One page after another, because a browser needs a lot of memory.
let queue: Promise<unknown> = Promise.resolve()
export function fetchWithBrowser (url: string): Promise<string> {
    const page = queue.then(() => fetchWithChromium(url)).catch((e) => {
        // the only site that blocks Chromium, and the service isn't free
        if (getHost(url) !== 'rizzfables.com') throw e
        console.log(`Chromium failed for ${url}, trying browserless: ${e.message}`)
        return fetchWithBrowserless(url)
    })
    queue = page.catch(() => null)
    return page
}
