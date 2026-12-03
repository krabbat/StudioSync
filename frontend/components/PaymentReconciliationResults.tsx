'use client'

import { useState } from 'react'

type Invoice = {id:string;number:string;name:string;month:string|null;remaining:string;lines:{id:string;name:string;remaining:string}[]}
type Row = {id:number;name:string;date:string;amount:string;state:string;reason:string;invoice:string|null;unallocated?:string}
export type ReconciliationResults = {rows:Row[];invoices:Invoice[]}
const field = 'w-full rounded-design-control border border-input px-3 py-2 bg-card'
const button = 'border rounded-design-control px-3 py-2 font-semibold text-sm disabled:opacity-50'
const euro = (value:string) => Number(value).toLocaleString('de-DE',{style:'currency',currency:'EUR'})

export default function PaymentReconciliationResults({data,busy,available=true,action}:{data:ReconciliationResults|null;busy:boolean;available?:boolean;action:(body:Record<string,unknown>)=>Promise<void>}){
    const [selection,setSelection]=useState<Record<number,string>>({})
    const [lines,setLines]=useState<Record<number,string>>({})
    const [remember,setRemember]=useState<Record<number,boolean>>({})
    return <div className="space-y-4">
        <div className="flex items-center justify-between flex-wrap gap-2">
            <h4 className="font-bold">Zahlungseingänge – aktueller Abruf ({data?.rows.length||0})</h4>
            <button className={button} disabled={busy||!available||!data?.rows.length} onClick={()=>{if(window.confirm('Aktuelle Abrufliste leeren? Bereits gebuchte Zahlungen und Namenszuordnungen bleiben erhalten.'))void action({action:'clear'})}}>Liste leeren</button>
        </div>
        {data?.rows.length===0&&<p className="text-sm text-muted-foreground">Keine Zahlungseingänge im aktuellen Abruf.</p>}
        {data?.rows.map(row=>{
            if(row.state==='booked')return <div key={row.id} className="border rounded-design-control p-3 space-y-2">
                <div className="flex justify-between gap-2 text-sm"><strong>{row.name||'Unbekannter Name'}</strong><strong>{euro(row.amount)}</strong></div>
                <p className="text-sm text-secondary-foreground">Eingegangen: {new Date(row.date).toLocaleDateString('de-DE',{timeZone:'Europe/Berlin'})} · <strong className="text-success">Verbucht</strong>{row.invoice?' · Rechnung '+row.invoice:''}</p>
                <button className={button} disabled={busy||!available} onClick={()=>void action({action:'delete',id:row.id})}>Entfernen</button>
            </div>
            const chosen=data.invoices.find(i=>i.id===selection[row.id])
            const rest=Number(row.unallocated??row.amount)
            return <div key={row.id} className="border rounded-design-control p-3 space-y-2">
                <div className="flex justify-between gap-2 text-sm"><strong>{row.name||'Unbekannter Name'}</strong><strong>{euro(row.amount)}</strong></div>
                <p className="text-sm text-secondary-foreground">Eingegangen: {new Date(row.date).toLocaleDateString('de-DE',{timeZone:'Europe/Berlin'})} · {row.reason||'Noch nicht zugeordnet'}</p>
                {row.state==='partial'&&<p className="text-sm text-warning">Teilweise verbucht · Noch zuzuordnen: {euro(String(rest))}{row.invoice?' · Rechnung(en) '+row.invoice:''}</p>}
                <select className={field} value={selection[row.id]||''} onChange={e=>{setSelection(p=>({...p,[row.id]:e.target.value}));setLines(p=>({...p,[row.id]:''}))}}>
                    <option value="">Offene Rechnung auswählen</option>{data.invoices.map(i=><option key={i.id} value={i.id}>{i.name} · {i.month?.slice(0,7)||i.number} · offen {euro(i.remaining)}</option>)}
                </select>
                {chosen&&chosen.lines.length>1&&rest<Number(chosen.remaining)&&<select className={field} value={lines[row.id]||''} onChange={e=>setLines(p=>({...p,[row.id]:e.target.value}))}><option value="">Rechnungsposition für Teilzahlung</option>{chosen.lines.map(l=><option key={l.id} value={l.id}>{l.name} · {euro(l.remaining)}</option>)}</select>}
                <label className="flex gap-2 items-center text-sm"><input type="checkbox" checked={!!remember[row.id]} onChange={e=>setRemember(p=>({...p,[row.id]:e.target.checked}))}/> Namen dauerhaft diesem Rechnungsempfänger zuordnen</label>
                <div className="flex gap-2"><button className={button} disabled={busy||!available||!chosen} onClick={()=>{if(window.confirm('Zahlung auf diese Rechnung buchen?'))void action({action:'assign',id:row.id,invoice:chosen?.id,line:lines[row.id],remember:!!remember[row.id]})}}>Zuordnen und buchen</button>
                <button className={button} disabled={busy||!available} onClick={()=>void action({action:'delete',id:row.id})}>Entfernen</button></div>
            </div>
        })}
    </div>
}
