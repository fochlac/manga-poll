const path = require('path')

const root = path.resolve(__dirname, '../..')
// two runs at the same time need different folders
const tmp = path.resolve(root, process.env.E2E_TMP || 'e2e/.tmp')
const build = path.join(tmp, 'build')

// Mirrors the layout of the repository: the server looks for the web app in ../../dist/web
module.exports = {
    root,
    tmp,
    build,
    buildStamp: path.join(build, 'build.json'),
    clients: path.join(build, 'dist'),
    web: path.join(build, 'dist', 'web'),
    extension: path.join(build, 'dist', 'extension_chrome'),
    server: path.join(build, 'server'),
    serverEntry: path.join(build, 'server', 'dist', 'index.js'),
    serverSource: path.join(root, 'server'),
    serverModules: path.join(root, 'server', 'node_modules'),
    hook: path.join(__dirname, 'server-hook.js'),
    results: path.join(tmp, 'results'),
    workers: path.join(tmp, 'workers')
}
