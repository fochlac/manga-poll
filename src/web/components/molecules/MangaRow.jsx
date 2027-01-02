import { ExternalLink, Menu, Trash2 } from 'preact-feather'
import { memo } from 'preact/compat'
import styled from 'styled-components'
import { useDispatch } from '../../utils/atom'
import { ActionLink } from '../atoms/ActionLink'
import { FlexRow } from '../atoms/Layout'
import { Link } from '../atoms/Link'
import { RowAction } from '../atoms/RowAction'
import { getHost } from '../../../common/utils'

const StyledRow = styled(FlexRow)`
    padding: 4px;
    border-bottom: solid 1px var(--background-off-strong);
    box-sizing: content-box;
    flex-shrink: 0;
    user-select: none;
    margin: 0 max(calc((100vw - 800px) / 3), 4px) 0 max(8px, calc((100vw - 800px) / 3));
`
export const MangaRow = memo(({ source, showDetails }) => {
    const dispatch = useDispatch()
    const onOpen = () => showDetails(source.id)

    return (
        <StyledRow as="li">
            <FlexRow style={{ width: '100%', marginRight: 4 }}>
                <ActionLink onClick={onOpen}>
                    {source.title}
                </ActionLink>
            </FlexRow>
            <RowAction title={`Open Manga on ${getHost(source.url)}`} as={Link} href={source.url} newTab>
                <ExternalLink size={14} />
            </RowAction>
            <RowAction title="Show Details" onClick={onOpen}>
                <Menu size={14} />
            </RowAction>
            <RowAction title={`Unfollow ${source.title}`} destructive onClick={() => dispatch('deleteSource', source.id)}>
                <Trash2 size={14} />
            </RowAction>
        </StyledRow>
    )
})
