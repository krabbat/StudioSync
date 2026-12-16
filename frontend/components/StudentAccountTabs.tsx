'use client'

import { useTranslations } from 'next-intl'
import { useLayoutEffect, useRef, useState } from 'react'
import { CalendarDays, CreditCard, FileText, KeyRound, Mail, UserRound } from 'lucide-react'

export type AccountSection = 'personal' | 'contract' | 'lessons' | 'billing' | 'communication' | 'security'

export default function StudentAccountTabs({
    section, onChange, allowed = ['personal', 'contract', 'lessons'], singleRow = false
}: {
    section: AccountSection
    onChange: (section: AccountSection) => void
    allowed?: AccountSection[]
    singleRow?: boolean
}) {
    const t = useTranslations('MyAccount')
    const locationT = useTranslations('DashboardLocation')
    const container = useRef<HTMLDivElement>(null)
    const row = useRef<HTMLElement>(null)
    const [overflow, setOverflow] = useState(false)
    const sections = [
        { id: 'personal' as const, label: t('personal'), icon: UserRound },
        { id: 'contract' as const, label: t('contract'), icon: FileText },
        { id: 'lessons' as const, label: t('lessons'), icon: CalendarDays },
        { id: 'billing' as const, label: t('billing'), icon: CreditCard },
        { id: 'communication' as const, label: locationT('communication'), icon: Mail },
        { id: 'security' as const, label: t('securityTab'), icon: KeyRound },
    ].filter(item => allowed.includes(item.id))

    const signature = sections.map(item => item.id + ':' + item.label).join('|')
    useLayoutEffect(() => {
        if (!singleRow || !container.current || !row.current) return
        const update = () => {
            if (container.current && row.current) {
                setOverflow(row.current.getBoundingClientRect().width > container.current.getBoundingClientRect().width + 0.1)
            }
        }
        update()
        const observer = new ResizeObserver(update)
        observer.observe(container.current)
        observer.observe(row.current)
        return () => observer.disconnect()
    }, [singleRow, signature])
    const useDropdown = singleRow && overflow

    const navigation = (
        <nav ref={row} aria-label={t('title')} aria-hidden={useDropdown || undefined}
            className={singleRow ? 'flex w-max max-w-none flex-nowrap gap-2 ' + (useDropdown ? 'absolute invisible pointer-events-none' : '') : 'flex flex-wrap gap-2'}>
            {sections.map(({ id, label, icon: Icon }) => (
                <button key={id} type="button" aria-pressed={section === id}
                    tabIndex={useDropdown ? -1 : undefined}
                    onClick={() => onChange(id)}
                    className={'inline-flex items-center gap-2 rounded-design-control py-3 font-bold ' +
                        (singleRow ? 'shrink-0 whitespace-nowrap px-4 ' : 'px-5 ') +
                        (section === id
                        ? (singleRow ? 'border border-transparent ' : '') + 'bg-primary text-primary-foreground'
                        : 'border border-border bg-card text-card-foreground')}>
                    <Icon className="h-4 w-4 shrink-0" />{label}
                </button>
            ))}
        </nav>
    )
    if (!singleRow) return navigation
    return <div ref={container} className="relative w-full min-w-0 overflow-hidden">
        {navigation}
        {useDropdown && <div className="relative mx-auto w-full max-w-[26rem]">
            <select aria-label={t('title')} value={section} onChange={event => {
                const next = sections.find(item => item.id === event.target.value)
                if (next) onChange(next.id)
            }} style={{textAlignLast:'center'}} className="block min-h-11 w-full min-w-0 appearance-none rounded-design-control border border-border bg-card px-9 py-2 text-center font-bold text-card-foreground">
                {sections.map(item => <option key={item.id} value={item.id}>{item.label}</option>)}
            </select>
            <span aria-hidden className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-card-foreground"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="m6 9 6 6 6-6"/></svg></span>
        </div>}
    </div>
}
