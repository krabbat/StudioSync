'use client'

import { Save, RefreshCw } from 'lucide-react'

import { useEffect, useState } from 'react'
import api from '@/services/api'
import BankReconciliationSettings from '@/components/BankReconciliationSettings'
import ReconciliationRulesSettings from '@/components/ReconciliationRulesSettings'
import PaymentReconciliationResults, {type ReconciliationResults} from '@/components/PaymentReconciliationResults'

type Data = ReconciliationResults & {client_id:string;secret_saved:boolean;import_from:string|null;automatic:boolean;last_success:string|null;error:string;aliases:Record<string,string>;alias_names:Record<string,string>}
const endpoint = '/billing/reconciliation/'
const field = 'technical-field'
const button = 'technical-action technical-action-secondary'

export default function PaymentReconciliationSettings(){
    const [data,setData]=useState<Data|null>(null)
    const [client,setClient]=useState('')
    const [secret,setSecret]=useState('')
    const [start,setStart]=useState('2026-12-25')
    const [tab,setTab]=useState<'accounts'|'rules'>('accounts')
    const [busy,setBusy]=useState(false)
    const [error,setError]=useState('')
    const [resultVersion,setResultVersion]=useState(0)
    function hydrate(value:Data){
        setData(value);setClient(value.client_id);setStart(value.import_from||'2026-12-25');setSecret('')
    }
    function failure(e:any){
        const d=e?.response?.data
        const detail=typeof d?.detail==='string'?d.detail:Array.isArray(d)?d.join(' '):d&&typeof d==='object'?Object.values(d).flat().filter(v=>typeof v==='string').join(' '):''
        setError(detail||('Zahlungsabgleich fehlgeschlagen.'+(e?.response?.status?' (HTTP '+e.response.status+')':'')))
    }
    useEffect(()=>{api.get(endpoint).then(r=>hydrate(r.data)).catch(failure)},[])
    async function save(){
        setBusy(true);setError('')
        try{const r=await api.put(endpoint,{client_id:client,secret,import_from:start});hydrate(r.data)}
        catch(e){failure(e)}finally{setBusy(false)}
    }
    async function action(body:Record<string,unknown>){
        setBusy(true);setError('')
        try{const r=await api.post(endpoint,body,{timeout:120000});setData(r.data)
            if(body.action==='sync'||body.action==='clear')setResultVersion(v=>v+1)
        }
        catch(e){failure(e)}finally{setBusy(false)}
    }
    return <div className="space-y-5">
        <div role="tablist" className="workspace-filter-group flex-wrap w-fit max-w-full">
            <button type="button" role="tab" aria-selected={tab==='accounts'} className="workspace-filter" onClick={()=>setTab('accounts')}>Bank- und PayPal-Einstellungen</button>
            <button type="button" role="tab" aria-selected={tab==='rules'} className="workspace-filter" onClick={()=>setTab('rules')}>Abruf und Verbuchung</button>
        </div>
        {tab==='rules'&&<ReconciliationRulesSettings/>}
        <div role="tabpanel" hidden={tab!=='accounts'} className="space-y-5">
        <h3 className="text-base font-semibold text-foreground">PayPal – Zahlungsabgleich</h3>
        <p className="text-sm text-secondary-foreground">Nur lesender Abruf. Jeder erfolgreiche Abruf ersetzt die bisherige Liste. Manuelle Buchungen sind jederzeit möglich. Abgleich nach Namen, nicht nach Verwendungszweck.</p>
        {error&&<p role="alert" className="text-error text-sm">{error}</p>}
        <div className="technical-form-group">
        <div className="grid gap-4 sm:grid-cols-2 min-w-0">
            <label className="technical-field-label">Client ID<input className={field} value={client} onChange={e=>setClient(e.target.value)} autoComplete="off"/></label>
            <label className="technical-field-label">Client Secret<input className={field} type="password" value={secret} onChange={e=>setSecret(e.target.value)} placeholder={data?.secret_saved?'Gespeichert – leer lassen':'Secret eingeben'} autoComplete="new-password"/></label>
            <label className="technical-field-label">Zahlungseingänge ab<input className={field} type="date" value={start} onChange={e=>setStart(e.target.value)}/></label>
        </div>
        <div className="flex flex-wrap gap-2"><button type="button" className="technical-action technical-action-primary" disabled={busy||!data} onClick={()=>void save()}><Save className="w-4 h-4 shrink-0" aria-hidden="true"/>Speichern</button>
            <button type="button" className={button} disabled={busy||!data?.secret_saved||!start} onClick={()=>void action({action:'sync',from_date:start})}><RefreshCw className="w-4 h-4 shrink-0" aria-hidden="true"/>Jetzt abrufen</button></div>
        {data?.last_success&&<p className="text-sm">Letzter erfolgreicher Abruf: {new Date(data.last_success).toLocaleString('de-DE')}</p>}
        {data?.error&&<p className="text-error text-sm">{data.error}</p>}
        </div>
        <PaymentReconciliationResults key={resultVersion} data={data} busy={busy} action={action}/>
        <section className="technical-form-group">
        <h4 className="text-base font-semibold text-foreground">Gespeicherte Namenszuordnungen</h4>
        {Object.entries(data?.aliases||{}).map(([name,target])=><div key={name} className="technical-result-card flex flex-wrap items-center justify-between text-sm gap-2"><span>{name} → {data?.alias_names?.[target]||target}</span><button className={button} disabled={busy} onClick={()=>void action({action:'remove_alias',name})}>Entfernen</button></div>)}
        </section>
        <BankReconciliationSettings />
        </div>
    </div>
}
