import { useCallback, useEffect, useState } from 'react'
import { errorMessage } from '../../lib/constants'
import { supabase } from '../../lib/supabase'
import { TODO_COLUMNS, type TodoRow } from '../../lib/todos'
import type { Todo } from '../../lib/types'
import { useItemChanges } from '../../workspace/itemEvents'
import type { NewTodo } from './TodoComposer'

/** The todos you can see, yours and your shared lists' (or one issue's), and the writes on them. onChange: after any write, for views showing the same todos. */
export function useTodos(issueId?: string, onChange?: () => void) {
  const [todos, setTodos] = useState<TodoRow[] | null>(null)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    let q = supabase.from('todos').select(TODO_COLUMNS)
    if (issueId) q = q.eq('issue_id', issueId)
    const { data } = await q.order('position')
    setTodos((data ?? []) as unknown as TodoRow[])
  }, [issueId])

  useEffect(() => {
    load()
  }, [load])
  useItemChanges(['todo'], load)

  const after = (e: unknown) => {
    if (e) {
      setError(errorMessage(e as Parameters<typeof errorMessage>[0]))
      load()
    }
    onChange?.()
  }

  async function add(values: NewTodo) {
    setError(null)
    const { data, error: e } = await supabase.from('todos').insert(values).select(TODO_COLUMNS).single()
    if (e || !data) {
      setError(errorMessage(e))
      return false
    }
    setTodos((ts) => [...(ts ?? []), data as unknown as TodoRow])
    onChange?.()
    return true
  }

  async function update(t: TodoRow, patch: Partial<Todo>) {
    setTodos((ts) => ts && ts.map((x) => (x.id === t.id ? { ...x, ...patch } : x)))
    const { error: e } = await supabase.from('todos').update(patch).eq('id', t.id)
    after(e)
  }

  async function remove(t: TodoRow) {
    setTodos((ts) => ts && ts.filter((x) => x.id !== t.id))
    const { error: e } = await supabase.from('todos').delete().eq('id', t.id)
    after(e)
  }

  // To another list, or your Inbox (null). Read again: whose it is, and who it's assigned to, may change with the list.
  async function move(t: TodoRow, listId: string | null) {
    await update(t, { list_id: listId })
    load()
  }

  return { todos, error, setError, load, add, update, remove, move }
}

export type TodoStore = ReturnType<typeof useTodos>
