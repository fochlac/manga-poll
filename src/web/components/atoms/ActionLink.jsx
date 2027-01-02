import styled from 'styled-components'
import { preventDefault } from '../../utils/events'
import { Link } from './Link'

const getColor = (state = '') => ({ destructive, light, disabled }) =>
    light ? 'var(--brand-contrast)' : `var(--link${destructive ? '-destructive' : ''}${disabled ? '' : state})`

const ActionLinkRaw = styled(Link)`
    font-size: ${(props) => (props.small ? '0.8rem' : '')};
    letter-spacing: 0.1px;
    cursor: ${(props) => (props.disabled ? 'default' : 'pointer')};
    opacity: ${(props) => (props.disabled ? '0.5' : '1')};
    color: ${getColor()};
    margin-left: 4px;

    &:hover {
        color: ${getColor('-hover')};
    }
    &:active {
        color: ${getColor('-active')};
    }
`

export const ActionLink = ({ onClick, onMouseDown, ...props }) => (
    <ActionLinkRaw
        {...props}
        onClick={preventDefault(!props.disabled && onClick)}
        onMouseDown={preventDefault(!props.disabled && onMouseDown)}
    />
)
