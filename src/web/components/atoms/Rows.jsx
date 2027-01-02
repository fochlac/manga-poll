import { useEffect, useState } from 'preact/hooks'

// Long lists are shown sooner if only the first rows are rendered at once. The others follow step by step and then stay.
export function Rows ({ children }) {
    const [limit, setLimit] = useState(10)

    useEffect(() => {
        if (limit >= children.length) return

        const timer = setTimeout(() => setLimit(limit + 20))
        return () => clearTimeout(timer)
    }, [limit, children.length])

    return children.slice(0, limit)
}
