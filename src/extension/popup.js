import { render } from 'preact'
import { Provider } from '../web/utils/atom'
import { Router } from '../web/components/molecules/Router'
import { Header } from '../web/components/molecules/Header'
import { TabBar } from '../web/components/molecules/TabBar'
import { Footer } from '../web/components/molecules/Footer'
import { Theme } from '../web/components/atoms/CssVariables'
import { LinkDetector } from '../web/components/molecules/LinkDetector'
import { Cover } from '../web/components/atoms/Cover'
import { createAtom } from '../web/store/atom'
import { db } from './storage'
import { BookmarkBanner } from './popup/bookmark-banner'
import { API_ADDRESS } from './constants'

const atom = createAtom(db, API_ADDRESS)

function App () {
    return (
        <Provider atom={atom}>
            <Theme />
            <Cover>
                <Header small />
                <LinkDetector />
                <TabBar small />
                <BookmarkBanner />
                <Router isExtension />
                <Footer small />
            </Cover>
        </Provider>
    )
}

render(<App />, document.body)
