// An issue's files, in the private `attachments` storage bucket: the file is
// stored under its issue (`<issue id>/<random>/<name>`), then a row names it
// (attachments_guard stamps who and takes size and type from the stored file).
// Storage's policies let whoever reads the issue read its files. Files from
// before (Google Drive) have only a link and open there.
import { supabase } from './supabase'
import { errorMessage } from './constants'
import type { Attachment } from './types'

const BUCKET = 'attachments'

// Mirrored by the bucket's file_size_limit (supabase/schema.sql).
export const ATTACHMENT_MAX_BYTES = 25 * 1024 * 1024

export const tooBig = (file: File) => `${file.name} is over 25 MB. Share it from elsewhere and link it in a comment instead.`

/** A storage key part from a file name (the row keeps the name as it was). */
export function storageName(name: string) {
  const clean = name.normalize('NFKD').replace(/[^\w.-]+/g, '_').replace(/^[._]+/, '').slice(-120)
  return clean || 'file'
}

/** A file on the issue; with a comment id, one added with that comment (your own). */
export async function uploadAttachment(issueId: string, file: File, commentId?: string): Promise<{ data: Attachment | null; error: string | null }> {
  const path = `${issueId}/${crypto.randomUUID()}/${storageName(file.name)}`
  const mime = file.type || 'application/octet-stream'
  const { error: stored } = await supabase.storage.from(BUCKET).upload(path, file, { contentType: mime })
  if (stored) return { data: null, error: `${file.name}: ${stored.message || 'the upload failed.'}` }
  const { data, error } = await supabase.from('attachments')
    .insert({ issue_id: issueId, file_name: file.name, mime_type: mime, size_bytes: file.size, storage_path: path, comment_id: commentId ?? null })
    .select().single()
  if (error || !data) {
    // Nothing names it: don't leave the file behind.
    await supabase.storage.from(BUCKET).remove([path])
    return { data: null, error: `${file.name}: ${errorMessage(error)}` }
  }
  return { data: data as Attachment, error: null }
}

/**
 * Uploads files one by one (with a comment id, as that comment's).
 * A file that fails doesn't stop the rest; each adds to the error.
 */
export async function uploadFiles(issueId: string, files: File[], commentId?: string, onEach?: (row: Attachment) => void) {
  const rows: Attachment[] = []
  const errors: string[] = []
  for (const file of files) {
    if (file.size > ATTACHMENT_MAX_BYTES) {
      errors.push(tooBig(file))
      continue
    }
    const { data, error } = await uploadAttachment(issueId, file, commentId)
    if (error || !data) errors.push(error ?? `${file.name}: the upload failed.`)
    else {
      rows.push(data)
      onEach?.(data)
    }
  }
  return { rows, error: errors.length ? errors.join(' ') : null }
}

/** The row first (its uploader or a manager), then the stored file, which may go once nothing names it. */
export async function deleteAttachment(attachment: Attachment): Promise<{ error: string | null }> {
  const { data, error } = await supabase.from('attachments').delete().eq('id', attachment.id).select('id')
  if (error) return { error: errorMessage(error) }
  if (!data?.length) return { error: 'Only the person who added it, or a project manager, can remove this file.' }
  if (attachment.storage_path) await supabase.storage.from(BUCKET).remove([attachment.storage_path])
  return { error: null }
}

/** The stored file's bytes; null for a Drive link, or when they can't be had. */
export async function attachmentBlob(attachment: Attachment) {
  if (!attachment.storage_path) return null
  const { data, error } = await supabase.storage.from(BUCKET).download(attachment.storage_path)
  return error || !data ? null : data
}

/** The stored file as an object URL (image thumbnails); null for a Drive link. */
export async function attachmentBlobUrl(attachment: Attachment) {
  const blob = await attachmentBlob(attachment)
  return blob && URL.createObjectURL(blob)
}

/** Saves the file to the device under its own name. */
export async function downloadAttachment(attachment: Attachment): Promise<string | null> {
  const url = await attachmentBlobUrl(attachment)
  if (!url) return "The file couldn't be downloaded. Try again."
  const link = document.createElement('a')
  link.href = url
  link.download = attachment.file_name
  link.click()
  // Once the browser has taken it.
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000)
  return null
}

/** Opens the file in a new tab: a short-lived signed link, or an old file's Drive link. */
export async function openAttachment(attachment: Attachment): Promise<string | null> {
  if (!attachment.storage_path) {
    if (attachment.web_view_link) window.open(attachment.web_view_link, '_blank', 'noopener')
    return null
  }
  // Opened before the await so the browser doesn't treat it as a pop-up.
  const tab = window.open('', '_blank')
  const { data, error } = await supabase.storage.from(BUCKET).createSignedUrl(attachment.storage_path, 300)
  if (error || !data) {
    tab?.close()
    return "The file couldn't be opened. Try again."
  }
  if (tab) {
    tab.opener = null
    tab.location.href = data.signedUrl
  } else window.location.href = data.signedUrl
  return null
}

export const isImage = (mime: string) => /^image\/(png|jpe?g|gif|webp|svg\+xml)$/.test(mime)

/** How the viewer shows a file; 'none' can only be downloaded. */
export type PreviewKind = 'image' | 'text' | 'csv' | 'pdf' | 'none'

/** By type, or by name where the type says little (a .csv or .md often comes as plain text or bytes). */
export function previewKind(file: Pick<Attachment, 'file_name' | 'mime_type'>): PreviewKind {
  const mime = file.mime_type.split(';')[0].trim().toLowerCase()
  const ext = file.file_name.toLowerCase().match(/\.([a-z0-9]+)$/)?.[1] ?? ''
  if (isImage(mime)) return 'image'
  if (mime === 'application/pdf' || ext === 'pdf') return 'pdf'
  if (mime === 'text/csv' || ext === 'csv') return 'csv'
  if (mime.startsWith('text/') || mime === 'application/json' || ['txt', 'md', 'markdown', 'log', 'json'].includes(ext)) return 'text'
  return 'none'
}
