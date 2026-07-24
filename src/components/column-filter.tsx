import {
  forwardRef,
  type ButtonHTMLAttributes,
  type ReactNode,
  type SelectHTMLAttributes,
} from 'react'
import { ChevronDown } from 'lucide-react'
import { cn } from '@/lib/utils'

const columnFilterValueClass =
  'font-mono text-[11px] leading-none text-foreground/75 transition-colors hover:text-foreground focus-visible:text-foreground'

export const columnFilterSelectClass = cn(
  columnFilterValueClass,
  'h-5 max-w-[3.25rem] min-w-0 shrink-0 cursor-pointer appearance-none bg-transparent py-0 pl-0 pr-3 outline-none',
)

export const columnFilterTriggerClass = cn(
  columnFilterValueClass,
  'inline-flex h-5 max-w-[3.25rem] min-w-0 shrink-0 items-center gap-0.5 rounded-sm py-0 outline-none focus-visible:ring-1 focus-visible:ring-tape/25',
)

type ColumnFilterProps = {
  label: string
  first?: boolean
  children: ReactNode
}

export function ColumnFilter({ label, first, children }: ColumnFilterProps) {
  return (
    <th className={cn('px-2 py-1 font-normal normal-case', first && 'pl-3')}>
      <div className="flex items-center gap-1 whitespace-nowrap">
        <span className="text-[10px] tracking-wide text-muted-foreground/55">{label}</span>
        <span className="text-[10px] text-muted-foreground/25 select-none" aria-hidden>
          ·
        </span>
        {children}
      </div>
    </th>
  )
}

type ColumnFilterSelectProps = SelectHTMLAttributes<HTMLSelectElement> & {
  active?: boolean
}

export function ColumnFilterSelect({
  active,
  className,
  children,
  ...props
}: ColumnFilterSelectProps) {
  return (
    <span className="relative inline-flex items-center">
      <select
        className={cn(columnFilterSelectClass, active && 'text-tape hover:text-tape', className)}
        {...props}
      >
        {children}
      </select>
      <ChevronDown
        className="pointer-events-none absolute right-0 size-2.5 shrink-0 opacity-40"
        aria-hidden
      />
    </span>
  )
}

type ColumnFilterTriggerProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  active?: boolean
  open?: boolean
  label: string
}

export const ColumnFilterTrigger = forwardRef<HTMLButtonElement, ColumnFilterTriggerProps>(
  function ColumnFilterTrigger({ active, open, label, onClick, className, ...props }, ref) {
    return (
      <button
        ref={ref}
        type="button"
        onClick={onClick}
        className={cn(
          columnFilterTriggerClass,
          active && 'text-tape hover:text-tape',
          className,
        )}
        {...props}
      >
        <span className="truncate">{label}</span>
        <ChevronDown
          className={cn('size-2.5 shrink-0 opacity-40 transition-transform', open && 'rotate-180')}
          aria-hidden
        />
      </button>
    )
  },
)
