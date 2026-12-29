// The api function (its MCP protocol, Markdown both ways, who is calling, and
// every tool run on the in-memory database), and the app's side: connecting
// an app, API tokens, CI tokens, the Runs view, scripts on the sheet and a
// case's history. test/sql/api.test.sql proves what an app may not do.
import { setupDom, reporter, text, button, click, dialog, settle, settleLazy, waitFor, type, freezeToday } from './setup'
setupDom()
freezeToday('2026-10-21')

const { mountApp } = await import('./app')
const { reset, signInAs, asService, captured, table, oauthServer, PEOPLE, TODAY, supabase } = await import('./mockSupabase')
const { htmlToMarkdown, markdownToHtml } = await import('../supabase/functions/api/markdown')
const { handleMcp } = await import('../supabase/functions/api/mcp')
const { TOOLS, scopesFrom, toolsFor } = await import('../supabase/functions/api/tools')
const { ApiError } = await import('../supabase/functions/api/base')
const { Api } = await import('../supabase/functions/api/ops')
const { TestOps } = await import('../supabase/functions/api/tests')
const { callerFrom, mintSession } = await import('../supabase/functions/api/session')
const { claimsOf, viaApi } = await import('../supabase/functions/_shared/jwt')
const { applyQuery } = await import('../supabase/functions/api/filter')
const { applyFilter, filterFromQuery } = await import('../src/lib/filters')
const { mcpConfig, apiUrl, connectorUrl, tokenExport } = await import('../src/lib/api')
const connect = await import('../src/lib/connect')
type Db = import('../supabase/functions/api/base').Db

const { check, done } = reporter()

// ---------------- an issue as Markdown ----------------
const md = htmlToMarkdown('<h2>Goal</h2><p>Pay with a <strong>saved</strong> card &amp; get a <a href="https://x.test/r">receipt</a>.</p>' +
  '<ol><li><p>Open the cart</p></li><li><p>Pay</p></li></ol><ul><li><p>Fast</p></li></ul>' +
  '<table><tbody><tr><th><p>Card</p></th><th><p>Result</p></th></tr><tr><td><p>Visa</p></td><td><p>OK</p></td></tr></tbody></table>' +
  '<p>Ask <span data-type="mention" data-id="p-amna" data-label="Amna Khan">@Amna Khan</span></p><pre><code>npm test\nnpm run e2e</code></pre>')
check('an issue reads as Markdown: headings, emphasis, links, numbered and bulleted lists, tables, mentions, code', md ===
  '## Goal\n\nPay with a **saved** card & get a [receipt](https://x.test/r).\n\n1. Open the cart\n2. Pay\n\n- Fast\n\n' +
  '| Card | Result |\n| --- | --- |\n| Visa | OK |\n\nAsk @Amna Khan\n\n```\nnpm test\nnpm run e2e\n```', JSON.stringify(md))
check('…and nothing reads as nothing', htmlToMarkdown('') === '' && htmlToMarkdown('<p></p>') === '')

