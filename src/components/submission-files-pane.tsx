import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import {
  AlertCircle,
  ChevronDown,
  ChevronRight,
  File,
  FileCode,
  FileImage,
  FileText,
  FilterX,
  FolderOpen,
  Inbox,
} from 'lucide-react'
import { api } from '@/lib/api'
import { mockSubmissionFiles } from '@/lib/mock-data'
import type { Filing, SubmissionFile } from '@/lib/types'
import { cn } from '@/lib/utils'
import { PaneEmptyState } from '@/components/pane-empty-state'
import { PaneLoading } from '@/components/pane-loading'

type FileGroup = {
  id: string
  label: string
  files: SubmissionFile[]
}

type SubmissionFilesPaneProps = {
  filing: Filing | null
  activeFile: string | null
  usingMock: boolean
  fileQuery: string
  onFileQueryChange: (value: string) => void
  onSelectFile: (filename: string) => void
}

function formatSize(bytes: number | null): string {
  if (bytes == null) return ''
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

function fileIcon(name: string) {
  if (/\.(png|jpe?g|gif|svg|webp)$/i.test(name)) {
    return FileImage
  }
  if (/\.(xml|xsd|json)$/i.test(name)) {
    return FileCode
  }
  if (/\.(html?|shtml|txt)$/i.test(name)) {
    return FileText
  }
  return File
}

function groupFiles(files: SubmissionFile[]): FileGroup[] {
  const primary = files.filter((f) => f.is_primary)
  const rest = files.filter((f) => !f.is_primary)

  const exhibits: SubmissionFile[] = []
  const data: SubmissionFile[] = []
  const images: SubmissionFile[] = []
  const other: SubmissionFile[] = []

  for (const file of rest) {
    const lower = file.name.toLowerCase()
    const type = file.type?.toUpperCase() ?? ''
    if (type.startsWith('EX-') || /^exhibit|^ex\d/.test(lower)) {
      exhibits.push(file)
    } else if (/\.(xml|xsd|json)$/i.test(lower)) {
      data.push(file)
    } else if (/\.(png|jpe?g|gif|svg|webp)$/i.test(lower)) {
      images.push(file)
    } else {
      other.push(file)
    }
  }

  const groups: FileGroup[] = []
  if (primary.length) {
    groups.push({ id: 'primary', label: 'Primary', files: primary })
  }
  if (exhibits.length) {
    groups.push({ id: 'exhibits', label: 'Exhibits', files: exhibits })
  }
  if (data.length) {
    groups.push({ id: 'data', label: 'Data', files: data })
  }
  if (images.length) {
    groups.push({ id: 'images', label: 'Images', files: images })
  }
  if (other.length) {
    groups.push({ id: 'other', label: 'Other', files: other })
  }
  return groups
}

export function SubmissionFilesPane({
  filing,
  activeFile,
  usingMock,
  fileQuery,
  onFileQueryChange,
  onSelectFile,
}: SubmissionFilesPaneProps) {
  const filterRef = useRef<HTMLInputElement>(null)
  const [files, setFiles] = useState<SubmissionFile[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [expandedGroups, setExpandedGroups] = useState<Set<string>>(
    () => new Set(['primary', 'exhibits', 'data', 'other']),
  )

  useEffect(() => {
    if (!filing) {
      setFiles([])
      setError(null)
      return
    }

    if (usingMock) {
      setFiles(mockSubmissionFiles(filing))
      setError(null)
      return
    }

    let cancelled = false
    setLoading(true)
    setError(null)

    api<{ files: SubmissionFile[] }>(
      `/api/filings/${encodeURIComponent(filing.accession)}/files`,
    )
      .then((res) => {
        if (!cancelled) setFiles(res.files)
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : String(err))
          setFiles([])
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })

    return () => {
      cancelled = true
    }
  }, [filing?.accession, usingMock])

  const groups = useMemo(() => {
    const all = groupFiles(files)
    const needle = fileQuery.trim().toLowerCase()
    if (!needle) return all
    return all
      .map((group) => ({
        ...group,
        files: group.files.filter((file) => file.name.toLowerCase().includes(needle)),
      }))
      .filter((group) => group.files.length > 0)
  }, [files, fileQuery])
  const selected = activeFile ?? filing?.primary_document ?? null

  function toggleGroup(id: string) {
    setExpandedGroups((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  if (!filing) {
    return (
      <FilesScrollArea>
        <PaneEmptyState
          icon={FolderOpen}
          title="No filing selected"
          hint="Choose a filing to browse submission files."
        />
      </FilesScrollArea>
    )
  }

  if (loading) {
    return (
      <FilesScrollArea>
        <PaneLoading label="Loading file index…" />
      </FilesScrollArea>
    )
  }

  if (error) {
    return (
      <FilesScrollArea>
        <PaneEmptyState
          icon={AlertCircle}
          title="Could not load files"
          hint={error}
        />
      </FilesScrollArea>
    )
  }

  if (!groups.length) {
    return (
      <>
        <FileFilterInput
          filterRef={filterRef}
          fileQuery={fileQuery}
          onFileQueryChange={onFileQueryChange}
        />
        <FilesScrollArea>
          <PaneEmptyState
            icon={fileQuery.trim() ? FilterX : Inbox}
            title={fileQuery.trim() ? 'No matching files' : 'No files found'}
            hint={
              fileQuery.trim()
                ? 'Clear the filter or try another term.'
                : 'This submission has no indexed files.'
            }
          />
        </FilesScrollArea>
      </>
    )
  }

  return (
    <>
      <FileFilterInput
        filterRef={filterRef}
        fileQuery={fileQuery}
        onFileQueryChange={onFileQueryChange}
      />
      <FilesScrollArea>
      {groups.map((group) => {
        const expanded = expandedGroups.has(group.id)
        const isSinglePrimary = group.id === 'primary' && group.files.length === 1

        if (isSinglePrimary) {
          const file = group.files[0]
          return (
            <FileRow
              key={file.name}
              file={file}
              selected={selected === file.name}
              onSelect={() => onSelectFile(file.name)}
              showPrimaryBadge
            />
          )
        }

        return (
          <div key={group.id}>
            <button
              type="button"
              className="pane-tree-toggle"
              onClick={() => toggleGroup(group.id)}
            >
              {expanded ? (
                <ChevronDown className="size-3 shrink-0 text-tape" />
              ) : (
                <ChevronRight className="size-3 shrink-0 text-muted-foreground" />
              )}
              <span className="font-mono text-[12px] font-medium text-cold">{group.label}</span>
              <span className="ml-auto font-mono text-[11px] text-muted-foreground tabular-nums">
                {group.files.length}
              </span>
            </button>
            {expanded
              ? group.files.map((file) => (
                  <FileRow
                    key={file.name}
                    file={file}
                    selected={selected === file.name}
                    onSelect={() => onSelectFile(file.name)}
                    showPrimaryBadge={file.is_primary}
                    indented
                  />
                ))
              : null}
          </div>
        )
      })}
      </FilesScrollArea>
    </>
  )
}

function FileFilterInput({
  filterRef,
  fileQuery,
  onFileQueryChange,
}: {
  filterRef: React.RefObject<HTMLInputElement | null>
  fileQuery: string
  onFileQueryChange: (value: string) => void
}) {
  return (
    <div className="flex h-9 shrink-0 items-center px-3 pb-1 pt-1">
      <input
        ref={filterRef}
        className="pane-input"
        value={fileQuery}
        onChange={(e) => onFileQueryChange(e.target.value)}
        placeholder="Filter files…"
        aria-label="Filter submission files"
      />
    </div>
  )
}

function FilesScrollArea({ children }: { children: ReactNode }) {
  return (
    <div className="min-h-0 flex-1 overflow-auto text-[13px]">
      {children}
    </div>
  )
}

function FileRow({
  file,
  selected,
  onSelect,
  showPrimaryBadge,
  indented,
}: {
  file: SubmissionFile
  selected: boolean
  onSelect: () => void
  showPrimaryBadge?: boolean
  indented?: boolean
}) {
  const Icon = fileIcon(file.name)
  const size = formatSize(file.size)

  return (
    <button
      type="button"
      className={cn(
        'pane-row-hover flex w-full items-start gap-1.5 rounded-md py-1.5 pr-2 text-left',
        indented ? 'pl-5' : 'pl-2.5',
        selected && 'pane-row-selected',
      )}
      onClick={onSelect}
      title={file.description ?? file.name}
    >
      <Icon
        className={cn(
          'mt-0.5 size-3 shrink-0',
          selected ? 'text-tape' : 'text-muted-foreground',
        )}
        aria-hidden
      />
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-1.5">
          <span
            className={cn(
              'block truncate font-mono text-[12px] leading-snug',
              selected ? 'text-tape' : 'text-foreground',
            )}
          >
            {file.name}
          </span>
          {showPrimaryBadge ? (
            <span className="pane-badge shrink-0 px-1 py-px text-[9px]">Primary</span>
          ) : null}
        </span>
        <span className="flex gap-2 font-mono text-[10px] text-muted-foreground">
          {file.type ? <span>{file.type}</span> : null}
          {size ? <span className="tabular-nums">{size}</span> : null}
        </span>
      </span>
    </button>
  )
}
