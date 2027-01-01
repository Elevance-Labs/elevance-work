import { lazy, Suspense, useEffect, useMemo, useState, type ReactElement } from 'react'
import { Link, Outlet, useLocation, useNavigate } from 'react-router-dom'
import {
  AppBar,
  Box,
  Button,
  ButtonBase,
  Divider,
  Drawer,
  IconButton,
  List,
  ListItemButton,
  ListItemIcon,
  ListItemText,
  ListSubheader,
  Menu,
  MenuItem,
  Snackbar,
  Toolbar,
  Tooltip,
  Typography,
  useMediaQuery,
  useTheme,
} from '@mui/material'
import AddIcon from '@mui/icons-material/Add'
import AdminPanelSettingsOutlinedIcon from '@mui/icons-material/AdminPanelSettingsOutlined'
import CalendarMonthOutlinedIcon from '@mui/icons-material/CalendarMonthOutlined'
import BookmarkBorderIcon from '@mui/icons-material/BookmarkBorder'
import CheckCircleOutlinedIcon from '@mui/icons-material/CheckCircleOutlined'
import ExpandMoreIcon from '@mui/icons-material/ExpandMore'
import FeedbackOutlinedIcon from '@mui/icons-material/FeedbackOutlined'
import ListAltOutlinedIcon from '@mui/icons-material/ListAltOutlined'
import HelpOutlineIcon from '@mui/icons-material/HelpOutlineOutlined'
import DashboardOutlinedIcon from '@mui/icons-material/DashboardOutlined'
import LogoutIcon from '@mui/icons-material/Logout'
import MenuIcon from '@mui/icons-material/Menu'
import NotificationsNoneOutlinedIcon from '@mui/icons-material/NotificationsNoneOutlined'
import KeyOutlinedIcon from '@mui/icons-material/KeyOutlined'
import KeyboardDoubleArrowLeftIcon from '@mui/icons-material/KeyboardDoubleArrowLeft'
import KeyboardDoubleArrowRightIcon from '@mui/icons-material/KeyboardDoubleArrowRight'
import SearchIcon from '@mui/icons-material/Search'
import StickyNote2OutlinedIcon from '@mui/icons-material/StickyNote2Outlined'
import ViewKanbanOutlinedIcon from '@mui/icons-material/ViewKanbanOutlined'
import { useAuth, useMe } from '../auth/AuthProvider'
import { APP_NAME, APP_ROLE_LABELS } from '../lib/constants'
import { isShortcut, shortcutLabel } from '../lib/search'
import { viewSearch } from '../lib/filters'
import { HELP_HOME, withHelp } from '../lib/help'
import { usePinnedViews } from '../workspace/usePinnedViews'
import AppSwitcher from './AppSwitcher'
import BottomNav, { BOTTOM_NAV_HEIGHT } from './BottomNav'
import { useNavCollapsed } from './useNavCollapsed'
import { Loading, Logo, PersonAvatar } from './common'
import { InstallBanner, InstallNavButton } from './InstallApp'
import NotificationsBell from './NotificationsBell'
import ThemeModeSwitch from './ThemeModeSwitch'
import { onWorkerMessage, routerPath } from '../pwa'
import type { CreateDefaults } from './CreateIssueDialog'
import { FILLS_SCREEN, LayoutContext, type LayoutActions } from './layoutContext'

// Both carry the rich text editor, so they load on first use; search and
// Create (with the note and event dialogs) too.
const IssueDialog = lazy(() => import('./IssueDialog'))
const CreateIssueDialog = lazy(() => import('./CreateIssueDialog'))
const SearchDialog = lazy(() => import('./SearchDialog'))
const CreateMenu = lazy(() => import('./CreateMenu'))
const NotificationSettings = lazy(() => import('./NotificationSettings'))
const ApiTokensDialog = lazy(() => import('./ApiTokens'))
const FeedbackDialog = lazy(() => import('./FeedbackDialog'))
const HelpDialog = lazy(() => import('./help/HelpDialog'))

