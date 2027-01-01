// An issue's comments, newest first: the latest few, older ones by a button.
// A comment may carry files: they are
// issue attachments that name the comment, uploaded once it is saved (the
// database only takes files for your own comment). Anyone who may
// comment gives a comment a thumbs up or down: one each, again to take it back.
// A comment can be edited or deleted for 15 minutes, then only by an admin.
// Replies sit under their comment, oldest first, one level deep: replying to
// a reply adds to the same thread.
import { useEffect, useState, type ReactNode } from 'react'
import { Alert, Box, Button, ButtonBase, IconButton, LinearProgress, Stack, Tooltip, Typography } from '@mui/material'
import DeleteOutlinedIcon from '@mui/icons-material/DeleteOutlined'
import EditOutlinedIcon from '@mui/icons-material/EditOutlined'
import ReplyIcon from '@mui/icons-material/Reply'
import ThumbDownIcon from '@mui/icons-material/ThumbDown'
import ThumbDownOutlinedIcon from '@mui/icons-material/ThumbDownOutlined'
import ThumbUpIcon from '@mui/icons-material/ThumbUp'
import ThumbUpOutlinedIcon from '@mui/icons-material/ThumbUpOutlined'
import { useMe } from '../../auth/AuthProvider'
import { supabase } from '../../lib/supabase'
import { uploadFiles } from '../../lib/attachments'
import { can, COMMENT_EDIT_MS } from '../../lib/permissions'
import { errorMessage, formatDayTime, timeAgoOrAt } from '../../lib/constants'
import { isBlankHtml, sanitizeHtml } from '../../lib/richText'
import { escapeTo } from '../../lib/search'
import type { Attachment, Comment, CommentReaction, Profile, ProjectRole, ReactionKind } from '../../lib/types'
import { useWorkspace } from '../../workspace/WorkspaceProvider'
import { ConfirmDialog, PersonAvatar } from '../common'
import LongText from '../LongText'
import { RichTextEditor } from '../RichText'
import { AttachmentList, PendingFiles } from './Attachments'

// How many comments show at first, and how many more each press of the button brings
// (each with all its replies, which don't count).
const FIRST_SHOWN = 5
const MORE_SHOWN = 10

// Changes to the issue's attachments, as the comments make them.
interface FileChanges {
  onAdded: (rows: Attachment[]) => void
  onRemoved: (id: string) => void
}

function Composer({
  issueId,
  parentId,
  open,
  onOpen,
  onFold,
  onDone,
  role,
  mentionables,
  files: fileChanges,
  onSent,
  onFileError,
}: {
  issueId: string
  // The comment it replies to; none: a new comment.
  parentId?: string
  open: boolean
  onOpen: () => void
  // Closed with something typed, which waits here for the next opening.
  onFold: () => void
  // Sent, cancelled, or closed with nothing typed.
  onDone: () => void
  role: ProjectRole | null
  mentionables: Profile[]
  files: FileChanges
  onSent: (c: Comment) => void
  // The comment is saved by then; a file that didn't make it is said above the list.
  onFileError: (message: string) => void
}) {
  const me = useMe()
  const what = parentId ? 'reply' : 'comment'
  const [body, setBody] = useState('')
  const [files, setFiles] = useState<File[]>([])
  const [key, setKey] = useState(0)
  const [busy, setBusy] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function send() {
    if (isBlankHtml(body) || busy) return
    setBusy(true)
    setError(null)
    const { data, error: e } = await supabase.from('comments')
      .insert({ issue_id: issueId, body: sanitizeHtml(body), ...(parentId && { parent_id: parentId }) }).select().single()
    if (e || !data) {
      setBusy(false)
      return setError(errorMessage(e))
    }
    const comment = data as Comment
    onSent(comment)
    if (files.length) {
      setUploading(true)
      const { rows, error: fileError } = await uploadFiles(issueId, files, comment.id)
      setUploading(false)
      if (rows.length) fileChanges.onAdded(rows)
      if (fileError) onFileError(`The ${what} is saved, but not every file: ${fileError}`)
    }
    setBusy(false)
    setBody('')
    setFiles([])
    setKey((k) => k + 1)
    onDone()
  }

  const unsent = !isBlankHtml(body) || files.length > 0
  const leave = () => {
    if (busy) return
    if (unsent) onFold()
    else onDone()
  }

  return (
    <Stack direction="row" spacing={1.5} sx={{ alignItems: 'flex-start' }}>
      <PersonAvatar person={me} size={parentId ? 24 : 32} />
      {open ? (
        // Esc folds the editor away; what's typed waits for the next opening.
        <Box sx={{ flexGrow: 1, minWidth: 0 }} onKeyDown={escapeTo(leave)}>
          <RichTextEditor key={key} label={parentId ? 'Reply' : 'Comment'} value={body} onChange={setBody} mentionables={mentionables} autoFocus
            minHeight={80} placeholder="Type @ to mention someone" onSubmit={send} onEscape={leave} />
          {error && <Alert severity="error" sx={{ mt: 1 }}>{error}</Alert>}
          {uploading && <LinearProgress aria-label="Uploading files" sx={{ mt: 1 }} />}
          <Stack direction="row" spacing={1} useFlexGap sx={{ mt: 1, alignItems: 'center', flexWrap: 'wrap' }}>
            <Button variant="contained" size="small" loading={busy} disabled={isBlankHtml(body)} onClick={send}>Save</Button>
            <Button size="small" disabled={busy} onClick={() => { setBody(''); setFiles([]); onDone() }}>Cancel</Button>
            {can.attachToComment(me.id, me, role) && <PendingFiles files={files} onChange={setFiles} />}
            <Typography variant="caption" sx={{ color: 'text.secondary', display: { xs: 'none', sm: 'block' } }}>
              Ctrl/⌘ + Enter to save
            </Typography>
          </Stack>
        </Box>
      ) : (
        <ButtonBase
          onClick={onOpen}
          sx={{ flexGrow: 1, justifyContent: 'flex-start', border: 1, borderColor: 'divider', borderRadius: 1, px: 1.5, py: 1,
            color: 'text.secondary', typography: 'body2' }}
        >
          {unsent ? `Unsent ${what}: click to continue` : 'Add a comment…'}
        </ButtonBase>
      )}
    </Stack>
  )
}

