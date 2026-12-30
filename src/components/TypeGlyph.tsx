// The issue types' icons: one line-drawn set on a 16 × 16 grid, in the type's
// colour with nothing behind it, so each is whole at any size.
import type { ReactNode } from 'react'
import { Box, darken, getContrastRatio, lighten } from '@mui/material'
import type { IssueIcon } from '../lib/types'

const box = <rect x="2.75" y="2.75" width="10.5" height="10.5" rx="1.5" />

const GLYPHS: Record<IssueIcon, ReactNode> = {
  epic: <path d="M9 1.75 3.25 9H7.5L7 14.25 12.75 7H8.5Z" />,
  story: <path d="M11.25 2.75h-6.5a1 1 0 0 0-1 1v9.75L8 10.25l4.25 3.25V3.75a1 1 0 0 0-1-1Z" />,
  task: <>{box}<path d="m5.4 8.2 1.85 1.85 3.35-3.9" /></>,
  bug: (
    <path d="M5 6.5h6v3.75a3 3 0 0 1-6 0ZM5.75 6.5V5a2.25 2.25 0 0 1 4.5 0v1.5M8 9v4M5 7.5 2.75 6V4.25M11 7.5 13.25 6V4.25M5 9.75H2M11 9.75h3M5.5 11.75l-2.25 2M10.5 11.75l2.25 2" />
  ),
  subtask: (
    <>
      <rect x="2" y="2" width="4.75" height="4.75" rx="1" />
      <rect x="9.25" y="9.25" width="4.75" height="4.75" rx="1" />
      <path d="M4.375 6.75v3.375a1.5 1.5 0 0 0 1.5 1.5H9.25" />
    </>
  ),
  spike: <path d="M5.75 2h4.5M6.6 2v4.2l-3.55 6.2A1.07 1.07 0 0 0 4 14h8a1.07 1.07 0 0 0 .95-1.6L9.4 6.2V2M4.9 10h6.2" />,
  improvement: <>{box}<path d="M8 5.4v5.2M5.4 8h5.2" /></>,
  feature: <path d="m8 2 1.8 3.75 4.1.55-3 2.85.75 4.1L8 11.25l-3.65 2 .75-4.1-3-2.85 4.1-.55Z" />,
  code: <path d="M4.9 4.6 1.5 8l3.4 3.4M11.1 4.6 14.5 8l-3.4 3.4M9.2 3.2 6.8 12.8" />,
}

/** WCAG's least contrast for a graphic. */
const MIN_CONTRAST = 3
const legible = new Map<string, string>()

/** The type's colour, moved only as far as thin lines need to be seen on `paper`. */
function lineColor(color: string, paper: string, dark: boolean): string {
  const key = `${color} ${paper}`
  let found = legible.get(key)
  if (!found) {
    found = color
    for (let by = 0.05; by < 1 && getContrastRatio(found, paper) < MIN_CONTRAST; by += 0.05) {
      found = dark ? lighten(color, by) : darken(color, by)
    }
    legible.set(key, found)
  }
  return found
}

/** Takes the rest of its props from `TypeIcon`'s tooltip. */
export function TypeGlyph({ icon, color, size, ...rest }: { icon: IssueIcon; color: string; size: number; 'aria-label': string }) {
  return (
    <Box
      component="svg"
      role="img"
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
      {...rest}
      sx={(t) => ({
        display: 'inline-block',
        verticalAlign: 'middle',
        flexShrink: 0,
        width: size,
        height: size,
        color: lineColor(color, t.palette.background.paper, t.palette.mode === 'dark'),
      })}
    >
      {/* An icon a later build added is drawn as a task. */}
      {GLYPHS[icon] ?? GLYPHS.task}
    </Box>
  )
}
