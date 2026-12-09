'use client'

import { useEffect, useId, useRef, useState } from 'react'
import { Check, ChevronDown } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'

export type LessonScope = 'all' | 'my_lessons'
const choices: {value:LessonScope;label:'all'|'myLessons'}[] = [{value:'all',label:'all'},{value:'my_lessons',label:'myLessons'}]

export default function LessonScopeControl({ value, onChange }: { value: LessonScope; onChange: (scope: LessonScope) => void }) {
    const t = useTranslations('Lessons'),id=useId()
    const [expanded, setExpanded] = useState(false)
    const root = useRef<HTMLDivElement>(null), trigger=useRef<HTMLButtonElement>(null)
    useEffect(() => {
        if (!expanded) return
        const dismiss = (event: PointerEvent) => {
            if (event.target instanceof Node && !root.current?.contains(event.target)) setExpanded(false)
        }
        document.addEventListener('pointerdown', dismiss)
        return () => document.removeEventListener('pointerdown', dismiss)
    }, [expanded])
    return <div ref={root} className="relative flex flex-col bg-muted rounded-design-group p-1 border border-border flex-1 sm:flex-none min-w-0"
        onKeyDown={event=>{if(event.key==='Escape'&&expanded){event.stopPropagation();setExpanded(false);trigger.current?.focus()}}}>
        <Button ref={trigger} type="button" variant="secondary" size="sm"
            aria-expanded={expanded} aria-controls={id} aria-label={t('scopeHint')+' · '+t(value==='all'?'all':'myLessons')}
            onClick={()=>setExpanded(old=>!old)}
            onKeyDown={event=>{if(event.key==='ArrowDown'){event.preventDefault();setExpanded(true)}}}
            className="w-full gap-1 px-2 sm:px-3 rounded-design-control text-design-10 font-black uppercase tracking-wide touch-manipulation select-none bg-card shadow-design">
            {t(value === 'all' ? 'all' : 'myLessons')}<ChevronDown size={14} aria-hidden="true"/>
        </Button>
        {expanded&&<div id={id} role="group" aria-label={t('scopeHint')} className="absolute left-0 top-full z-30 mt-1 min-w-full w-max p-1 border border-border rounded-design-control bg-card shadow-design-raised">
            {choices.map(choice=><Button key={choice.value} type="button" variant="ghost" size="sm" aria-pressed={choice.value===value}
                onClick={()=>{onChange(choice.value);setExpanded(false);trigger.current?.focus()}}
                className="w-full justify-start gap-2 px-3 text-design-10 font-black uppercase tracking-wide">
                <span className="flex-1 text-left">{t(choice.label)}</span>{choice.value===value&&<Check size={14}/>}
            </Button>)}
        </div>}
    </div>
}
