import { useEffect } from 'preact/hooks'
import { getHost } from '../../common/utils'
import { db } from '../storage'
import { useSafeState } from '../../web/hooks/use-safe-state'
import { useDispatch } from '../../web/utils/atom'
import { ActionLink } from '../../web/components/atoms/ActionLink'
import styled from 'styled-components'
import { FlexRow } from '../../web/components/atoms/Layout'
import { rotation } from '../../web/components/atoms/animations'
import { Loader } from 'preact-feather'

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

const controller = chrome || browser

function testBookmark () {
    controller.tabs.query(
        { active: true, windowId: controller.windows.WINDOW_ID_CURRENT },
        ([tab]) => {
            // url is undefined on pages we have no access to (e.g. chrome:// pages)
            if (tab?.url && /^https?:\/\//.test(tab.url)) {
                if (controller.scripting) {
                    controller.scripting.executeScript({
                        target: { tabId: tab.id },
                        files: ['./test-bookmark.js']
                    })
                }
                else if (controller.tabs?.executeScript) {
                    controller.tabs.executeScript(tab.id, {
                        file: './test-bookmark.js'
                    })
                }
            }
        }
    )
}

export function BookmarkBanner () {
    const dispatch = useDispatch()
    const [source, setSource] = useSafeState(null)
    const [isAdding, setIsAdding] = useSafeState(false)
    const [error, setError] = useSafeState(false)
    useEffect(() => {
        const showUntracked = async (request) => {
            const sources = await db.sources.read()

            if (!sources.some((source) => getHost(source.url) === getHost(request.url) && String(source.mangaId) === String(request.id))) {
                setSource({
                    type: request.type,
                    mangaId: request.id,
                    title: request.title,
                    url: request.url
                })
            }
        }
        // must not return a promise, this would answer messages which are meant for the service worker
        controller.runtime.onMessage.addListener((request) => {
            if (request.id && request.title && request.url) {
                showUntracked(request)
            }
        })
        testBookmark()
    }, [])

    if (!source) return null

    const onFollow = async () => {
        setIsAdding(true)
        setError(false)
        try {
            await dispatch('followSource', source)
            setSource(null)
        }
        catch (e) {
            setError(true)
        }
        finally {
            setIsAdding(false)
        }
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

