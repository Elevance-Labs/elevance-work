// A project's members, custom fields, cycles, board columns, workflow moves and releases:
// what the issue view, the create dialog and the planning pages need about a
// project. Cycles are brought up to date (cycles_sync) before they're read. Held
// per project for the session and shared between pages; whatever changes one
// calls `invalidateProjectMeta` so every reader reloads.
import { useEffect, useSyncExternalStore } from 'react'
import { supabase } from '../lib/supabase'
import type { BoardColumn, Cycle, Field, ProjectMember, Release, StatusTransition } from '../lib/types'

export interface ProjectMeta {
  members: ProjectMember[]
  fields: Field[]
  // Every cycle, oldest first: past ones, the current one, the upcoming one.
  cycles: Cycle[]
  // The board's columns, left to right.
  columns: BoardColumn[]
  // The moves the workflow allows (obeyed while the project restricts them).
  transitions: StatusTransition[]
  // Every release, by release date (undated last).
  releases: Release[]
}

const cache = new Map<string, ProjectMeta>()
const pending = new Map<string, Promise<void>>()
const listeners = new Set<() => void>()
let version = 0

function notify() {
  version++
  for (const l of listeners) l()
}

// Today's cycles: time may have ended one since they were made (a no-op
// when nothing is due, or cycles are off).
const syncedCycles = (projectId: string) =>
  supabase.rpc('cycles_sync', { p_project: projectId }).then(() =>
    supabase.from('cycles').select('*').eq('project_id', projectId).order('number'))

async function load(projectId: string) {
  const [members, fields, cycles, columns, transitions, releases] = await Promise.all([
    supabase.from('project_members').select('*').eq('project_id', projectId),
    supabase.from('fields').select('*').eq('project_id', projectId).order('position'),
    syncedCycles(projectId),
    supabase.from('board_columns').select('*').eq('project_id', projectId).order('position'),
    supabase.from('status_transitions').select('*').eq('project_id', projectId),
    supabase.from('releases').select('*').eq('project_id', projectId).order('created_at'),
  ])
  cache.set(projectId, {
    members: (members.data ?? []) as ProjectMember[],
    fields: (fields.data ?? []) as Field[],
    cycles: (cycles.data ?? []) as Cycle[],
    columns: (columns.data ?? []) as BoardColumn[],
    transitions: (transitions.data ?? []) as StatusTransition[],
    releases: ((releases.data ?? []) as Release[]).sort((a, b) =>
      (a.release_date ?? '9999').localeCompare(b.release_date ?? '9999') || a.name.localeCompare(b.name)),
  })
  pending.delete(projectId)
  notify()
}

function ensure(projectId: string) {
  if (!cache.has(projectId) && !pending.has(projectId)) pending.set(projectId, load(projectId))
  return pending.get(projectId) ?? Promise.resolve()
}

/** Reload a project's meta everywhere it is shown. */
export function invalidateProjectMeta(projectId: string) {
  cache.delete(projectId)
  pending.delete(projectId)
  return ensure(projectId)
}

/** Forget everything (sign-out, and between tests). */
export function clearProjectMeta() {
  cache.clear()
  pending.clear()
  notify()
}

const subscribe = (l: () => void) => {
  listeners.add(l)
  return () => listeners.delete(l)
}

export function useProjectMeta(projectId: string | null | undefined): ProjectMeta | null {
  useSyncExternalStore(subscribe, () => version)
  useEffect(() => {
    if (projectId) ensure(projectId)
  }, [projectId])
  return projectId ? cache.get(projectId) ?? null : null
}
