// Certificates for all hosts that are requested during a test, signed by a CA that only exists for this test run.
const crypto = require('crypto')
const fs = require('fs')
const path = require('path')

const DAY = 24 * 60 * 60 * 1000

// minimal DER encoder
const encodeLength = (length) => {
    if (length < 128) return [length]
    // browsers reject certificates which don't use the shortest form
    return length < 256 ? [0x81, length] : [0x82, length >> 8, length & 255]
}
const der = (tag, ...content) => {
    const body = Buffer.concat(content.map((part) => Buffer.from(part)))
    return Buffer.concat([Buffer.from([tag, ...encodeLength(body.length)]), body])
}
const sequence = (...content) => der(0x30, ...content)
const oid = (...bytes) => der(0x06, bytes)
const time = (date) => der(0x17, new Date(date).toISOString().replace(/^..|[-:T]|\.\d+/g, ''))
const commonName = (name) => sequence(der(0x31, sequence(oid(0x55, 0x04, 0x03), der(0x0c, name))))
const extension = (id, value) => sequence(oid(0x55, 0x1d, id), der(0x04, value))

const ecdsaWithSha256 = sequence(oid(0x2a, 0x86, 0x48, 0xce, 0x3d, 0x04, 0x03, 0x02))
const CA_NAME = 'Manga Scout E2E'

function createCertificate ({ publicKey, privateKey }, name, extensions) {
    const content = sequence(
        der(0xa0, der(0x02, [2])),
        der(0x02, [1, ...crypto.randomBytes(8)]),
        ecdsaWithSha256,
        commonName(CA_NAME),
        sequence(time(Date.now() - DAY), time(Date.now() + 30 * DAY)),
        commonName(name),
        publicKey.export({ type: 'spki', format: 'der' }),
        der(0xa3, sequence(...extensions))
    )
    const signature = crypto.sign('sha256', content, privateKey)
    const certificate = sequence(content, ecdsaWithSha256, der(0x03, [0], signature)).toString('base64')
    return `-----BEGIN CERTIFICATE-----\n${certificate.match(/.{1,64}/g).join('\n')}\n-----END CERTIFICATE-----\n`
}

function createCertificates (folder) {
    const keys = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' })
    const ca = createCertificate(keys, CA_NAME, [extension(0x13, sequence(der(0x01, [0xff])))])
    const caFile = path.join(folder, 'ca.pem')
    fs.writeFileSync(caFile, ca)

    return {
        caFile,
        key: keys.privateKey.export({ type: 'pkcs8', format: 'pem' }),
        // all certificates use the same key, browsers accept them because of its hash
        spki: crypto.createHash('sha256').update(keys.publicKey.export({ type: 'spki', format: 'der' })).digest('base64'),
        create: (host) => createCertificate(keys, host.slice(0, 64), [extension(0x11, sequence(der(0x82, host)))]) + ca
    }
}

module.exports = { createCertificates }
