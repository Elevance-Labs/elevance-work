import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useMe } from '../auth/AuthProvider'
import { supabase } from '../lib/supabase'
import { nowIso } from '../lib/constants'
import { badgeCount, notificationTab, unreadCount, type NotificationTab } from '../lib/notifications'
import type { Notification } from '../lib/types'
import { onWorkerMessage, setAppBadge } from '../pwa'

export type NotificationRow = Notification & {
  issue: { key: string; title: string } | null
  comment: { body: string } | null
}

/** How many of the latest each of the bell's tabs holds. Older ones stay in the table. */
const FEED_SIZE = 40

// The issue and comment come along so the bell can name the issue and quote
// the comment without a second round trip.
const SELECT = '*, issue:issues(key, title), comment:comments(body)'

interface NotificationsState {
  items: NotificationRow[]
  unread: number
  reload: () => Promise<void>
  markRead: (ids: string[]) => Promise<void>
  markIssueRead: (issueId: string) => Promise<void>
  markListRead: (listId: string) => Promise<void>
  markAllRead: (tab: NotificationTab) => Promise<void>
  clearRead: (tab: NotificationTab) => Promise<void>
}

const noop = async () => {}
// Outside a provider (a component rendered on its own in a test) everything
// is a harmless no-op.
const NotificationsContext = createContext<NotificationsState>({
  items: [], unread: 0, reload: noop, markRead: noop, markIssueRead: noop, markListRead: noop, markAllRead: noop, clearRead: noop,
})
export function useNotifications() {
  return useContext(NotificationsContext)
}

/**
 * Your notifications, for the bell and for whatever marks them read.
 *
 * Live: rows arrive over Supabase Realtime as the triggers write them (RLS
 * sends each person only their own), and again whenever a push lands or the
 * app comes back to the front, since a phone asleep in a pocket misses
 * Realtime messages and the push is what woke it. The unread count is also
 * the badge on an installed app's icon.
 *
 * Opening an issue marks its notifications read (`markIssueRead`, called by
 * the issue view): having looked is what reading one means. So does opening a
 * todo list, for those about it or its todos (`markListRead`).
 *
 * The bell has two tabs, Activity and Mentions, each read on its own so a busy
 * day's activity never pushes a mention out. Marking all read and clearing act
 * on one tab.
 *
 * Clearing (`clearRead`) deletes every read one for good — the recipient may
 * delete their own (RLS); unread ones are never cleared.
 */
export function NotificationsProvider({ children }: { children: ReactNode }) {
  const me = useMe()
  const [items, setItems] = useState<NotificationRow[]>([])
  const pending = useRef<ReturnType<typeof setTimeout>>(undefined)

  const reload = useCallback(async () => {
    const mine = () => supabase.from('notifications').select(SELECT).eq('recipient_id', me.id)
    const [activity, mentions] = await Promise.all(
      [mine().neq('kind', 'mentioned'), mine().eq('kind', 'mentioned')]
        .map((q) => q.order('created_at', { ascending: false }).limit(FEED_SIZE)),
    )
    setItems([...(activity.data ?? []), ...(mentions.data ?? [])] as unknown as NotificationRow[])
  }, [me.id])

  // A burst of rows (a comment reaching five watchers) is one reload.
  const soon = useCallback(() => {
    clearTimeout(pending.current)
    pending.current = setTimeout(reload, 250)
  }, [reload])

  useEffect(() => {
    reload()
    const channel = supabase
      .channel(`notifications:${me.id}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'notifications', filter: `recipient_id=eq.${me.id}` }, soon)
      .subscribe()
    const offWorker = onWorkerMessage((m) => {
      if (m.type === 'push') soon()
    })
    const onVisible = () => {
      if (document.visibilityState === 'visible') soon()
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      clearTimeout(pending.current)
      supabase.removeChannel(channel)
      offWorker()
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [me.id, reload, soon])

  const unread = unreadCount(items)
  useEffect(() => {
    setAppBadge(badgeCount(unread))
  }, [unread])

  /** Marks these read: on screen at once, then in the table. */
  const markRead = useCallback(async (ids: string[]) => {
    const list = ids.filter(Boolean)
    if (!list.length) return
    const now = nowIso()
    setItems((rows) => rows.map((r) => (list.includes(r.id) && !r.read_at ? { ...r, read_at: now } : r)))
    await supabase.from('notifications').update({ read_at: now }).in('id', list)
  }, [])

  // By issue (or list) rather than by the ids on screen: older unread ones about it,
  // past the end of the feed, are just as read. Writes only when the feed
  // holds something unread about it, so opening one costs nothing else.
  // New ones arriving while it is open are read as well: it is on
  // screen.
  const markAboutRead = useCallback(async (column: 'issue_id' | 'list_id', id: string) => {
    if (!items.some((r) => r[column] === id && !r.read_at)) return
    const now = nowIso()
    setItems((rows) => rows.map((r) => (r[column] === id && !r.read_at ? { ...r, read_at: now } : r)))
    await supabase.from('notifications').update({ read_at: now })
      .eq('recipient_id', me.id).eq(column, id).is('read_at', null)
  }, [items, me.id])
  const markIssueRead = useCallback((issueId: string) => markAboutRead('issue_id', issueId), [markAboutRead])
  const markListRead = useCallback((listId: string) => markAboutRead('list_id', listId), [markAboutRead])

  const markAllRead = useCallback(async (tab: NotificationTab) => {
    const now = nowIso()
    setItems((rows) => rows.map((r) => (r.read_at || notificationTab(r.kind) !== tab ? r : { ...r, read_at: now })))
    const mine = supabase.from('notifications').update({ read_at: now }).eq('recipient_id', me.id)
    await (tab === 'mentions' ? mine.eq('kind', 'mentioned') : mine.neq('kind', 'mentioned')).is('read_at', null)
  }, [me.id])

  // Every read one of the tab's, including those past the end of the feed: on screen at
  // once, then gone from the table.
  const clearRead = useCallback(async (tab: NotificationTab) => {
    setItems((rows) => rows.filter((r) => !r.read_at || notificationTab(r.kind) !== tab))
    const mine = supabase.from('notifications').delete().eq('recipient_id', me.id)
    await (tab === 'mentions' ? mine.eq('kind', 'mentioned') : mine.neq('kind', 'mentioned')).not('read_at', 'is', null)
  }, [me.id])

  const value = useMemo(
    () => ({ items, unread, reload, markRead, markIssueRead, markListRead, markAllRead, clearRead }),
    [items, unread, reload, markRead, markIssueRead, markListRead, markAllRead, clearRead],
  )
  return <NotificationsContext.Provider value={value}>{children}</NotificationsContext.Provider>
}
