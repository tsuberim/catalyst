import {
  Children,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent,
  type ReactNode,
} from 'react'
import { cn } from '@/lib/utils'

const MIN_INFO = 160
const MIN_FILINGS = 160
const MIN_CENTER = 240
const MIN_RIGHT = 200
const COLLAPSED = 32
const HANDLE_W = 4
const DEFAULT_INFO_RATIO = 0.16
const DEFAULT_FILINGS_RATIO = 0.18
const DEFAULT_RIGHT_RATIO = 0.28
const STORAGE_KEY = 'catalyst-panel-widths'

type Ratios = { infoRatio: number; filingsRatio: number; rightRatio: number }

function clamp(n: number, min: number, max: number) {
  return Math.max(min, Math.min(max, n))
}

function loadRatios(): Ratios {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) {
      return {
        infoRatio: DEFAULT_INFO_RATIO,
        filingsRatio: DEFAULT_FILINGS_RATIO,
        rightRatio: DEFAULT_RIGHT_RATIO,
      }
    }
    const parsed = JSON.parse(raw) as Partial<
      Ratios & { leftRatio?: number; infoRatio?: number; filingsRatio?: number }
    >
    return {
      infoRatio: parsed.infoRatio ?? parsed.leftRatio ?? DEFAULT_INFO_RATIO,
      filingsRatio: parsed.filingsRatio ?? DEFAULT_FILINGS_RATIO,
      rightRatio: parsed.rightRatio ?? DEFAULT_RIGHT_RATIO,
    }
  } catch {
    return {
      infoRatio: DEFAULT_INFO_RATIO,
      filingsRatio: DEFAULT_FILINGS_RATIO,
      rightRatio: DEFAULT_RIGHT_RATIO,
    }
  }
}

function saveRatios(ratios: Ratios) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(ratios))
  } catch {
    /* ignore quota errors */
  }
}

function computeWidths(
  containerW: number,
  ratios: Ratios,
  infoCollapsed: boolean,
  rightCollapsed: boolean,
) {
  const handleCount = (infoCollapsed ? 0 : 1) + 1 + (rightCollapsed ? 0 : 1)
  const handleSpace = handleCount * HANDLE_W
  const infoW = infoCollapsed ? COLLAPSED : Math.round(containerW * ratios.infoRatio)
  const rightW = rightCollapsed ? COLLAPSED : Math.round(containerW * ratios.rightRatio)
  const filingsW = Math.round(containerW * ratios.filingsRatio)

  const maxFilings =
    containerW - handleSpace - (infoCollapsed ? COLLAPSED : infoW) - rightW - MIN_CENTER
  const clampedFilings = clamp(filingsW, MIN_FILINGS, Math.max(MIN_FILINGS, maxFilings))

  const maxInfo = infoCollapsed
    ? COLLAPSED
    : clamp(
        infoW,
        MIN_INFO,
        Math.max(
          MIN_INFO,
          containerW - handleSpace - clampedFilings - rightW - MIN_CENTER,
        ),
      )

  const maxRight = rightCollapsed
    ? COLLAPSED
    : clamp(
        rightW,
        MIN_RIGHT,
        Math.max(
          MIN_RIGHT,
          containerW - handleSpace - (infoCollapsed ? COLLAPSED : maxInfo) - clampedFilings - MIN_CENTER,
        ),
      )

  return { infoW: maxInfo, filingsW: clampedFilings, rightW: maxRight }
}

type ResizablePanelsProps = {
  children: ReactNode
  companyCollapsed?: boolean
  xbrlCollapsed?: boolean
  className?: string
}

function ResizeHandle({ onMouseDown }: { onMouseDown: (e: MouseEvent) => void }) {
  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label="Resize panel"
      className="resize-handle shrink-0"
      onMouseDown={onMouseDown}
    />
  )
}

