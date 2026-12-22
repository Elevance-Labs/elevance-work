import { useCallback, useEffect, useRef, useState } from 'react'
import { useMe } from '../../auth/AuthProvider'
import { supabase } from '../../lib/supabase'
import type { TodoList } from '../../lib/types'
import { emitItemChange, useItemChanges } from '../../workspace/itemEvents'

/** The todo lists you're on, yours and those shared with you, in order. Read again when a todo or list changes anywhere. */
export function useTodoLists() {
  const [lists, setLists] = useState<TodoList[] | null>(null)
  const load = useCallback(async () => {
    const { data } = await supabase.from('todo_lists').select('*').order('position')
    setLists((data ?? []) as TodoList[])
  }, [])
  useEffect(() => {
    load()
  }, [load])
  useItemChanges(['todo'], load)
  return { lists: lists ?? [], loaded: lists !== null, reload: load, setLists }
}

/** Other people's changes to your shared lists, live: whatever shows todos reads them again. */
export function useLiveTodos() {
  const me = useMe()
  const soon = useRef<ReturnType<typeof setTimeout>>(undefined)
  useEffect(() => {
    const changed = () => {
      clearTimeout(soon.current)
      soon.current = setTimeout(() => emitItemChange('todo'), 400)
    }
    const channel = supabase
      .channel(`todos:${me.id}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'todos' }, changed)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'todo_lists' }, changed)
      .subscribe()
    return () => {
      clearTimeout(soon.current)
      supabase.removeChannel(channel)
    }
  }, [me.id])
}
