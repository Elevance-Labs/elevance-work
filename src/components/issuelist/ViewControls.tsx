// How the Issues page shows what the filter finds: grouped by a field, in
// which order, with which columns. All of it is part of the filter, so it
// travels in the address and is saved with it.
import { useState } from 'react'
import { Box, Button, ListSubheader, MenuItem, Popover, Select } from '@mui/material'
import ViewColumnOutlinedIcon from '@mui/icons-material/ViewColumnOutlined'
import { SORT_LABELS, customKey, type IssueFilter, type SortKey } from '../../lib/filters'
import { COLUMN_LABELS, GROUP_LABELS, canGroup, columnsFor, shownColumns, type ListLookups } from '../../lib/issueList'
import type { Field } from '../../lib/types'
import { OptionList, type Option } from './editors'
import type { SetFilter } from './FilterBar'

const controlSx = { bgcolor: 'background.paper', height: 34, fontSize: 14 }

export default function ViewControls({ filter, setFilter, look }: { filter: IssueFilter; setFilter: SetFilter; look: ListLookups }) {
  const [columnsAt, setColumnsAt] = useState<HTMLElement | null>(null)
  const oneProject = filter.projects.length === 1
  const fields = [...look.fields.values()].filter((f) => !filter.projects.length || filter.projects.includes(f.project_id))
  const several = new Set(fields.map((f) => f.project_id)).size > 1
  const fieldName = (f: Field) => (several ? `${f.name} · ${look.projectById(f.project_id)?.name ?? ''}` : f.name)
  const group = canGroup(filter.group, look.fields) ? filter.group : ''
  const shown = shownColumns(filter.columns, oneProject, look.fields)
  const options: Option[] = [
    ...Object.entries(COLUMN_LABELS).map(([value, label]) => ({ value, label })),
    ...fields.map((f) => ({ value: customKey(f.id), label: fieldName(f), group: 'Custom fields' })),
  ]
  return (
    <>
      <Select value={group} displayEmpty onChange={(e) => setFilter(() => ({ group: e.target.value }))} inputProps={{ 'aria-label': 'Group by' }} sx={controlSx}
        renderValue={(g) => (g ? `Group: ${GROUP_LABELS[g as keyof typeof GROUP_LABELS] ?? fields.find((f) => customKey(f.id) === g)?.name ?? 'Field'}` : 'No grouping')}
        MenuProps={{ slotProps: { paper: { sx: { maxHeight: 420 } } } }}>
        <MenuItem value="" dense>No grouping</MenuItem>
        {Object.entries(GROUP_LABELS).map(([k, label]) => <MenuItem key={k} value={k} dense>{label}</MenuItem>)}
        {fields.length > 0 && <ListSubheader sx={{ lineHeight: '32px' }}>Custom fields</ListSubheader>}
        {fields.map((f) => <MenuItem key={f.id} value={customKey(f.id)} dense>{fieldName(f)}</MenuItem>)}
      </Select>
      <Select value={filter.sort} onChange={(e) => setFilter(() => ({ sort: e.target.value as SortKey }))} inputProps={{ 'aria-label': 'Sort by' }} sx={controlSx}>
        {(Object.keys(SORT_LABELS) as SortKey[]).map((k) => <MenuItem key={k} value={k} dense>{SORT_LABELS[k]}</MenuItem>)}
      </Select>
      <Button size="small" color="inherit" startIcon={<ViewColumnOutlinedIcon />} aria-haspopup="dialog" onClick={(e) => setColumnsAt(e.currentTarget)} sx={{ height: 34 }}>
        Columns
      </Button>
      <Popover open={!!columnsAt} anchorEl={columnsAt} onClose={() => setColumnsAt(null)} anchorOrigin={{ vertical: 'bottom', horizontal: 'left' }}
        slotProps={{ paper: { role: 'dialog', 'aria-label': 'Columns', sx: { mt: 0.5, width: 300, maxWidth: '92vw' } } }}>
        <OptionList label="Columns" options={options} value={shown}
          onChange={(next) => setFilter((f) => ({ columns: columnsFor(next(shownColumns(f.columns, f.projects.length === 1, look.fields)), f.projects.length === 1) }))} />
        <Box sx={{ px: 1.5, py: 1, borderTop: 1, borderColor: 'divider' }}>
          <Button size="small" disabled={!filter.columns.length} onClick={() => setFilter(() => ({ columns: [] }))}>Usual columns</Button>
        </Box>
      </Popover>
    </>
  )
}
