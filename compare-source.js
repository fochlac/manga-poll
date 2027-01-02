const fs = require('fs')
const path = require('path')
require('colors')
const Diff = require('diff')

const dirA = './dist/extension_firefox'
const dirB = './dist/extension_firefox_source/dist/extension_firefox'
const textExts = new Set(['.js', '.css', '.html', '.json', '.txt'])

function listFiles (root, cur = root) {
    const result = []
    for (const entry of fs.readdirSync(cur, { withFileTypes: true })) {
        const fp = path.join(cur, entry.name)
        if (entry.isDirectory()) {
            result.push(...listFiles(root, fp))
        }
        else if (entry.isFile()) {
            result.push(path.relative(root, fp).replace(/\\/g, '/'))
        }
    }
    return result.sort()
}

function getValue (diff) {
    return (diff && !diff.added && !diff.removed && diff.value) || ''
}

let hasDiff = false

const filesA = listFiles(dirA)
const filesB = listFiles(dirB)
const allFiles = Array.from(new Set([...filesA, ...filesB])).sort()

function testFile (filename) {
    const pathA = path.join(dirA, filename)
    const pathB = path.join(dirB, filename)
    if (!fs.existsSync(pathA) || !fs.existsSync(pathB)) {
        hasDiff = true
        process.stderr.write(`\nMissing file "${filename}" in ${!fs.existsSync(pathA) ? dirA : dirB}\n`['red'])
        return
    }

    const bufA = fs.readFileSync(pathA)
    const bufB = fs.readFileSync(pathB)
    if (bufA.equals(bufB)) {
        console.log(`No diff in ${filename}`)
        return
    }

    hasDiff = true
    process.stderr.write(`\nDiff found in "${filename}": \n`['yellow'])
    if (!textExts.has(path.extname(filename))) {
        process.stderr.write(`Binary files differ (${bufA.length} vs ${bufB.length} bytes)\n`['red'])
        return
    }

    const diff = Diff.diffChars(bufA.toString('utf8'), bufB.toString('utf8'))
    let hasNewline = true
    let prevText = ''
    diff.forEach((part, index) => {
        const nextText = getValue(diff[index + 1]) + getValue(diff[index + 2]) + getValue(diff[index + 3])
        if (part.added) {
            hasNewline = false
            process.stderr.write(prevText.slice(-20)['grey'])
            process.stderr.write(part.value['green'])
            process.stderr.write(nextText.slice(0, 20)['grey'])
        }
        else if (part.removed) {
            hasNewline = false
            process.stderr.write(prevText.slice(-20)['grey'])
            process.stderr.write(part.value['red'])
            process.stderr.write(nextText.slice(0, 20)['grey'])
        }
        else if (!hasNewline) {
            prevText += part.value
            hasNewline = true
            process.stderr.write('\n')
        }
        else {
            prevText += part.value
        }
    })
}

allFiles.forEach(testFile)

if (hasDiff) {
    process.exit(1)
}
