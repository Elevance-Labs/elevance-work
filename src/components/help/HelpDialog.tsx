// The Help Center, over whatever page is open: `?help=home`, a guide
// (`?help=rest-api`) or one of its sections (`?help=rest-api.errors`), so each
// is a link to share and Back works. Guides on the left, the open one beside
// them, its sections on the right where there's room; on a phone one at a
// time. Typing in the search box shows what it finds in their place.
import { useEffect, useMemo, useState, type KeyboardEvent, type ReactNode } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import {
  Alert, Box, Dialog, IconButton, InputAdornment, List, ListItemButton, ListItemText, ListSubheader, Stack, TextField, Tooltip,
  Typography, useMediaQuery, useTheme,
} from '@mui/material'
import ArrowBackIcon from '@mui/icons-material/ArrowBack'
import CheckIcon from '@mui/icons-material/Check'
import CloseIcon from '@mui/icons-material/Close'
import HelpOutlineIcon from '@mui/icons-material/HelpOutlineOutlined'
import LinkIcon from '@mui/icons-material/Link'
import SearchIcon from '@mui/icons-material/Search'
import { GUIDES } from '../../help'
import { HELP_HOME, guidesByTopic, helpHref, helpParam, markWords, parseHelpParam, searchHelp, withHelp, type HelpHit } from '../../lib/help'
import GuideView, { type HelpAction } from './GuideView'

const TOPICS = guidesByTopic(GUIDES)

function Marked({ text, q }: { text: string; q: string }): ReactNode {
  return markWords(text, q).map((p, i) => (p.hit
    ? <Box key={i} component="mark" sx={{ bgcolor: 'action.selected', color: 'text.primary', fontWeight: 600, borderRadius: 0.5 }}>{p.text}</Box>
    : p.text))
}

function CopyLink({ value }: { value: string }) {
  const [copied, setCopied] = useState(false)
  return (
    <Tooltip title={copied ? 'Copied' : 'Copy link to this guide'}>
      <IconButton aria-label="Copy link to this guide" onClick={async () => {
        try {
          await navigator.clipboard.writeText(`${window.location.origin}${window.location.pathname}${helpHref(value)}`)
          setCopied(true)
          setTimeout(() => setCopied(false), 2000)
        } catch {
          // Refused: the address bar has it too.
        }
      }}>
        {copied ? <CheckIcon /> : <LinkIcon />}
      </IconButton>
    </Tooltip>
  )
}

