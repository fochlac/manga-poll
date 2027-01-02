const PAGE_LOCK = 'manga-scout-page'

// Runs fn exclusively, also covers the other contexts of the same origin (popup, service worker, tabs). Can't be nested.
export const withLock = (name, fn) => navigator.locks.request(`manga-scout-${name}`, fn)

// Popup and web app hold a shared lock as long as they are open, the browser releases it even if they crash.
export const registerPage = () => navigator.locks.request(PAGE_LOCK, { mode: 'shared' }, () => new Promise(() => {}))

export const hasOpenPage = async () => (await navigator.locks.query()).held.some(({ name }) => name === PAGE_LOCK)
