import { useEffect, useState } from 'preact/hooks'
import { isLocked } from '../../common/utils'

const UPDATE_INTERVAL = 30 * 1000

// Returns if the chapter is locked and updates the component until the lock ends.
export function useLock (chapter) {
    const [, update] = useState(0)
    const locked = isLocked(chapter)

    useEffect(() => {
        if (!locked) return

        const interval = setInterval(() => update((count) => count + 1), UPDATE_INTERVAL)
        return () => clearInterval(interval)
    }, [locked])

    return locked
}
