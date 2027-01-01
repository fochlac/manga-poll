const AGO = [['day', 24 * 60 * 60 * 1000], ['hour', 60 * 60 * 1000], ['minute', 60 * 1000]]

const escape = (text) => String(text).replace(/[&<>"]/g, (char) => `&#${char.charCodeAt(0)};`)

function formatAgo (ms) {
    const [unit, size] = AGO.find(([, size]) => ms >= size) || ['second', 1000]
    const amount = Math.max(1, Math.floor(ms / size))
    return `${amount} ${unit}${amount > 1 ? 's' : ''} ago`
}

const html = (content, title = 'Fixture') =>
    `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${escape(title)}</title></head><body>${content}</body></html>`

module.exports = { escape, formatAgo, html }
