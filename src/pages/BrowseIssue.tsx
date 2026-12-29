import { lazy, Suspense } from 'react'
import { useParams } from 'react-router-dom'
import { GlobalStyles } from '@mui/material'
import { Loading } from '../components/common'

// Carries the rich text editor.
const IssueView = lazy(() => import('../components/issue/IssueView'))

// The issue as the page itself: no card around it, as wide as the window, on
// the same surface as the dialog and the side panel (not the page's grey).
export default function BrowseIssue() {
  const { key = '' } = useParams()
  return (
    <>
      <GlobalStyles styles={(t) => ({ body: { backgroundColor: t.palette.background.paper } })} />
      <Suspense fallback={<Loading />}>
        <IssueView key={key} issueKey={key.toUpperCase()} />
      </Suspense>
    </>
  )
}