// ---------------- MCP ----------------
const calls: [string, unknown][] = []
const fake = async (tool: string, args: Record<string, unknown>) => {
  calls.push([tool, args])
  if (tool === 'get_run') throw new ApiError(404, "There's no run WEB-R9 you can see.")
  return { ok: true }
}
const init = await handleMcp({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-03-26', capabilities: {} } }, TOOLS, fake) as Record<string, any>
check('MCP: initialize agrees a protocol version the client knows, offering tools', init.result.protocolVersion === '2025-03-26' &&
  !!init.result.capabilities.tools && init.result.serverInfo.name === 'el-work' && /never record a status/.test(init.result.instructions))
check('…an unknown version gets the newest', ((await handleMcp({ jsonrpc: '2.0', id: 2, method: 'initialize', params: { protocolVersion: '1999-01-01' } }, TOOLS, fake)) as Record<string, any>)
  .result.protocolVersion === '2025-06-18')
check('…a notification gets no reply', (await handleMcp({ jsonrpc: '2.0', method: 'notifications/initialized' }, TOOLS, fake)) === null)
const listed = await handleMcp({ jsonrpc: '2.0', id: 3, method: 'tools/list' }, TOOLS, fake) as Record<string, any>
check('…the tools, each with its input schema and whether it only reads', listed.result.tools.length === TOOLS.length &&
  listed.result.tools.every((t: { inputSchema?: { type: string }; scope?: string; annotations?: { readOnlyHint?: boolean } }) =>
    t.inputSchema?.type === 'object' && t.scope === undefined && typeof t.annotations?.readOnlyHint === 'boolean'))
const called = await handleMcp({ jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'list_runs', arguments: { project: 'WEB' } } }, TOOLS, fake) as Record<string, any>
check('…a tool call returns its result as text and as structure', called.result.isError === false &&
  JSON.parse(called.result.content[0].text).ok === true && called.result.structuredContent.ok === true &&
  JSON.stringify(calls.at(-1)) === '["list_runs",{"project":"WEB"}]')
const refused = await handleMcp({ jsonrpc: '2.0', id: 5, method: 'tools/call', params: { name: 'get_run', arguments: { run: 'WEB-R9' } } }, TOOLS, fake) as Record<string, any>
check('…a refusal is the tool’s answer (isError), for the model to read', refused.result.isError === true &&
  refused.result.content[0].text.includes('no run WEB-R9'))
const unknown = await handleMcp({ jsonrpc: '2.0', id: 6, method: 'tools/call', params: { name: 'drop_tables' } }, TOOLS, fake) as Record<string, any>
check('…an unknown tool or method is a JSON-RPC error', unknown.error.code === -32602 &&
  ((await handleMcp({ jsonrpc: '2.0', id: 7, method: 'resources/list' }, TOOLS, fake)) as Record<string, any>).error.code === -32601)
const batch = await handleMcp([{ jsonrpc: '2.0', id: 8, method: 'ping' }, { jsonrpc: '2.0', method: 'notifications/cancelled' }], TOOLS, fake) as unknown[]
check('…a batch gets a reply per request', Array.isArray(batch) && batch.length === 1)
check('…a tool the caller has no scope for isn’t there', ((await handleMcp({ jsonrpc: '2.0', id: 9, method: 'tools/call', params: { name: 'save_note' } },
  toolsFor(scopesFrom(['tests:read'])), fake)) as Record<string, any>).error.code === -32602)

// ---------------- the function's operations, on the database ----------------
const SARA = { tokenId: 'tok-sara', profileId: 'p-sara', projectId: null, scopes: ['tests:read', 'tests:write'] }
const CI = { tokenId: 'tok-ci', profileId: null, projectId: 'pr-web', scopes: ['tests:read', 'tests:write'] }
const ops = (caller: { tokenId: string; profileId: string | null; scopes: string[] }) => new TestOps(supabase as unknown as Db, {
  profileId: caller.profileId, scopes: scopesFrom(caller.scopes),
  role: async (p) => (await supabase.rpc('api_token_role', { p_token: caller.tokenId, p_project: p })).data as string | null,
})
const refusal = async (p: Promise<unknown>) => {
  try {
    await p
    return null
  } catch (e) {
    return e instanceof ApiError ? `${e.status} ${e.message}` : `crash: ${(e as Error).message}`
  }
}

reset()
asService()
table('issues').find((i) => i.key === 'WEB-2')!.coassignee_ids = ['p-amna']
table('issues').find((i) => i.key === 'WEB-2')!.description = '<p>The hero shows the <strong>new</strong> photo.</p>'
const issue = await ops(SARA).get_issue({ key: 'web-2' }) as Record<string, any>
check('get_issue: the ticket to test, its description as Markdown', issue.key === 'WEB-2' && issue.title === 'Hero banner' &&
  issue.type === 'Story' && issue.status === 'In Progress' && issue.epic?.key === 'WEB-1' && issue.description === 'The hero shows the **new** photo.',
  JSON.stringify(issue).slice(0, 300))
check('…its owner and assignees by name', issue.owner === 'Sara Iqbal' && issue.assignees.join() === 'Amna Khan')
check('…its comments by name', issue.comments[0]?.author === 'Amna Khan' && issue.comments[0]?.text === 'Use the new photo')
check('…its cases, with their latest result and script', JSON.stringify(issue.test_cases.map((c: { key: string }) => c.key)) === '["WEB-T1","WEB-T2"]' &&
  issue.test_cases[0].latest.status === 'pass' && issue.test_cases[0].script.path === 'e2e/home/hero.spec.ts' &&
  issue.test_cases[1].changed_since_automated === true && issue.test_cases[0].changed_since_automated === false)
check('…and what the project allows', issue.project_lists.levels.join() === 'Smoke,Sanity,Regression' &&
  issue.project_lists.areas.join() === 'Footer,Home,Mobile')

const HINA = { ...SARA, tokenId: 'tok-hina', profileId: 'p-hina' }
table('api_tokens').push({ id: 'tok-hina', profile_id: 'p-hina', project_id: null, scopes: ['tests:read', 'tests:write'] })
check('a token whose person can’t see the project finds no such issue (not even its project’s name)',
  await refusal(ops(HINA).get_issue({ key: 'WEB-2' })) === "404 There's no issue WEB-2 you can see.")
const OMAR = { ...SARA, tokenId: 'tok-omar', profileId: 'p-omar' }
table('api_tokens').push({ id: 'tok-omar', profile_id: 'p-omar', project_id: null, scopes: ['tests:read', 'tests:write'] })
check('…a viewer’s token reads', (await ops(OMAR).list_test_cases({ project: 'WEB' }) as { count: number }).count === 3)
check('…but doesn’t write', await refusal(ops(OMAR).save_test_cases({ project: 'WEB', cases: [{ title: 'x' }] })) === '403 You can only read WEB.')
check('a read-only token doesn’t write either',
  await refusal(ops({ ...SARA, scopes: ['tests:read'] }).save_test_cases({ project: 'WEB', cases: [{ title: 'x' }] })) === "403 You can't write tests here.")

const listed2 = await ops(SARA).list_test_cases({ project: 'WEB', level: 'regression', status: 'none' }) as { test_cases: { key: string }[] }
check('list_test_cases filters by level and latest status', JSON.stringify(listed2.test_cases.map((c) => c.key)) === '["WEB-T3"]')

const saved = await ops(SARA).save_test_cases({
  issue: 'WEB-2',
  cases: [
    { title: 'Hero has alt text', expected: 'Screen readers read it', level: 'Regression', areas: 'Home, Accessibility' },
    { key: 'WEB-T1', expected: 'The new photo fills the hero, edge to edge' },
    { key: 'WEB-T2', title: 'Hero is readable on a small phone' },
    { title: '' },
  ],
}) as { saved: { key: string; action: string }[]; errors: { index: number; error: string }[] }
const madeCase = table('test_cases').find((c) => c.title === 'Hero has alt text')
check('save_test_cases creates cases for the issue, by whoever owns the token',
  saved.saved.some((s) => s.key === 'WEB-T4' && s.action === 'created') && madeCase?.issue_id === 'i-web-2' && madeCase?.created_by === 'p-sara' &&
  JSON.stringify(madeCase?.areas) === '["Home","Accessibility"]', JSON.stringify(saved))
check('…changes only the fields given', saved.saved.some((s) => s.key === 'WEB-T2' && s.action === 'updated') &&
  table('test_cases').find((c) => c.key === 'WEB-T2')?.type === 'UI' && captured.updates.some((u) => u.table === 'test_cases' &&
    u.values.title === 'Hero is readable on a small phone' && u.values.updated_by === 'p-sara' && !('type' in u.values)))
check('…won’t change an expected result without a reason, nor make a case without a title', JSON.stringify(saved.errors) ===
  '[{"index":1,"key":"WEB-T1","error":"Changing WEB-T1\'s expected result needs a reason."},{"index":3,"error":"title is required."}]' ||
  JSON.stringify(saved.errors) === '[{"index":1,"key":"WEB-T1","error":"Changing WEB-T1\'s expected result needs a reason."},{"index":3,"error":"A new case needs a title."}]',
  JSON.stringify(saved.errors))
await ops(SARA).save_test_cases({ project: 'WEB', cases: [{ key: 'WEB-T1', expected: 'The new photo fills the hero, edge to edge', reason: 'Design review' }] })
check('…with one, it does, and keeps the reason', captured.updates.some((u) => u.table === 'test_cases' && u.values.change_reason === 'Design review' &&
  u.values.expected === 'The new photo fills the hero, edge to edge'))
check('…and a case of another project is refused', (await ops(SARA).save_test_cases({ project: 'WEB', cases: [{ key: 'OPS-T1', title: 'x' }] }) as
  { errors: { error: string }[] }).errors[0]?.error === "There's no case OPS-T1 in WEB.")

const linkedScripts = await ops(SARA).set_automation({ links: [{ case: 'WEB-T3', repo: 'elevance/site', path: 'e2e/footer.spec.ts', title: 'links open @WEB-T3' }] })
const t3 = table('test_cases').find((c) => c.key === 'WEB-T3')
check('set_automation links a case to its test', JSON.stringify(linkedScripts) === '{"linked":["WEB-T3"],"errors":[]}' &&
  t3?.script_path === 'e2e/footer.spec.ts' && t3?.script_repo === 'elevance/site' && !!t3?.automated_at)

const run = await ops(SARA).start_run({ project: 'WEB', environment: 'staging', branch: 'feature/hero', commit: 'ABC1234', repo: 'elevance/site' }) as Record<string, any>
const runRow = table('test_runs').find((r) => r.key === run.run)
check('start_run: a person’s run is local and theirs, on the environment as the project spells it', run.run === 'WEB-R3' &&
  run.environment === 'Staging' && run.mode === 'local' && runRow?.run_by === 'p-sara' && runRow?.commit_sha === 'abc1234', JSON.stringify(run))
const recorded = await ops(SARA).record_results({ run: 'WEB-R3', results: [
  { case: 'WEB-T1', status: 'pass', duration_ms: 3100 },
  { case: 'web-t2', status: 'fail', error: 'expect(locator).toBeVisible()\nLocator: hero title', attempts: 2 },
  { case: 'WEB-T3', status: 'pass', flaky: true, attempts: 2, artifact_url: 'https://ci.test/trace.zip' },
  { case: 'WEB-T99', status: 'pass' },
] }) as Record<string, any>
const failRow = table('test_results').find((r) => r.run_id === runRow?.id && r.case_id === 'tc-2')
check('record_results: one result per case, automated, by the token’s person, on the run’s environment', recorded.recorded === 3 &&
  failRow?.source === 'automated' && failRow?.recorded_by === 'p-sara' && failRow?.environment === 'Staging' && failRow?.attempts === 2)
check('…a failure without a reason takes its error’s first line', failRow?.reason === 'expect(locator).toBeVisible()')
check('…cases that aren’t the project’s are named, not recorded', JSON.stringify(recorded.unknown_cases) === '["WEB-T99"]')
check('…and the run counts them', JSON.stringify(recorded.counts) === '{"total":3,"pass":2,"fail":1,"blocked":0,"skipped":0,"flaky":1}')
check('…the cases show it as their latest', table('test_cases').find((c) => c.key === 'WEB-T2')?.last_status === 'fail')
check('a status not Playwright’s is refused', await refusal(ops(SARA).record_results({ run: 'WEB-R3', results: [{ case: 'WEB-T1', status: 'great' }] })) ===
  '400 WEB-T1: "great" is not one of pass, fail, blocked, skipped.')
const finished = await ops(SARA).finish_run({ run: 'WEB-R3' }) as Record<string, any>
check('finish_run closes it', !!finished.finished_at && !!table('test_runs').find((r) => r.key === 'WEB-R3')?.finished_at)
check('…and it takes no more', await refusal(ops(SARA).record_results({ run: 'WEB-R3', results: [{ case: 'WEB-T1', status: 'pass' }] })) ===
  '400 Run WEB-R3 is finished.')
const got = await ops(SARA).get_run({ run: 'WEB-R3' }) as Record<string, any>
check('get_run lists its results by case', JSON.stringify(got.results.map((r: { case: string; status: string }) => `${r.case}:${r.status}`)) ===
  '["WEB-T1:pass","WEB-T2:fail","WEB-T3:pass"]')

const ciRun = await ops(CI).start_run({ project: 'WEB', environment: 'Dev' }) as Record<string, any>
check('a CI token’s run is the cloud’s, nobody’s', ciRun.mode === 'cloud' && table('test_runs').find((r) => r.key === ciRun.run)?.run_by === null)
check('…and it can’t touch another project', await refusal(ops(CI).list_test_cases({ project: 'OPS' })) === "404 There's no project OPS you can see.")
// Made in the same millisecond here; a minute apart in life.
table('test_runs').find((r) => r.key === 'WEB-R4')!.started_at = new Date(Date.now() + 60_000).toISOString()
check('list_runs: newest first', ((await ops(SARA).list_runs({ project: 'WEB' })) as { runs: { run: string }[] }).runs[0].run === 'WEB-R4')
asService(false)

// ---------------- who is calling ----------------
const jwt = (claims: object) => `x.${btoa(JSON.stringify(claims)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')}.y`
const TOKEN = `elw_${'e'.repeat(64)}`
reset()
signInAs(PEOPLE.member)
table('api_tokens').push({ id: 'tok-all', profile_id: 'p-sara', project_id: null, scopes: ['read'], _token: TOKEN, expires_at: null, revoked_at: null })
const actedAs: string[] = []
const clients = (key: string | null = 'secret') => ({
  admin: () => supabase as unknown as Db,
  as: (authorization: string) => {
    actedAs.push(authorization)
    return supabase as unknown as Db
  },
  mint: async (userId: string) => (key ? mintSession(userId, key, 'https://x.supabase.co/auth/v1') : null),
})
check('nobody gets in without a session or token, or with a wrong one', (await callerFrom(null, clients())) === null &&
  (await callerFrom('Bearer nonsense', clients())) === null && (await callerFrom(`Bearer elw_${'0'.repeat(64)}`, clients())) === null)
check('…nor with the app’s own session, which isn’t limited as an app’s is', (await callerFrom(`Bearer ${jwt({ sub: 'auth-p-sara', role: 'authenticated' })}`, clients())) === null)
const byApp = await callerFrom(`Bearer ${jwt({ sub: 'auth-p-sara', client_id: 'chatgpt' })}`, clients())
check('a connected app acts as its person, reading and writing', byApp?.caller.profileId === 'p-sara' && !!byApp.person &&
  byApp.caller.scopes.join() === 'read,write,tests:read,tests:write' && await byApp.caller.role('pr-web') === 'member')
actedAs.length = 0
const byToken = await callerFrom(`Bearer ${TOKEN}`, clients())
const claims = claimsOf(actedAs[0].replace('Bearer ', ''))
check('a token for everything becomes a two-minute session of its person that names itself', byToken?.caller.scopes.join() === 'read,tests:read' &&
  claims?.sub === 'auth-p-sara' && claims.role === 'authenticated' && claims.client_id === 'api-token' && Number(claims.exp) - Number(claims.iat) === 120, JSON.stringify(claims))
check('…which the app’s other functions refuse', viaApi(actedAs[0]) && !viaApi(`Bearer ${jwt({ sub: 'auth-p-sara' })}`))
const refusedSetup = await callerFrom(`Bearer ${TOKEN}`, clients(null)).then(() => '', (e: Error) => e.message)
check('…and says what’s missing when no signing key is set', refusedSetup.includes('API_JWT_KEY'))
actedAs.length = 0
const testsToken = await callerFrom(`Bearer elw_${'a'.repeat(64)}`, clients(null))
check('a token for tests needs no key, and gets no session', testsToken?.caller.scopes.join() === 'tests:read,tests:write' && !testsToken.person && actedAs.length === 0)
const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']) as CryptoKeyPair
const signed = await mintSession('u-1', JSON.stringify({ ...(await crypto.subtle.exportKey('jwk', pair.privateKey)), kid: 'k1' }), 'iss')
const [head, body, sig] = signed.split('.')
const raw = Uint8Array.from(atob(sig.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0))
check('…signed with an ES256 key when that is what the project has', JSON.parse(atob(head)).kid === 'k1' &&
  await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, pair.publicKey, raw, new TextEncoder().encode(`${head}.${body}`)))

