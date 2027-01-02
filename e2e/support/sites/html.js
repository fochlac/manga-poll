const AGO = [['day', 24 * 60 * 60 * 1000], ['hour', 60 * 60 * 1000], ['minute', 60 * 1000], ['second', 0]]

const escape = (text) => String(text).replace(/[&<>"]/g, (char) => `&#${char.charCodeAt(0)};`)

function formatAgo (time) {
    const age = Date.now() - time
    const [unit, size] = AGO.find(([, size]) => age >= size)
    return `${Math.floor(age / (size || 1000))} ${unit}s ago`
}

const html = (content, title = 'Fixture') =>
    `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${escape(title)}</title></head><body>${content}</body></html>`

module.exports = { escape, formatAgo, html }
