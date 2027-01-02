import { useEffect, useState } from 'preact/hooks'
import { isLocked } from '../../common/utils'

const UPDATE_INTERVAL = 30 * 1000
const listeners = new Set()
let timer = null

function subscribe (listener) {
    listeners.add(listener)
    if (!timer) {
        timer = setInterval(() => {
            listeners.forEach((fn) => fn())
        }, UPDATE_INTERVAL)
    }
    return () => {
        listeners.delete(listener)
        if (listeners.size === 0 && timer) {
            clearInterval(timer)
            timer = null
        }
    }
}

// Returns if the chapter is locked and updates the component until the lock ends.
export function useLock (chapter) {
    const [, update] = useState(0)
    const locked = isLocked(chapter)

    useEffect(() => {
        if (!locked) return

        return subscribe(() => update((count) => count + 1))
    }, [locked])

    return locked
}
