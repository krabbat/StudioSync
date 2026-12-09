'use client'

import type { ComponentPropsWithoutRef, ReactNode } from 'react'
import Link from 'next/link'
import { ArrowLeft } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { cn } from '@/lib/utils'

type Appearance = { children?: ReactNode; iconOnly?: boolean; labelClassName?: string }
const rootClass = 'group inline-flex items-center gap-2 shrink-0 rounded-full text-muted-foreground transition-colors hover:text-foreground focus-visible:text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:opacity-40 disabled:cursor-not-allowed'

function BackContent({ children, iconOnly, labelClassName }: Appearance) {
    return <>
        <span className="w-8 h-8 shrink-0 rounded-full bg-card border border-border flex items-center justify-center group-hover:bg-primary group-hover:border-primary group-focus-visible:bg-primary group-focus-visible:border-primary group-disabled:group-hover:bg-card group-disabled:group-hover:border-border transition-all duration-300">
            <ArrowLeft aria-hidden="true" className="w-4 h-4 text-muted-foreground group-hover:text-primary-foreground group-focus-visible:text-primary-foreground group-disabled:group-hover:text-muted-foreground" />
        </span>
        {!iconOnly && <span className={cn('text-design-10 font-black text-muted-foreground group-hover:text-foreground group-focus-visible:text-foreground uppercase tracking-[0.2em] transition-colors', labelClassName)}>{children}</span>}
    </>
}

export function BackButton({ children, iconOnly, labelClassName, className, ...props }: ComponentPropsWithoutRef<'button'> & Appearance) {
    const t = useTranslations('StudentEdit')
    const label = children ?? t('back')
    return <button type="button" className={cn(rootClass, iconOnly && 'min-h-10 min-w-10 justify-center', className)} aria-label={iconOnly ? (typeof label === 'string' ? label : t('back')) : undefined} {...props}>
        <BackContent iconOnly={iconOnly} labelClassName={labelClassName}>{label}</BackContent>
    </button>
}

export function BackLink({ children, iconOnly, labelClassName, className, ...props }: ComponentPropsWithoutRef<typeof Link> & Appearance) {
    const t = useTranslations('StudentEdit')
    const label = children ?? t('back')
    return <Link className={cn(rootClass, iconOnly && 'min-h-10 min-w-10 justify-center', className)} aria-label={iconOnly ? (typeof label === 'string' ? label : t('back')) : undefined} {...props}>
        <BackContent iconOnly={iconOnly} labelClassName={labelClassName}>{label}</BackContent>
    </Link>
}
