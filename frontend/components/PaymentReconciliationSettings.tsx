'use client'

import { useEffect, useState } from 'react'
import api from '@/services/api'
import BankReconciliationSettings from '@/components/BankReconciliationSettings'

type Invoice = {id:string;number:string;name:string;month:string|null;remaining:string;lines:{id:string;name:string;remaining:string}[]}
type Row = {id:number;name:string;date:string;amount:string;state:string;reason:string;invoice:string|null}
type Data = {client_id:string;secret_saved:boolean;import_from:string|null;automatic:boolean;last_success:string|null;error:string;rows:Row[];invoices:Invoice[];aliases:Record<string,string>;alias_names:Record<string,string>}
const endpoint = '/billing/reconciliation/'
const field = 'w-full rounded-lg border border-gray-300 px-3 py-2 bg-white'
const button = 'border rounded-lg px-3 py-2 font-semibold text-sm disabled:opacity-50'
const euro = (value:string) => Number(value).toLocaleString('de-DE',{style:'currency',currency:'EUR'})

export default function PaymentReconciliationSettings(){
    const [data,setData]=useState<Data|null>(null)
    const [client,setClient]=useState('')
    const [secret,setSecret]=useState('')
    const [start,setStart]=useState('2026-12-25')
    const [automatic,setAutomatic]=useState(false)
    const [busy,setBusy]=useState(false)
    const [error,setError]=useState('')
    const [selection,setSelection]=useState<Record<number,string>>({})
    const [lines,setLines]=useState<Record<number,string>>({})
    const [remember,setRemember]=useState<Record<number,boolean>>({})
    function hydrate(value:Data){
        setData(value);setClient(value.client_id);setStart(value.import_from||'2026-12-25');setAutomatic(value.automatic);setSecret('')
    }
    function failure(e:any){
        const d=e?.response?.data
        const detail=typeof d?.detail==='string'?d.detail:Array.isArray(d)?d.join(' '):d&&typeof d==='object'?Object.values(d).flat().filter(v=>typeof v==='string').join(' '):''
        setError(detail||('Zahlungsabgleich fehlgeschlagen.'+(e?.response?.status?' (HTTP '+e.response.status+')':'')))
    }
    useEffect(()=>{api.get(endpoint).then(r=>hydrate(r.data)).catch(failure)},[])
    async function save(){
        if(automatic&&!data?.automatic&&!window.confirm('Echte Zahlungseingänge automatisch auf offene Rechnungen buchen?'))return
        setBusy(true);setError('')
        try{const r=await api.put(endpoint,{client_id:client,secret,import_from:start,automatic});hydrate(r.data)}
        catch(e){failure(e)}finally{setBusy(false)}
    }
    async function action(body:Record<string,unknown>){
        setBusy(true);setError('')
        try{const r=await api.post(endpoint,body,{timeout:120000});setData(r.data)
            if(body.action==='sync'||body.action==='clear'){setSelection({});setLines({});setRemember({})}
        }
        catch(e){failure(e)}finally{setBusy(false)}
    }
    return <div className="space-y-5">
        <h3 className="text-lg font-bold">PayPal – Zahlungsabgleich</h3>
        <p className="text-sm text-gray-600">Nur lesender Abruf. Jeder erfolgreiche Abruf ersetzt die bisherige Liste. Manuelle Buchungen sind jederzeit möglich. Abgleich nach Namen, nicht nach Verwendungszweck.</p>
        {error&&<p role="alert" className="text-red-600 text-sm">{error}</p>}
        <div className="grid gap-3 sm:grid-cols-2">
            <label className="text-sm">Client ID<input className={field} value={client} onChange={e=>setClient(e.target.value)} autoComplete="off"/></label>
            <label className="text-sm">Client Secret<input className={field} type="password" value={secret} onChange={e=>setSecret(e.target.value)} placeholder={data?.secret_saved?'Gespeichert – leer lassen':'Secret eingeben'} autoComplete="new-password"/></label>
            <label className="text-sm">Zahlungseingänge ab<input className={field} type="date" value={start} onChange={e=>setStart(e.target.value)}/></label>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={automatic} onChange={e=>setAutomatic(e.target.checked)}/> Automatischer täglicher Abruf und Verbuchung</label>
        </div>
        <div className="flex flex-wrap gap-2"><button className={button} disabled={busy||!data} onClick={()=>void save()}>Speichern</button>
            <button className={button} disabled={busy||!data?.secret_saved||!start} onClick={()=>void action({action:'sync',from_date:start})}>Jetzt abrufen</button></div>
        {data?.last_success&&<p className="text-sm">Letzter erfolgreicher Abruf: {new Date(data.last_success).toLocaleString('de-DE')}</p>}
        {data?.error&&<p className="text-red-600 text-sm">{data.error}</p>}
        <div className="flex items-center justify-between flex-wrap gap-2">
            <h4 className="font-bold">Zahlungseingänge – aktueller Abruf ({data?.rows.length||0})</h4>
            <button className={button} disabled={busy||!data?.rows.length} onClick={()=>{if(window.confirm('Aktuelle Abrufliste leeren? Bereits gebuchte Zahlungen und Namenszuordnungen bleiben erhalten.'))void action({action:'clear'})}}>Liste leeren</button>
        </div>
        {data?.rows.map(row=>{
            if(row.state==='booked')return <div key={row.id} className="border rounded-xl p-3 space-y-2">
                <div className="flex justify-between gap-2 text-sm"><strong>{row.name||'Unbekannter Name'}</strong><strong>{euro(row.amount)}</strong></div>
                <p className="text-sm text-gray-600">Eingegangen: {new Date(row.date).toLocaleDateString('de-DE',{timeZone:'Europe/Berlin'})} · <strong className="text-emerald-700">Verbucht</strong>{row.invoice?' · Rechnung '+row.invoice:''}</p>
                <button className={button} disabled={busy} onClick={()=>void action({action:'delete',id:row.id})}>Entfernen</button>
            </div>
            const chosen=data.invoices.find(i=>i.id===selection[row.id])
            return <div key={row.id} className="border rounded-xl p-3 space-y-2">
                <div className="flex justify-between gap-2 text-sm"><strong>{row.name||'Unbekannter Name'}</strong><strong>{euro(row.amount)}</strong></div>
                <p className="text-sm text-gray-600">Eingegangen: {new Date(row.date).toLocaleDateString('de-DE',{timeZone:'Europe/Berlin'})} · {row.reason||'Noch nicht zugeordnet'}</p>
                <select className={field} value={selection[row.id]||''} onChange={e=>{setSelection(p=>({...p,[row.id]:e.target.value}));setLines(p=>({...p,[row.id]:''}))}}>
                    <option value="">Offene Rechnung auswählen</option>{data.invoices.map(i=><option key={i.id} value={i.id}>{i.name} · {i.month?.slice(0,7)||i.number} · offen {euro(i.remaining)}</option>)}
                </select>
                {chosen&&chosen.lines.length>1&&Number(row.amount)<Number(chosen.remaining)&&<select className={field} value={lines[row.id]||''} onChange={e=>setLines(p=>({...p,[row.id]:e.target.value}))}><option value="">Rechnungsposition für Teilzahlung</option>{chosen.lines.map(l=><option key={l.id} value={l.id}>{l.name} · {euro(l.remaining)}</option>)}</select>}
                <label className="flex gap-2 items-center text-sm"><input type="checkbox" checked={!!remember[row.id]} onChange={e=>setRemember(p=>({...p,[row.id]:e.target.checked}))}/> Namen dauerhaft diesem Rechnungsempfänger zuordnen</label>
                <div className="flex gap-2"><button className={button} disabled={busy||!chosen} onClick={()=>{if(window.confirm('Zahlung auf diese Rechnung buchen?'))void action({action:'assign',id:row.id,invoice:chosen?.id,line:lines[row.id],remember:!!remember[row.id]})}}>Zuordnen und buchen</button>
                <button className={button} disabled={busy} onClick={()=>void action({action:'delete',id:row.id})}>Entfernen</button></div>
            </div>
        })}
        <h4 className="font-bold">Gespeicherte Namenszuordnungen</h4>
        {Object.entries(data?.aliases||{}).map(([name,target])=><div key={name} className="flex items-center justify-between text-sm gap-2"><span>{name} → {data?.alias_names?.[target]||target}</span><button className={button} disabled={busy} onClick={()=>void action({action:'remove_alias',name})}>Entfernen</button></div>)}
        <BankReconciliationSettings />
    </div>
}