// The same sizes as the other Elevance apps.
const DRAWER_WIDTH = 248
// Collapsed, the navigation is a rail just wide enough for its icons.
const RAIL_WIDTH = 68
/** A width plus the left safe-area inset (non-zero only on a notched phone on its side). */
const withLeftInset = (px: number) => `calc(${px}px + env(safe-area-inset-left))`
/** Keeps a full-width fixed bar's contents clear of the notch on a phone on its side. */
const SAFE_SIDES = { pl: 'env(safe-area-inset-left)', pr: 'env(safe-area-inset-right)' }
/**
 * The header's left padding on a wide screen, so the app switcher's icon (a
 * 40px button) sits over the navigation's icons: the rail's centre (less its
 * 1px border), or the open list's icon (12px list + 16px item padding + 12).
 */
const headerStart = (rail: boolean) => `${(rail ? (RAIL_WIDTH - 1) / 2 : 12 + 16 + 12) - 20}px`

interface NavItem {
  to: string
  label: string
  icon: ReactElement
  /** Other paths (and what's under them) the item stands for. */
  also?: string[]
}

// The main areas. On a phone, Home, Work, Todos and Notes are also the
// bottom bar (BottomNav); Calendar is reached from Home there.
const MAIN: NavItem[] = [
  { to: '/dashboard', label: 'Home', icon: <DashboardOutlinedIcon /> },
  { to: '/calendar', label: 'Calendar', icon: <CalendarMonthOutlinedIcon /> },
  { to: '/work', label: 'Work', icon: <ViewKanbanOutlinedIcon />, also: ['/projects', '/browse'] },
  { to: '/todos', label: 'Todos', icon: <CheckCircleOutlinedIcon /> },
  { to: '/notes', label: 'Notes', icon: <StickyNote2OutlinedIcon /> },
]

const under = (pathname: string, path: string) => pathname === path || pathname.startsWith(`${path}/`)

/** Looks like a search box; opens search (as Cmd/Ctrl+S does). */
function SearchButton({ onOpen }: { onOpen: () => void }) {
  return (
    <ButtonBase onClick={onOpen} aria-label="Search" aria-keyshortcuts="Meta+S Control+S"
      sx={{
        width: 300, height: 40, px: 1.5, gap: 1, justifyContent: 'flex-start', borderRadius: 1, border: 1, borderColor: 'divider',
        bgcolor: 'background.default', color: 'text.secondary', '&:hover': { borderColor: 'text.primary' },
      }}>
      <SearchIcon fontSize="small" />
      <Typography variant="body2" sx={{ flexGrow: 1, textAlign: 'left' }}>Search</Typography>
      <Typography component="kbd" variant="caption" sx={{ px: 0.75, border: 1, borderColor: 'divider', borderRadius: 0.5, fontFamily: 'inherit' }}>
        {shortcutLabel('s')}
      </Typography>
    </ButtonBase>
  )
}

