const path = require('path')

const root = path.resolve(__dirname, '../..')
const tmp = path.resolve(__dirname, '../.tmp')
const build = path.join(tmp, 'build')
const clients = path.join(build, 'dist')
const server = path.join(build, 'server')

// Mirrors the layout of the repository: the server looks for the web app in ../../dist/web
module.exports = {
    root,
    build,
    clients,
    web: path.join(clients, 'web'),
    extension: path.join(clients, 'extension_chrome'),
    server,
    serverEntry: path.join(server, 'dist', 'index.js'),
    serverSource: path.join(root, 'server'),
    serverModules: path.join(root, 'server', 'node_modules'),
    hook: path.join(__dirname, 'server-hook.js'),
    results: path.join(tmp, 'results'),
    workers: path.join(tmp, 'workers')
}
