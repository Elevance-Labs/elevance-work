// The Filter button beside the avatars on a board and the worklog, as Jira's: it opens the fields
// on the left and the chosen one's options on the right, applied as they are
// ticked, and says how many fields are in use. The fields and their rules
// are in lib/boardFilter.
import { useState } from 'react'
import { Box, Button, ListItemButton, ListItemText, Popover, Stack, Typography } from '@mui/material'
import FilterListIcon from '@mui/icons-material/FilterList'
import { useMe } from '../../auth/AuthProvider'
import { BOARD_FILTER_FIELDS, boardFilterCount, boardFilterValues, type BoardFilter as Filter, type BoardFilterKey, type FindIssue } from '../../lib/boardFilter'
import { NO_VALUE } from '../../lib/filters'
import type { Issue, ProjectStatus } from '../../lib/types'
import { useWorkspace } from '../../workspace/WorkspaceProvider'
import { PersonAvatar } from '../common'
import { StatusLozenge, TypeIcon } from '../IssueBits'
import { OptionList, type Option } from '../issuelist/editors'

/** A count beside a label, in the button and by each field. */
function Count({ value, inverse }: { value: number; inverse?: boolean }) {
  return (
    <Box component="span" sx={{ minWidth: 18, height: 18, px: 0.5, borderRadius: 5, display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
      fontSize: 11, fontWeight: 600, lineHeight: 1, flexShrink: 0,
      ...(inverse ? { bgcolor: 'primary.contrastText', color: 'primary.main' } : { bgcolor: 'primary.main', color: 'primary.contrastText' }) }}>
      {value}
    </Box>
  )
}

