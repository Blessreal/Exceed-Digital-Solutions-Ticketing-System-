import { useEffect, useState } from 'react'
import { Blocks, ChevronRight, Lock } from 'lucide-react'
import { Link, NavLink, useLocation } from 'react-router-dom'
import { isPrivateSpace } from '../../lib/spaces'
import { SpaceMark } from './SpaceDialog'
import { spaceHref, type AvailableSpaces } from './Spaces'

export function SpacesSidebar({ space, onNavigate }: { space?: AvailableSpaces[number]; onNavigate: () => void }) {
  const { pathname, search } = useLocation()
  const activeSpace = pathname === '/spaces' ? new URLSearchParams(search).get('group') : null
  const [expanded, setExpanded] = useState(true)
  const groups = space?.groups.filter(group => !group.archived) ?? []

  useEffect(() => {
    if (activeSpace) setExpanded(true)
  }, [activeSpace])

  return <div className="sidebar-spaces">
    <div className="sidebar-spaces-heading">
      <NavLink to="/spaces" end title="Spaces" onClick={() => { setExpanded(true); onNavigate() }}><Blocks size={18} aria-hidden="true"/><span>Spaces</span></NavLink>
      <button type="button" className="spaces-parent-toggle" aria-label={expanded ? 'Collapse Spaces' : 'Expand Spaces'}
        aria-expanded={expanded} aria-controls="sidebar-space-groups" onClick={() => setExpanded(open => !open)}>
        <ChevronRight size={16} aria-hidden="true"/>
      </button>
    </div>
    <ul id="sidebar-space-groups" className="sidebar-space-groups" aria-label="Spaces" hidden={!expanded}>
      {groups.map(group => <li className="space-tree-row" key={group.id}>
        <Link to={spaceHref(group.id)} onClick={onNavigate} title={group.name} aria-current={activeSpace === group.id ? 'page' : undefined}>
          <SpaceMark icon={group.icon} color={group.color}/><span>{group.name}</span>{isPrivateSpace(group) && <Lock size={11} aria-label="Private"/>}
        </Link>
      </li>)}
    </ul>
  </div>
}
