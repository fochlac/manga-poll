export function stopPropagation (fn) {
    return (e) => {
        e.stopPropagation()
        if (fn) fn(e)
    }
}

export function preventDefault (fn) {
    return stopPropagation((e) => {
        e.preventDefault()
        if (fn) fn(e)
    })
}
