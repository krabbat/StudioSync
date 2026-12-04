'use client'

import { useEffect, useRef, useState } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { Calendar, ChevronLeft, ChevronRight } from 'lucide-react'
import { berlinToday, calendarDate, calendarDays, monthKey, orderedRange, shiftDay, shiftMonth, type LessonDateRange } from '@/lib/lessonDateRange'

export default function LessonRangePicker({ range, onChange }: { range: LessonDateRange; onChange: (range: LessonDateRange) => void }) {
    const t = useTranslations('Lessons')
    const locale = useLocale()
    const root = useRef<HTMLDivElement>(null)
    const trigger = useRef<HTMLButtonElement>(null)
    const [open, setOpen] = useState(false)
    const [month, setMonth] = useState(monthKey(range.start))
    const [anchor, setAnchor] = useState<string | null>(null)
    const today = berlinToday()
    const shortDate = new Intl.DateTimeFormat(locale, { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'UTC' })
    const fullDate = new Intl.DateTimeFormat(locale, { dateStyle: 'full', timeZone: 'UTC' })
    const monthFormat = new Intl.DateTimeFormat(locale, { month: 'long', year: 'numeric', timeZone: 'UTC' })
    const weekday = new Intl.DateTimeFormat(locale, { weekday: 'short', timeZone: 'UTC' })
    const display = shortDate.format(calendarDate(range.start)) + ' – ' + shortDate.format(calendarDate(range.end))
    const dismiss = () => { setOpen(false); setAnchor(null) }
    const show = () => {
        setMonth(monthKey(range.start))
        setAnchor(null)
        setOpen(true)
    }
    useEffect(() => {
        if (!open) return
        const outside = (event: PointerEvent) => {
            if (!root.current?.contains(event.target as Node)) { setOpen(false); setAnchor(null) }
        }
        const escape = (event: KeyboardEvent) => {
            if (event.key === 'Escape') { event.preventDefault(); setOpen(false); setAnchor(null); trigger.current?.focus() }
        }
        document.addEventListener('pointerdown', outside)
        document.addEventListener('keydown', escape)
        return () => {
            document.removeEventListener('pointerdown', outside)
            document.removeEventListener('keydown', escape)
        }
    }, [open])

    const select = (day: string) => {
        if (anchor === null) {
            setAnchor(day)
            setMonth(monthKey(day))
        } else {
            onChange(orderedRange(anchor, day))
            dismiss()
            trigger.current?.focus()
        }
    }

    return <div ref={root} className="relative min-w-0">
        <button ref={trigger} type="button" onClick={() => open ? dismiss() : show()} aria-expanded={open} aria-haspopup="dialog"
            aria-label={t('dateRange') + ': ' + display}
            className="w-full flex items-center justify-center gap-2 whitespace-nowrap px-4 py-3 bg-muted border-2 border-transparent focus:border-primary rounded-design-group font-bold text-sm text-secondary-foreground outline-none transition-all">
            <Calendar className="w-4 h-4 shrink-0 text-muted-foreground" />
            <span>{display}</span>
        </button>
        {open && <div role="dialog" aria-label={t('dateRange')} className="absolute right-0 top-full mt-2 z-30 w-80 max-w-[calc(100vw-5rem)] bg-card text-card-foreground border border-border rounded-design-panel shadow-design-raised p-3 sm:p-4">
            <div className="flex items-center justify-between gap-1">
                <button type="button" onClick={() => setMonth(m => shiftMonth(m, -1))} aria-label={t('previousMonth')} className="h-10 w-10 flex items-center justify-center rounded-design-control hover:bg-accent"><ChevronLeft className="w-5 h-5" /></button>
                <span className="text-sm font-bold capitalize">{monthFormat.format(calendarDate(month))}</span>
                <button type="button" onClick={() => setMonth(m => shiftMonth(m, 1))} aria-label={t('nextMonth')} className="h-10 w-10 flex items-center justify-center rounded-design-control hover:bg-accent"><ChevronRight className="w-5 h-5" /></button>
            </div>
            <div className="grid grid-cols-7 gap-y-1 mt-2">
                {Array.from({ length: 7 }, (_, index) => <span key={index} className="text-design-11 font-bold text-muted-foreground text-center py-1">{weekday.format(calendarDate(shiftDay('2026-01-05', index)))}</span>)}
                {calendarDays(month).map(day => {
                    const endpoint = anchor ? day === anchor : day === range.start || day === range.end
                    const interior = !anchor && day > range.start && day < range.end
                    const outside = monthKey(day) !== month
                    return <button key={day} type="button" onClick={() => select(day)}
                        aria-label={fullDate.format(calendarDate(day))} aria-pressed={endpoint || interior}
                        aria-current={day === today ? 'date' : undefined}
                        className={`min-h-10 rounded-design-control text-sm font-bold focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary ${endpoint ? 'bg-primary text-primary-foreground' : interior ? 'bg-primary/10 text-primary-text rounded-none' : outside ? 'text-muted-foreground/60 hover:bg-accent' : 'hover:bg-accent'} ${day === today && !endpoint ? 'ring-1 ring-inset ring-primary/60' : ''}`}>
                        {Number(day.slice(-2))}
                    </button>
                })}
            </div>
            <p className="mt-3 text-xs text-muted-foreground text-center" aria-live="polite">{t(anchor ? 'chooseRangeEnd' : 'chooseRangeStart')}</p>
            <button type="button" onClick={() => { dismiss(); trigger.current?.focus() }} className="block mx-auto mt-2 text-sm font-bold text-muted-foreground px-3 py-2 rounded-design-control hover:bg-accent">{t('cancel')}</button>
        </div>}
    </div>
}
