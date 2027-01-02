// npm run test:e2e [-- --no-build] [-- <all arguments of "playwright test">]
const { spawnSync } = require('child_process')
const fs = require('fs')
const path = require('path')
const paths = require('./support/paths')

function run (script, ...args) {
    const { status } = spawnSync(process.execPath, [require.resolve(script), ...args], { cwd: paths.root, stdio: 'inherit' })
    if (status !== 0) process.exit(status ?? 1)
}

const args = process.argv.slice(2)
// npm handles the option itself, if the separating "--" gets lost (PowerShell)
if (!args.includes('--no-build') && process.env.npm_config_build !== '') {
    fs.rmSync(paths.build, { recursive: true, force: true })
    run('webpack/bin/webpack.js', '--config', path.join(__dirname, 'webpack.config.js'), '--stats', 'errors-only')
    run('../server/node_modules/typescript/bin/tsc', '-p', paths.serverSource, '--outDir', path.join(paths.server, 'dist'))
}
// databases and profiles of an interrupted run
fs.rmSync(paths.workers, { recursive: true, force: true })
run('@playwright/test/cli', 'test', '--config', __dirname, ...args.filter((arg) => arg !== '--no-build'))
