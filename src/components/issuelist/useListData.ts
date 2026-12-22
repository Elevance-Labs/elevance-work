// What the Issues page needs to name things across every project you can see:
// custom fields, cycles, releases and epics (read once per visit), and the
// parents a filter or the Parent column mentions (read as they come up).
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { supabase } from '../../lib/supabase'
import { errorMessage } from '../../lib/constants'
import { fetchAll, fetchByIds } from '../../lib/paging'
import type { IssueName, ListLookups } from '../../lib/issueList'
import type { Cycle, Field, Release } from '../../lib/types'
import { useWorkspace } from '../../workspace/WorkspaceProvider'
import { useIssueChanges } from '../../workspace/issueEvents'

const NAME_COLUMNS = 'id, key, title, project_id'

interface ListData {
  fields: Field[]
  cycles: Cycle[]
  releases: Release[]
  epics: IssueName[]
}

const EMPTY: ListData = { fields: [], cycles: [], releases: [], epics: [] }
const mapOf = <T extends { id: string }>(rows: T[]) => new Map(rows.map((r) => [r.id, r]))

export function useListData(parentIds: string[]) {
  const { issueTypes, typeById, statusById, profileById, projectById } = useWorkspace()
  const [data, setData] = useState<ListData | null>(null)
  const [parents, setParents] = useState<IssueName[]>([])
  const [error, setError] = useState<string | null>(null)
  const epicTypes = issueTypes.filter((t) => t.level === 'epic').map((t) => t.id).join()

  const readEpics = useCallback(() =>
    fetchAll<IssueName>((from, to) => supabase.from('issues').select(NAME_COLUMNS).in('type_id', epicTypes.split(',')).order('id').range(from, to)),
  [epicTypes])

  useEffect(() => {
    let cancelled = false
    Promise.all([
      fetchAll<Field>((from, to) => supabase.from('fields').select('*').order('id').range(from, to)),
      fetchAll<Cycle>((from, to) => supabase.from('cycles').select('*').order('id').range(from, to)),
      fetchAll<Release>((from, to) => supabase.from('releases').select('*').order('id').range(from, to)),
      readEpics(),
    ]).then(([fields, cycles, releases, epics]) => {
      if (cancelled) return
      const failed = [fields, cycles, releases, epics].find((r) => r.error)
      setError(failed?.error ? errorMessage(failed.error) : null)
      setData({
        fields: (fields.data ?? []).sort((a, b) => a.position - b.position),
        cycles: (cycles.data ?? []).sort((a, b) => b.number - a.number),
        releases: (releases.data ?? []).sort((a, b) => (b.release_date ?? '').localeCompare(a.release_date ?? '')),
        epics: (epics.data ?? []).sort((a, b) => a.title.localeCompare(b.title)),
      })
    })
    return () => {
      cancelled = true
    }
  }, [readEpics])

  // An epic may have been added or renamed.
  useIssueChanges(async () => {
    const { data: epics } = await readEpics()
    if (epics) setData((d) => d && { ...d, epics: epics.sort((a, b) => a.title.localeCompare(b.title)) })
  })

  // Parents not read yet, by id.
  const asked = useRef(new Set<string>())
  const wanted = [...new Set(parentIds)].sort().join()
  useEffect(() => {
    const missing = wanted.split(',').filter((id) => id && !asked.current.has(id))
    if (!missing.length) return
    for (const id of missing) asked.current.add(id)
    fetchByIds<IssueName>(missing, (ids, from, to) => supabase.from('issues').select(NAME_COLUMNS).in('id', ids).order('id').range(from, to))
      .then(({ data: rows }) => rows && setParents((p) => [...p, ...rows]))
  }, [wanted])

  const d = data ?? EMPTY
  const fields = useMemo(() => mapOf(d.fields), [d.fields])
  const cycles = useMemo(() => mapOf(d.cycles), [d.cycles])
  const releases = useMemo(() => mapOf(d.releases), [d.releases])
  const epics = useMemo(() => mapOf(d.epics), [d.epics])
  const parentsById = useMemo(() => mapOf(parents), [parents])
  const look = useMemo<ListLookups>(() => ({
    issueTypes, typeById, statusById, profileById, projectById, fields, cycles, releases, epics, parents: parentsById,
  }), [issueTypes, typeById, statusById, profileById, projectById, fields, cycles, releases, epics, parentsById])

  return { ready: data !== null, error, look }
}
