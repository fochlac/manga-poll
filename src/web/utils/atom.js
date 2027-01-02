import { createContext } from 'preact'
import { useContext, useEffect, useRef, useState } from 'preact/hooks'

const AtomContext = createContext()

export function Provider ({ children, atom }) {
    return <AtomContext.Provider value={atom}>{children}</AtomContext.Provider>
}

export const useDispatch = () => useContext(AtomContext).dispatch

// Renders the component again if the selected value is another one, so the selector must not create objects.
export function useSelector (selector) {
    const atom = useContext(AtomContext)
    const [, update] = useState({})
    const current = useRef()
    current.current = { selector, value: selector(atom.get()) }

    useEffect(() => {
        const check = () => {
            const { selector, value } = current.current
            if (selector(atom.get()) !== value) update({})
        }
        // the state might have changed since the component was rendered
        check()
        return atom.observe(check)
    }, [atom])

    return current.current.value
}
