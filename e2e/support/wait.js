// Waits until the condition returns something truthy and returns it. Specs should prefer expect.poll().
async function waitFor (condition, message, timeout = 20000) {
    const end = Date.now() + timeout
    for (;;) {
        const result = await condition()
        if (result) return result
        if (Date.now() > end) throw new Error(`Timeout: ${typeof message === 'function' ? message() : message}`)
        await new Promise((resolve) => setTimeout(resolve, 20))
    }
}

module.exports = { waitFor }
