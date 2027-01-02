import styled from 'styled-components'
import { stopPropagation } from '../../utils/events'

const LinkRaw = styled.a`
    text-decoration: none;
    cursor: pointer;
    color: var(--link);

    &:hover {
        color: var(--link-hover);
    }
    &:active {
        color: var(--link-active);
    }
    &:visited {
        color: var(--link-visited);
    }
    &:visited:hover {
        color: var(--link-visited-hover);
    }
    &:visited:active {
        color: var(--link-visited-active);
    }
`

export const Link = ({ newTab, onClick, ...props }) => (
    <LinkRaw {...props} {...newTab && { target: '_blank', rel: 'noreferrer' }} onClick={stopPropagation(onClick)} />
)
