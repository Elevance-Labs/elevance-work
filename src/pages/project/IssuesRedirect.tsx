// A project has no Issues tab: its worklog, board and cycles list its issues,
// and the workspace's Issues page filters to it. Old links to
// /projects/:key/issues land there (an `?issue=KEY` they carry goes along).
import { Navigate, useSearchParams } from 'react-router-dom'
import { EMPTY_FILTER, filterToSearch } from '../../lib/filters'
import { useProject } from './projectContext'

export default function ProjectIssuesRedirect() {
  const { project } = useProject()
  const [params] = useSearchParams()
  const search = new URLSearchParams(filterToSearch({ ...EMPTY_FILTER, projects: [project.id] }))
  const issue = params.get('issue')
  if (issue) search.set('issue', issue)
  return <Navigate to={`/issues?${search}`} replace />
}
