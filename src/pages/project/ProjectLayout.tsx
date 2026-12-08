// The frame around every project page: its header, its tabs, and the
// project in context for the page below. A project you can't see doesn't
// exist here, as it doesn't in the database.
import { Suspense } from 'react'
import { Link, Navigate, Outlet, useLocation, useParams } from 'react-router-dom'
import { Alert, Stack, Tab, Tabs, Typography } from '@mui/material'
import { can } from '../../lib/permissions'
import { featureOn, tabFeature } from '../../lib/projectFeatures'
import type { ProjectFeature } from '../../lib/types'
import { useWorkspace } from '../../workspace/WorkspaceProvider'
import { EmptyState, Loading } from '../../components/common'
import { ProjectAvatar } from '../../components/IssueBits'
import { ProjectContext } from './projectContext'

export default function ProjectLayout() {
  const { key = '' } = useParams()
  const { pathname } = useLocation()
  const { projectByKey, roleOf } = useWorkspace()
  const project = projectByKey(key)

  if (!project) {
    return (
      <EmptyState title={`There's no project ${key.toUpperCase()} you can see`}>
        It may be private, or the key may be wrong. <Link to="/work">Your projects</Link>
      </EmptyState>
    )
  }
  const role = roleOf(project.id)
  const base = `/projects/${project.key}`
  const on = (f: ProjectFeature) => featureOn(project, f)
  const tabs = [
    { to: base, label: 'Summary' },
    { to: `${base}/worklog`, label: 'Worklog' },
    ...(on('board') ? [{ to: `${base}/board`, label: 'Board' }] : []),
    ...(on('cycles') ? [{ to: `${base}/cycles`, label: 'Cycles' }] : []),
    ...(on('timeline') ? [{ to: `${base}/timeline`, label: 'Timeline' }] : []),
    ...(on('calendar') ? [{ to: `${base}/calendar`, label: 'Calendar' }] : []),
    ...(on('tests') ? [{ to: `${base}/tests`, label: 'Tests' }] : []),
    ...(on('releases') ? [{ to: `${base}/releases`, label: 'Releases' }] : []),
    ...(on('docs') ? [{ to: `${base}/docs`, label: 'Docs' }] : []),
    ...(can.manageProject(role) ? [{ to: `${base}/settings`, label: 'Settings' }] : []),
  ]
  const current = [...tabs].sort((a, b) => b.to.length - a.to.length).find((t) => pathname === t.to || pathname.startsWith(`${t.to}/`))

  // A tab its admins turned off isn't there: its address lands on the Summary.
  const off = tabFeature(pathname.slice(base.length))
  if (off && !on(off)) return <Navigate to={base} replace />
  if (pathname === `${base}/settings` && !can.manageProject(role)) return <Navigate to={base} replace />

  return (
    <ProjectContext.Provider value={{ project, role }}>
      <Stack direction="row" spacing={1.5} sx={{ alignItems: 'center', mb: 1, flexWrap: 'wrap', rowGap: 1 }}>
        <ProjectAvatar project={project} size={36} />
        <Typography variant="h5" component="h1" noWrap sx={{ minWidth: 0, flexGrow: 1 }}>{project.name}</Typography>
      </Stack>
      {project.archived_at && <Alert severity="info" sx={{ mb: 1 }}>This project is archived: it can be read, not changed.</Alert>}
      <Tabs value={current?.to ?? false} variant="scrollable" allowScrollButtonsMobile sx={{ mb: 3, borderBottom: 1, borderColor: 'divider' }}>
        {tabs.map((t) => <Tab key={t.to} value={t.to} label={t.label} component={Link} to={t.to} />)}
      </Tabs>
      {/* A tab's first showing loads its chunk; the header and tabs stay put. */}
      <Suspense fallback={<Loading />}>
        <Outlet />
      </Suspense>
    </ProjectContext.Provider>
  )
}
