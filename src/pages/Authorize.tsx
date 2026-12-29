// An app (ChatGPT, Claude) asks to work here as you: who it is, where the
// answer goes, what it may do, and your yes or no. Shown instead of the app
// while a request waits (lib/connect). Allowed before, it goes straight back.
import { useEffect, useState } from 'react'
import { Alert, Box, Button, Card, CardContent, Stack, Typography } from '@mui/material'
import CheckIcon from '@mui/icons-material/Check'
import CloseIcon from '@mui/icons-material/Close'
import { useMe } from '../auth/AuthProvider'
import { Loading, Logo } from '../components/common'
import { APP_NAME, errorMessage } from '../lib/constants'
import { clearAuthorization, destination, returnTo } from '../lib/connect'
import { supabase } from '../lib/supabase'

const MAY = [
  'See and change the issues, releases, tests and filters you can, with your role in each project',
  'See and change your todos and your private notes',
  'Comment and assign people, in your name',
]
const MAY_NOT = ['Delete anything', 'Change settings, people or access', 'See your Google Calendar']

const GONE = 'This request has expired or was already answered. Go back to the app and connect again.'

function Points({ items, may }: { items: string[]; may: boolean }) {
  return (
    <Stack component="ul" spacing={0.75} sx={{ m: 0, p: 0, listStyle: 'none' }}>
      {items.map((item) => (
        <Stack key={item} component="li" direction="row" spacing={1}>
          {may ? <CheckIcon fontSize="small" color="success" /> : <CloseIcon fontSize="small" sx={{ color: 'text.secondary' }} />}
          <Typography variant="body2">{item}</Typography>
        </Stack>
      ))}
    </Stack>
  )
}

export default function Authorize({ id, onDone }: { id: string; onDone: () => void }) {
  const me = useMe()
  const [request, setRequest] = useState<{ app: string; host: string; known: boolean } | null>(null)
  const [answering, setAnswering] = useState<'allow' | 'deny' | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    supabase.auth.oauth.getAuthorizationDetails(id).then(({ data, error: e }) => {
      if (cancelled) return
      if (e || !data) return setError(GONE)
      if ('redirect_url' in data) {
        if (!returnTo(data.redirect_url)) setError('This app asks to be answered at an address that isn’t safe.')
        return
      }
      const to = destination(data.redirect_uri)
      if (!to) return setError('This app asks to be answered at an address that isn’t safe.')
      setRequest({ app: data.client.name?.trim() || 'An app', ...to })
    })
    return () => {
      cancelled = true
    }
  }, [id])

  async function answer(allow: boolean) {
    setAnswering(allow ? 'allow' : 'deny')
    setError(null)
    const { oauth } = supabase.auth
    const options = { skipBrowserRedirect: true }
    const { data, error: e } = await (allow ? oauth.approveAuthorization(id, options) : oauth.denyAuthorization(id, options))
    if (!e && data && returnTo(data.redirect_url)) return
    setAnswering(null)
    setError(errorMessage(e, GONE))
  }

  function leave() {
    clearAuthorization()
    onDone()
  }

  return (
    <Box sx={{ display: 'grid', placeItems: 'center', minHeight: '100vh', px: 2, py: 3, bgcolor: 'background.default' }}>
      <Card variant="outlined" sx={{ width: '100%', maxWidth: 460 }}>
        <CardContent sx={{ p: { xs: 3, sm: 4 } }}>
          <Stack spacing={2.5}>
            <Stack spacing={2} sx={{ alignItems: 'center', textAlign: 'center' }}>
              <Logo size={48} />
              <Typography variant="h5" component="h1" sx={{ overflowWrap: 'anywhere' }}>
                {request ? `Connect ${request.app} to ${APP_NAME}?` : 'Connect an app'}
              </Typography>
            </Stack>
            {!request && !error && <Loading minHeight={80} />}
            {request && (
              <>
                <Typography variant="body2" sx={{ color: 'text.secondary', textAlign: 'center' }}>
                  It will act as {me.full_name} ({me.email}) and answer to <strong data-destination>{request.host}</strong>.
                </Typography>
                {!request.known && (
                  <Alert severity="warning">
                    We don’t know {request.host}. Anyone can give an app any name: allow it only if you started this yourself, just now.
                  </Alert>
                )}
                <Box>
                  <Typography variant="subtitle2" sx={{ mb: 1 }}>It can</Typography>
                  <Points items={MAY} may />
                </Box>
                <Box>
                  <Typography variant="subtitle2" sx={{ mb: 1 }}>It can’t</Typography>
                  <Points items={MAY_NOT} may={false} />
                </Box>
                <Typography variant="caption" sx={{ color: 'text.secondary' }}>
                  What it reads is sent to the app. Disconnect it any time from the account menu.
                </Typography>
              </>
            )}
            {error && <Alert severity="error">{error}</Alert>}
            {request ? (
              <Stack direction="row" spacing={1.5}>
                <Button fullWidth size="large" variant="outlined" onClick={() => answer(false)} loading={answering === 'deny'} disabled={!!answering}>Deny</Button>
                <Button fullWidth size="large" variant="contained" onClick={() => answer(true)} loading={answering === 'allow'} disabled={!!answering}>Allow</Button>
              </Stack>
            ) : null}
            {error && <Button onClick={leave}>Open {APP_NAME}</Button>}
          </Stack>
        </CardContent>
      </Card>
    </Box>
  )
}
