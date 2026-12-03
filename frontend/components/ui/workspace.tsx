import type { ComponentPropsWithoutRef, ReactNode } from 'react'
import { cn } from '@/lib/utils'
import { Button, type ButtonProps } from './button'

export function PageHeading({ title, description, actions, className }: {
    title: ReactNode
    description?: ReactNode
    actions?: ReactNode
    className?: string
}) {
    return (
        <header className={cn('min-w-0', className)}>
            <div className="flex min-h-11 flex-wrap items-center justify-between gap-3">
                <h1 className="workspace-title min-w-0">{title}</h1>
                {actions && <div className="flex flex-wrap items-center justify-end gap-2 ml-auto">{actions}</div>}
            </div>
            {description && <p className="workspace-description">{description}</p>}
        </header>
    )
}

// All page-level actions share one height, typography and theme-dependent shape.
export function PageAction({ children, ...props }: Omit<ButtonProps, 'className' | 'size'>) {
    return <Button {...props} size="default" className="h-11 min-h-11 gap-2 shrink-0 px-4 py-0 font-bold normal-case tracking-normal">{children}</Button>
}

export function WorkspacePanel({ className, ...props }: ComponentPropsWithoutRef<'div'>) {
    return <div className={cn('workspace-panel', className)} {...props} />
}

export function FilterGroup({ className, ...props }: ComponentPropsWithoutRef<'div'>) {
    return <div className={cn('workspace-filter-group', className)} {...props} />
}

export function WorkspaceInput({ className, ...props }: ComponentPropsWithoutRef<'input'>) {
    return <input className={cn('workspace-control', className)} {...props} />
}

export function WorkspaceSelect({ className, ...props }: ComponentPropsWithoutRef<'select'>) {
    return <select className={cn('workspace-control', className)} {...props} />
}

export function WorkspaceTable({ className, ...props }: ComponentPropsWithoutRef<'table'>) {
    return <table className={cn('workspace-table', className)} {...props} />
}

export function StatTile({ label, value, icon }: { label: ReactNode; value: ReactNode; icon?: ReactNode }) {
    return (
        <div className="workspace-stat">
            {icon && <span className="shrink-0 text-primary-text">{icon}</span>}
            <span className="truncate text-muted-foreground">{label}</span>
            <strong className="ml-auto shrink-0 tabular-nums">{value}</strong>
        </div>
    )
}