check('scopes: reading everything shows no tool that writes', toolsFor(scopesFrom(['read'])).every((t) => t.annotations.readOnlyHint) &&
  toolsFor(scopesFrom(['read'])).length > 10)
check('…a tests token sees only the test tools', toolsFor(scopesFrom(['tests:read', 'tests:write'])).map((t) => t.name).join() ===
  'get_issue,list_test_cases,save_test_cases,set_automation,start_run,record_results,finish_run,get_run,list_runs')
check('no tool deletes', TOOLS.every((t) => !/delete/.test(t.name)))

// ---------------- Markdown, there and back ----------------
const html = markdownToHtml('## Goal\n\nAsk @Amna Khan about **this**.\n\n- one\n- two\n\n<script>alert(1)</script> [x](javascript:alert(1))',
  [{ id: 'p-amna', full_name: 'Amna Khan' }])
check('Markdown becomes the editor’s HTML, with real mentions', html.includes('<h2>Goal</h2>') && html.includes('data-id="p-amna"') &&
  html.includes('<strong>this</strong>') && /<ul>.*one.*two.*<\/ul>/s.test(html), html)
check('…and nothing that runs', !html.includes('<script') && !/href="javascript/i.test(html), html)
check('…and reads back the same', htmlToMarkdown(markdownToHtml('## Goal\n\n1. a\n2. b\n\nPlain **bold** text', [])) === '## Goal\n\n1. a\n2. b\n\nPlain **bold** text')

// ---------------- a filter means what the Issues page takes it to mean ----------------
/** Every call a filter makes; instants as the day they begin, in the zone they were made for. */
const recordCalls = (zone: string, run: (q: any) => unknown) => {
  const made: string[] = []
  const dayIn = (v: unknown) => (typeof v === 'string' && /^\d{4}-.*T.*Z$/.test(v)
    ? new Intl.DateTimeFormat('en-CA', { timeZone: zone, dateStyle: 'short', timeStyle: 'medium', hourCycle: 'h23' }).format(new Date(v)) : v)
  const q: any = new Proxy({}, { get: (_, method) => (...args: unknown[]) => {
    made.push(JSON.stringify([method, ...args.map(dayIn)]))
    return q
  } })
  run(q)
  return made.sort().join('\n')
}
const ctxFields = [
  { id: 'f-sel', kind: 'select' }, { id: 'f-multi', kind: 'multi_select' }, { id: 'f-user', kind: 'user' }, { id: 'f-num', kind: 'number' },
  { id: 'f-date', kind: 'date' }, { id: 'f-check', kind: 'checkbox' }, { id: 'f-text', kind: 'text' },
] as any[]
const queries: Record<string, string | string[]>[] = [
  {}, { projects: ['pr-web'], types: ['t-bug'], sort: 'priority' }, { statuses: ['st-web-doing', 'st-web-done'], categories: ['done'], sort: 'key' },
  { categories: ['todo'] }, { assignees: ['me', 'none'], coassignees: ['none'], reporters: ['me'], creators: ['none'] },
  { coassignees: ['me', 'none'], involved: ['me', 'p-amna'], priorities: ['high'] }, { places: ['triage', 'worklog'] },
  { places: ['board', 'current'] }, { places: ['cy-2'] }, { cycles: ['current', 'none'] }, { cycles: ['upcoming'] }, { cycles: ['cy-1'] },
  { releases: ['none', 'rl-1'] }, { epics: ['none'] }, { epics: ['none', 'i-web-1'] }, { epics: ['i-web-1'], parents: ['i-web-2'], labels: ['frontend'] },
  { text: 'web-2' }, { text: 'hero banner', resolution: 'unresolved', sort: 'due' }, { resolution: 'resolved', resolved: '30d', sort: 'created' },
  { created: '2026-10-01..2026-10-10', updated: 'today', sort: 'rank' }, { due: 'overdue', start: 'none' }, { due: 'week' }, { due: '..2026-12-01', start: 'month' },
  { points: '3..8' }, { points: 'none' }, { points: '..2', age: '5..', statusAge: '2..10' }, { age: 'none' }, { flagged: 'yes' }, { flagged: 'no' },
  { 'cf.f-sel': ['A, "b"', '__none'], 'cf.f-multi': ['X'], 'cf.f-user': ['me'], 'cf.f-num': ['1..5'], 'cf.f-date': ['week'], 'cf.f-check': ['yes'], 'cf.f-text': ['50%_x'] },
  { 'cf.f-num': ['__none'], 'cf.f-check': ['no'], 'cf.f-gone': ['x'], 'cf.f-date': ['..2026-10-10'] },
]
const shared = { me: 'p-sara', statuses: table('project_statuses') as any[], currentCycleIds: ['cy-1'], upcomingCycleIds: ['cy-2'], epicTypeIds: ['t-epic'],
  fields: ctxFields, today: TODAY }
const differing = queries.filter((query) => recordCalls('America/Los_Angeles', (q) => applyFilter(q, filterFromQuery(query), shared)) !==
  recordCalls('Asia/Karachi', (q) => applyQuery(q, query, shared)))
check('a saved filter asks the database the same through the API as on the Issues page', differing.length === 0, JSON.stringify(differing))

// ---------------- the tools, as a person ----------------
type Out = Record<string, any>
const as = async (who: typeof PEOPLE.member, given = ['write']) => {
  signInAs(who)
  const person = supabase as unknown as Db
  const api = new Api({
    caller: { profileId: who.id, scopes: scopesFrom(given), role: async (p) => (await supabase.rpc('project_role_of', { p_project: p })).data as string | null },
    admin: person, person, link: (path) => `https://app.test/#${path}`,
  })
  return (tool: string, args: Record<string, unknown> = {}) => api.call(tool, args) as Promise<Out>
}
reset()
table('fields').push({ id: 'f-team', project_id: 'pr-web', name: 'Team', kind: 'select', options: ['Core', 'Growth'], issue_type_ids: null, required: false, position: 0 })
const sara = await as(PEOPLE.member)
const ws = await sara('get_workspace')
check('get_workspace: you, your projects and roles, people', ws.you.name === 'Sara Iqbal' && ws.projects.map((p: Out) => `${p.key}:${p.your_role}`).join() ===
  'OPS:member,WEB:member' && ws.people.length === 4 && !ws.projects[0].features.includes('cycles'), JSON.stringify(ws.projects))
const webProject = await sara('get_project', { project: 'web' })
check('get_project: statuses, cycles, releases, epics and fields by name', webProject.statuses[1].name === 'In Progress' && webProject.cycles.open.length === 2 &&
  webProject.releases[0].name === 'v1.0' && webProject.open_epics[0].key === 'WEB-1' && webProject.fields[0].options.join() === 'Core,Growth')

const keysOf = (r: Out) => r.issues.map((i: Out) => i.key).sort().join()
check('search_issues: mine and open', keysOf(await sara('search_issues', { projects: ['WEB'], owners: ['me'], state: 'open' })) === 'WEB-2,WEB-5')
check('…by cycle, epic, status and release, by name', keysOf(await sara('search_issues', { projects: ['WEB'], cycles: ['current'], epics: ['WEB-1'], statuses: ['in progress'], releases: ['V1.0'] })) === 'WEB-2')
const page = await sara('search_issues', { projects: ['WEB'], limit: 2, sort: 'key' })
check('…a page at a time, with the total', page.total === 6 && page.count === 2 && page.next_offset === 2)
const found = (await sara('search_issues', { text: 'WEB-5' })).issues[0]
check('…work waiting in the worklog says so, not a status', found.status === 'Worklog' && found.owner === 'Sara Iqbal' && found.url === 'https://app.test/#/browse/WEB-5')
check('…a name that isn’t there is answered with those that are', /no status Doing it.*In Progress/.test(await refusal(sara('search_issues', { projects: ['WEB'], statuses: ['Doing it'] })) ?? ''))
check('…and so is an argument that isn’t', /no owner\. There is: .*owners/.test(await refusal(sara('search_issues', { owner: 'me' })) ?? ''))
const hina = await as(PEOPLE.outsider)
check('someone outside a project finds nothing of it', await refusal(hina('get_issue', { key: 'WEB-2' })) === "404 There's no issue WEB-2 you can see." &&
  /no project WEB/.test(await refusal(hina('get_project', { project: 'WEB' })) ?? ''))

const amna = await as(PEOPLE.admin)
const full = await amna('get_issue', { key: 'WEB-2' })
check('get_issue: the whole ticket', full.epic.key === 'WEB-1' && full.cycle === 'Cycle 1' && full.release === 'v1.0' && full.effort === 5 &&
  full.children.map((c: Out) => c.key).join() === 'WEB-4' && full.comments[0].id === 'c-1' && full.test_cases.length === 2, JSON.stringify(full).slice(0, 400))
table('issue_web_links').push({ id: 'wl-1', issue_id: 'i-web-2', url: 'https://example.com/spec', title: 'Spec', icon: null, created_by: 'p-sara', created_at: '2026-10-01T09:00:00Z' })
check('…its web links too', JSON.stringify((await amna('get_issue', { key: 'WEB-2' })).web_links) === '[{"title":"Spec","url":"https://example.com/spec"}]')
const sub = await amna('get_issue', { key: 'WEB-4' })
check('…a sub-task has its parent, and its parent’s epic', sub.parent.key === 'WEB-2' && sub.epic.key === 'WEB-1')

const madeIssues = await amna('create_issues', { project: 'WEB', issues: [
  { title: 'Checkout', type: 'Epic', description: '## Why\n\nPeople leave.' },
  { title: 'Pay by card', type: 'Story', parent: '#1', owner: 'sara', labels: ['Pay Flow'], effort: 3, fields: { team: 'core' }, place: 'current cycle' },
  { title: 'No such person', owner: 'Nobody' },
  { title: 'Write the copy', parent: 'WEB-2' },
] })
const story = table('issues').find((i) => i.title === 'Pay by card')
const epic = table('issues').find((i) => i.title === 'Checkout')
check('create_issues: an epic and its story in one call, everything by name', madeIssues.created.length === 3 && story?.parent_id === epic?.id && story?.assignee_id === 'p-sara' &&
  story?.cycle_id === 'cy-1' && JSON.stringify(story?.labels) === '["pay-flow"]' && (story?.custom as Out | undefined)?.['f-team'] === 'Core' &&
  epic?.description === '<h2>Why</h2><p>People leave.</p>', JSON.stringify(madeIssues))
check('…a child of a story is a sub-task', table('issues').find((i) => i.title === 'Write the copy')?.type_id === 't-sub')
check('…one refused doesn’t stop the rest, and says why', madeIssues.errors.length === 1 && madeIssues.errors[0].index === 2 && /nobody called Nobody/.test(madeIssues.errors[0].error))

table('issues').find((i) => i.key === 'WEB-5')!.custom = { 'f-team': 'Core', 'f-other': 'kept' }
const updated = await amna('update_issues', { issues: [
  { key: 'WEB-5', priority: 'highest', due_date: null, add_labels: ['pricing'], fields: { Team: 'Growth' }, assignees: ['Omar Farooq'] },
  { key: 'WEB-2', status: 'In Review', flag: 'Waiting on the photo' },
  { key: 'WEB-99', title: 'x' },
] })
const web5 = table('issues').find((i) => i.key === 'WEB-5')!
check('update_issues changes only what it’s given', updated.updated.length === 2 && web5.priority === 'highest' && web5.due_date === null && web5.title === 'Pricing page' &&
  web5.assignee_id === 'p-sara' && JSON.stringify(web5.coassignee_ids) === '["p-omar"]' && JSON.stringify(web5.custom) === '{"f-team":"Growth","f-other":"kept"}')
check('…a status, and a flag with its reason', table('issues').find((i) => i.key === 'WEB-2')?.status_id === 'st-web-review' &&
  table('issues').find((i) => i.key === 'WEB-2')?.flag_reason === 'Waiting on the photo')
check('…what isn’t there is named', updated.errors[0].item === 'WEB-99' && /no issue WEB-99/.test(updated.errors[0].error))

const moved = await amna('move_issues', { issues: ['WEB-6', 'WEB-5'], to: 'upcoming cycle', owner: 'me', before: 'WEB-1' })
const rankOf = (k: string) => Number(table('issues').find((i) => i.key === k)!.rank)
check('move_issues: into a cycle with an owner, in the order given', moved.moved.every((i: Out) => i.cycle === 'Cycle 2' && i.owner === 'Amna Khan') &&
  rankOf('WEB-6') < rankOf('WEB-5') && rankOf('WEB-5') < rankOf('WEB-1'), JSON.stringify(moved))
await amna('move_issues', { issues: ['WEB-6'], after: 'WEB-2' })
check('…or only in the order', rankOf('WEB-6') > rankOf('WEB-2') && rankOf('WEB-6') < rankOf('WEB-3') &&
  table('issues').find((i) => i.key === 'WEB-6')?.cycle_id === 'cy-2')
table('issues').find((i) => i.key === 'WEB-3')!.rank = rankOf('WEB-2') + 1e-9
table('issues').find((i) => i.key === 'WEB-6')!.rank = 99_999
await amna('move_issues', { issues: ['WEB-6'], after: 'WEB-2' })
check('…with no room left, the ranks are spread out first', captured.rpcs.some((r) => r.name === 'project_rerank') && rankOf('WEB-6') > rankOf('WEB-2') && rankOf('WEB-6') < rankOf('WEB-3'))
await amna('move_issues', { issues: ['WEB-6'], position: 'top' })
check('…or to the top', rankOf('WEB-6') === Math.min(...table('issues').filter((i) => i.project_id === 'pr-web').map((i) => Number(i.rank))))
check('…a database refusal is told, not thrown', /needs an owner/.test((await amna('move_issues', { issues: ['WEB-1'], to: 'board' })).errors[0]?.error ?? ''))

await amna('add_comment', { issue: 'WEB-2', text: 'Ask @Sara Iqbal', reply_to: 'c-1' })
const reply = table('comments').at(-1)!
check('add_comment: a reply, with a real mention', reply.parent_id === 'c-1' && String(reply.body).includes('data-id="p-sara"'))
const linked = await amna('link_issues', { links: [{ from: 'WEB-5', kind: 'is blocked by', to: 'WEB-2' }, { from: 'WEB-5', kind: 'blocks', to: 'WEB-5' }] })
const blocking = table('issue_links').at(-1)
check('link_issues: said from either end', blocking?.source_id === 'i-web-2' && blocking?.target_id === 'i-web-5' && linked.errors.length === 1)
check('…and read back in words', (await amna('get_issue', { key: 'WEB-5' })).links.some((l: Out) => l.kind === 'is blocked by' && l.issue.key === 'WEB-2'))
await amna('link_issues', { links: [{ from: 'WEB-2', kind: 'blocks', to: 'WEB-5', remove: true }] })
check('…and removed', !table('issue_links').some((l) => l.source_id === 'i-web-2' && l.target_id === 'i-web-5'))

const release = await amna('save_release', { project: 'WEB', name: 'v1.1', release_date: '2026-11-30', notes: '- Faster' })
check('save_release: a new one, its notes as Markdown', release.name === 'v1.1' && release.notes === '- Faster' &&
  String(table('releases').at(-1)?.notes).includes('<li>'))
check('…or a change to one', (await amna('save_release', { project: 'WEB', release: 'v1.1', name: 'v1.2' })).name === 'v1.2' &&
  (await amna('list_releases', { project: 'WEB' })).releases.find((r: Out) => r.name === 'v1.0').issues === 2)
check('update_cycle: its goal', (await amna('update_cycle', { project: 'WEB', cycle: 'upcoming', goal: 'Pay' })).goal === 'Pay' &&
  table('cycles').find((c) => c.id === 'cy-2')?.goal === 'Pay')

const kept = await amna('save_filter', { name: 'My bugs', filter: { projects: ['WEB'], types: ['Bug'], owners: ['me'], state: 'open' }, group: 'owner', columns: ['status', 'effort'],
  visibility: 'projects', pinned: true })
const stored = table('saved_filters').at(-1)!
check('save_filter keeps what the Issues page reads', JSON.stringify(filterFromQuery(stored.query as Out).types) === '["t-bug"]' && (stored.query as Out).group === 'assignee' &&
  JSON.stringify((stored.query as Out).columns) === '["status","points"]' && JSON.stringify((stored.query as Out).assignees) === '["me"]' &&
  table('saved_filter_pins').some((p) => p.filter_id === stored.id), JSON.stringify(stored))
check('…and says it back in words', kept.filter.types.join() === 'Bug' && kept.filter.owners.join() === 'me' && kept.filter.state === 'open' && kept.filter.columns.join() === 'status,effort')
check('…a search can start from it', (await amna('search_issues', { saved_filter: 'my bugs', owners: ['none'], state: 'any' })).issues.map((i: Out) => i.key).join() === 'WEB-3')

// ---------------- your todos and notes ----------------
reset()
const mine = await as(PEOPLE.member)
const todos = await mine('list_todos')
check('list_todos: yours and your shared lists’', todos.todos.some((t: Out) => t.title === 'Book the photographer' && t.list === 'Work' && t.issue === 'WEB-2') &&
  todos.todos.some((t: Out) => t.title === 'Order the banners' && t.assignee === 'Omar Farooq') && !todos.todos.some((t: Out) => t.done))
const ticked = await mine('save_todos', { todos: [{ title: 'Call the printer', due: '2026-10-22', list: 'Launch', assignee: 'Omar' }, { id: 'td-1', done: true }, { title: 'x', due: 'tomorrow' }] })
const call = table('todos').find((t) => t.title === 'Call the printer')
check('save_todos: adds one to a shared list for someone, ticks one off', call?.list_id === 'tl-launch' && call?.assignee_id === 'p-omar' && call?.due_on === '2026-10-22' &&
  !!table('todos').find((t) => t.id === 'td-1')?.done_at && /due must be a date/.test(ticked.errors[0].error))
await mine('save_todo_list', { list: 'Work', name: 'Office', add_people: ['Hina Raza'] })
check('save_todo_list renames and shares', table('todo_lists').find((l) => l.id === 'tl-work')?.name === 'Office' &&
  JSON.stringify(table('todo_lists').find((l) => l.id === 'tl-work')?.shared_with) === '["p-hina"]')
check('…someone else’s it doesn’t rename', /Only its owner/.test(await refusal(mine('save_todo_list', { list: 'Launch', name: 'Mine' })) ?? ''))

const notes = await mine('list_notes')
check('list_notes: pinned first, the archive apart', notes.notes[0].title === 'Launch plan' && notes.notes[0].labels.join() === 'Ideas' && !notes.notes.some((n: Out) => n.archived))
await mine('save_note', { id: 'nt-launch', append: 'Then the blog.', labels: ['Ideas', 'Launch'] })
const launch = table('notes').find((n) => n.id === 'nt-launch')!
check('save_note: adds to one, making a new label', launch.body === 'Hero first, then pricing.\nThen the blog.' && (launch.label_ids as string[]).length === 2 &&
  table('note_labels').some((l) => l.name === 'Launch' && l.owner_id === 'p-sara'))
check('…or writes a new one', (await mine('save_note', { title: 'Retro', text: 'Good', project: 'WEB' })).project === 'WEB' && table('notes').at(-1)?.owner_id === 'p-sara')

const reader = await as(PEOPLE.member, ['read'])
check('reading only doesn’t write', /^403/.test(await refusal(reader('save_note', { title: 'x' })) ?? ''))

// ---------------- the setup a new token shows ----------------
check('the setup the app shows: the address, .mcp.json with the token from the environment', apiUrl('https://x.supabase.co/') ===
  'https://x.supabase.co/functions/v1/api' && mcpConfig('https://x/fn').includes('"url": "https://x/fn/mcp"') &&
  connectorUrl('https://x/fn') === 'https://x/fn/mcp' && mcpConfig('https://x/fn').includes('Bearer ${EL_WORK_TOKEN}') && tokenExport('elw_1') === 'export EL_WORK_TOKEN=elw_1')

// ---------------- the app: your API tokens ----------------
// ---------------- the app: an app asks to be connected ----------------
check('where an app’s answer goes is what tells it apart', connect.destination('https://chatgpt.com/connector/oauth/x')?.known === true &&
  connect.destination('https://chatgpt.com.evil.test/cb')?.known === false && connect.destination('http://127.0.0.1:3000/cb')?.known === true &&
  connect.destination('javascript:alert(1)') === null && connect.destination('http://evil.test/') === null)
const asking = (redirect: string, name = 'ChatGPT') => ({ authorization_id: 'auth-req-1', redirect_uri: redirect, client: { id: 'cl-1', name, uri: '', logo_uri: '' },
  user: { id: 'auth-p-sara', email: 'sara@elevancelabs.com' }, scope: 'email' })
const askedBy = async (redirect: string, name?: string) => {
  reset()
  captured.auth.length = 0
  window.history.replaceState(null, '', '/?authorization_id=auth-req-1')
  connect.takeAuthorization()
  oauthServer.request = asking(redirect, name)
}
await askedBy('https://chatgpt.com/connector/oauth/x')
check('the request is taken out of the address and kept for the tab', window.location.search === '' && connect.pendingAuthorization() === 'auth-req-1')
await mountApp('/')
check('signed out, you sign in first', text().includes('to connect an app') && !!button('Sign in with Google'))
signInAs(PEOPLE.member)
await mountApp('/')
check('…then you’re asked: which app, as whom, answering where', await waitFor(() => text().includes('Connect ChatGPT to')) && text().includes('Sara Iqbal') &&
  document.querySelector('[data-destination]')?.textContent === 'chatgpt.com' && !text().includes('We don’t know'))
check('…and what it can’t do', text().includes('Delete anything'))
await click(button('Allow'))
check('allowing sends you back to it', captured.auth.some((a) => a.call === 'approveAuthorization' && a.options === 'auth-req-1') &&
  await waitFor(() => window.location.hash === '#allowed') && connect.pendingAuthorization() === null)
await askedBy('https://chatgpt.com.evil.test/cb')
signInAs(PEOPLE.member)
await mountApp('/')
check('an app answering somewhere unknown is flagged, whatever it calls itself', await waitFor(() => text().includes('We don’t know chatgpt.com.evil.test')))
await click(button('Deny'))
check('…and can be refused', await waitFor(() => window.location.hash === '#denied') && !captured.auth.some((a) => a.call === 'approveAuthorization'))
await askedBy('https://claude.ai/cb')
signInAs(PEOPLE.member)
oauthServer.request = null
await mountApp('/dashboard')
check('a request that expired says so, and lets you into the app', await waitFor(() => text().includes('expired')))
await click(button('Open Elevance Work'))
check('…which opens', await waitFor(() => !!button('Account menu')) && connect.pendingAuthorization() === null)

reset()
signInAs(PEOPLE.member)
oauthServer.grants.push({ client: { id: 'cl-1', name: 'ChatGPT' }, scopes: ['email'], granted_at: '2026-10-20T10:00:00Z' })
await mountApp('/dashboard')
await click(button('Account menu'))
await click([...document.querySelectorAll('[role="menuitem"]')].find((m) => m.textContent?.includes('API tokens'))!)
await settleLazy()
check('the account menu has your API tokens', !!dialog()?.textContent?.includes('API tokens') && !!dialog()?.querySelector('[data-token="Sara laptop"]'))
check('…only your own', !dialog()?.querySelector('[data-token="GitHub Actions"]'))
check('…and the address to connect ChatGPT or Claude to', !!dialog()?.querySelector('[data-copyable="Connector address"]')?.textContent?.endsWith('/functions/v1/api/mcp'))
check('…with the apps you let in', !!dialog()?.querySelector('[data-app="ChatGPT"]'))
await click(button('Disconnect', dialog()!))
await click(button('Disconnect', dialog()!))
check('disconnecting one asks first, then takes its access back', captured.auth.some((a) => a.call === 'revokeGrant' && a.options === 'cl-1') &&
  await waitFor(() => !dialog()?.querySelector('[data-app="ChatGPT"]')))
await type('Name', 'Work laptop', dialog()!)
await click(button('Make token', dialog()!))
const made = captured.rpcs.find((r) => r.name === 'api_token_create')
check('making one asks the database', made?.args?.p_name === 'Work laptop' && made.args.p_ci === false && made.args.p_days === 90 &&
  JSON.stringify(made.args.p_scopes) === '["read","write"]', JSON.stringify(made?.args))
const shown = dialog()?.querySelector('[data-copyable="Token"]')?.textContent ?? ''
check('…and shows it once, with what to paste', /^elw_\d{64}$/.test(shown) &&
  !!dialog()?.querySelector('[data-copyable="Claude Code: .mcp.json in the repo"]')?.textContent?.includes('/functions/v1/api/mcp') &&
  dialog()?.querySelector('[data-copyable="In your shell profile"]')?.textContent === `export EL_WORK_TOKEN=${shown}`)
check('…and lists it by its prefix only', await waitFor(() => !!dialog()?.querySelector('[data-token="Work laptop"]')) &&
  !dialog()!.querySelector('[data-token="Work laptop"]')!.textContent!.includes(shown))
await click(button('Revoke', dialog()!.querySelector('[data-token="Sara laptop"]')!))
await click(button('Revoke', dialog()!))
check('revoking asks first, then revokes', captured.rpcs.some((r) => r.name === 'api_token_revoke' && r.args?.p_id === 'tok-sara') &&
  await waitFor(() => !!dialog()?.querySelector('[data-token="Sara laptop"]')?.textContent?.includes('Revoked')))

// ---------------- CI tokens ----------------
reset()
signInAs(PEOPLE.admin)
await mountApp('/projects/WEB/settings?tab=tests')
check('a project admin sees its CI tokens in Settings → Tests', text().includes('CI tokens') && !!document.querySelector('[data-token="GitHub Actions"]'))
await type('Name', 'Nightly regression')
await click(button('Make token'))
const ciMade = captured.rpcs.find((r) => r.name === 'api_token_create')
check('…and makes one for the project', ciMade?.args?.p_ci === true && ciMade.args.p_project === 'pr-web' && text().includes('won\'t be shown again'))

// ---------------- runs, scripts and history in the Tests tab ----------------
reset()
signInAs(PEOPLE.member)
await mountApp('/projects/WEB/tests?view=runs')
const runKeys = () => [...document.querySelectorAll('[data-run]')].map((r) => r.getAttribute('data-run'))
check('the Tests tab lists its runs, newest first', await waitFor(() => JSON.stringify(runKeys()) === '["WEB-R2","WEB-R1"]'), JSON.stringify(runKeys()))
const r1 = document.querySelector('[data-run="WEB-R1"]')!
check('…each with its environment, who ran it (or the cloud) and where from', r1.textContent!.includes('Dev') && r1.textContent!.includes('Sara Iqbal (local)') &&
  r1.textContent!.includes('feature/hero') && r1.textContent!.includes('abc1234') &&
  !!document.querySelector('[data-run="WEB-R2"]')?.textContent?.includes('Cloud') && !!document.querySelector('[data-run="WEB-R2"]')?.textContent?.includes('Running'))
await click(r1)
check('opening one lists its results', !!dialog()?.textContent?.includes('Run WEB-R1') && !!dialog()?.querySelector('[data-result="WEB-T1"]')?.textContent?.includes('Flaky'))
check('…a member can’t delete it', !button('Delete run', dialog()!))

reset()
signInAs(PEOPLE.admin)
await mountApp('/projects/WEB/tests?view=runs')
await waitFor(() => runKeys().length === 2)
await click(document.querySelector('[data-run="WEB-R1"]'))
await click(button('Delete run', dialog()!))
await click(button('Delete', dialog()!))
check('a project admin deletes a run', captured.deletes.some((d) => d.table === 'test_runs' && JSON.stringify(d.filters) === '[["id","eq","run-1"]]') &&
  await waitFor(() => JSON.stringify(runKeys()) === '["WEB-R2"]'))

reset()
signInAs(PEOPLE.member)
await mountApp('/projects/WEB/tests')
const scriptCell = (row: string) => document.querySelector(`tr[data-row="${row}"] td[data-col="script"]`)
check('the sheet shows the script that automates a case', await waitFor(() => scriptCell('WEB-T1')?.textContent === 'hero.spec.ts (elevance/site)') &&
  scriptCell('WEB-T3')?.textContent === '')
check('…flagged once the case changed after it was linked', !!scriptCell('WEB-T2')?.querySelector('[data-stale]') && !scriptCell('WEB-T1')?.querySelector('[data-stale]'))
check('…and switches to the runs', !!button('Runs'))

const statusCell = document.querySelector<HTMLElement>('tr[data-row="WEB-T1"] td[data-col="result"]')!
statusCell.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0, buttons: 1 }))
await settle()
document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }))
await settle(60)
check('a case’s results say which run, who or the cloud, and if flaky', !!dialog()?.textContent?.includes('Sara Iqbal (local) · WEB-R1') &&
  !!dialog()?.textContent?.includes('Flaky'), dialog()?.textContent)
await click([...dialog()!.querySelectorAll('[role="tab"]')].find((t) => t.textContent === 'Changes'))
check('…and its changes: through the API, by whom, and why', await waitFor(() => !!dialog()?.querySelector('[data-change="expected"]')) &&
  !!dialog()!.querySelector('[data-change="expected"]')!.textContent!.includes('API') &&
  dialog()!.querySelector('[data-change="expected"]')!.textContent!.includes('Amna Khan') &&
  dialog()!.querySelector('[data-change="expected"]')!.textContent!.includes('Why: The story asks for the full width'))

done()
