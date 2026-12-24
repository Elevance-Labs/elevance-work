import { createContext, useContext } from 'react'
import type { CreateDefaults } from './CreateIssueDialog'

export interface LayoutActions {
  // Open the create dialog, optionally in a project, under a parent, in a place (the board, a cycle)…
  openCreate: (defaults?: CreateDefaults) => void
}

/**
 * A project's pages fill the screen and scroll below their tabs
 * (ProjectLayout). Not on a screen too short to share (a phone on its side):
 * there the whole page scrolls. Styles that depend on it go under this.
 */
export const FILLS_SCREEN = '@media (min-height: 500px)'

/** Space above a project's page. Inside what scrolls, so sticky parts reach the tabs. */
export const PAGE_GAP = 24

/**
 * A section's header, stuck at the top of a project's page while any of the
 * section is in view; the next one's pushes it out. The section around it
 * must not scroll by itself: `overflow: 'clip'`, never `hidden`.
 */
export const stickyHead = { position: 'sticky', top: 'var(--page-top)', zIndex: 2 } as const

export const LayoutContext = createContext<LayoutActions>({ openCreate: () => {} })
export const useLayout = () => useContext(LayoutContext)
