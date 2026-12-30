// What a page shows (its filters, grouping, view), kept in its address, so a
// link or a bookmark opens the same thing.
import { useCallback, useEffect, useRef } from 'react'
import { useSearchParams } from 'react-router-dom'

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
