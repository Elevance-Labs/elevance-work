// Mounts the real app — AuthProvider, routes, layout — at a path, the way
// main.tsx does but with a MemoryRouter. Sign in first with `signInAs` from
// the mock. Import this only after `setupDom()`.
import { useContext, useLayoutEffect } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter, UNSAFE_NavigationContext, useLocation, type Location } from 'react-router-dom'
import { CssBaseline, ThemeProvider } from '@mui/material'
import App from '../src/App'
import { preloadAllPages } from '../src/lazyPages'
import { AuthProvider } from '../src/auth/AuthProvider'
import { clearProjectMeta } from '../src/workspace/useProjectMeta'
import { clearWidgetCache } from '../src/components/insights/useWidgetQuery'
import { theme, themeSettings } from '../src/theme'
import { settle, watchNavigation } from './setup'

// No opening or closing animations: a menu or dialog on its way out is still
// in the page, and on a slow machine a check would find it there.
const still = { ...theme, motion: { ...theme.motion, reducedMotion: 'always' as const } }

// What the app loads on demand besides its pages.
const parts = import.meta.glob([
  '../src/components/{IssueDialog,CreateIssueDialog,SearchDialog,CreateMenu,NotificationSettings,ApiTokens,FeedbackDialog,RichText}.tsx',
  '../src/components/issue/IssueView.tsx',
  '../src/components/help/HelpDialog.tsx',
  '../src/pages/Authorize.tsx',
  '../src/components/insights/{*Widget,CustomizeDialog}.tsx',
])

let root: Root | null = null

/** Where the router is now, so a test can see a redirect land. */
export const location = { pathname: '', search: '' }

function LocationProbe() {
  const shown = useLocation()
  // The router's history has an address as soon as it is asked for.
  const history = useContext(UNSAFE_NavigationContext).navigator as unknown as { location: Location }
  location.pathname = shown.pathname
  location.search = shown.search
  useLayoutEffect(() => {
    watchNavigation(() => history.location.key !== shown.key)
    return () => watchNavigation(() => false)
  }, [history, shown])
  return null
}

export async function mountApp(path = '/') {
  root?.unmount()
  // Pages are lazy chunks: load them all first, so no check runs while one is
  // still arriving (once loaded, a lazy page shows without a pause).
  await preloadAllPages()
  await Promise.all(Object.values(parts).map((load) => load()))
  // Project meta is cached per session; a new mount is a new session.
  clearProjectMeta()
  clearWidgetCache()
  document.body.innerHTML = '<div id="root"></div>'
  root = createRoot(document.getElementById('root')!)
  root.render(
    <ThemeProvider theme={still} {...themeSettings}>
      <CssBaseline enableColorScheme />
      <AuthProvider>
        <MemoryRouter initialEntries={[path]}>
          <LocationProbe />
          <App />
        </MemoryRouter>
      </AuthProvider>
    </ThemeProvider>,
  )
  await settle(80)
  // Once the sign-in spinner goes there is a commit with no spinner before a
  // <Navigate> redirect lands; on a cold run settle() can stop right there.
  await settle()
  await settle()
}
