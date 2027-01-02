const dialog = document.getElementById('passcode-dialog')
const input = document.getElementById('passcode-input')
const button = document.getElementById('passcode-button')

let password = ''

const askPassword = () => new Promise((resolve) => {
    input.value = ''
    button.onclick = () => resolve(input.value)
    dialog.showModal()
})

export async function adminRequest (url, method, body) {
    password = password || await askPassword()
    const response = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json', authentication: password },
        body: JSON.stringify(body)
    })
    if (!response.ok) {
        // it might be wrong, so the next request asks for it again
        password = ''
        alert(`The request failed with status ${response.status}.`)
        throw new Error(`${method} ${url} failed with status ${response.status}`)
    }
    return response.json()
}
