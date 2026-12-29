// Where apps and scripts reach this workspace (the api Edge Function): the
// address ChatGPT or Claude connects to, and what to paste to use a token.
import type { ApiScope } from './types'

/** The api function's address for this build's Supabase project. */
export function apiUrl(supabaseUrl = (import.meta.env.VITE_SUPABASE_URL as string | undefined) ?? '') {
  return `${supabaseUrl.replace(/\/+$/, '')}/functions/v1/api`
}

/** What an app is given to connect: the MCP server. */
export const connectorUrl = (url = apiUrl()) => `${url}/mcp`

/** Claude Code's project `.mcp.json`: the token comes from the environment, never the repo. */
export function mcpConfig(url = apiUrl()) {
  return JSON.stringify({
    mcpServers: {
      'el-work': { type: 'http', url: connectorUrl(url), headers: { Authorization: 'Bearer ${EL_WORK_TOKEN}' } },
    },
  }, null, 2)
}

/** The shell line that puts a token where scripts and `.mcp.json` look for it. */
export const tokenExport = (token: string) => `export EL_WORK_TOKEN=${token}`

export interface ScopeChoice {
  value: string
  label: string
  scopes: ApiScope[]
}
/** What a person's token reaches; for one project (as a CI token), only its tests. */
export const SCOPE_CHOICES: ScopeChoice[] = [
  { value: 'all', label: 'Everything', scopes: ['read', 'write'] },
  { value: 'all-read', label: 'Everything, read only', scopes: ['read'] },
  { value: 'tests', label: 'Tests', scopes: ['tests:read', 'tests:write'] },
  { value: 'tests-read', label: 'Tests, read only', scopes: ['tests:read'] },
]
export const TEST_SCOPE_CHOICES = SCOPE_CHOICES.filter((s) => s.value.startsWith('tests'))

export const canWrite = (scopes: ApiScope[]) => scopes.some((s) => s === 'write' || s === 'tests:write')
export const testsOnly = (scopes: ApiScope[]) => scopes.every((s) => s.startsWith('tests:'))

export const EXPIRY_CHOICES = [
  { days: 30, label: '30 days' },
  { days: 90, label: '90 days' },
  { days: 365, label: 'A year' },
  { days: null, label: 'Until revoked' },
] as const
