import { X } from 'preact-feather'
import styled from 'styled-components'
import { getHost } from '../../../common/utils'
import { API_ADDRESS } from '../../../extension/constants'
import { FlexColumn, FlexRow } from '../atoms/Layout'
import { Link } from '../atoms/Link'
import { ChapterRow } from './ChapterRow'
import { Backdrop, DialogBody, DialogBox, DialogCloseIcon, DialogHead } from '../atoms/Modal'
import { Button, DestructiveButton } from '../atoms/Button'
import { ButtonBar } from '../atoms/ButtonBar'
import { useDispatch } from '../../utils/atom'
import { Rows } from '../atoms/Rows'
import { Fragment } from 'preact'
import { useEffect, useState } from 'preact/hooks'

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
const DetailImage = styled.img`
    width: 100%;
    height: 100%;
    object-fit: cover;
    border: solid 2px var(--background-off-strong);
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

export function DetailView ({ onClose, source, chapters, isExtension }) {
    const dispatch = useDispatch()
    const [imageError, setImageError] = useState(false)
    const hasImage = Boolean(source.imageUrl) && !imageError
    const headerHeight = isExtension ? 40 : 54

    useEffect(() => {
        dispatch('fetchSourceChapters', source.id).catch(() => {})
    }, [dispatch, source.id])

    return (
        <Backdrop visible onClick={onClose}>
            <DialogBox
                style={{
                    height: 'max(calc(80vh - (100vw - 800px)), 80vh)',
                    width: 'calc(90vw - ((100vw - 800px) / 1.5))',
                    maxWidth: '100%',
                    maxHeight: `calc(100% - ${headerHeight}px)`,
                    marginTop: headerHeight,
                    borderRadius: 'min(4px, calc(4px + 100vw - 700px))'
                }}
                onClick={(e) => e.stopPropagation()}
            >
                <DialogHead>
                    <DialogCloseIcon onClick={onClose}>
                        <X size={18} />
                    </DialogCloseIcon>
                </DialogHead>
                <DialogBody>
                    <FlexRow align="flex-start" style={{ marginBottom: 16, flexShrink: 0 }} flip={500}>
                        {hasImage && (
                            <DetailImageContainer>
                                <DetailImage
                                    src={isExtension && source.imageUrl.startsWith('/') ? `${API_ADDRESS}${source.imageUrl}` : source.imageUrl}
                                    onError={() => setImageError(true)}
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
                            {source.description && (
                                <Fragment>
                                    <Subtitle>Synopsis</Subtitle>
                                    <ChapterDescription>{source.description}</ChapterDescription>
                                </Fragment>
                            )}
                        </InfoContainer>
                    </FlexRow>
                    <ChapterList>
                        <Rows>
                            {chapters.map((chapter) => (
                                <ChapterRow chapter={chapter} key={chapter.id} isNew={chapter.isNew} keepVisible />
                            ))}
                        </Rows>
                    </ChapterList>
                    <ButtonBar>
                        <DestructiveButton onClick={() => dispatch('deleteSource', source.id).then(onClose)}>
                            Unfollow
                        </DestructiveButton>
                        <Button onClick={onClose}>
                            Close
                        </Button>
                    </ButtonBar>
                </DialogBody>
            </DialogBox>
        </Backdrop>
    )
}
