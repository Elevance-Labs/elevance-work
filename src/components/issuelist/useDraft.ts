import { useEffect, useRef, useState } from 'react'

/**
 * A value being typed: committed after a pause and, with `flush`, when its
 * editor closes (never for a page: leaving it must not write to its address).
 * A change to the value from elsewhere (cleared, Back) replaces what's typed.
 */
export function useDraft(value: string, commit: (v: string) => void, flush = false) {
  const [draft, setDraft] = useState(value)
  // What was committed last: when it lands, the box may already hold more.
  const [seen, setSeen] = useState<{ value: string; asked: string | null }>({ value, asked: null })
  if (seen.value !== value) {
    setSeen({ value, asked: null })
    if (value !== seen.asked) setDraft(value)
  }
  const latest = useRef({ draft, value, commit, flush })
  useEffect(() => {
    latest.current = { draft, value, commit, flush }
  })
  useEffect(() => {
    if (draft === value) return
    const t = setTimeout(() => {
      setSeen((s) => ({ ...s, asked: draft }))
      latest.current.commit(draft)
    }, 350)
    return () => clearTimeout(t)
  }, [draft, value])
  useEffect(() => () => {
    const last = latest.current
    if (last.flush && last.draft !== last.value) last.commit(last.draft)
  }, [])
  return [draft, setDraft] as const
}
