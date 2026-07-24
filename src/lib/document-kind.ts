import type { DocumentKind } from '@/lib/types'

function isImageFilename(name: string): boolean {
  return /\.(png|jpe?g|gif|svg|webp)$/i.test(name)
}

export function documentKindFromFilename(filename: string): DocumentKind {
  if (/\.(html?|shtml)$/i.test(filename)) return 'html'
  if (/\.(xml|xsd)$/i.test(filename)) return 'xml'
  if (/\.(txt|json)$/i.test(filename)) return 'text'
  if (isImageFilename(filename)) return 'image'
  return 'text'
}

/** True when content is HTML (e.g. Form 4 wrapper saved as `.xml`). */
export function looksLikeHtml(content: string): boolean {
  const head = content.trimStart().slice(0, 800)
  if (/^<\?xml\b/i.test(head)) return false
  if (/^<!DOCTYPE\s+html\b/i.test(head)) return true
  if (/^<html[\s>]/i.test(head)) return true
  return false
}

export function resolveDocumentKind(filename: string, content?: string): DocumentKind {
  const byExt = documentKindFromFilename(filename)
  if (!content) return byExt
  if (byExt === 'image' || byExt === 'text') return byExt
  if (byExt === 'html') return 'html'
  if (byExt === 'xml' || /\.(xml|xsd)$/i.test(filename)) {
    return looksLikeHtml(content) ? 'html' : 'xml'
  }
  if (looksLikeHtml(content)) return 'html'
  return byExt
}
