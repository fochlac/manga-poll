import { useEffect, useState } from 'preact/hooks'

// Renders the component again after each interval, never without one.
export function useUpdates (interval) {
    const [, update] = useState(0)

    useEffect(() => {
        if (!interval) return

        const timer = setInterval(() => update((count) => count + 1), interval)
        return () => clearInterval(timer)
    }, [interval])
}
