import styled from 'styled-components'
import { isLocked } from '../../../common/utils'
import { URL_LIST, BOOKMARKS } from '../../constants/routes'
import { useDispatch, useSelector } from '../../utils/atom'
import { useLock } from '../../hooks/use-lock'
import { Badge } from '../atoms/Badge'

const Bar = styled.nav`
    height: ${({small}) => small ? 28 : 36}px;
    color: var(--brand);
    background: var(--brand-lightest);
    margin: 0;
    display: flex;
    justify-content: space-between;
    align-items: center;
    flex-direction: row;
    padding: 0 max(calc((100vw - 800px) / 3), 16px) 0 max(16px, calc((100vw - 800px) / 3));
    flex-shrink: 0;
    z-index: 20;
`
const Tab = styled.a`
    display: flex;
    border-bottom: solid 2px ${({ active }) => (active ? 'var(--font)' : 'transparent')};
    cursor: ${({ active }) => (active ? 'default' : 'pointer')};
    user-select: none;
    line-height: ${({small}) => small ? 28 : 36}px;
    height: 100%;
    flex-basis: ${({count}) => `${Math.floor(1 / count * 100)}%`};
    flex-grow: 1;
    text-align: center;
    justify-content: center;
    color: var(--font);
`

const NavigationTab = ({ children, link, count, small }) => {
    const dispatch = useDispatch()
    const routeKey = useSelector((store) => store.route?.key)

    return (
        <Tab small={small} onClick={() => dispatch('navigate', link)} active={routeKey === link} count={count}>
            {children}
        </Tab>
    )
}

export function TabBar ({ small }) {
    const { urls } = useSelector((store) => ({ urls: store.urls }))
    const newUrls = urls?.newUrls || []
    const newCount = newUrls.filter((url) => !isLocked(url)).length
    // updates the count until all chapters are available
    useLock(newUrls.find(isLocked))

    return (
        <Bar small={small}>
            <NavigationTab small={small} link={URL_LIST} count={2}>
                <Badge small={small} value={newCount > 0 ? newCount : null}>Feed</Badge>
            </NavigationTab>
            <NavigationTab small={small} link={BOOKMARKS} count={2}>Stories</NavigationTab>
        </Bar>
    )
}
