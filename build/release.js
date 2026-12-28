// Usage: node build/release.js [major|minor|patch] - bumps the extension version, commits, tags and pushes.
const { execSync } = require('child_process')
const fs = require('fs')

const manifests = ['./static/extension_chrome/manifest.json', './static/extension_firefox/manifest.json']
const type = process.argv[2] || 'minor'

if (execSync('git status --porcelain --untracked-files=no').toString().trim()) {
    throw new Error('Commit or stash your changes before releasing.')
}

const [major, minor, patch] = JSON.parse(fs.readFileSync(manifests[0], 'utf8')).version.split('.').map(Number)
const version = {
    major: `${major + 1}.0.0`,
    minor: `${major}.${minor + 1}.0`,
    patch: `${major}.${minor}.${patch + 1}`
}[type]

if (!version) {
    throw new Error(`Unknown release type "${type}".`)
}

manifests.forEach((file) => {
    const content = fs.readFileSync(file, 'utf8')
    fs.writeFileSync(file, content.replace(/("version":\s*")[^"]+"/, `$1${version}"`))
})

const run = (command) => execSync(command, { stdio: 'inherit' })
run(`git commit -am "release/${version}"`)
run(`git tag -a "release/${version}" -m "release/${version}"`)
run('git push --follow-tags')