export default function Layout() {
  const me = useMe()
  const { signOut, isAdmin } = useAuth()
  const pinnedViews = usePinnedViews()
  const theme = useTheme()
  const desktop = useMediaQuery(theme.breakpoints.up('lg'))
  const wide = useMediaQuery(theme.breakpoints.up('md'))
  const { pathname, search } = useLocation()
  const navigate = useNavigate()
  const [mobileOpen, setMobileOpen] = useState(false)
  // On a wide screen the navigation folds to a rail of icons; the choice is
  // remembered, and shared with the other Elevance apps.
  const [collapsed, toggleCollapsed] = useNavCollapsed()
  const rail = desktop && collapsed
  const navWidth = rail ? RAIL_WIDTH : DRAWER_WIDTH
  const navLabel = rail ? 'Expand navigation' : 'Collapse navigation'
  const [userMenu, setUserMenu] = useState<HTMLElement | null>(null)
  const [searching, setSearching] = useState(false)
  const [choosing, setChoosing] = useState(false)
  const [create, setCreate] = useState<CreateDefaults | null>(null)
  const [notificationSettings, setNotificationSettings] = useState(false)
  const [apiTokens, setApiTokens] = useState(false)
  const [feedback, setFeedback] = useState(false)
  const [feedbackSent, setFeedbackSent] = useState(false)
  const openIssue = new URLSearchParams(search).get('issue')
  const openHelp = new URLSearchParams(search).get('help')

  // Cmd/Ctrl+S searches (instead of saving the page); Cmd/Ctrl+K creates.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (isShortcut(e, 's')) {
        e.preventDefault()
        setChoosing(false)
        setSearching(true)
      } else if (isShortcut(e, 'k')) {
        e.preventDefault()
        setSearching(false)
        setChoosing(true)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  // A tapped device notification, with the app already open: the service
  // worker focuses this window and names the page. An issue opens over
  // whatever page is showing (as from the bell); anything else is navigated
  // to. No reload, so nothing typed elsewhere is lost.
  useEffect(() => onWorkerMessage((m) => {
    if (m.type !== 'open') return
    const route = routerPath(m.url)
    if (!route) return
    const issue = new URL(route, 'http://x').searchParams.get('issue')
    if (issue) navigate({ pathname, search: `?issue=${encodeURIComponent(issue)}` })
    else navigate(route)
  }), [navigate, pathname])

  const actions = useMemo<LayoutActions>(() => ({ openCreate: (defaults = {}) => setCreate(defaults) }), [])
  // Under Issues: the whole list, then your pinned views; one of them is
  // current when it's the one open (`saved`, even edited since) or the
  // address shows its filter.
  const viewHere = pathname === '/issues' ? viewSearch(new URLSearchParams(search)) : null
  const savedHere = pathname === '/issues' ? new URLSearchParams(search).get('saved') : null
  const pinnedHere = pinnedViews.find((v) => v.filter_id === savedHere) ?? pinnedViews.find((v) => viewSearch(v.filter.query) === viewHere)
  const phone = !wide
  // A project's page is as tall as the screen: its content scrolls, not the
  // page. So is an issue's where it has two columns, which scroll on their own.
  const fills = pathname.startsWith('/projects/') || (desktop && pathname.startsWith('/browse/'))

  const item = (i: NavItem, selected: boolean) => (
    <Tooltip key={`${i.to}|${i.label}`} title={rail ? i.label : ''} placement="right">
      <ListItemButton
        component={Link}
        to={i.to}
        selected={selected}
        aria-label={i.label}
        onClick={() => setMobileOpen(false)}
        sx={{
          borderRadius: 2,
          mb: 0.5,
          justifyContent: rail ? 'center' : 'flex-start',
          '&.Mui-selected': { color: 'primary.main', '& .MuiListItemIcon-root': { color: 'primary.main' } },
        }}
      >
        <ListItemIcon sx={{ minWidth: rail ? 0 : 40 }}>{i.icon}</ListItemIcon>
        {!rail && <ListItemText primary={i.label} slotProps={{ primary: { sx: { fontWeight: 500 }, noWrap: true } }} />}
      </ListItemButton>
    </Tooltip>
  )

  const subheader = (title: string) =>
    rail ? (
      <Box sx={{ height: 12 }} />
    ) : (
      <ListSubheader disableSticky sx={{ bgcolor: 'transparent', lineHeight: '36px' }}>{title}</ListSubheader>
    )
  const listSx = { px: rail ? 1 : 1.5 }
  const footButton = {
    borderRadius: 2, py: 1, px: rail ? 0 : 1, gap: 0.75, color: 'text.secondary',
    justifyContent: rail ? 'center' : 'flex-start', '&:hover': { bgcolor: 'action.hover' },
  }

  const drawer = (
    <>
      <Toolbar />
      {/* On a phone the offer to install leads the navigation, until dismissed. */}
      {!desktop && <InstallBanner />}
      <List sx={{ ...listSx, pt: 1.5 }}>
        {MAIN.map((i) => item(i, [i.to, ...(i.also ?? [])].some((p) => under(pathname, p))))}
      </List>
      <List sx={listSx} subheader={subheader('Issues')}>
        {item({ to: '/issues', label: 'All issues', icon: <ListAltOutlinedIcon /> }, pathname === '/issues' && !pinnedHere)}
        {pinnedViews.map((v) => {
          const q = new URLSearchParams(viewSearch(v.filter.query))
          q.set('saved', v.filter_id)
          return item({ to: `/issues?${q}`, label: v.filter.name, icon: <BookmarkBorderIcon /> }, v === pinnedHere)
        })}
      </List>
      {/* Pinned to the foot of the navigation, where it stays put whether the
          navigation is folded or not. Not pages, so not list items: a line,
          then the Help Center and reporting a bug or suggestion side by
          side; then (on a wide screen) a line, Collapse and Install. On the
          rail each is an icon, one above the other. */}
      <Box
        sx={{
          mt: 'auto',
          // On a phone it follows the pages (and keeps the drawer's own shade).
          ...(desktop ? { position: 'sticky', bottom: 0, bgcolor: 'background.paper' } : { pb: 'env(safe-area-inset-bottom)' }),
        }}
      >
        <Box sx={{ p: 1, borderTop: 1, borderColor: 'divider', display: 'flex', flexDirection: rail ? 'column' : 'row', gap: 0.5 }}>
          <Tooltip title={rail ? 'Help Center' : ''} placement="right">
            <ButtonBase component={Link} to={{ pathname, search: withHelp(search, HELP_HOME) }} onClick={() => setMobileOpen(false)}
              aria-label="Help Center" sx={{ ...footButton, flex: rail ? 'none' : 1, minWidth: 0 }}>
              <HelpOutlineIcon />
              {!rail && <Typography variant="body2" noWrap sx={{ fontWeight: 500 }}>Help</Typography>}
            </ButtonBase>
          </Tooltip>
          {!rail && <Divider orientation="vertical" flexItem sx={{ my: 0.75 }} />}
          <Tooltip title={rail ? 'Give Feedback' : ''} placement="right">
            <ButtonBase
              onClick={() => {
                setMobileOpen(false)
                setFeedback(true)
              }}
              aria-label="Give Feedback"
              sx={{ ...footButton, flex: rail ? 'none' : 1, minWidth: 0 }}
            >
              <FeedbackOutlinedIcon />
              {!rail && <Typography variant="body2" noWrap sx={{ fontWeight: 500 }}>Feedback</Typography>}
            </ButtonBase>
          </Tooltip>
        </Box>
        {desktop && (
          <Box sx={{ p: 1, borderTop: 1, borderColor: 'divider', display: 'flex', flexDirection: rail ? 'column' : 'row', gap: 0.5 }}>
            {rail && <InstallNavButton rail />}
            <Tooltip title={rail ? navLabel : ''} placement="right">
              <ButtonBase
                onClick={toggleCollapsed}
                aria-label={navLabel}
                aria-expanded={!rail}
                sx={{ ...footButton, flex: rail ? 'none' : 1, minWidth: 0 }}
              >
                {rail ? <KeyboardDoubleArrowRightIcon /> : <KeyboardDoubleArrowLeftIcon />}
                {!rail && <Typography variant="body2" noWrap sx={{ fontWeight: 500 }}>Collapse</Typography>}
              </ButtonBase>
            </Tooltip>
            {!rail && <InstallNavButton rail={false} />}
          </Box>
        )}
      </Box>
    </>
  )

  return (
    <LayoutContext.Provider value={actions}>
      <Box sx={{ display: 'flex', minHeight: '100vh', ...(fills && { [FILLS_SCREEN]: { minHeight: 0 } }) }}>
        <AppBar position="fixed" color="inherit" elevation={0} sx={{ zIndex: theme.zIndex.drawer + 1, borderBottom: 1, borderColor: 'divider', ...SAFE_SIDES }}>
          <Toolbar sx={{ gap: { xs: 0.75, sm: 1.5 }, ...(desktop && { pl: { xs: headerStart(rail) } }) }}>
            {!desktop && (
              <IconButton edge="start" aria-label="Open navigation" onClick={() => setMobileOpen(true)}>
                <MenuIcon />
              </IconButton>
            )}
            <AppSwitcher current="work" email={me.email} />
            <ButtonBase component={Link} to="/dashboard" sx={{ gap: 1.25, borderRadius: 1 }} aria-label={APP_NAME}>
              <Logo />
              <Typography variant="h6" component="div" noWrap sx={{ display: { xs: 'none', sm: 'block' } }}>
                {APP_NAME}
              </Typography>
            </ButtonBase>
            <Box sx={{ flexGrow: 1 }} />
            {wide ? (
              <SearchButton onOpen={() => setSearching(true)} />
            ) : (
              <Tooltip title={`Search (${shortcutLabel('s')})`}>
                <IconButton aria-label="Search" onClick={() => setSearching(true)}>
                  <SearchIcon />
                </IconButton>
              </Tooltip>
            )}
            {/* Create (or Cmd/Ctrl+K) asks what to make: an issue, todo, note or event. */}
            <Tooltip title={`Create (${shortcutLabel('k')})`}>
              {wide ? (
                <Button variant="contained" startIcon={<AddIcon />} aria-keyshortcuts="Meta+K Control+K" onClick={() => setChoosing(true)}>
                  Create
                </Button>
              ) : (
                <IconButton aria-label="Create" aria-keyshortcuts="Meta+K Control+K" color="primary" onClick={() => setChoosing(true)}>
                  <AddIcon />
                </IconButton>
              )}
            </Tooltip>
            <NotificationsBell />
            {/* Workspace admin (people, issue types, settings): its own page. */}
            {isAdmin && (
              <Tooltip title="Admin">
                <IconButton component={Link} to="/admin" aria-label="Admin"
                  color={pathname.startsWith('/admin') ? 'primary' : 'default'}>
                  <AdminPanelSettingsOutlinedIcon />
                </IconButton>
              </Tooltip>
            )}
            <ButtonBase
              onClick={(e) => setUserMenu(e.currentTarget)}
              aria-label="Account menu"
              sx={{ borderRadius: 6, py: 0.5, pl: 0.5, pr: { xs: 0.5, sm: 1 }, gap: 1.25, flexShrink: 0, '&:hover': { bgcolor: 'action.hover' } }}
            >
              <PersonAvatar person={me} size={34} />
              {/* The header also carries search, Create and the bell, so the
                  name appears only where there is room for all of it. */}
              <Box sx={{ textAlign: 'left', display: { xs: 'none', lg: 'block' } }}>
                <Typography variant="body2" sx={{ fontWeight: 500, lineHeight: 1.2 }}>{me.full_name}</Typography>
                <Typography variant="caption" sx={{ color: 'text.secondary' }}>{APP_ROLE_LABELS[me.app_role]}</Typography>
              </Box>
              <ExpandMoreIcon fontSize="small" sx={{ color: 'text.secondary', display: { xs: 'none', sm: 'block' } }} />
            </ButtonBase>
            <Menu
              anchorEl={userMenu}
              open={!!userMenu}
              onClose={() => setUserMenu(null)}
              anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
              transformOrigin={{ vertical: 'top', horizontal: 'right' }}
              slotProps={{ paper: { sx: { mt: 1, minWidth: 240 } } }}
            >
              <Box sx={{ px: 2, py: 1 }}>
                <Typography variant="subtitle2">{me.full_name}</Typography>
                <Typography variant="body2" sx={{ color: 'text.secondary' }}>{me.email}</Typography>
                <Typography variant="caption" sx={{ color: 'text.secondary' }}>{me.title ?? APP_ROLE_LABELS[me.app_role]}</Typography>
              </Box>
              <Divider />
              <ThemeModeSwitch />
              <Divider />
              <MenuItem
                onClick={() => {
                  setUserMenu(null)
                  setNotificationSettings(true)
                }}
              >
                <ListItemIcon>
                  <NotificationsNoneOutlinedIcon fontSize="small" />
                </ListItemIcon>
                Notifications
              </MenuItem>
              <MenuItem
                onClick={() => {
                  setUserMenu(null)
                  setApiTokens(true)
                }}
              >
                <ListItemIcon>
                  <KeyOutlinedIcon fontSize="small" />
                </ListItemIcon>
                Apps and API tokens
              </MenuItem>
              <MenuItem
                onClick={() => {
                  setUserMenu(null)
                  signOut()
                }}
              >
                <ListItemIcon>
                  <LogoutIcon fontSize="small" />
                </ListItemIcon>
                Sign out
              </MenuItem>
            </Menu>
          </Toolbar>
        </AppBar>

        <Drawer
          variant={desktop ? 'permanent' : 'temporary'}
          open={desktop || mobileOpen}
          onClose={() => setMobileOpen(false)}
          // Widened by the notch's inset when a phone is on its side, so the rail keeps its room.
          sx={{ width: withLeftInset(navWidth), flexShrink: 0 }}
          slotProps={{ paper: { sx: { width: withLeftInset(desktop ? navWidth : DRAWER_WIDTH), boxSizing: 'border-box', overflowX: 'hidden', pl: 'env(safe-area-inset-left)' } } }}
        >
          {drawer}
        </Drawer>

        <Box component="main" sx={{
          flexGrow: 1, minWidth: 0, p: { xs: 2, md: 3 },
          // Clear of the bottom bar (below md, as the bar is). Responsive like
          // `p`, so it lands in the same media query after it: a plain `pb`
          // would be overridden by `p`'s xs padding and leave the end of the
          // page behind the bar.
          pb: { xs: `calc(${BOTTOM_NAV_HEIGHT + 16}px + env(safe-area-inset-bottom))`, md: 3 },
          // A phone on its side: clear of the notch (beside the drawer from md).
          pl: { xs: 'calc(16px + env(safe-area-inset-left))', md: 3 },
          pr: { xs: 'calc(16px + env(safe-area-inset-right))', md: 'calc(24px + env(safe-area-inset-right))' },
          // (That area keeps its own small gap at the foot, so it reaches the window's, or the bar.)
          ...(fills && { [FILLS_SCREEN]: { height: '100dvh', display: 'flex', flexDirection: 'column',
            pb: { xs: `calc(${BOTTOM_NAV_HEIGHT}px + env(safe-area-inset-bottom))`, md: 0 } } }),
        }}>
          <Toolbar sx={{ flexShrink: 0 }} />
          {/* A page's first showing loads its chunk; the shell stays put. */}
          <Suspense fallback={<Loading />}>
            <Outlet />
          </Suspense>
        </Box>
      </Box>
      {phone && <BottomNav />}
      <Suspense fallback={null}>
        {openIssue && <IssueDialog issueKey={openIssue} />}
        {openHelp !== null && <HelpDialog value={openHelp} onAction={(what) => (what === 'tokens' ? setApiTokens(true) : setFeedback(true))} />}
        {create && <CreateIssueDialog defaults={create} onClose={() => setCreate(null)} />}
        {searching && <SearchDialog onClose={() => setSearching(false)} />}
        {choosing && <CreateMenu onIssue={() => setCreate({})} onClose={() => setChoosing(false)} />}
        {notificationSettings && <NotificationSettings onClose={() => setNotificationSettings(false)} />}
        {apiTokens && <ApiTokensDialog onClose={() => setApiTokens(false)} />}
        {feedback && (
          <FeedbackDialog
            onClose={() => setFeedback(false)}
            onSent={() => {
              setFeedback(false)
              setFeedbackSent(true)
            }}
          />
        )}
      </Suspense>
      <Snackbar
        open={feedbackSent}
        autoHideDuration={5000}
        onClose={() => setFeedbackSent(false)}
        message="Thanks, it’s been sent to the team."
        // Above the bottom bar on a phone.
        sx={{ mb: { xs: `calc(${BOTTOM_NAV_HEIGHT}px + env(safe-area-inset-bottom))`, md: 0 } }}
      />
    </LayoutContext.Provider>
  )
}
