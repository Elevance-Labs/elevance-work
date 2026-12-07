// The Board: what admins and managers pushed here from the worklog, in the
// board's columns, flowing until done (done work drops off after two weeks).
import { Link } from 'react-router-dom'
import { Typography } from '@mui/material'
import { can } from '../../lib/permissions'
import IssueBoard from '../../components/board/IssueBoard'
import { useProject } from './projectContext'

export default function Board() {
  const { project, role } = useProject()
  return (
    <IssueBoard scope={{ place: 'board' }} emptyText={can.planIssues(role)
      ? 'Nothing on the board yet. Push issues here from the worklog.'
      : 'Nothing on the board yet.'}
      header={can.planIssues(role) ? null : (
        <Typography variant="body2" sx={{ color: 'text.secondary', mb: 1.5 }}>
          Admins and managers bring work here from the <Link to={`/projects/${project.key}/worklog`}>worklog</Link>.
        </Typography>
      )} />
  )
}
