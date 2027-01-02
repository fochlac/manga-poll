import styled from 'styled-components'
import { ActionLink } from './ActionLink'
import { CardActionIcon } from './Card'

const Icon = styled(CardActionIcon)`
    width: 18px;
    height: 18px;
    margin-left: 0;
`
// bigger than the icon, so it's easier to hit
const Target = styled(ActionLink)`
    position: absolute;
    height: 30px;
    width: 30px;
    display: flex;
    align-items: center;
    justify-content: center;
    top: -7px;
    padding-top: 1px;
`

export const RowAction = ({ title, ...props }) => (
    <Icon data-title={title}>
        <Target {...props} />
    </Icon>
)