export function ResizablePanels({
  children,
  companyCollapsed = true,
  xbrlCollapsed = false,
  className,
}: ResizablePanelsProps) {
  const panels = Children.toArray(children)
  const [info, filings, report, xbrl] = panels

  const containerRef = useRef<HTMLDivElement>(null)
  const ratiosRef = useRef<Ratios>(loadRatios())
  const [ratios, setRatios] = useState<Ratios>(() => ratiosRef.current)
  const [containerW, setContainerW] = useState(0)
  const [resizable, setResizable] = useState(false)

  useEffect(() => {
    ratiosRef.current = ratios
  }, [ratios])

  useEffect(() => {
    const mq = window.matchMedia('(min-width: 1024px)')
    const update = () => setResizable(mq.matches)
    update()
    mq.addEventListener('change', update)
    return () => mq.removeEventListener('change', update)
  }, [])

  useEffect(() => {
    const el = containerRef.current
    if (!el) return
    const ro = new ResizeObserver(([entry]) => {
      setContainerW(entry.contentRect.width)
    })
    ro.observe(el)
    setContainerW(el.clientWidth)
    return () => ro.disconnect()
  }, [resizable])

  const { infoW, filingsW, rightW } = useMemo(
    () =>
      containerW > 0
        ? computeWidths(containerW, ratios, companyCollapsed, xbrlCollapsed)
        : {
            infoW: companyCollapsed ? COLLAPSED : MIN_INFO,
            filingsW: MIN_FILINGS,
            rightW: xbrlCollapsed ? COLLAPSED : MIN_RIGHT,
          },
    [containerW, ratios, companyCollapsed, xbrlCollapsed],
  )

  const startDrag = useCallback(
    (side: 'info' | 'filings' | 'right') => (e: MouseEvent) => {
      e.preventDefault()
      const startX = e.clientX
      const startRatios = ratiosRef.current
      const startWidths = computeWidths(
        containerW,
        startRatios,
        companyCollapsed,
        xbrlCollapsed,
      )

      document.body.classList.add('is-resizing')
      document.body.style.cursor = 'col-resize'
      document.body.style.userSelect = 'none'

      const onMove = (ev: globalThis.MouseEvent) => {
        const dx = ev.clientX - startX
        const handleCount =
          (companyCollapsed ? 0 : 1) + 1 + (xbrlCollapsed ? 0 : 1)
        const handleSpace = handleCount * HANDLE_W

        if (side === 'info' && !companyCollapsed) {
          const newInfo = clamp(
            startWidths.infoW + dx,
            MIN_INFO,
            containerW -
              handleSpace -
              startWidths.filingsW -
              startWidths.rightW -
              MIN_CENTER,
          )
          setRatios((prev) => ({ ...prev, infoRatio: newInfo / containerW }))
        } else if (side === 'filings') {
          const newFilings = clamp(
            startWidths.filingsW + dx,
            MIN_FILINGS,
            containerW -
              handleSpace -
              startWidths.infoW -
              startWidths.rightW -
              MIN_CENTER,
          )
          setRatios((prev) => ({ ...prev, filingsRatio: newFilings / containerW }))
        } else if (side === 'right' && !xbrlCollapsed) {
          const newRight = clamp(
            startWidths.rightW - dx,
            MIN_RIGHT,
            containerW -
              handleSpace -
              startWidths.infoW -
              startWidths.filingsW -
              MIN_CENTER,
          )
          setRatios((prev) => ({ ...prev, rightRatio: newRight / containerW }))
        }
      }

      const onUp = () => {
        document.body.classList.remove('is-resizing')
        document.body.style.cursor = ''
        document.body.style.userSelect = ''
        document.removeEventListener('mousemove', onMove)
        document.removeEventListener('mouseup', onUp)
        saveRatios(ratiosRef.current)
      }

      document.addEventListener('mousemove', onMove)
      document.addEventListener('mouseup', onUp)
    },
    [containerW, companyCollapsed, xbrlCollapsed],
  )

  if (!resizable) {
    return (
      <div className={cn('flex min-h-0 flex-1 flex-col', className)}>
        {info}
        {filings}
        {report}
        {xbrl}
      </div>
    )
  }

  return (
    <div ref={containerRef} className={cn('flex min-h-0 flex-1', className)}>
      <div
        className="flex h-full min-h-0 shrink-0 flex-col overflow-hidden"
        style={{ width: infoW }}
      >
        {info}
      </div>
      {!companyCollapsed ? <ResizeHandle onMouseDown={startDrag('info')} /> : null}
      <div
        className="flex h-full min-h-0 shrink-0 flex-col overflow-hidden"
        style={{ width: filingsW }}
      >
        {filings}
      </div>
      <ResizeHandle onMouseDown={startDrag('filings')} />
      <div className="flex h-full min-h-0 min-w-0 flex-1 flex-col overflow-hidden">{report}</div>
      {!xbrlCollapsed ? (
        <>
          <ResizeHandle onMouseDown={startDrag('right')} />
          <div
            className="flex h-full min-h-0 shrink-0 flex-col overflow-hidden"
            style={{ width: rightW }}
          >
            {xbrl}
          </div>
        </>
      ) : (
        <div
          className="flex h-full min-h-0 shrink-0 flex-col overflow-hidden"
          style={{ width: COLLAPSED }}
        >
          {xbrl}
        </div>
      )}
    </div>
  )
}
