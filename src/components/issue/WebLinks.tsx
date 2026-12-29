// An issue's web links: any page's address, with an optional title. Once an
// address is in, the page's title is suggested and the site's icon shown
// (lib/webLinks); neither holds up adding the link.
import { useEffect, useRef, useState } from 'react'
import { Alert, Box, Button, CircularProgress, IconButton, InputAdornment, Link as MuiLink, Stack, TextField, Tooltip, Typography } from '@mui/material'
import AddIcon from '@mui/icons-material/Add'
import CheckIcon from '@mui/icons-material/Check'
import CloseIcon from '@mui/icons-material/Close'
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutlined'
import EditOutlinedIcon from '@mui/icons-material/EditOutlined'
import LanguageIcon from '@mui/icons-material/Language'
import { useMe } from '../../auth/AuthProvider'
import { supabase } from '../../lib/supabase'
import { can } from '../../lib/permissions'
import { errorMessage, timeAgo } from '../../lib/constants'
import { escapeTo } from '../../lib/search'
import { MAX_LINK_TITLE, linkName, previewLink, readUrl, shortUrl, siteOf, type LinkPreview } from '../../lib/webLinks'
import type { ProjectRole, WebLink } from '../../lib/types'
import { useWorkspace } from '../../workspace/WorkspaceProvider'
import { Section } from '../common'

/** Typing pauses this long before the page is looked up. */
const LOOK_UP_AFTER_MS = 400
/** Adding a link waits no longer than this for a page still being looked up. */
const WAIT_AT_MOST_MS = 4000

function SiteIcon({ icon }: { icon: string | null }) {
  const [broken, setBroken] = useState<string | null>(null)
  return icon && icon !== broken ? (
    <Box component="img" src={icon} alt="" data-site-icon onError={() => setBroken(icon)}
      sx={{ width: 18, height: 18, flex: 'none', objectFit: 'contain', borderRadius: 0.5 }} />
  ) : (
    <LanguageIcon sx={{ fontSize: 18, flex: 'none', color: 'text.secondary' }} />
  )
}

/** Adds a link to the issue, or changes one. */
function LinkForm({ issueId, link, onSaved, onClose }: {
  issueId: string
  link?: WebLink
  onSaved: (link: WebLink) => void
  onClose: () => void
}) {
  const [text, setText] = useState(link?.url ?? '')
  const [title, setTitle] = useState(link?.title ?? '')
  const [icon, setIcon] = useState(link?.icon ?? null)
  const [looking, setLooking] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // The title is the person's own, theirs to word or leave out: no suggestion replaces it.
  const ownTitle = useRef(!!link?.title)
  const saving = useRef(false)
  const asked = useRef(new Map<string, Promise<LinkPreview>>())
  const url = readUrl(text)

  // Each address is looked up once, however often it's come back to.
  function lookUp(address: string) {
    const known = asked.current.get(address) ?? previewLink(address)
    asked.current.set(address, known)
    return known
  }

  useEffect(() => {
    // The link as it was: what is known about it stands.
    const same = !!link?.icon && url === link.url
    setIcon(same ? link.icon : null)
    if (!ownTitle.current) setTitle('')
    setLooking(!!url && !same)
    if (!url || same) return
    let current = true
    const timer = setTimeout(async () => {
      const found = await lookUp(url)
      if (!current) return
      setLooking(false)
      setIcon(found.icon)
      if (!ownTitle.current) setTitle(found.title ?? '')
    }, LOOK_UP_AFTER_MS)
    return () => {
      current = false
      clearTimeout(timer)
    }
  }, [url, link])

  async function save() {
    if (saving.current) return
    if (!url) return setError('Enter a web address, like https://example.com/page.')
    saving.current = true
    setBusy(true)
    setError(null)
    let values = { url, title: title.trim() || null, icon }
    if (looking) {
      const found = await Promise.race([lookUp(url), new Promise<null>((resolve) => setTimeout(resolve, WAIT_AT_MOST_MS, null))])
      if (found) values = { url, title: ownTitle.current ? values.title : found.title, icon: found.icon }
    }
    const { data, error: e } = link
      ? await supabase.from('issue_web_links').update(values).eq('id', link.id).select().single()
      : await supabase.from('issue_web_links').insert({ issue_id: issueId, ...values }).select().single()
    saving.current = false
    setBusy(false)
    if (e || !data) return setError(errorMessage(e))
    onSaved(data as WebLink)
  }

  return (
    // Laid out as the link's row is, its buttons at the far right.
    <Box component="form" noValidate sx={{ py: 0.5, pr: 1 }} onSubmit={(e) => { e.preventDefault(); save() }} onKeyDown={escapeTo(onClose)}>
      <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
        <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1} sx={{ flexGrow: 1, minWidth: 0 }}>
          <TextField autoFocus fullWidth size="small" placeholder="Paste a link" value={text} disabled={busy}
            onChange={(e) => { setText(e.target.value); setError(null) }}
            slotProps={{
              htmlInput: { 'aria-label': 'Link address', inputMode: 'url', autoCapitalize: 'none', spellCheck: false },
              input: {
                startAdornment: (
                  <InputAdornment position="start">
                    {looking ? <CircularProgress size={18} aria-label="Looking up the page" /> : <SiteIcon icon={icon} />}
                  </InputAdornment>
                ),
              },
            }} />
          <TextField fullWidth size="small" value={title} disabled={busy}
            placeholder={looking ? 'Looking up the title…' : url ? shortUrl(url) : 'Title (optional)'}
            onChange={(e) => {
              // Emptied before a suggestion came, it is open to one again.
              ownTitle.current = e.target.value !== '' || (!!url && !looking)
              setTitle(e.target.value)
            }}
            slotProps={{ htmlInput: { 'aria-label': 'Link title (optional)', maxLength: MAX_LINK_TITLE } }} />
        </Stack>
        <Stack direction="row" sx={{ flex: 'none' }}>
          <Tooltip title={link ? 'Save' : 'Add'}>
            <span>
              <IconButton type="submit" size="small" color="primary" aria-label="Save link" loading={busy}><CheckIcon fontSize="small" /></IconButton>
            </span>
          </Tooltip>
          <Tooltip title="Cancel">
            <span>
              <IconButton size="small" aria-label="Cancel" onClick={onClose} disabled={busy}><CloseIcon fontSize="small" /></IconButton>
            </span>
          </Tooltip>
        </Stack>
      </Stack>
      {error && <Alert severity="error" sx={{ mt: 1 }}>{error}</Alert>}
    </Box>
  )
}

