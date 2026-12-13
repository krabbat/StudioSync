'use client'

import { useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'

type Tab = { id: string; label: string; disabled?: boolean }

export default function ResponsiveProfileTabs({ label, tabs, active, onChange, compactMenu = false, compactMenuAlign = "center", compactTarget, onOverflowChange }: {
    label: string
    tabs: Tab[]
    active: string
    onChange: (id: string) => void
    compactMenu?: boolean
    compactMenuAlign?: 'left' | 'center'
    compactTarget?: HTMLElement | null
    onOverflowChange?: (overflow: boolean) => void
}) {
    const container = useRef<HTMLDivElement>(null)
    const row = useRef<HTMLElement>(null)
    const pointerSelection = useRef(false)
    const [overflow, setOverflow] = useState(false)
    const signature = tabs.map(tab => tab.id + ':' + tab.label).join('|')

    useLayoutEffect(() => {
        if (!container.current || !row.current) return
        const update = () => {
            if (container.current && row.current) {
                const next = Math.ceil(row.current.getBoundingClientRect().width) > container.current.clientWidth
                setOverflow(next)
                onOverflowChange?.(next)
            }
        }
        update()
        const observer = new ResizeObserver(update)
        observer.observe(container.current)
        observer.observe(row.current)
        return () => observer.disconnect()
    }, [signature, onOverflowChange])

    // The full-width row is the measuring reference, even if the dropdown is
    // displayed elsewhere. Moving it beside the student-details button must
    // never reduce the width used to decide whether the tabs fit.
    const separateCompact = compactTarget !== undefined
    const dropdown = <div className={compactMenu?('relative w-full max-w-[26rem] '+(compactMenuAlign==='left'?'mr-auto':'mx-auto')):'w-full'}><select aria-label={label} value={active}
            onPointerDown={separateCompact?()=>{pointerSelection.current=true}:undefined}
            onKeyDown={separateCompact?()=>{pointerSelection.current=false}:undefined}
            onBlur={separateCompact?()=>{pointerSelection.current=false}:undefined}
            onChange={event=>{
                const select=event.currentTarget
                if(separateCompact&&pointerSelection.current)select.blur()
                onChange(select.value)
            }}
            style={compactMenu?{textAlign:compactMenuAlign,textAlignLast:compactMenuAlign}:undefined} className={"block w-full min-w-0 rounded-design-control border border-border bg-card px-3 py-2 text-card-foreground "+(compactMenu?("appearance-none font-bold text-base min-h-11 pr-9 "+(compactMenuAlign==='left'?"text-left pl-3":"text-center pl-9")):"text-sm font-semibold")+(separateCompact?" focus:outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2":"")}>
            {tabs.map(({id,label,disabled})=><option key={id} value={id} disabled={disabled} style={compactMenu&&compactMenuAlign==='left'?{textAlign:'left'}:undefined}>{label}</option>)}
        </select>{compactMenu&&<span aria-hidden className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-card-foreground"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="m6 9 6 6 6-6"/></svg></span>}</div>
    return <>
    <div ref={container} className={(separateCompact&&overflow?"absolute inset-x-0 top-0 h-0 invisible pointer-events-none ":"relative ")+(separateCompact&&!overflow?"mt-4 ":"")+"min-w-0 w-full overflow-hidden "+(overflow?"":"border-b border-border")}>
        <nav ref={row} aria-label={label} aria-hidden={overflow || undefined}
            className={'flex w-max max-w-none flex-nowrap '+(compactMenu?'gap-1 ':'gap-2 ')+(overflow?'absolute invisible pointer-events-none':'')}>
            {tabs.map(({id,label,disabled})=><button type="button" key={id} disabled={disabled}
                tabIndex={overflow?-1:undefined} aria-current={active===id?'page':undefined}
                onClick={()=>onChange(id)}
                className={'shrink-0 whitespace-nowrap py-2 text-sm font-semibold border-b-2 '+(compactMenu?'px-2 ':'px-3 ')+(active===id?'border-primary text-primary-text':'border-transparent text-muted-foreground')+' disabled:opacity-40'}>{label}</button>)}
        </nav>
        {overflow && !separateCompact && dropdown}
    </div>
    {overflow && separateCompact && compactTarget && createPortal(dropdown, compactTarget)}
    </>
}
