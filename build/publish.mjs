import chromeWebstoreUpload from 'chrome-webstore-upload'
import fs from 'fs'

const { clientId, clientSecret, refreshToken } = process.env
if (!clientId || !clientSecret || !refreshToken) {
    throw new Error('Missing environment variables: clientId, clientSecret and refreshToken are required.')
}

const store = chromeWebstoreUpload({
    extensionId: 'fdmboijadaabmpkdfikffbgpmibholfo',
    clientId,
    clientSecret,
    refreshToken
})

const token = await store.fetchToken()
const upload = await store.uploadExisting(fs.createReadStream('./dist/extension_chrome.zip'), token)
console.log('Uploaded Chrome extension:\n', upload)
if (upload.uploadState !== 'SUCCESS') {
    throw new Error('Upload failed!')
}
console.log('Published Chrome extension:\n', await store.publish('default', token))
