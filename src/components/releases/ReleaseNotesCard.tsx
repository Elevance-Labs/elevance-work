// A release's notes, at the top of its page: what shipped, written for people
// outside the team (public one day; the description stays internal).
// Managers write them, starting from a draft of what is done; once every
// approver approved they are locked. Copy as text, or copy and open a new
// Google Doc to paste them into.
import { lazy, Suspense, useState } from 'react'
import { Box, Button, Paper, Stack, Tooltip, Typography } from '@mui/material'
import ContentCopyIcon from '@mui/icons-material/ContentCopy'
import EditOutlinedIcon from '@mui/icons-material/EditOutlined'
import AutoAwesomeOutlinedIcon from '@mui/icons-material/AutoAwesomeOutlined'
import { supabase } from '../../lib/supabase'
import { errorMessage } from '../../lib/constants'
import { NEW_DOC_URL } from '../../lib/googleDocs'
import { isBlankHtml, sanitizeHtml } from '../../lib/richText'
import { LOCKED_HINT, draftNotesHtml, notesHtml, notesText, type NotesSection } from '../../lib/releases'
import type { Project, Release } from '../../lib/types'
import { invalidateProjectMeta } from '../../workspace/useProjectMeta'
import { Loading } from '../common'
import { RichTextView } from '../RichTextView'

// The editor is heavy: only load it to write.
const RichTextEditor = lazy(() => import('../RichText').then((m) => ({ default: m.RichTextEditor })))

export default function ReleaseNotesCard({ project, release, sections, canEdit, canSaveDoc, locked, onError, onNotice }: {
  project: Project
  release: Release
  /** What is done, by kind of work: the draft. */
  sections: NotesSection[]
  canEdit: boolean
  canSaveDoc: boolean
  locked: boolean
  onError: (message: string | null) => void
  onNotice: (message: string) => void
}) {
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState('')
  const [editorKey, setEditorKey] = useState(0)
  const [busy, setBusy] = useState<'save' | null>(null)
  const written = !isBlankHtml(release.notes)
  const editable = canEdit && release.status !== 'archived'

  function startEditing(html: string) {
    setDraft(html)
    setEditorKey((k) => k + 1)
    setEditing(true)
  }

  function addDraft() {
    const next = (isBlankHtml(draft) ? '' : draft) + draftNotesHtml(sections)
    setDraft(next)
    setEditorKey((k) => k + 1)
  }

  async function save() {
    setBusy('save')
    onError(null)
    const notes = isBlankHtml(draft) ? '' : sanitizeHtml(draft)
    const { error } = await supabase.from('releases').update({ notes }).eq('id', release.id)
    setBusy(null)
    if (error) return onError(errorMessage(error))
    await invalidateProjectMeta(project.id)
    setEditing(false)
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(notesText(project.name, release))
      onNotice('Release notes copied.')
    } catch {
      onError("Your browser didn't allow copying. Select the notes and copy them instead.")
    }
  }

  // Copied with their formatting first (the new tab takes the focus a copy
  // needs), then a new Google Doc opens to paste them into.
  async function toGoogleDoc() {
    onError(null)
    const html = notesHtml(project.name, release)
    const text = notesText(project.name, release)
    try {
      if (typeof ClipboardItem !== 'undefined' && navigator.clipboard.write) {
        await navigator.clipboard.write([new ClipboardItem({
          'text/html': new Blob([html], { type: 'text/html' }),
          'text/plain': new Blob([text], { type: 'text/plain' }),
        })])
      } else await navigator.clipboard.writeText(text)
    } catch {
      return onError("Your browser didn't allow copying. Select the notes and copy them instead.")
    }
    window.open(NEW_DOC_URL.document, '_blank', 'noopener')
    onNotice('Notes copied: paste them into the new Google Doc.')
  }

  const draftButton = sections.length > 0 && (
    <Button size="small" startIcon={<AutoAwesomeOutlinedIcon />} onClick={() => (editing ? addDraft() : startEditing(draftNotesHtml(sections)))}>
      Draft from done issues
    </Button>
  )

  return (
    <Paper variant="outlined" sx={{ p: { xs: 2, sm: 3 } }} data-release-notes>
      <Stack direction="row" spacing={1} sx={{ alignItems: 'center', mb: 1.5, flexWrap: 'wrap', rowGap: 1 }}>
        <Box sx={{ flexGrow: 1, minWidth: 0 }}>
          <Typography variant="h6" component="h2">Release notes</Typography>
          <Typography variant="caption" sx={{ color: 'text.secondary' }}>What shipped, for people outside the team</Typography>
        </Box>
        {!editing && written && (
          <>
            <Tooltip title="Copy as text">
              <Button size="small" startIcon={<ContentCopyIcon />} onClick={copy}>Copy</Button>
            </Tooltip>
            {canSaveDoc && (
              <Tooltip title="Copies the notes and opens a new Google Doc to paste them into">
                <Button size="small" onClick={toGoogleDoc}>Open in Google Docs</Button>
              </Tooltip>
            )}
          </>
        )}
        {!editing && editable && written && (
          <Tooltip title={locked ? LOCKED_HINT : ''}>
            <span>
              <Button size="small" variant="outlined" startIcon={<EditOutlinedIcon />} disabled={locked}
                onClick={() => startEditing(release.notes)}>Edit notes</Button>
            </span>
          </Tooltip>
        )}
      </Stack>

      {editing ? (
        <Stack spacing={1.5}>
          <Suspense fallback={<Loading minHeight={180} />}>
            <RichTextEditor key={editorKey} label="Release notes" hideLabel value={draft} onChange={setDraft} minHeight={180} autoFocus
              placeholder="What's new, what changed, what was fixed" onSubmit={save} />
          </Suspense>
          <Stack direction="row" spacing={1} sx={{ flexWrap: 'wrap', rowGap: 1 }}>
            {draftButton}
            <Box sx={{ flexGrow: 1 }} />
            <Button onClick={() => setEditing(false)} disabled={busy === 'save'}>Cancel</Button>
            <Button variant="contained" onClick={save} loading={busy === 'save'}>Save notes</Button>
          </Stack>
        </Stack>
      ) : written ? (
        <RichTextView html={release.notes} />
      ) : (
        <Box>
          <Typography variant="body2" sx={{ color: 'text.secondary' }}>
            No release notes yet.{editable ? '' : ' Its managers write them.'}
          </Typography>
          {editable && (
            <Tooltip title={locked ? LOCKED_HINT : ''}>
              <Stack direction="row" spacing={1} sx={{ mt: 1.5, flexWrap: 'wrap', rowGap: 1 }}>
                <Button size="small" variant="outlined" startIcon={<EditOutlinedIcon />} disabled={locked} onClick={() => startEditing('')}>
                  Write notes
                </Button>
                {!locked && draftButton}
              </Stack>
            </Tooltip>
          )}
        </Box>
      )}
    </Paper>
  )
}
