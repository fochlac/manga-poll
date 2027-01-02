const fs = require('fs')
const { zip } = require('zip-a-folder')

// Mozilla repeats the build with "npm ci && npm run build"
const SOURCE = './dist/extension_firefox_source'
const SOURCE_FILES = ['package.json', 'package-lock.json', '.babelrc', 'webpack.config.js', 'src', 'static']

fs.rmSync(SOURCE, { recursive: true, force: true })
SOURCE_FILES.forEach((name) => fs.cpSync(name, `${SOURCE}/${name}`, { recursive: true }))

Promise.all(['extension_chrome', 'extension_firefox', 'extension_firefox_source'].map((name) => zip(`./dist/${name}`, `./dist/${name}.zip`)))
