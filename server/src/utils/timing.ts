export function debounce (fn, time) {
    let timer
    return (...args) => {
        clearTimeout(timer)
        timer = setTimeout(() => fn(...args), time)
    }
}

export const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))
