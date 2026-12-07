import { createContext, useContext } from 'react'
import type { CreateDefaults } from './CreateIssueDialog'

export interface LayoutActions {
  // Open the create dialog, optionally in a project, under a parent, in a place (the board, a cycle)…
  openCreate: (defaults?: CreateDefaults) => void
}

export const LayoutContext = createContext<LayoutActions>({ openCreate: () => {} })
export const useLayout = () => useContext(LayoutContext)
