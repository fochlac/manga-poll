import styled from 'styled-components'
import { getHost } from '../../../common/utils'
import { API_ADDRESS } from '../../../extension/constants'
import { ContainedImage } from '../atoms/Image'
import { FlexColumn, FlexRow } from '../atoms/Layout'
import { Link } from '../atoms/Link'
import { ChapterRow } from './ChapterRow'
import { Dialog } from './Dialog'
import { Button, DestructiveButton } from '../atoms/Button'
import { ButtonBar } from '../atoms/ButtonBar'
import { useDispatch } from '../../utils/atom'
import { useVirtualList } from '../../hooks/use-virtual-list'
import { Fragment } from 'preact'
import { useCallback, useEffect, useRef, useState } from 'preact/hooks'

const DetailImageContainer = styled.div`
    max-width: 30%;
    margin-right: 4px;
    flex-grow: 0;
    background: var(--background-off-strong);
    border-bottom-left-radius: 4px;
    max-height: 200px;
    min-height: calc(100% - 4px);
    height: 200px;
    width: 140px;

    @media (max-width: 500px) {
        height: 120px;
        width: 100px;
        min-height: unset;
    }
`
const DetailTitle = styled.h3`
    font-size: 1.8rem;
    margin: 0;
    width: 100%;

    @media (max-width: 500px) {
        font-size: 1.5rem;
    }
`
const Host = styled.h6`
    white-space: nowrap;
    font-size: 0.8rem;
    margin: 0;
    width: 100%;
    box-sizing: border-box;
`
const Subtitle = styled.h5`
    width: 100%;
    margin-bottom: 0;
    margin-top: auto;
    padding-left: 16px;
    box-sizing: border-box;

    @media (max-width: 500px) {
        display: none;
    }
`
const ChapterDescription = styled.p`
    padding: 8px 16px;
    text-align: justify;
    background: var(--background-off-strong);
    color: var(--font);
    margin-top: 4px;
    margin-bottom: 0;
    border-bottom-right-radius: 4px;
    border-top-right-radius: 4px;
    max-height: 156px;
    overflow: auto;
`
const ChapterList = styled.ul`
    padding: 0;
    overflow-y: auto;
    overflow-anchor: none;
    flex-shrink: 1;
`
const TitleContainer = styled.div`
    overflow: visible;
    width: 100%;
    padding-left: 16px;
    margin-bottom: 16px;

    @media (max-width: 500px) {
        height: ${({ noImage }) => !noImage ? '0' : 'auto'};
        margin-left: ${({ noImage }) => !noImage ? 'min(125px, calc(30vw + 25px))' : '0'};
        width: ${({ noImage }) => !noImage ? 'calc(100% - min(125px, calc(30vw + 5px)))' : 'calc(100% - 32px)'};
        margin-top: ${({ noImage }) => !noImage ? '-120px' : '0'};
        margin-bottom: ${({ noImage }) => !noImage ? '120px' : '8px'};
        padding-right: 25px;
    }
`
const InfoContainer = styled(FlexColumn)`
    ${({ image }) => image ? 'min-height: 204px;' : ''}

    @media (max-width: 500px) {
        min-height: unset;
    }
`

const DETAIL_ROW_HEIGHT = 25
const VIRTUALIZE_THRESHOLD = 60

export function DetailView ({ onClose, source, urls, small, isExtension }) {
    const dispatch = useDispatch()
    const [imageError, setImageError] = useState(false)
    const listRef = useRef()

    useEffect(() => {
        if (source?.id) {
            dispatch('fetchSourceChapters', source.id).catch(() => {})
        }
    }, [dispatch, source?.id])

    useEffect(() => {
        setImageError(false)
    }, [source?.imageUrl])

    const getChapterKey = useCallback((index) => urls[index]?.id || index, [urls])
    const { startIndex, endIndex, topPad, bottomPad, onScroll } = useVirtualList({
        count: urls.length,
        getKey: getChapterKey,
        estimatedRowHeight: DETAIL_ROW_HEIGHT,
        overscan: 10,
        disabled: urls.length <= VIRTUALIZE_THRESHOLD,
        containerRef: listRef
    })

    const handleUnfollow = useCallback(() => {
        if (source?.id) {
            dispatch('deleteSource', source.id).then(() => onClose())
        }
    }, [dispatch, source?.id, onClose])

    if (!source) return null

    const imageSrc = source.imageUrl && source.imageUrl.startsWith('/') && (isExtension || small)
        ? `${API_ADDRESS}${source.imageUrl}`
        : source.imageUrl
    const hasImage = Boolean(!imageError && imageSrc)
    const visibleUrls = urls.slice(startIndex, endIndex)

    return (
        <Dialog
            title={''}
            onClose={onClose}
            dialogStyle={{
                height: 'max(calc(80vh - (100vw - 800px)), 80vh)',
                width: 'calc(90vw - ((100vw - 800px) / 1.5))',
                maxWidth: '100%',
                maxHeight: `calc(100% - ${small ? '40px' : '54px'})`,
                marginTop: small ? '40px' : '54px',
                borderRadius: 'min(4px, calc(4px + 100vw - 700px))'
            }}
            bodyStyle={{ display: 'flex', flexDirection: 'column', overflow: 'hidden', marginTop: -32, height: '100%' }}
        >
            <FlexRow align="flex-start" style={{ marginBottom: 16, flexShrink: 0 }} flip={500}>
                {hasImage && (
                    <DetailImageContainer>
                        <ContainedImage
                            size="cover"
                            src={imageSrc}
                            decoding="async"
                            onError={() => setImageError(true)}
                            style={{ marginRight: 0, border: 'solid 2px var(--background-off-strong)' }}
                        />
                    </DetailImageContainer>
                )}
                <InfoContainer image={hasImage}>
                    <TitleContainer noImage={!hasImage}>
                        <DetailTitle>{source.title}</DetailTitle>
                        <Host>
                            <span>Host: </span>
                            <Link href={source.url} newTab>
                                {getHost(source.url)}
                            </Link>
                        </Host>
                    </TitleContainer>
                    {!!source.description?.length && (
                        <Fragment>
                            <Subtitle>Synopsis</Subtitle>
                            <ChapterDescription>{source.description}</ChapterDescription>
                        </Fragment>
                    )}
                </InfoContainer>
            </FlexRow>
            <ChapterList ref={listRef} onScroll={onScroll}>
                {topPad > 0 && <li style={{ height: topPad, listStyle: 'none' }} aria-hidden="true" data-vspacer="1" />}
                {visibleUrls.map((chapter) => (
                    <ChapterRow chapter={chapter} key={chapter.id} keepVisible />
                ))}
                {bottomPad > 0 && <li style={{ height: bottomPad, listStyle: 'none' }} aria-hidden="true" data-vspacer="1" />}
            </ChapterList>
            <ButtonBar>
                <DestructiveButton
                    onClick={handleUnfollow}
                    style={{ marginLeft: 'auto' }}
                >
                    Unfollow
                </DestructiveButton>
                <Button onClick={onClose} style={{ marginLeft: 8 }}>
                    Close
                </Button>
            </ButtonBar>
        </Dialog>
    )
}
