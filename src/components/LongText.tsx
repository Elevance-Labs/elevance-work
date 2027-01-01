// Read-only rich text that may be long: cut to a height, fading out above a
// button that shows the rest. Text only a little over is shown whole.
import { useLayoutEffect, useRef, useState } from 'react'
import { Box, Button } from '@mui/material'
import { RichTextView } from './RichTextView'

// Not worth a button: what's over the limit by less than this.
const SLACK = 80
const FADE = 'linear-gradient(to bottom, #000 calc(100% - 72px), transparent)'

export default function LongText({ html, what, limit, full, onFull }: {
  html: string
  // As the button calls it: "Show full description".
  what: 'description' | 'comment'
  // Its height when cut, in px.
  limit: number
  // Kept by whoever shows it, so it outlives a turn in the editor.
  full: boolean
  onFull: (full: boolean) => void
}) {
  const box = useRef<HTMLDivElement>(null)
  const content = useRef<HTMLDivElement>(null)
  const [long, setLong] = useState(false)
  // Measured before it is painted, and again as its width changes.
  useLayoutEffect(() => {
    const el = content.current
    if (!el) return
    const measure = () => setLong(el.offsetHeight > limit + SLACK)
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    return () => observer.disconnect()
  }, [html, limit])
  const cut = long && !full

  return (
    <>
      <Box ref={box} data-cut={cut || undefined}
        // Something in the hidden part was reached (a link by Tab, a word by
        // the browser's find): show it.
        onScroll={cut ? () => onFull(true) : undefined}
        sx={cut ? { maxHeight: limit, overflow: 'hidden', maskImage: FADE } : undefined}>
        <Box ref={content} data-long-text sx={{ display: 'flow-root' }}>
          <RichTextView html={html} />
        </Box>
      </Box>
      {long && (
        <Box sx={{ display: 'flex', justifyContent: 'center', mt: 0.5 }}>
          <Button size="small" aria-expanded={full}
            onClick={(e) => {
              // The text around it may do something else when clicked (a description opens its editor).
              e.stopPropagation()
              onFull(!full)
              // Folded from its end: back to where it is now.
              if (full) requestAnimationFrame(() => box.current?.scrollIntoView?.({ block: 'nearest' }))
            }}>
            {full ? 'Show less' : `Show full ${what}`}
          </Button>
        </Box>
      )}
    </>
  )
}
