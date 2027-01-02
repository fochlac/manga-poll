import { Loader } from 'preact-feather'
import { useEffect, useState } from 'preact/hooks'
import styled from 'styled-components'
import { isSameSource } from '../../common/utils'
import { ActionLink } from '../../web/components/atoms/ActionLink'
import { rotation } from '../../web/components/atoms/animations'
import { FlexRow } from '../../web/components/atoms/Layout'
import { useDispatch } from '../../web/utils/atom'
import { db } from '../storage'

const Banner = styled(FlexRow)`
    min-height: 28px;
    background: var(--destructive-dark);
    color: var(--brand-contrast);
    padding: 0 16px 0 max(16px, calc((100vw - 800px) / 3 + 16px));
`
const LoaderAnimated = styled(Loader)`
    ${rotation};
`
const Text = styled.span`
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
`

// Looks for a series in the active tab, test-bookmark.js sends a message if there is one.
function testActiveTab () {
    chrome.tabs.query({ active: true, currentWindow: true }, ([tab]) => {
        // url is undefined on pages we have no access to (e.g. chrome:// pages)
        if (/^https?:/.test(tab?.url)) {
            chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ['test-bookmark.js'] })
        }
    })
}

export function BookmarkBanner () {
    const dispatch = useDispatch()
    const [source, setSource] = useState(null)
    const [isAdding, setIsAdding] = useState(false)
    const [error, setError] = useState(false)
    useEffect(() => {
        // must not return a promise, this would answer messages which are meant for the service worker
        chrome.runtime.onMessage.addListener(({ action, source }) => {
            if (action !== 'ACTIVE_TAB') return
            db.sources.read().then((sources) => {
                if (!sources.some((followed) => isSameSource(followed, source))) setSource(source)
            })
        })
        testActiveTab()
    }, [])

    if (!source) return null

    const onFollow = async () => {
        setIsAdding(true)
        try {
            await dispatch('followSource', source)
            setSource(null)
        }
        catch (e) {
            setError(true)
        }
        setIsAdding(false)
    }

    return (
        <Banner>
            <Text>{error ? 'Unable to track' : 'Do you want to start tracking'} "{source.title}"{error ? '.' : '?'}</Text>
            <FlexRow as="span">
                {isAdding && (<LoaderAnimated size={16} />)}
                <ActionLink style={{ fontWeight: 600, marginLeft: 8 }} disabled={isAdding} onClick={onFollow}>{error ? 'Retry' : 'Follow'}</ActionLink>
            </FlexRow>
        </Banner>
    )
}
