import { useEffect, useState } from 'preact/hooks'

export function usePersistedState (name, defaultValue) {
    const key = `persisted-state_${name}`
    const [value, setValue] = useState(() => localStorage.getItem(key) ?? defaultValue)

    useEffect(() => localStorage.setItem(key, value), [key, value])

    return [value, setValue]
}