// The icons under a comment: small and quiet, with more room for a thumb on a phone.
const ACTION_SX = { p: { xs: 1, sm: 0.625 }, color: 'text.secondary', '& .MuiSvgIcon-root': { fontSize: 18 } }

function CommentAction({ label, destructive, onClick, children }: {
  label: string
  destructive?: boolean
  onClick: () => void
  children: ReactNode
}) {
  return (
    <Tooltip title={label}>
      <IconButton size="small" aria-label={label} onClick={onClick}
        sx={{ ...ACTION_SX, '&:hover': { color: destructive ? 'error.main' : 'text.primary' } }}>
        {children}
      </IconButton>
    </Tooltip>
  )
}

type ReactionsUpdate = (update: (rows: CommentReaction[]) => CommentReaction[]) => void

const REACTIONS: { kind: ReactionKind; label: string; on: typeof ThumbUpIcon; off: typeof ThumbUpIcon }[] = [
  { kind: 'up', label: 'Thumbs up', on: ThumbUpIcon, off: ThumbUpOutlinedIcon },
  { kind: 'down', label: 'Thumbs down', on: ThumbDownIcon, off: ThumbDownOutlinedIcon },
]

// A comment's thumbs up and down: counts, who, and yours lit.
function Reactions({
  comment,
  reactions,
  canReact,
  onChange,
  onError,
}: {
  comment: Comment
  // This comment's.
  reactions: CommentReaction[]
  canReact: boolean
  onChange: ReactionsUpdate
  onError: (message: string | null) => void
}) {
  const me = useMe()
  const { profileById } = useWorkspace()
  const [busy, setBusy] = useState(false)
  const mine = reactions.find((r) => r.profile_id === me.id)

  async function react(kind: ReactionKind) {
    if (busy) return
    setBusy(true)
    onError(null)
    const others = (rows: CommentReaction[]) => rows.filter((r) => !(r.comment_id === comment.id && r.profile_id === me.id))
    // The same again takes it back; the other one switches.
    if (mine?.kind === kind) {
      const { error } = await supabase.from('comment_reactions').delete().eq('comment_id', comment.id).eq('profile_id', me.id)
      setBusy(false)
      if (error) return onError(errorMessage(error))
      return onChange(others)
    }
    const { data, error } = mine
      ? await supabase.from('comment_reactions').update({ kind }).eq('comment_id', comment.id).eq('profile_id', me.id).select().single()
      : await supabase.from('comment_reactions').insert({ comment_id: comment.id, kind }).select().single()
    setBusy(false)
    if (error || !data) return onError(errorMessage(error))
    onChange((rows) => [...others(rows), data as CommentReaction])
  }

  return (
    <>
      {REACTIONS.map(({ kind, label, on: On, off: Off }) => {
        const these = reactions.filter((r) => r.kind === kind)
        if (!canReact && !these.length) return null
        const lit = mine?.kind === kind
        const names = these.map((r) => (r.profile_id === me.id ? 'You' : profileById(r.profile_id)?.full_name ?? 'Someone'))
        const Icon = lit ? On : Off
        return (
          <Tooltip key={kind} describeChild title={names.length ? names.join(', ') : label}>
            <span>
              <IconButton size="small" disabled={!canReact} onClick={() => react(kind)}
                aria-label={`${label}${these.length ? ` (${these.length})` : ''}`} aria-pressed={lit}
                sx={{ ...ACTION_SX, borderRadius: 4, color: lit ? 'primary.main' : 'text.secondary', '&:hover': { color: lit ? 'primary.main' : 'text.primary' } }}>
                <Icon />
                {these.length > 0 && <Box component="span" sx={{ ml: 0.5, typography: 'caption', lineHeight: 1 }}>{these.length}</Box>}
              </IconButton>
            </span>
          </Tooltip>
        )
      })}
    </>
  )
}

