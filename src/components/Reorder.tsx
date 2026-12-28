// A short list put in order by dragging: each row has a handle to drag with a
// mouse or finger, or from the keyboard (Space lifts it, the arrows move it,
// Space drops it, Esc puts it back). `ReorderList` goes around the list,
// outside any table; each row is a `ReorderRow` holding a `DragHandle`.
// `useReorder` shows a saved list's new order at once, while it saves.
import { createContext, useContext, type ElementType, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from 'react'
import { Box, type SxProps, type Theme } from '@mui/material'
import DragIndicatorIcon from '@mui/icons-material/DragIndicator'
import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type Announcements,
  type DragEndEvent,
  type Modifier,
  type UniqueIdentifier,
} from '@dnd-kit/core'
import { SortableContext, arrayMove, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { escapeTo } from '../lib/search'

// Rows only go up and down, and stay inside their list.
const withinList: Modifier = ({ transform, draggingNodeRect: row, containerNodeRect: list }) => ({
  ...transform,
  x: 0,
  y: row && list ? Math.min(Math.max(transform.y, list.top - row.top), list.top + list.height - row.top - row.height) : transform.y,
})

export function ReorderList({ items, disabled = false, onReorder, children }: {
  items: { id: string; name: string }[]
  // No dragging for now (the last order is still being saved).
  disabled?: boolean
  onReorder: (ids: string[]) => void
  children: ReactNode
}) {
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  )
  const ids = items.map((i) => i.id)
  const name = (id: UniqueIdentifier) => items.find((i) => i.id === id)?.name ?? 'The row'
  const spot = (id: UniqueIdentifier) => `position ${ids.indexOf(String(id)) + 1} of ${ids.length}`
  // What a screen reader hears.
  const announcements: Announcements = {
    onDragStart: ({ active }) => `${name(active.id)} picked up, ${spot(active.id)}.`,
    onDragOver: ({ active, over }) => (over ? `${name(active.id)}: ${spot(over.id)}.` : undefined),
    onDragEnd: ({ active, over }) => `${name(active.id)} dropped, ${spot((over ?? active).id)}.`,
    onDragCancel: ({ active }) => `${name(active.id)} put back.`,
  }

  function drop({ active, over }: DragEndEvent) {
    if (!over || active.id === over.id) return
    onReorder(arrayMove(ids, ids.indexOf(String(active.id)), ids.indexOf(String(over.id))))
  }

  return (
    <DndContext sensors={sensors} collisionDetection={closestCenter} modifiers={[withinList]} accessibility={{ announcements }} onDragEnd={drop}>
      <SortableContext items={ids} strategy={verticalListSortingStrategy} disabled={disabled || ids.length < 2}>{children}</SortableContext>
    </DndContext>
  )
}

type Handle = Pick<ReturnType<typeof useSortable>, 'attributes' | 'listeners' | 'setActivatorNodeRef' | 'isDragging'>
const RowContext = createContext<Handle | null>(null)

/** One row of a `ReorderList` (a `div`, or a table's row), dragged by the `DragHandle` in it. */
export function ReorderRow({ id, component = 'div', sx, children, ...data }: {
  id: string
  component?: ElementType
  sx?: SxProps<Theme>
  children: ReactNode
  [data: `data-${string}`]: string | undefined
}) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({ id })
  return (
    <RowContext value={{ attributes, listeners, setActivatorNodeRef, isDragging }}>
      <Box component={component} ref={setNodeRef} {...data} data-reorder-row={id}
        style={{ transform: CSS.Translate.toString(transform), transition }}
        sx={[
          isDragging && { position: 'relative', zIndex: 1, bgcolor: 'background.paper', boxShadow: 4 },
          ...(Array.isArray(sx) ? sx : [sx]),
        ]}>
        {children}
      </Box>
    </RowContext>
  )
}

export function DragHandle({ name }: { name: string }) {
  const row = useContext(RowContext)
  if (!row) return null
  const { attributes, listeners, setActivatorNodeRef, isDragging } = row
  // Esc puts the row back and leaves a dialog around the list open. The dialog
  // would swallow the key before dnd-kit, listening on the document, sees it.
  const putBack = escapeTo(() => document.dispatchEvent(new KeyboardEvent('keydown', { code: 'Escape' })))
  return (
    <Box component="span" ref={setActivatorNodeRef} {...attributes} {...listeners} aria-label={`Reorder ${name}`}
      onKeyDown={(e: ReactKeyboardEvent) => (isDragging ? putBack(e) : listeners?.onKeyDown?.(e))}
      sx={{
        display: 'inline-flex', p: 0.5, borderRadius: 1, verticalAlign: 'middle', touchAction: 'none',
        color: 'text.secondary', cursor: isDragging ? 'grabbing' : 'grab',
        '&:hover, &:focus-visible': { bgcolor: 'action.hover' },
        '&[aria-disabled="true"]': { color: 'text.disabled', cursor: 'default', bgcolor: 'transparent' },
      }}>
      <DragIndicatorIcon fontSize="small" />
    </Box>
  )
}
