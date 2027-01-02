export function fetchOnce (func) {
    let result = null
    return (...args) => {
        if (!result) {
            result = Promise.resolve()
                .then(() => func(...args))
                .catch((err) => {
                    result = null
                    throw err
                })
        }
        return result
    }
}
