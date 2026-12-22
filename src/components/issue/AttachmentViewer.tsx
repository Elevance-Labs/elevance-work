// A file over the issue: images, text (Markdown as written), CSV as a table
// and PDF (the browser's own viewer); anything else says it has no preview.
// Every file can be downloaded, and the arrows go through the issue's files.
import { useEffect, useState, type ReactNode } from 'react'
import {
  Alert,
  Box,
  Button,
  Dialog,
  DialogContent,
  IconButton,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableRow,
  Tooltip,
  Typography,
  useMediaQuery,
  useTheme,
} from '@mui/material'
import ChevronLeftIcon from '@mui/icons-material/ChevronLeft'
import ChevronRightIcon from '@mui/icons-material/ChevronRight'
import CloseIcon from '@mui/icons-material/Close'
import DownloadIcon from '@mui/icons-material/FileDownloadOutlined'
import InsertDriveFileOutlinedIcon from '@mui/icons-material/InsertDriveFileOutlined'
import OpenInNewIcon from '@mui/icons-material/OpenInNew'
import { attachmentBlob, downloadAttachment, openAttachment, previewKind } from '../../lib/attachments'
import { formatBytes } from '../../lib/constants'
import { parseDelimited } from '../../lib/testCases'
import type { Attachment } from '../../lib/types'
import { Loading } from '../common'

// Past these a file is shown in part: the rest is a download away.
const MAX_CHARS = 500_000
const MAX_ROWS = 1000

type Loaded = { id: string; url?: string; text?: string; failed?: boolean }

function CsvTable({ text }: { text: string }) {
  const [head = [], ...rows] = parseDelimited(text, ',')
  return (
    <Table size="small" stickyHeader>
      <TableHead>
        <TableRow>{head.map((c, i) => <TableCell key={i} sx={{ fontWeight: 600 }}>{c}</TableCell>)}</TableRow>
      </TableHead>
      <TableBody>
        {rows.slice(0, MAX_ROWS).map((r, i) => (
          <TableRow key={i}>{r.map((c, j) => <TableCell key={j} sx={{ whiteSpace: 'pre-wrap', verticalAlign: 'top' }}>{c}</TableCell>)}</TableRow>
        ))}
      </TableBody>
      {rows.length > MAX_ROWS && (
        <caption>The first {MAX_ROWS} of {rows.length} rows. Download the file for all of it.</caption>
      )}
    </Table>
  )
}

