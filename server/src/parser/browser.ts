// Reads pages behind Cloudflare. Only loaded if it's necessary, because importing Playwright is slow.
import { chromium } from 'playwright-extra'
import StealthPlugin from 'puppeteer-extra-plugin-stealth'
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

// One page after another, because a browser needs a lot of memory.
let queue: Promise<unknown> = Promise.resolve()
export function fetchWithBrowser (url: string): Promise<string> {
    const page = queue.then(() => fetchWithChromium(url))
    queue = page.catch(() => null)
    return page
}
