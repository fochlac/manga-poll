import { isLocked } from '../../common/utils'
import { useUpdates } from './use-updates'

// Returns if the chapter is locked and updates the component until the lock ends.
export function useLock (chapter) {
    const locked = isLocked(chapter)
    useUpdates(locked && 30 * 1000)

    return locked
}
