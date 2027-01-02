// The empty icon avoids a request for /favicon.ico, the browser sends it without asking page.route().
const html = (body, { title = 'Fixture', head = '' } = {}) => '<!DOCTYPE html><html><head><meta charset="utf-8">' +
    `<link rel="icon" href="data:,"><title>${title}</title>${head}</head><body>${body}</body></html>`

// long enough to be read by scrolling through half of it
const images = (height = 6000) => `<div style="height: ${height}px">Page 1</div>`

module.exports = { html, images }
