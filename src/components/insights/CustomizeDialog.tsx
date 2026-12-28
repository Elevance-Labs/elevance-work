// A project admin chooses the Summary's widgets for everyone on the project:
// which show, in what order, or back to the default.
import { useState } from 'react'
import { Box, Button, Paper, Stack, Switch, Typography } from '@mui/material'
import { supabase } from '../../lib/supabase'
import { errorMessage } from '../../lib/constants'
import { availableWidgets, defaultWidgets, layoutToSave, toggleWidget, widgetInfo, widgetsFor, type WidgetKey } from '../../lib/widgets'
import type { Project } from '../../lib/types'
import { useWorkspace } from '../../workspace/WorkspaceProvider'
import { FormDialog } from '../common'
import { DragHandle, ReorderList, ReorderRow } from '../Reorder'

export default function CustomizeDialog({ project, onClose }: { project: Project; onClose: () => void }) {
  const { reload } = useWorkspace()
  const [shown, setShown] = useState<WidgetKey[]>(() => widgetsFor(project))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const hidden = availableWidgets(project).filter((w) => !shown.includes(w.key))

  async function save() {
    setBusy(true)
    setError(null)
    const { error: e } = await supabase.from('projects').update({ summary_widgets: layoutToSave(project, shown) }).eq('id', project.id)
    if (e) {
      setBusy(false)
      return setError(errorMessage(e))
    }
    await reload()
    setBusy(false)
    onClose()
  }

  const row = (key: WidgetKey, on: boolean, i: number) => {
    const info = widgetInfo(key)
    const line = { borderTop: i ? 1 : 0, borderColor: 'divider' }
    const content = (
      <Stack direction="row" spacing={1} sx={{ alignItems: 'center', pl: on ? 0.5 : 1.5, pr: 1.5, py: 1 }}>
        {on && <DragHandle name={info.title} />}
        <Switch size="small" checked={on} onChange={(e) => setShown(toggleWidget(shown, key, e.target.checked))}
          slotProps={{ input: { 'aria-label': info.title } }} />
        <Box sx={{ flexGrow: 1, minWidth: 0 }}>
          <Typography variant="body2" sx={{ fontWeight: 500 }}>{info.title}</Typography>
          <Typography variant="caption" sx={{ color: 'text.secondary', display: 'block' }}>{info.help}</Typography>
        </Box>
      </Stack>
    )
    return on
      ? <ReorderRow key={key} id={key} sx={line} data-customize={key}>{content}</ReorderRow>
      : <Box key={key} sx={line} data-customize={key}>{content}</Box>
  }

  return (
    <FormDialog open title="Customize the summary" busy={busy} error={error} onSubmit={save} onClose={onClose}
      extraActions={<Button onClick={() => setShown(widgetsFor({ ...project, summary_widgets: defaultWidgets() }))} disabled={busy}>
        Reset to default
      </Button>}>
      <Typography variant="body2" sx={{ color: 'text.secondary' }}>
        Everyone on {project.name} sees these, in this order: drag one by its handle to move it.
      </Typography>
      <Box>
        <Typography variant="overline" sx={{ color: 'text.secondary' }}>Shown</Typography>
        <ReorderList items={shown.map((k) => ({ id: k, name: widgetInfo(k).title }))} disabled={busy} onReorder={(ids) => setShown(ids as WidgetKey[])}>
          <Paper variant="outlined">
            {shown.map((k, i) => row(k, true, i))}
            {!shown.length && <Typography variant="body2" sx={{ color: 'text.secondary', p: 1.5 }}>Nothing: turn a widget on below.</Typography>}
          </Paper>
        </ReorderList>
      </Box>
      {hidden.length > 0 && (
        <Box>
          <Typography variant="overline" sx={{ color: 'text.secondary' }}>Available</Typography>
          <Paper variant="outlined">{hidden.map((w, i) => row(w.key, false, i))}</Paper>
        </Box>
      )}
    </FormDialog>
  )
}
