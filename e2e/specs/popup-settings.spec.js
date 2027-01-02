// Settings of the popup without the account (see popup-accounts.spec.js), legal disclosure
const { test, expect, ACCOUNT, HOUR, createAccount, createChapter, createSource } = require('../support')

const source = createSource('aaa')
async function startServer (server, api) {
    await server.start({
        sources: [source, createSource('bbb', { url: 'https://manhua.example/manga/bbb/' })],
        chapters: [createChapter(source, 1, { age: HOUR })],
        accounts: [createAccount({ sources: [source], lastSeen: 0 })]
    })
    // the list of supported pages is empty until the first run of the scraper is done
    await expect.poll(async () => Object.values((await api.get('/sources/hosts')).payload).flat()).toHaveLength(2)
}

test('the dark theme can be enabled and is kept', async ({ server, api, browser1 }) => {
    await startServer(server, api)
    const isLight = ({ background, text }) => background > 200 && text < 60
    const popup = await browser1.openPopup()
    await expect.poll(async () => isLight(await popup.colors())).toBe(true)
    await popup.openSettings()
    await expect(popup.overlay('Settings')).toBeVisible()
    await popup.toggleDarkMode()
    const isDark = ({ background, text }) => background < 60 && text > 200
    await expect.poll(async () => isDark(await popup.colors())).toBe(true)
    await popup.closeOverlay('Settings')
    await expect(popup.overlay('Settings')).toBeHidden()
    await popup.close()

    const next = await browser1.openPopup()
    await expect.poll(async () => isDark(await next.colors())).toBe(true)
    await next.openSettings()
    await next.toggleDarkMode()
    await expect.poll(async () => isLight(await next.colors())).toBe(true)
})

test('supported pages and legal disclosure', async ({ server, api, browser1 }) => {
    await startServer(server, api)
    const popup = await browser1.openPopup()
    const { page } = popup
    await popup.openSettings()
    await expect(page.getByText('Supported Pages')).toBeVisible()
    for (const host of ['madara.example', 'manhua.example']) {
        await expect(page.getByRole('link', { name: host, exact: true })).toHaveAttribute('href', new RegExp(host))
    }
    // notifications are only available in the web app
    await expect(page.getByText(/notification/i)).toHaveCount(0)
    // the gear also closes the settings
    await popup.openSettings()
    await expect(popup.overlay('Settings')).toBeHidden()

    const title = 'Legal Disclosure and Privacy Policy'
    await page.getByText('Legal Disclosure', { exact: true }).click()
    await expect(popup.overlay(title)).toBeVisible()
    await expect(page.getByText('Information in accordance with Section 5 TMG')).toBeVisible()
    await popup.closeOverlay(title)
    await expect(popup.overlay(title)).toBeHidden()
})

test('B17: the supported pages are loaded again after an error', async ({ server, api, traffic, browser1 }) => {
    await startServer(server, api)
    await browser1.connect(ACCOUNT.key)
    traffic.fail('GET', '/api/sources/hosts')
    const popup = await browser1.openPopup()
    await popup.openSettings()
    await expect.poll(() => traffic.sent('GET', '/api/sources/hosts')).toHaveLength(1)
    await popup.closeOverlay('Settings')
    await expect(popup.overlay('Settings')).toBeHidden()

    traffic.restore()
    await popup.openSettings()
    await expect(popup.page.getByText('Supported Pages')).toBeVisible()
    // B17: SupportedHosts.jsx only sends one request
    test.fail()
    await expect(popup.page.getByRole('link', { name: 'madara.example', exact: true })).toBeVisible({ timeout: 2000 })
})
