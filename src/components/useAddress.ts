// What a page shows (its filters, grouping, view), kept in its address, so a
// link or a bookmark opens the same thing.
import { useCallback, useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useDraft } from './issuelist/useDraft'

/** Changes the address's parameters; returns the new ones, others (an open issue) kept. */
export type ChangeAddress = (next: (now: URLSearchParams) => URLSearchParams) => void

export function useAddress(): [URLSearchParams, ChangeAddress] {
  const [params, setParams] = useSearchParams()
  // Clicks can come faster than the router commits an address, so each
  // change starts from the last one asked for, not the last one shown.
  const latest = useRef(params)
  useEffect(() => {
    latest.current = params
  }, [params])
  const change = useCallback<ChangeAddress>((next) => {
    latest.current = next(latest.current)
    setParams(latest.current, { replace: true })
  }, [setParams])
  return [params, change]
}

/** The address with one parameter set, or without it when empty. */
export function withParam(now: URLSearchParams, key: string, value: string) {
  const next = new URLSearchParams(now)
  if (value) next.set(key, value)
  else next.delete(key)
  return next
}

/**
 * A search box over a value in the address: what's typed is there at once,
 * the address follows after a pause, and a change to the address from
 * elsewhere shows in the box.
 */
export function useAddressText(value: string, commit: (v: string) => void) {
  // Asked for by typing: when it lands, the box may already hold more.
  const [asked, setAsked] = useState<string | null>(null)
  const [draft, setDraft] = useDraft(value, (v) => {
    setAsked(v)
    commit(v)
  })
  const [seen, setSeen] = useState(value)
  if (seen !== value) {
    setSeen(value)
    setAsked(null)
    if (value !== asked) setDraft(value)
  }
  return [draft, setDraft] as const
}
