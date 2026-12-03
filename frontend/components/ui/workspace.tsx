import type { ComponentPropsWithoutRef, ReactNode } from 'react'
import { cn } from '@/lib/utils'

export function PageHeading({ title, description, actions, className }: {
    title: ReactNode
    description?: ReactNode
    actions?: ReactNode
    className?: string
}) {
    return (
        <header className={cn('workspace-heading', className)}>
            <div className="min-w-0">
                <h1 className="workspace-title">{title}</h1>
                {description && <p className="workspace-description">{description}</p>}
            </div>
            {actions && <div className="flex flex-wrap items-center gap-2 shrink-0">{actions}</div>}
        </header>
    )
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
