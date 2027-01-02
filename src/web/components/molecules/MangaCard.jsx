import { ExternalLink, Eye, MoreVertical } from 'preact-feather'
import { memo } from 'preact/compat'
import styled from 'styled-components'
import { getHost } from '../../../common/utils'
import { getNextChapter } from '../../utils/chapters'
import { useDispatch } from '../../utils/atom'
import { ActionLink } from '../atoms/ActionLink'
import { CardActionIcon } from '../atoms/Card'
import { FlexColumn, FlexRow } from '../atoms/Layout'
import { Link } from '../atoms/Link'
import { Label } from '../atoms/Typography'
import { ChapterRowSimple } from './ChapterRowSimple'
import { LockInfo } from './LockInfo'

const Card = styled.li`
    display: flex;
    box-shadow: 0px 3px 2px -1px rgb(0 0 0 / 20%), 0px 1px 2px 1px rgb(0 0 0 / 14%), 0px 1px 4px 1px rgb(0 0 0 / 12%);
    background: var(--background-off);
    width: calc(100% - 16px);
    margin: 4px 8px 12px;
    cursor: pointer;
    user-select: none;
`
const Content = styled.div`
    display: flex;
    flex-direction: column;
    flex-grow: 1;
    padding-right: 16px;
    padding-left: 16px;
    overflow: hidden;
`
const Header = styled.div`
    display: flex;
    justify-content: space-between;
    width: calc(100% + 16px);
    margin-right: -16px;
`
const Title = styled.div`
    margin: 8px 0;
    font-size: 18px;
    font-weight: 500;
    display: flex;
    align-items: center;
    max-width: calc(100% - 30px);
`
const TitleText = styled.h5`
    margin: 0;
    text-overflow: ellipsis;
    overflow: hidden;
    white-space: nowrap;
    cursor: default;

    @media (max-width: 350px) {
        white-space: normal;
    }
`
const MenuIcon = styled.div`
    height: 30px;
    min-width: 30px;
    display: flex;
    justify-content: center;
    align-items: center;

    &:hover {
        background: rgb(0 0 0 / 10%);
    }
    &:active {
        background: rgb(0 0 0 / 15%);
    }
`
const Body = styled(FlexColumn)`
    height: 100%;

    @media (max-width: 350px) {
        padding-left: 8px;
    }
`
const ChapterInfo = styled(FlexColumn)`
    white-space: nowrap;
    font-size: 0.9rem;
    padding-right: 14px;
    margin-top: 8px;

    & > * {
        margin-top: 0px !important;
    }
`

export const MangaCard = memo(({ chapters, source, showDetails }) => {
    const dispatch = useDispatch()
    const newChapters = chapters.filter(({ isNew }) => isNew)
    const continueChapter = getNextChapter(newChapters)

    return (
        <Card onClick={() => showDetails(source.id)}>
            <Content>
                <Header>
                    <Title>
                        <TitleText title={source.title}>{source.title}</TitleText>
                        <CardActionIcon
                            as={Link}
                            href={source.url}
                            data-title={`Open Manga on ${getHost(source.url)}`}
                            style={{ cursor: 'pointer' }}
                            newTab
                        >
                            <ExternalLink size={18} />
                        </CardActionIcon>
                    </Title>
                    <MenuIcon>
                        <MoreVertical size={20} />
                    </MenuIcon>
                </Header>
                <Body align="flex-start">
                    <ChapterInfo align="stretch">
                        {continueChapter && (
                            <FlexColumn align="flex-start" style={{ marginBottom: 8 }}>
                                <Label style={{ marginBottom: 4 }}>Continue where you left off:</Label>
                                <FlexRow style={{ width: '100%' }}>
                                    <Link newTab href={continueChapter.url}>
                                        <b>{`Chapter ${continueChapter.chapter}`}</b>
                                    </Link>
                                    <LockInfo chapter={continueChapter} />
                                    <CardActionIcon data-title="Mark as seen" style={{ marginLeft: 'auto' }}>
                                        <ActionLink
                                            onClick={() => dispatch('hideChapter', continueChapter.id)}
                                            style={{ paddingTop: 1, marginBottom: -1 }}
                                        >
                                            <Eye size={14} />
                                        </ActionLink>
                                    </CardActionIcon>
                                </FlexRow>
                            </FlexColumn>
                        )}
                        <FlexColumn align="flex-start" style={{ marginBottom: 8 }}>
                            <Label style={{ marginBottom: 4 }}>Latest Updates:</Label>
                            {chapters.slice(0, 2).map((chapter) => (
                                <ChapterRowSimple chapter={chapter} key={chapter.id} />
                            ))}
                        </FlexColumn>
                    </ChapterInfo>
                </Body>
            </Content>
        </Card>
    )
})