export default function HelpDialog({ value, onAction }: { value: string; onAction: (what: HelpAction) => void }) {
  const navigate = useNavigate()
  const { pathname, search, key } = useLocation()
  const theme = useTheme()
  const phone = useMediaQuery(theme.breakpoints.down('md'))
  const roomy = useMediaQuery(theme.breakpoints.up('lg'))
  const { slug, section } = parseHelpParam(value)
  const guide = GUIDES.find((g) => g.slug === slug)
  const missing = !guide && !!slug && slug !== HELP_HOME

  const [q, setQ] = useState('')
  const [active, setActive] = useState(0)
  const text = q.trim()
  const hits = useMemo(() => searchHelp(GUIDES, text), [text])
  const current = Math.min(active, Math.max(hits.length - 1, 0))
  // Kept as state: the dialog puts its contents in the page after this first runs.
  const [page, setPage] = useState<HTMLDivElement | null>(null)

  const to = (next: string | null) => ({ pathname, search: withHelp(search, next) })
  const close = () => navigate(to(null))
  function open(next: string) {
    setQ('')
    navigate(to(next))
  }
  const openHit = (h: HelpHit) => open(helpParam(h.guide.slug, h.section?.id))

  // Each time a place is asked for (the same one again too), show it: a
  // section at the top, or the guide from its start.
  useEffect(() => {
    if (text || !page) return
    const target = section ? [...page.querySelectorAll('[data-help-section]')].find((s) => s.getAttribute('data-help-section') === section) : null
    if (target) target.scrollIntoView?.({ block: 'start' })
    else page.scrollTop = 0
  }, [page, slug, section, key, text])

  useEffect(() => {
    page?.querySelector('[aria-selected="true"]')?.scrollIntoView?.({ block: 'nearest' })
  }, [page, current])

  function onSearchKey(e: KeyboardEvent) {
    if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && hits.length) {
      e.preventDefault()
      setActive((current + (e.key === 'ArrowDown' ? 1 : -1) + hits.length) % hits.length)
    } else if (e.key === 'Enter' && hits[current]) {
      e.preventDefault()
      openHit(hits[current])
    } else if (e.key === 'Escape' && q) {
      // The first Esc clears the search, the next closes the dialog.
      e.stopPropagation()
      setQ('')
    }
  }

  const searchBox = (
    <TextField fullWidth size="small" placeholder="Search the guides" value={q} autoFocus={!phone && !guide}
      onChange={(e) => {
        setQ(e.target.value)
        setActive(0)
      }}
      onKeyDown={onSearchKey}
      slotProps={{
        htmlInput: {
          'aria-label': 'Search the guides', role: 'combobox', 'aria-expanded': hits.length > 0, 'aria-controls': 'help-results',
          'aria-activedescendant': hits[current] ? `help-hit-${current}` : undefined, autoComplete: 'off',
        },
        input: { startAdornment: <InputAdornment position="start"><SearchIcon fontSize="small" /></InputAdornment> },
      }} />
  )

  const results = hits.length ? (
    <List id="help-results" role="listbox" aria-label="Found in the guides" disablePadding>
      {hits.map((h, i) => (
        <ListItemButton key={`${h.guide.slug}.${h.section?.id ?? ''}`} id={`help-hit-${i}`} role="option" aria-selected={i === current} selected={i === current}
          data-help-hit={helpParam(h.guide.slug, h.section?.id)} onMouseMove={() => i !== current && setActive(i)} onClick={() => openHit(h)} sx={{ borderRadius: 1.5 }}>
          <ListItemText
            primary={<>{h.section?.heading && <Box component="span" sx={{ color: 'text.secondary', fontWeight: 400 }}>{h.guide.title} › </Box>}
              <Marked text={h.section?.heading || h.guide.title} q={text} /></>}
            secondary={<Marked text={h.snippet} q={text} />}
            slotProps={{ primary: { sx: { fontWeight: 600 } }, secondary: { sx: { overflowWrap: 'anywhere' } } }} />
        </ListItemButton>
      ))}
    </List>
  ) : (
    <Typography variant="body2" sx={{ color: 'text.secondary' }}>Nothing in the guides matches “{text}”. Try fewer or other words.</Typography>
  )

  const home = (
    <Box data-help-home>
      {missing && <Alert severity="info" sx={{ mb: 2 }}>That guide isn’t here any more. These are:</Alert>}
      {!phone && <Typography variant="h5" component="h2" sx={{ mb: 2 }}>How can we help?</Typography>}
      {TOPICS.map(({ topic, guides }) => (
        <Box key={topic} sx={{ mb: 3 }}>
          <Typography variant="subtitle2" component="h3" sx={{ color: 'text.secondary', mb: 1 }}>{topic}</Typography>
          <Box sx={{ display: 'grid', gap: 1.5, gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr' } }}>
            {guides.map((g) => (
              <ListItemButton key={g.slug} component={Link} to={to(g.slug)} data-help-card={g.slug}
                sx={{ border: 1, borderColor: 'divider', borderRadius: 2, p: 2, alignItems: 'flex-start' }}>
                <ListItemText primary={g.title} secondary={g.summary} sx={{ m: 0 }} slotProps={{ primary: { sx: { fontWeight: 600 } } }} />
              </ListItemButton>
            ))}
          </Box>
        </Box>
      ))}
    </Box>
  )

  const headings = guide?.sections.filter((s) => s.heading) ?? []
  const small = { borderRadius: 1.5, py: 0.5, px: 1.25 }

  return (
    <Dialog open onClose={close} fullWidth maxWidth="lg" fullScreen={phone} aria-label="Help Center"
      slotProps={{ paper: { sx: { height: { md: '86vh' }, ...(phone && { backgroundImage: 'none' }) } } }}>
      <Stack direction="row" spacing={1} sx={{ alignItems: 'center', p: 1.5, pl: { xs: 1.5, md: 2.5 }, borderBottom: 1, borderColor: 'divider',
        ...(phone && { pt: 'calc(12px + env(safe-area-inset-top))' }) }}>
        {phone && guide ? (
          <IconButton component={Link} to={to(HELP_HOME)} aria-label="All guides" edge="start"><ArrowBackIcon /></IconButton>
        ) : <HelpOutlineIcon sx={{ color: 'primary.main' }} />}
        <Typography variant="h6" component="div" noWrap>Help Center</Typography>
        <Box sx={{ flexGrow: 1, display: 'flex', justifyContent: 'center', px: 2 }}>
          {!phone && <Box sx={{ width: '100%', maxWidth: 460 }}>{searchBox}</Box>}
        </Box>
        {guide && <CopyLink value={value} />}
        <IconButton aria-label="Close" onClick={close}><CloseIcon /></IconButton>
      </Stack>
      {phone && !guide && <Box sx={{ p: 2, pb: 0 }}>{searchBox}</Box>}
      <Box sx={{ display: 'flex', flexGrow: 1, minHeight: 0 }}>
        {!phone && (
          <Box component="nav" aria-label="Guides" sx={{ width: 240, flexShrink: 0, overflowY: 'auto', p: 1.5, borderRight: 1, borderColor: 'divider' }}>
            {TOPICS.map(({ topic, guides }) => (
              <List key={topic} dense disablePadding sx={{ mb: 1.5 }}
                subheader={<ListSubheader disableSticky sx={{ bgcolor: 'transparent', lineHeight: '32px', px: 1.25 }}>{topic}</ListSubheader>}>
                {guides.map((g) => (
                  <ListItemButton key={g.slug} component={Link} to={to(g.slug)} onClick={() => setQ('')} selected={!text && g === guide}
                    aria-current={g === guide ? 'page' : undefined} sx={{ ...small, '&.Mui-selected': { color: 'primary.main' } }}>
                    <ListItemText primary={g.title} slotProps={{ primary: { sx: { fontWeight: 500 } } }} />
                  </ListItemButton>
                ))}
              </List>
            ))}
          </Box>
        )}
        <Box ref={setPage} data-help-page sx={{ flexGrow: 1, minWidth: 0, overflowY: 'auto', p: { xs: 2, md: 4 },
          pb: { xs: 'calc(24px + env(safe-area-inset-bottom))', md: 4 } }}>
          {text ? results : guide ? <GuideView guide={guide} onGuide={open} onAction={onAction} /> : home}
        </Box>
        {roomy && !text && headings.length > 1 && (
          <Box component="nav" aria-label="On this page" sx={{ width: 220, flexShrink: 0, overflowY: 'auto', p: 1.5, pt: 3 }}>
            <List dense disablePadding subheader={<ListSubheader disableSticky sx={{ bgcolor: 'transparent', lineHeight: '32px', px: 1.25 }}>On this page</ListSubheader>}>
              {headings.map((s) => (
                <ListItemButton key={s.id} component={Link} to={to(helpParam(slug, s.id))} sx={{ ...small, color: s.id === section ? 'primary.main' : 'text.secondary' }}>
                  <ListItemText primary={s.heading} />
                </ListItemButton>
              ))}
            </List>
          </Box>
        )}
      </Box>
    </Dialog>
  )
}
