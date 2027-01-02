import 'regenerator-runtime/runtime.js'
import { render } from 'preact'
import { Provider } from './utils/atom'
import { Router } from './components/molecules/Router'
import { Header } from './components/molecules/Header'
import { TabBar } from './components/molecules/TabBar'
import { Footer } from './components/molecules/Footer'
import { Theme } from './components/atoms/CssVariables'
import { LinkDetector } from './components/molecules/LinkDetector'
import { useEffect } from 'preact/hooks'
import { Cover } from './components/atoms/Cover'
import { createAtom } from './store/atom'
import { db } from './storage'

const atom = createAtom(db, '')

function App () {
    useEffect(() => {
        if ('serviceWorker' in navigator) {
            navigator.serviceWorker.register('/sw.js')
        }
    }, [])

    return (
        <Provider atom={atom}>
            <Theme />
            <Cover>
                <Header />
                <LinkDetector />
                <TabBar />
                <Router />
                <Footer />
            </Cover>
        </Provider>
    )
}

render(<App />, document.body)
