// Settings without the account (see popup-accounts.spec.js), legal disclosure
const { test, expect, createSource } = require('../support')

test('dark theme, supported pages and legal disclosure', async ({ server, api, browser1 }) => {
    await server.start({ sources: [createSource('aaa')] })
    // the list of supported pages is empty until the first run of the scraper is done
    await expect.poll(async () => Object.values((await api.get('/sources/hosts')).payload).flat()).toHaveLength(1)
    const popup = await browser1.openPopup()
    await expect.poll(popup.brightness).toBeGreaterThan(200)
    await popup.openSettings()
    await expect(popup.page.getByRole('link', { name: 'madara.example', exact: true })).toHaveAttribute('href', /madara\.example/)
    await popup.toggleDarkMode()
    await expect.poll(popup.brightness).toBeLessThan(60)
    await popup.closeOverlay('Settings')
    await expect(popup.overlay('Settings')).toBeHidden()

    await popup.page.getByText('Legal Disclosure', { exact: true }).click()
    await expect(popup.page.getByText('Information in accordance with Section 5 TMG')).toBeVisible()
    await popup.reload()
    await expect.poll(popup.brightness).toBeLessThan(60)
})
