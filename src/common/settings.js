export function getLinkQuery () {
    const key = (new URLSearchParams(window.location.search).get('link') || '').replace(/\D+/g, '')

    return key.length === 15 ? key : undefined
}
