// The order of a saved list that is put in order by dragging (`Reorder`).
import { useState } from 'react'

/**
 * A saved list and its order while a new one is being saved: `save` gets every
 * id in the new order, and settles once the saved list is up to date. If it
 * wasn't saved, the list goes back to how it was.
 */
export function useReorder<T extends { id: string }>(saved: T[], save: (ids: string[]) => Promise<unknown>) {
  const [order, setOrder] = useState<string[] | null>(null)
  const place = (item: T) => {
    const i = order?.indexOf(item.id) ?? -1
    return i < 0 ? saved.length : i
  }
  const items = order ? [...saved].sort((a, b) => place(a) - place(b)) : saved
  async function reorder(ids: string[]) {
    setOrder(ids)
    try {
      await save(ids)
    } finally {
      setOrder(null)
    }
  }
  return { items, reorder, saving: order !== null }
}
