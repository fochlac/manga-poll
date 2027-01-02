import { Fragment } from 'preact'
import { useEffect } from 'preact/hooks'
import styled from 'styled-components'
import { useDispatch, useSelector } from '../../utils/atom'
import { Link } from '../atoms/Link'
import { H6, SmallerText } from '../atoms/Typography'

const LinkList = styled.div`
    display: flex;
    flex-wrap: wrap;
    text-align: justify;
    margin-left: 4px;
    margin-top: 8px;
    font-size: 0.95rem;
`

const HostList = ({ hosts }) => (
    <LinkList>
        {hosts?.map(({ name, url }) => (
            <Link key={name} newTab href={url} style={{ marginRight: 4 }}>
                {name}
            </Link>
        ))}
    </LinkList>
)

export function SupportedHosts () {
    const dispatch = useDispatch()
    const hosts = useSelector((state) => state.hosts)

    useEffect(() => {
        if (!hosts) {
            dispatch('fetchHosts').catch(() => {})
        }
    }, [dispatch, hosts])

    return (
        <Fragment>
            <H6>Supported Pages</H6>
            <HostList hosts={hosts?.stable} />
            {hosts?.unstable.length > 0 &&
                <SmallerText>These Pages had some problems recently – they might or might not work:</SmallerText>
            }
            <HostList hosts={hosts?.unstable} />
            <SmallerText>
                <span>Many other pages can work as well, if they use the </span>
                <Link href="https://themeforest.net/item/madara-wordpress-theme-for-manga/20849828" newTab>
                    Madara-
                </Link>
                <span> or </span>
                <Link href="https://themesia.com/mangastream-wordpress-theme/" newTab>
                    MangaStream-Theme
                </Link>
                <span> or are built using the </span>
                <Link href="https://genkan.io/groups" newTab>
                    Genkan Reader
                </Link>
                <span>.</span>
            </SmallerText>
        </Fragment>
    )
}
