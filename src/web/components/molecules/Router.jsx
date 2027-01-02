import { Fragment } from 'preact'
import { memo } from 'preact/compat'
import { useEffect, useState } from 'preact/hooks'
import { BOOKMARKS, IMPRESSUM, SETTINGS, URL_LIST } from '../../constants/routes'
import { useSelector } from '../../utils/atom'
import { Impressum } from '../views/Impressum'
import { MangaFeed } from '../views/MangaFeed'
import { MangaList } from '../views/MangaList'
import { SettingsView } from '../views/Settings'

export const OVERLAY_HIDE_TIMEOUT = 0.2

export function useOverlayDelay (fn, dependencies) {
    useEffect(() => {
        const timer = setTimeout(() => fn(), OVERLAY_HIDE_TIMEOUT)
        return () => clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, dependencies)
}

const RouteView = memo(({ isExtension }) => {
    const routeKey = useSelector((state) => state.route?.key)

    switch (routeKey) {
    case URL_LIST:
        return <MangaFeed />
    case BOOKMARKS:
        return <MangaList small={isExtension} isExtension={isExtension} />
    default:
        return <MangaFeed />
    }
})

function OverlayView ({ isExtension }) {
    const overlayId = useSelector((state) => state.route?.overlay || null)
    const [hideOverlay, setHideOverlay] = useState(false)
    const [visibleOverlay, setVisibleOverlay] = useState(overlayId)

    useEffect(() => {
        if (overlayId === visibleOverlay) return
        if (visibleOverlay) {
            setHideOverlay(true)
            const timer = setTimeout(() => {
                setHideOverlay(false)
                setVisibleOverlay(overlayId)
            }, OVERLAY_HIDE_TIMEOUT * 1000)
            return () => clearTimeout(timer)
        }
        setVisibleOverlay(overlayId)
    }, [overlayId, visibleOverlay])

    switch (visibleOverlay) {
    case SETTINGS:
        return <SettingsView isExtension={isExtension} hideOverlay={hideOverlay} />
    case IMPRESSUM:
        return <Impressum hideOverlay={hideOverlay} />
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