export default function WebLinks({ issueId, links, role, onChange, startAdding }: {
  issueId: string
  links: WebLink[]
  role: ProjectRole | null
  onChange: (update: (links: WebLink[]) => WebLink[]) => void
  // Opened from the issue's quick-add buttons: the form is open.
  startAdding?: boolean
}) {
  const me = useMe()
  const { profileById } = useWorkspace()
  const [adding, setAdding] = useState(!!startAdding)
  const [editing, setEditing] = useState<string | null>(null)
  const [removing, setRemoving] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const editable = can.editIssues(role)

  async function remove(link: WebLink) {
    setRemoving(link.id)
    setError(null)
    const { error: e } = await supabase.from('issue_web_links').delete().eq('id', link.id)
    setRemoving(null)
    if (e) return setError(errorMessage(e))
    onChange((all) => all.filter((l) => l.id !== link.id))
  }

  return (
    <Section title="Web links" action={editable && !adding && <Button size="small" startIcon={<AddIcon />} onClick={() => setAdding(true)}>Add</Button>}>
      {links.map((link) => editing === link.id ? (
        <LinkForm key={link.id} issueId={issueId} link={link} onClose={() => setEditing(null)}
          onSaved={(saved) => { setEditing(null); onChange((all) => all.map((l) => (l.id === saved.id ? saved : l))) }} />
      ) : (
        // Its buttons are at the far right, shown for the row under the mouse or
        // with the keyboard's focus; always on a touch screen, which has no hover.
        <Stack key={link.id} direction="row" spacing={1} data-web-link={link.id}
          sx={{ alignItems: 'center', minHeight: 36, px: 1, borderRadius: 1, '&:hover': { bgcolor: 'action.hover' },
            '@media (hover: hover)': { '&:not(:hover, :focus-within) [data-link-actions]': { opacity: 0 } } }}>
          <SiteIcon icon={link.icon} />
          <Stack direction="row" spacing={1} sx={{ flexGrow: 1, minWidth: 0, alignItems: 'baseline' }}>
            <MuiLink href={link.url} target="_blank" rel="noopener noreferrer" variant="body2" underline="hover" noWrap sx={{ minWidth: 0, fontWeight: 500 }}
              title={`${link.url}\nAdded by ${profileById(link.created_by)?.full_name ?? 'someone'} ${timeAgo(link.created_at)}`}>
              {linkName(link)}
            </MuiLink>
            {/* Without a title the site is already in its name. */}
            {link.title && (
              <Typography variant="caption" noWrap sx={{ flexShrink: 0, maxWidth: '40%', color: 'text.secondary' }}>{siteOf(link.url)}</Typography>
            )}
          </Stack>
          <Stack direction="row" data-link-actions sx={{ flex: 'none', ...(removing === link.id && { opacity: '1 !important' }) }}>
            {editable && (
              <Tooltip title="Edit link">
                <IconButton size="small" aria-label={`Edit link ${linkName(link)}`} onClick={() => setEditing(link.id)}><EditOutlinedIcon fontSize="small" /></IconButton>
              </Tooltip>
            )}
            {can.deleteWebLink(link.created_by, me, role) && (
              <Tooltip title="Remove link">
                <IconButton size="small" aria-label={`Remove link ${linkName(link)}`} loading={removing === link.id} onClick={() => remove(link)}>
                  <DeleteOutlineIcon fontSize="small" />
                </IconButton>
              </Tooltip>
            )}
          </Stack>
        </Stack>
      ))}
      {!links.length && !adding && <Typography variant="body2" sx={{ color: 'text.secondary' }}>No web links.</Typography>}
      {adding && (
        <LinkForm issueId={issueId} onClose={() => setAdding(false)}
          onSaved={(link) => { setAdding(false); onChange((all) => [...all, link]) }} />
      )}
      {error && <Alert severity="error" sx={{ mt: 1 }} onClose={() => setError(null)}>{error}</Alert>}
    </Section>
  )
}
