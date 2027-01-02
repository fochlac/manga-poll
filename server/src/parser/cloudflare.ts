// Recognizes the pages of Cloudflare and reads the page behind them with a browser.
import { Browser } from 'playwright'
import { fetch } from '../utils/fetch'
import { getHost } from '../utils/parse'

const PAGE_TIME_LIMIT = 60 * 1000
// these pages are read with browserless.io if Chromium is blocked
const BROWSERLESS_HOSTS = ['rizzfables.com']

export const testForCloudFlare = (text: string, status: number) => {
    if (
        text.includes('id="challenge-form"') ||
        text.includes('<title>Please Wait... | Cloudflare</title>') ||
        text.includes('<title>Just a moment...</title>') ||
        (status > 400 && text.toLowerCase().includes('cloudflare') && text.includes('form id="challenge-form"'))
    ) {
        throw new Error('Cloudflare-JS-Challenge detected.')
    }

    if (
        text.includes('<title>Attention Required! | Cloudflare</title>') ||
        (text.includes('Access denied') && text.includes('Cloudflare')) ||
        text.includes('id="cf-bubbles"')
    ) {
        throw new Error('Cloudflare-Captcha detected.')
    }
}

const token = '2Sl6GiQ2V23ZH1Sbbd7cc026a265656e96d293e8b49126ef9'
async function fetchWithBrowserless (url: string, selector: string): Promise<string> {
    console.log(`Chromium failed for ${url}. Trying browserless...`)
    const browserlessUrl = `https://production-sfo.browserless.io/unblock?token=${token}&proxy=residential`

    const response = await fetch(browserlessUrl, {
        method: 'post',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
            url,
            browserWSEndpoint: false,
            cookies: false,
            content: true,
            screenshot: false,
            waitForSelector: { selector, timeout: 10000 }
        })
    }, PAGE_TIME_LIMIT)
    if (response.status > 300) {
        console.log(`browserless: Error fetching ${url}`, await response.text())
        return ''
    }
    return (await response.json()).content
}

let isBrowserAllowed = false
let browser: Promise<Browser> | null = null
let queue: Promise<unknown> = Promise.resolve()

export function allowBrowser (isAllowed: boolean) {
    isBrowserAllowed = isAllowed
}

// The browser is started with the first page that needs it and used for all others of the run.
async function getBrowser (): Promise<Browser> {
    if (browser && !(await browser).isConnected()) {
        browser = null
    }
    if (!browser) {
        // loading this is slow, and most runs don't need it
        const { chromium } = await import('playwright-extra')
        const { default: StealthPlugin } = await import('puppeteer-extra-plugin-stealth')
        chromium.use(StealthPlugin())
        browser = chromium.launch({ headless: true }) as Promise<Browser>
    }
    return browser
}

export async function closeBrowser () {
    const current = browser
    browser = null
    await (await current?.catch(() => null))?.close()
}

async function readPage (url: string): Promise<string> {
    const context = await (await getBrowser()).newContext()
    try {
        const page = await context.newPage()
        await page.goto(url)
        await page.waitForFunction(
            () => {
                // eslint-disable-next-line no-undef
                const text = document.body.innerHTML
                if (
                    text.includes('<title>Please Wait... | Cloudflare</title>') ||
                    (text.toLowerCase().includes('cloudflare') && text.includes('form id="challenge-form"'))
                ) {
                    return false
                }
                if (
                    text.includes('<title>Attention Required! | Cloudflare</title>') ||
                    (text.includes('Access denied') && text.includes('Cloudflare')) ||
                    text.includes('id="cf-bubbles"') ||
                    text.includes('data-translate="blocked_why_headline"') ||
                    text.includes('Verifying you are human')
                ) {
                    throw new Error('Cloudflare block detected')
                }
                return true
            },
            { timeout: 10000 }
        )
        // eslint-disable-next-line no-undef
        return await page.evaluate(() => document.body.innerHTML)
    }
    finally {
        // not awaited, the browser might hang
        context.close().catch(() => console.log(`Unable to close ${url}.`))
    }
}

async function fetchWithBrowser (url: string): Promise<string> {
    let timer: NodeJS.Timeout
    const timeout = new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => reject(new Error('Timeout')), PAGE_TIME_LIMIT)
    })
    try {
        const body = await Promise.race([readPage(url), timeout])
        console.log(`Fetched ${url} via Chromium.`)
        return body
    }
    catch (e) {
        console.log(`Error while fetching ${url} via Chromium:`, e?.message?.split('\n')[0])
        return ''
    }
    finally {
        clearTimeout(timer)
    }
}

// One page after another. Returns an empty text if it isn't possible or not allowed in this run.
export async function fetchCloudflarePage (url: string, browserlessSelector?: string): Promise<string> {
    if (!isBrowserAllowed) {
        console.log(`Cloudflare detected for ${url}.`)
        return ''
    }
    console.log(`Cloudflare detected for ${url}. Queueing fetch via Chromium.`)
    const result = queue.then(() => fetchWithBrowser(url))
    queue = result
    const body = await result
    if (!body && browserlessSelector && BROWSERLESS_HOSTS.includes(getHost(url))) {
        return fetchWithBrowserless(url, browserlessSelector)
    }
    return body
}