// Whether a comment is still open to more than admins; turns false by itself when its time is up.
function useCommentOpen(createdAt: string) {
  const closesAt = Date.parse(createdAt) + COMMENT_EDIT_MS
  const [open, setOpen] = useState(() => Date.now() < closesAt)
  useEffect(() => {
    if (!open) return
    const t = window.setTimeout(() => setOpen(false), closesAt - Date.now())
    return () => window.clearTimeout(t)
  }, [open, closesAt])
  return open
}

function CommentItem({
  comment,
  attachments,
  reactions,
  role,
  mentionables,
  files: fileChanges,
  hasReplies = false,
  onReply,
  onChanged,
  onDeleted,
  onReactionsChange,
}: {
  comment: Comment
  hasReplies?: boolean
  // Opens the thread's reply box.
  onReply: () => void
  // The files added with it.
  attachments: Attachment[]
  // Its thumbs up and down.
  reactions: CommentReaction[]
  onReactionsChange: ReactionsUpdate
  role: ProjectRole | null
  mentionables: Profile[]
  files: FileChanges
  onChanged: (c: Comment) => void
  onDeleted: (id: string) => void
}) {
  const me = useMe()
  const { profileById } = useWorkspace()
  const author = profileById(comment.author_id)
  const open = useCommentOpen(comment.created_at)
  const [editing, setEditing] = useState(false)
  const [full, setFull] = useState(false)
  const [body, setBody] = useState(comment.body)
  const [files, setFiles] = useState<File[]>([])
  const [confirm, setConfirm] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function save() {
    if (isBlankHtml(body) || busy) return
    setBusy(true)
    setError(null)
    // Only the files: an unchanged comment isn't marked edited.
    if (body !== comment.body) {
      const { data, error: e } = await supabase.from('comments').update({ body: sanitizeHtml(body) }).eq('id', comment.id).select().single()
      if (e || !data) {
        setBusy(false)
        return setError(errorMessage(e))
      }
      onChanged(data as Comment)
    }
    if (files.length) {
      const { rows, error: fileError } = await uploadFiles(comment.issue_id, files, comment.id)
      if (rows.length) fileChanges.onAdded(rows)
      setFiles([])
      if (fileError) {
        setBusy(false)
        return setError(fileError)
      }
    }
    setBusy(false)
    setEditing(false)
  }

  const leave = () => { if (!busy) setEditing(false) }

  async function remove() {
    setBusy(true)
    const { error: e } = await supabase.from('comments').delete().eq('id', comment.id)
    setBusy(false)
    if (e) {
      setConfirm(false)
      return setError(errorMessage(e))
    }
    onDeleted(comment.id)
  }

  return (
    <Stack direction="row" spacing={1.5} data-comment={comment.id} sx={{ alignItems: 'flex-start' }}>
      <PersonAvatar person={author} size={comment.parent_id ? 24 : 32} />
      <Box sx={{ flexGrow: 1, minWidth: 0 }}>
        <Stack direction="row" spacing={1} sx={{ alignItems: 'baseline', flexWrap: 'wrap' }}>
          <Typography variant="subtitle2">{author?.full_name ?? 'Someone'}</Typography>
          <Typography variant="caption" sx={{ color: 'text.secondary' }} title={formatDayTime(comment.created_at)}>
            {timeAgoOrAt(comment.created_at)}
            {comment.edited_at ? ' · edited' : ''}
          </Typography>
        </Stack>
        {editing ? (
          <Box sx={{ mt: 0.5 }} onKeyDown={escapeTo(leave)}>
            <RichTextEditor label="Edit comment" value={body} onChange={setBody} mentionables={mentionables} autoFocus minHeight={60} onSubmit={save} onEscape={leave} />
            {busy && files.length > 0 && <LinearProgress aria-label="Uploading files" sx={{ mt: 1 }} />}
            <Stack direction="row" spacing={1} useFlexGap sx={{ mt: 1, alignItems: 'center', flexWrap: 'wrap' }}>
              <Button variant="contained" size="small" loading={busy} onClick={save}>Save</Button>
              <Button size="small" disabled={busy} onClick={() => { setEditing(false); setBody(comment.body); setFiles([]) }}>Cancel</Button>
              {can.attachToComment(comment.author_id, me, role) && <PendingFiles files={files} onChange={setFiles} />}
            </Stack>
          </Box>
        ) : (
          // What was said, set off from the issue behind it.
          <Box sx={{ mt: 0.5, px: 1.5, py: 1, bgcolor: 'background.subtle', border: 1, borderColor: 'divider', borderRadius: 1 }}>
            <LongText html={comment.body} what="comment" limit={224} full={full} onFull={setFull} />
          </Box>
        )}
        {attachments.length > 0 && (
          <Box sx={{ mt: 1 }} role="group" aria-label="Files with this comment">
            <AttachmentList attachments={attachments} role={role} dense onRemoved={fileChanges.onRemoved} />
          </Box>
        )}
        {error && <Alert severity="error" sx={{ mt: 1 }}>{error}</Alert>}
        {!editing && (
          <Stack direction="row" spacing={0.25} sx={{ mt: 0.25, ml: { xs: -1, sm: -0.625 }, alignItems: 'center' }}>
            {can.comment(role) && (
              <CommentAction label="Reply" onClick={onReply}>
                {/* Drawn as an outline, like the icons beside it. */}
                <ReplyIcon sx={{ fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round' }} />
              </CommentAction>
            )}
            <Reactions comment={comment} reactions={reactions} canReact={can.react(role)} onChange={onReactionsChange} onError={setError} />
            {can.editComment(comment.author_id, me, role, open) && (
              <CommentAction label="Edit" onClick={() => setEditing(true)}><EditOutlinedIcon /></CommentAction>
            )}
            {can.deleteComment(comment.author_id, me, role, open) && (
              <CommentAction label="Delete" destructive onClick={() => setConfirm(true)}><DeleteOutlinedIcon /></CommentAction>
            )}
          </Stack>
        )}
      </Box>
      <ConfirmDialog open={confirm} title="Delete this comment?" confirmLabel="Delete"
        message={`It can't be brought back.${hasReplies ? ' Its replies stay, as comments of their own.' : ''}`}
        destructive busy={busy} onConfirm={remove} onClose={() => setConfirm(false)} />
    </Stack>
  )
}

// A comment, the replies under it, and the box for another.
function Thread({
  comment,
  replies,
  issueId,
  role,
  mentionables,
  files,
  onSent,
  onFileError,
  renderItem,
}: {
  comment: Comment
  replies: Comment[]
  issueId: string
  role: ProjectRole | null
  mentionables: Profile[]
  files: FileChanges
  onSent: (c: Comment) => void
  onFileError: (message: string) => void
  renderItem: (c: Comment, onReply: () => void, hasReplies: boolean) => ReactNode
}) {
  // Folded: a reply is typed but not sent.
  const [box, setBox] = useState<'closed' | 'open' | 'folded'>('closed')
  const reply = () => setBox('open')
  return (
    <Box>
      {renderItem(comment, reply, replies.length > 0)}
      {(replies.length > 0 || box !== 'closed') && (
        <Stack spacing={1.5} role="group" aria-label="Replies" sx={{ mt: 1, ml: { xs: 1.5, sm: 2 }, pl: { xs: 1.5, sm: 3.5 }, borderLeft: 2, borderColor: 'divider' }}>
          {replies.map((r) => renderItem(r, reply, false))}
          {box !== 'closed' && (
            <Composer issueId={issueId} parentId={comment.id} open={box === 'open'} onOpen={reply} onFold={() => setBox('folded')}
              onDone={() => setBox('closed')} role={role} mentionables={mentionables} files={files} onSent={onSent} onFileError={onFileError} />
          )}
        </Stack>
      )}
    </Box>
  )
}

export default function Comments({
  issueId,
  comments,
  attachments,
  reactions,
  role,
  mentionables,
  onChange,
  onReactionsChange,
  onAttachmentsChange,
}: {
  issueId: string
  comments: Comment[]
  // All the issue's files; each comment shows those added with it.
  attachments: Attachment[]
  // All the comments' thumbs up and down.
  reactions: CommentReaction[]
  // Takes an updater, as the attachments do.
  onReactionsChange: ReactionsUpdate
  role: ProjectRole | null
  mentionables: Profile[]
  // Takes an updater: more than one box may be saving.
  onChange: (update: (rows: Comment[]) => Comment[]) => void
  // Takes an updater: uploads finish after other changes to the list.
  onAttachmentsChange: (update: (rows: Attachment[]) => Attachment[]) => void
}) {
  const [fileError, setFileError] = useState<string | null>(null)
  const [writing, setWriting] = useState(false)
  // Counted from the oldest: a comment added meanwhile shows without putting
  // another (and a reply being typed under it) out of sight.
  const [hidden, setHidden] = useState(() => Math.max(0, comments.filter((c) => !c.parent_id).length - FIRST_SHOWN))
  const files: FileChanges = {
    onAdded: (rows) => onAttachmentsChange((all) => [...all, ...rows]),
    onRemoved: (id) => onAttachmentsChange((all) => all.filter((a) => a.id !== id)),
  }
  const oldestFirst = [...comments].sort((a, b) => a.created_at.localeCompare(b.created_at))
  const shown = oldestFirst.filter((c) => !c.parent_id).slice(hidden).reverse()
  const onSent = (c: Comment) => onChange((all) => [...all, c])
  const renderItem = (c: Comment, onReply: () => void, hasReplies: boolean) => (
    <CommentItem key={c.id} comment={c} role={role} mentionables={mentionables} files={files} onReply={onReply} hasReplies={hasReplies}
      attachments={attachments.filter((a) => a.comment_id === c.id)}
      reactions={reactions.filter((r) => r.comment_id === c.id)} onReactionsChange={onReactionsChange}
      onChanged={(n) => onChange((all) => all.map((x) => (x.id === n.id ? n : x)))}
      onDeleted={(id) => {
        // The database keeps its replies, as comments of their own.
        onChange((all) => all.filter((x) => x.id !== id).map((x) => (x.parent_id === id ? { ...x, parent_id: null } : x)))
        // Its reactions go with it.
        onReactionsChange((all) => all.filter((r) => r.comment_id !== id))
        // The database keeps its files on the issue, no longer with the comment.
        onAttachmentsChange((all) => all.map((a) => (a.comment_id === id ? { ...a, comment_id: null } : a)))
      }} />
  )
  return (
    <Stack spacing={2.5}>
      {can.comment(role) && (
        <Composer issueId={issueId} open={writing} onOpen={() => setWriting(true)} onFold={() => setWriting(false)} onDone={() => setWriting(false)}
          role={role} mentionables={mentionables} files={files} onSent={onSent} onFileError={setFileError} />
      )}
      {fileError && <Alert severity="error" onClose={() => setFileError(null)}>{fileError}</Alert>}
      {/* Newest first, under the box for a new one; each with its replies in the order they were said. */}
      {shown.map((c) => (
        <Thread key={c.id} comment={c} replies={oldestFirst.filter((r) => r.parent_id === c.id)} issueId={issueId} role={role}
          mentionables={mentionables} files={files} onSent={onSent} onFileError={setFileError} renderItem={renderItem} />
      ))}
      {hidden > 0 && (
        <Button size="small" onClick={() => setHidden((n) => Math.max(0, n - MORE_SHOWN))} sx={{ alignSelf: 'center' }}>
          Show more comments
        </Button>
      )}
      {!comments.length && <Typography variant="body2" sx={{ color: 'text.secondary' }}>No comments yet.</Typography>}
    </Stack>
  )
}