export default function AttachmentViewer({ files, openId, onOpen, onClose }: {
  files: Attachment[]
  // The file shown; null when closed.
  openId: string | null
  onOpen: (id: string) => void
  onClose: () => void
}) {
  const theme = useTheme()
  const phone = useMediaQuery(theme.breakpoints.down('sm'))
  const [loaded, setLoaded] = useState<Loaded | null>(null)
  const [error, setError] = useState<string | null>(null)
  const at = files.findIndex((f) => f.id === openId)
  const file = at < 0 ? null : files[at]
  const kind = file && previewKind(file)

  useEffect(() => {
    if (!file || !kind || kind === 'none') return
    let gone = false
    let url: string | undefined
    attachmentBlob(file).then(async (blob) => {
      const next: Loaded = { id: file.id }
      if (!blob) next.failed = true
      else if (kind === 'text' || kind === 'csv') next.text = await blob.text()
      // The type is ours, not the file's: what claims to be a PDF is only ever read as one.
      else url = next.url = URL.createObjectURL(kind === 'pdf' ? new Blob([blob], { type: 'application/pdf' }) : blob)
      if (!gone) setLoaded(next)
      else if (url) URL.revokeObjectURL(url)
    })
    return () => {
      gone = true
      setLoaded(null)
      if (url) URL.revokeObjectURL(url)
    }
  }, [file, kind])

  const step = (by: number) => {
    setError(null)
    onOpen(files[(at + by + files.length) % files.length].id)
  }
  const download = async () => file && setError(await downloadAttachment(file))
  const shown = loaded && loaded.id === file?.id ? loaded : null

  let body: ReactNode = null
  if (file && (kind === 'none' || shown?.failed)) {
    body = (
      <Stack spacing={1.5} data-preview="none" sx={{ m: 'auto', p: 4, alignItems: 'center', textAlign: 'center' }}>
        <InsertDriveFileOutlinedIcon sx={{ fontSize: 56, color: 'text.secondary' }} />
        <Typography>{shown?.failed ? "The file couldn't be loaded." : 'No preview for this kind of file.'}</Typography>
        <Button variant="contained" startIcon={<DownloadIcon />} onClick={download}>Download</Button>
      </Stack>
    )
  } else if (file && !shown) body = <Loading minHeight={240} />
  else if (kind === 'image') {
    body = <Box component="img" data-preview="image" src={shown?.url} alt={file?.file_name}
      sx={{ m: 'auto', maxWidth: '100%', maxHeight: '100%', objectFit: 'contain', display: 'block' }} />
  } else if (kind === 'pdf') {
    body = <Box component="iframe" data-preview="pdf" src={shown?.url} title={file?.file_name} sx={{ flexGrow: 1, border: 0 }} />
  } else if (shown?.text !== undefined) {
    const cut = shown.text.length > MAX_CHARS
    const text = shown.text.slice(0, MAX_CHARS)
    body = (
      <Box data-preview={kind} sx={{ flexGrow: 1, minWidth: 0, overflow: 'auto', bgcolor: 'background.paper' }}>
        {cut && <Alert severity="info">Only the start of this file is shown. Download it for all of it.</Alert>}
        {kind === 'csv' ? <CsvTable text={text} /> : (
          <Box component="pre" sx={{ m: 0, p: 2, fontFamily: 'monospace', fontSize: 13, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{text}</Box>
        )}
      </Box>
    )
  }

  return (
    <Dialog open={!!file} onClose={onClose} fullWidth maxWidth="xl" fullScreen={phone}
      transitionDuration={{ exit: 0 }}
      onKeyDown={(e) => {
        // Text keeps the arrows for itself (scrolling).
        if (files.length < 2 || kind === 'text' || kind === 'csv') return
        if (e.key === 'ArrowLeft') step(-1)
        if (e.key === 'ArrowRight') step(1)
      }}
      slotProps={{ paper: { 'aria-label': file?.file_name, sx: { height: phone ? '100%' : '90vh' } } }}>
      <Stack direction="row" spacing={0.5} sx={{ alignItems: 'center', pl: 2, pr: 1, py: 1, pt: phone ? 'calc(8px + env(safe-area-inset-top, 0px))' : 1, borderBottom: 1, borderColor: 'divider' }}>
        <Box sx={{ flexGrow: 1, minWidth: 0 }}>
          <Typography variant="subtitle2" noWrap>{file?.file_name}</Typography>
          <Typography variant="caption" sx={{ color: 'text.secondary' }}>
            {formatBytes(file?.size_bytes ?? 0)}{files.length > 1 && ` · ${at + 1} of ${files.length}`}
          </Typography>
        </Box>
        {files.length > 1 && (
          <>
            <Tooltip title="Previous file"><IconButton aria-label="Previous file" onClick={() => step(-1)}><ChevronLeftIcon /></IconButton></Tooltip>
            <Tooltip title="Next file"><IconButton aria-label="Next file" onClick={() => step(1)}><ChevronRightIcon /></IconButton></Tooltip>
          </>
        )}
        {/* Phones draw a PDF only in a tab of its own. */}
        {file && kind === 'pdf' && (
          <Tooltip title="Open in a new tab">
            <IconButton aria-label="Open in a new tab" onClick={async () => setError(await openAttachment(file))}><OpenInNewIcon /></IconButton>
          </Tooltip>
        )}
        <Tooltip title="Download"><IconButton aria-label="Download" onClick={download}><DownloadIcon /></IconButton></Tooltip>
        <IconButton aria-label="Close the file" onClick={onClose}><CloseIcon /></IconButton>
      </Stack>
      {error && <Alert severity="error" onClose={() => setError(null)}>{error}</Alert>}
      <DialogContent sx={{ p: 0, display: 'flex', minHeight: 0, overflow: 'hidden', bgcolor: 'background.muted' }}>{body}</DialogContent>
    </Dialog>
  )
}
