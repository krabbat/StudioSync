'use client'

import { useLayoutEffect, useRef, useState } from 'react'

type Tab = { id: string; label: string; disabled?: boolean }

export default function ResponsiveProfileTabs({ label, tabs, active, onChange }: {
    label: string
    tabs: Tab[]
    active: string
    onChange: (id: string) => void
}) {
    const container = useRef<HTMLDivElement>(null)
    const row = useRef<HTMLElement>(null)
    const [overflow, setOverflow] = useState(false)
    const signature = tabs.map(tab => tab.id + ':' + tab.label).join('|')

    useLayoutEffect(() => {
        if (!container.current || !row.current) return
        const update = () => {
            if (container.current && row.current) {
                setOverflow(row.current.scrollWidth > container.current.clientWidth)
            }
        }
        update()
        const observer = new ResizeObserver(update)
        observer.observe(container.current)
        observer.observe(row.current)
        return () => observer.disconnect()
    }, [signature])

    return <div ref={container} className={"relative min-w-0 w-full overflow-hidden "+(overflow?"":"border-b border-border")}>
        <nav ref={row} aria-label={label} aria-hidden={overflow || undefined}
            className={'flex w-max flex-nowrap gap-2 '+(overflow?'absolute invisible pointer-events-none':'')}>
            {tabs.map(({id,label,disabled})=><button type="button" key={id} disabled={disabled}
                tabIndex={overflow?-1:undefined} aria-current={active===id?'page':undefined}
                onClick={()=>onChange(id)}
                className={'whitespace-nowrap px-3 py-2 text-sm font-semibold border-b-2 '+(active===id?'border-primary text-primary-text':'border-transparent text-muted-foreground')+' disabled:opacity-40'}>{label}</button>)}
        </nav>
        {overflow && <select aria-label={label} value={active} onChange={event=>onChange(event.target.value)}
            className="block w-full min-w-0 rounded-design-control border border-input bg-card px-3 py-2 text-sm font-semibold text-card-foreground">
            {tabs.map(({id,label,disabled})=><option key={id} value={id} disabled={disabled}>{label}</option>)}
        </select>}
    </div>
}
