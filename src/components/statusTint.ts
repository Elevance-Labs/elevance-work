// A status's colours by its category: a lozenge in a list, or the whole
// Status field of an issue.
import type { Theme } from '@mui/material'
import type { StatusCategory } from '../lib/types'

/** Each category's tint, light and dark. */
export const STATUS_TINT = {
  todo: (t: Theme) => ({ bgcolor: 'grey.200', color: 'grey.800', ...t.applyStyles('dark', { bgcolor: 'grey.800', color: 'grey.300' }) }),
  in_progress: (t: Theme) => ({ bgcolor: '#e9f2ff', color: '#0055cc', ...t.applyStyles('dark', { bgcolor: '#09326c', color: '#cce0ff' }) }),
  done: (t: Theme) => ({ bgcolor: '#dcfff1', color: '#216e4e', ...t.applyStyles('dark', { bgcolor: '#164b35', color: '#baf3db' }) }),
}

const quiet = { bgcolor: 'transparent', color: 'text.secondary' }

/**
 * The Status select as the status itself: filled with its colour, its name in
 * it. The label is kept for screen readers only. null: open work waiting
 * without a status, so without a colour, outlined.
 */
export const statusFieldSx = (category: StatusCategory | null) => ({
  '& .MuiInputLabel-root': { position: 'absolute', width: '1px', height: '1px', overflow: 'hidden', clipPath: 'inset(50%)', whiteSpace: 'nowrap' },
  '& legend': { display: 'none' },
  // Disabled (who can't change it) it reads the same, without the arrow.
  '& .MuiOutlinedInput-root, & .MuiOutlinedInput-root.Mui-disabled': category ? STATUS_TINT[category] : quiet,
  '& .MuiSelect-select': { fontSize: 13, fontWeight: 700, textTransform: 'uppercase', letterSpacing: 0.3 },
  '& .MuiSelect-select.Mui-disabled': { WebkitTextFillColor: 'currentcolor' },
  '& .MuiSelect-icon': { color: 'inherit' },
  '& .MuiSelect-icon.Mui-disabled': { display: 'none' },
  '& .MuiOutlinedInput-notchedOutline': { top: 0 },
  ...(category && {
    // To do's grey is close to a dark dialog's: outlined a little.
    '& .MuiOutlinedInput-root .MuiOutlinedInput-notchedOutline': { borderColor: 'currentcolor', opacity: category === 'todo' ? 0.25 : 0 },
    '& .MuiOutlinedInput-root:hover:not(.Mui-disabled) .MuiOutlinedInput-notchedOutline': { borderColor: 'currentcolor', opacity: 0.4 },
    '& .MuiOutlinedInput-root.Mui-focused .MuiOutlinedInput-notchedOutline': { borderColor: 'currentcolor', opacity: 0.8 },
  }),
})
