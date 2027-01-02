import { Fragment } from 'preact'
import { useEffect, useState } from 'preact/hooks'
import { BOOKMARKS, IMPRESSUM, SETTINGS } from '../../constants/routes'
import { useSelector } from '../../utils/atom'
import { Impressum } from '../views/Impressum'
import { MangaFeed } from '../views/MangaFeed'
import { MangaList } from '../views/MangaList'
import { SettingsView } from '../views/Settings'
import { OVERLAY_HIDE_TIMEOUT } from './Overlay'

function RouteView ({ isExtension }) {
    const routeKey = useSelector((state) => state.route.key)

    return routeKey === BOOKMARKS ? <MangaList isExtension={isExtension} /> : <MangaFeed />
}

function OverlayView ({ isExtension }) {
    const overlay = useSelector((state) => state.route.overlay)
    const [lastOverlay, setLastOverlay] = useState(overlay)

    // the closed overlay stays until its animation has ended
    useEffect(() => {
        const timer = setTimeout(() => setLastOverlay(overlay), overlay ? 0 : OVERLAY_HIDE_TIMEOUT)
        return () => clearTimeout(timer)
    }, [overlay])

    switch (overlay || lastOverlay) {
    case SETTINGS:
        return <SettingsView isExtension={isExtension} hideOverlay={!overlay} />
    case IMPRESSUM:
        return <Impressum hideOverlay={!overlay} />
    default:
        return null
    }
}

export function Router ({ isExtension }) {
    return (
        <Fragment>
            <OverlayView isExtension={isExtension} />
            <RouteView isExtension={isExtension} />
        </Fragment>
    )
}
