import { ExternalLink, Menu, Trash2 } from 'preact-feather'
import { memo } from 'preact/compat'
import { useCallback } from 'preact/hooks'
import styled from 'styled-components'
import { useDispatch } from '../../utils/atom'
import { ActionLink } from '../atoms/ActionLink'
import { CardActionIcon } from '../atoms/Card'
import { FlexRow } from '../atoms/Layout'
import { Link } from '../atoms/Link'
import { getHost } from '../../../common/utils'
import { preventDefault } from '../../utils/events'

const StyledRow = styled(FlexRow)`
    padding: 4px 4px 4px;
    border-bottom: solid 1px var(--background-off-strong);
    box-sizing: content-box;
    flex-shrink: 0;
    user-select: none;
    margin: 0 max(calc((100vw - 800px) / 3), 4px) 0 max(8px, calc((100vw - 800px) / 3));
`
const HideButton = styled(ActionLink)`
    position: absolute;
    height: 30px;
    width: 30px;
    display: flex;
    align-items: center;
    justify-content: center;
    top: -7px;
`

export const MangaRow = memo(({ source, sourceId, showDetails }) => {
    const dispatch = useDispatch()
    const onOpen = useCallback(() => showDetails(sourceId), [showDetails, sourceId])
    const onDelete = useCallback((e) => {
        preventDefault(() => dispatch('deleteSource', sourceId))(e)
    }, [dispatch, sourceId])

    if (!source) return null

    return (
        <StyledRow as="li">
            <FlexRow style={{ width: '100%', marginRight: 4 }}>
                <ActionLink onClick={onOpen}>
                    {source.title}
                </ActionLink>
            </FlexRow>
            <CardActionIcon data-title={`Open Manga on ${getHost(source.url)}`} left style={{ marginLeft: 'auto', width: 18, height: 18, position: 'relative' }}>
                <HideButton
                    as={Link}
                    href={source.url}
                    style={{ paddingTop: 1, marginBottom: -1 }}
                    newTab
                >
                    <ExternalLink size={14} />
                </HideButton>
            </CardActionIcon>
            <CardActionIcon data-title="Show Details" left style={{ marginLeft: 'auto', width: 18, height: 18, position: 'relative' }}>
                <HideButton
                    style={{ paddingTop: 1, marginBottom: -1 }}
                    onClick={onOpen}
                >
                    <Menu size={14} />
                </HideButton>
            </CardActionIcon>
            <CardActionIcon data-title={`Unfollow ${source.title}`} left style={{ marginLeft: 'auto', width: 18, height: 18, position: 'relative' }}>
                <HideButton
                    destructive
                    style={{ paddingTop: 1, marginBottom: -1 }}
                    onClick={onDelete}
                >
                    <Trash2 size={14} />
                </HideButton>
            </CardActionIcon>
        </StyledRow>
    )
})
