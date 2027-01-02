const fs = require('fs')
const path = require('path')
const zip = require('zip-a-folder').zip

function copyFileSync (source, target) {
    let targetFile = target

    if (fs.existsSync(target) && fs.lstatSync(target).isDirectory()) {
        targetFile = path.join(target, path.basename(source))
    }

    fs.writeFileSync(targetFile, fs.readFileSync(source))
}

function copyFolderSync (source, target, recursive = true, initial = true) {
    const targetFolder = initial ? target : path.join(target, path.basename(source))
    fs.mkdirSync(targetFolder, { recursive: true })

    if (fs.lstatSync(source).isDirectory()) {
        const files = fs.readdirSync(source)
        files.forEach((file) => {
            const curSource = path.join(source, file)
            const stat = fs.lstatSync(curSource)
            if (stat.isDirectory()) {
                if (!recursive) return
                copyFolderSync(curSource, targetFolder, recursive, false)
            }
            else if (stat.isFile()) {
                copyFileSync(curSource, targetFolder)
            }
        })
    }
}

function prepareFirefoxSource () {
    const sourceDir = './dist/extension_firefox_source'
    fs.mkdirSync(path.join(sourceDir, 'src'), { recursive: true })
    fs.mkdirSync(path.join(sourceDir, 'static'), { recursive: true })
    copyFolderSync('./', sourceDir, false)
    copyFolderSync('./src/extension/', path.join(sourceDir, 'src/extension/'))
    copyFolderSync('./src/common/', path.join(sourceDir, 'src/common/'))
    copyFolderSync('./src/web/', path.join(sourceDir, 'src/web/'))
    copyFolderSync('./static/extension/', path.join(sourceDir, 'static/extension/'))
    copyFolderSync('./static/extension_firefox/', path.join(sourceDir, 'static/extension_firefox/'))
    const targetConfig = path.join(sourceDir, 'webpack.config.js')
    if (fs.existsSync(targetConfig)) {
        fs.unlinkSync(targetConfig)
    }
    copyFileSync(path.join(sourceDir, 'webpack.config.ff.js'), targetConfig)
}

async function zipFiles () {
    const tasks = []

    if (fs.existsSync('./dist/extension_chrome')) {
        tasks.push(
            zip('./dist/extension_chrome/', './dist/extension_chrome.zip')
                .then(() => console.log('Successfully packaged Chrome-Extension.'))
        )
    }
    if (fs.existsSync('./dist/extension_firefox')) {
        tasks.push(
            zip('./dist/extension_firefox/', './dist/extension_firefox.zip')
                .then(() => console.log('Successfully packaged Firefox-Extension.'))
        )
    }
    if (fs.existsSync('./static/extension_chrome')) {
        prepareFirefoxSource()
        tasks.push(
            zip('./dist/extension_firefox_source/', './dist/extension_firefox_source.zip')
                .then(() => console.log('Successfully packaged Firefox-Extension-Source.'))
        )
    }

    await Promise.all(tasks)
}

zipFiles().catch((err) => {
    console.error('Error packaging extensions:', err)
    process.exit(1)
})
