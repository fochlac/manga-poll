// npm run test:e2e [-- --no-build] [-- <all arguments of "playwright test">]
const { spawnSync } = require('child_process')
const { build } = require('./support/build')
const paths = require('./support/paths')

async function run () {
    const args = process.argv.slice(2)
    // npm handles the option itself, if the separating "--" gets lost (PowerShell)
    const skipBuild = args.includes('--no-build') || Boolean(process.env.E2E_NO_BUILD) || process.env.npm_config_build === ''
    if (!skipBuild) {
        await build()
    }
    const { status } = spawnSync(process.execPath, [
        require.resolve('@playwright/test/cli'),
        'test',
        '--config',
        require.resolve('./playwright.config'),
        ...args.filter((arg) => arg !== '--no-build')
    ], { cwd: paths.root, stdio: 'inherit' })
    process.exit(status ?? 1)
}

run().catch((error) => {
    console.error(error)
    process.exit(1)
})