export default function BoardFilter({ issues, shown, statuses, find, value, onChange }: {
  // Everything on the page, and how much of it every filter leaves.
  issues: Issue[]
  shown: number
  // Those to offer; none where nothing has a status, so the field isn't there.
  statuses: ProjectStatus[]
  find: FindIssue
  value: Filter
  onChange: (next: (f: Filter) => Filter) => void
}) {
  const me = useMe()
  const { profileById, typeById, issueTypes } = useWorkspace()
  const [anchor, setAnchor] = useState<HTMLElement | null>(null)
  const [picked, setKey] = useState<BoardFilterKey>('parent')
  const count = boardFilterCount(value)
  const fields = BOARD_FILTER_FIELDS.filter((d) => d.key !== 'status' || statuses.length > 0)
  const field = fields.find((d) => d.key === picked) ?? fields[0]
  const key = field.key
  const chosen = value[key] ?? []

  const optionsFor = (): Option[] => {
    const values = boardFilterValues(key, issues, value, find)
    const ids = values.filter((v) => v !== NO_VALUE)
    const byLabel = (a: Option, b: Option) => a.label.localeCompare(b.label, undefined, { numeric: true })
    let options: Option[]
    if (key === 'status') {
      // Every status, in workflow order, whether or not anything is in it now.
      options = [...statuses].sort((a, b) => a.position - b.position)
        .map((s) => ({ value: s.id, label: s.name, display: <StatusLozenge status={s} /> }))
    } else if (key === 'parent') {
      const isEpic = (o: Option) => typeById(find(o.value)?.type_id)?.level === 'epic'
      options = ids.map((id) => {
        const p = find(id)
        return { value: id, label: p ? `${p.key} ${p.title}` : 'An issue you can’t see', icon: <TypeIcon type={typeById(p?.type_id)} tooltip={false} /> }
      }).sort((a, b) => Number(isEpic(b)) - Number(isEpic(a)) || byLabel(a, b))
    } else if (key === 'owner' || key === 'assignee') {
      options = ids.map((id) => {
        const p = profileById(id)
        return { value: id, label: `${p?.full_name ?? 'Someone'}${id === me.id ? ' (you)' : ''}`, icon: <PersonAvatar person={p} size={20} /> }
      }).sort((a, b) => Number(b.value === me.id) - Number(a.value === me.id) || byLabel(a, b))
    } else if (key === 'type') {
      options = issueTypes.filter((t) => ids.includes(t.id)).map((t) => ({ value: t.id, label: t.name, icon: <TypeIcon type={t} tooltip={false} /> }))
    } else {
      options = ids.map((l) => ({ value: l, label: l })).sort(byLabel)
    }
    // "None" is only a choice beside something else, or to untick it.
    const none = field.none && values.includes(NO_VALUE) && (options.length > 0 || chosen.includes(NO_VALUE))
    return none ? [{ value: NO_VALUE, label: field.none! }, ...options] : options
  }

  return (
    <>
      <Button variant={count ? 'contained' : 'outlined'} color={count ? 'primary' : 'inherit'} startIcon={<FilterListIcon />}
        aria-label={count ? `Filter: ${count} field${count === 1 ? '' : 's'} in use` : 'Filter'} aria-haspopup="dialog" aria-expanded={!!anchor}
        onClick={(e) => setAnchor(e.currentTarget)}
        sx={{ height: 36, gap: 0.75, '& .MuiButton-startIcon': { mr: 0 }, ...(!count && { borderColor: 'divider', bgcolor: 'background.paper' }) }}>
        Filter
        {count > 0 && <Count value={count} inverse />}
      </Button>
      <Popover open={!!anchor} anchorEl={anchor} onClose={() => setAnchor(null)} anchorOrigin={{ vertical: 'bottom', horizontal: 'left' }}
        slotProps={{ paper: { role: 'dialog', 'aria-label': 'Filter', sx: { mt: 0.5, width: 520, maxWidth: '92vw' } } }}>
        <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '124px minmax(0, 1fr)', sm: '168px minmax(0, 1fr)' }, gridTemplateRows: 'min(260px, 55vh) auto' }}>
          <Box role="group" aria-label="Fields" sx={{ py: 1, overflowY: 'auto', borderRight: 1, borderColor: 'divider' }}>
            {fields.map((d) => {
              const n = value[d.key]?.length ?? 0
              return (
                <ListItemButton key={d.key} dense selected={d.key === key} aria-current={d.key === key} aria-label={n ? `${d.label}: ${n} chosen` : d.label}
                  onClick={() => setKey(d.key)} sx={{ gap: 1 }}>
                  <ListItemText primary={d.label} slotProps={{ primary: { noWrap: true, sx: { fontWeight: d.key === key ? 600 : 400 } } }} />
                  {n > 0 && <Count value={n} />}
                </ListItemButton>
              )
            })}
          </Box>
          {/* The options scroll, under their search when there is one. */}
          <Box sx={{ minHeight: 0, display: 'flex', '& > *': { flexGrow: 1, minWidth: 0, display: 'flex', flexDirection: 'column' },
            '& [role="listbox"]': { maxHeight: 'none', flex: '1 1 0', minHeight: 0 } }}>
            <OptionList key={key} label={field.label} options={optionsFor()} value={chosen}
              onChange={(next) => onChange((f) => ({ ...f, [key]: next(f[key] ?? []) }))} />
          </Box>
          <Box sx={{ p: 0.75, borderTop: 1, borderRight: 1, borderColor: 'divider' }}>
            <Button size="small" color="inherit" disabled={!count} onClick={() => onChange(() => ({}))}>Clear all</Button>
          </Box>
          <Stack direction="row" sx={{ p: 0.75, pr: 2, alignItems: 'center', justifyContent: 'space-between', borderTop: 1, borderColor: 'divider' }}>
            <Button size="small" color="inherit" aria-label={`Clear ${field.label}`} disabled={!chosen.length}
              onClick={() => onChange((f) => ({ ...f, [key]: [] }))}>
              Clear
            </Button>
            <Typography variant="caption" role="status" sx={{ color: 'text.secondary' }}>{shown} of {issues.length} issues</Typography>
          </Stack>
        </Box>
      </Popover>
    </>
  )
}
