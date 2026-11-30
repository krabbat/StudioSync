'use client'

import { useEffect, useState, type FormEvent } from 'react'
import api from '@/services/api'
import PaymentReconciliationResults, {type ReconciliationResults} from '@/components/PaymentReconciliationResults'

type Setup = ReconciliationResults & {automatic:boolean;last_success:string|null;product_id:string;login_name:string;iban:string;import_from:string|null;bank_name:string;bank_code:string;server_url:string;protocol:string;tan_method:string;connection_available:boolean}
const endpoint = '/billing/reconciliation/bank/'
const field = 'block w-full rounded-lg border border-gray-300 px-3 py-2 bg-white disabled:bg-gray-100 disabled:text-gray-500'

export default function BankReconciliationSettings(){
    const [setup,setSetup]=useState<Setup|null>(null)
    const [busy,setBusy]=useState(false)
    const [error,setError]=useState('')
    const [saved,setSaved]=useState(false)
    function failure(e:any){
        const d=e?.response?.data
        setError(typeof d?.detail==='string'?d.detail:d&&typeof d==='object'?Object.values(d).flat().filter(v=>typeof v==='string').join(' ')||'Bankeinstellungen konnten nicht geladen oder gespeichert werden.':'Bankeinstellungen konnten nicht geladen oder gespeichert werden.')
    }
    function load(){setError('');api.get(endpoint).then(r=>setSetup(r.data)).catch(failure)}
    useEffect(()=>{load()},[])
    function update(key:'product_id'|'login_name'|'iban'|'import_from',value:string){
        setSaved(false);setSetup(p=>p?{...p,[key]:value}:p)
    }
    async function save(event:FormEvent){
        event.preventDefault()
        if(!setup)return
        setBusy(true);setError('');setSaved(false)
        try {
            const {data}=await api.put(endpoint,{product_id:setup.product_id,login_name:setup.login_name,iban:setup.iban,import_from:setup.import_from||null})
            setSetup(data);setSaved(true)
        }catch(e){failure(e)}finally{setBusy(false)}
    }
    async function action(body:Record<string,unknown>){
        if(!setup?.connection_available)return
        setBusy(true);setError('')
        try{const {data}=await api.post(endpoint,body,{timeout:120000});setSetup(data)}
        catch(e){failure(e)}finally{setBusy(false)}
    }
    return <section className="border-t pt-6 space-y-4">
        <h3 className="text-lg font-bold">Sparkasse – Zahlungsabgleich</h3>
        <p className="text-sm text-gray-600">FinTS mit S-pushTAN. Die Einrichtung kann bereits gespeichert werden. Der Verbindungsaufbau und die PIN-Eingabe werden nach Fertigstellung der Schnittstelle freigeschaltet.</p>
        {error&&<p role="alert" className="text-sm text-red-600">{error}</p>}
        {!setup?<button type="button" className="border rounded-lg px-3 py-2 text-sm" onClick={load}>Einstellungen laden</button>:<form onSubmit={save} className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2">
                <label className="text-sm">Kreditinstitut<input className={field} readOnly value={setup.bank_name}/></label>
                <label className="text-sm">Bankleitzahl<input className={field} readOnly value={setup.bank_code}/></label>
                <label className="text-sm sm:col-span-2">FinTS-Server<input className={field} readOnly value={setup.server_url}/></label>
                <label className="text-sm">Schnittstelle<input className={field} readOnly value={setup.protocol}/></label>
                <label className="text-sm">TAN-Verfahren<input className={field} readOnly value={setup.tan_method}/></label>
                <label className="text-sm sm:col-span-2">FinTS-Produktregistrierungsnummer<input className={field} maxLength={100} value={setup.product_id} onChange={e=>update('product_id',e.target.value)} placeholder="Nach Erhalt der Registrierung eintragen"/></label>
                <label className="text-sm">Anmeldename / Legitimations-ID<input className={field} maxLength={100} value={setup.login_name} autoComplete="off" onChange={e=>update('login_name',e.target.value)}/></label>
                <label className="text-sm">Online-Banking-PIN<input className={field} type="password" disabled placeholder="Noch nicht freigeschaltet" autoComplete="new-password"/></label>
                <label className="text-sm">IBAN des abzurufenden Kontos<input className={field} maxLength={42} value={setup.iban} onChange={e=>update('iban',e.target.value)} placeholder="DE…"/></label>
                <label className="text-sm">Zahlungseingänge ab<input className={field} type="date" value={setup.import_from||''} onChange={e=>update('import_from',e.target.value)}/></label>
                <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={setup.automatic} disabled/> Automatischer täglicher Abruf und Verbuchung</label>
            </div>
            <div className="flex flex-wrap gap-2">
                <button type="submit" disabled={busy} className="border rounded-lg px-3 py-2 font-semibold text-sm disabled:opacity-50">Speichern</button>
                <button type="button" disabled={busy||!setup.connection_available||!setup.import_from} onClick={()=>void action({action:'sync',from_date:setup.import_from})} className="border rounded-lg px-3 py-2 font-semibold text-sm disabled:opacity-50">Jetzt abrufen</button>
            </div>
            {saved&&<p role="status" className="text-sm text-emerald-700">Bankeinstellungen gespeichert.</p>}
            <p className="text-sm text-gray-500">Status: Nicht verbunden. Kein automatischer Abruf aktiv.</p>
        </form>}
        {setup?.last_success&&<p className="text-sm">Letzter erfolgreicher Abruf: {new Date(setup.last_success).toLocaleString('de-DE')}</p>}
        <PaymentReconciliationResults data={setup} busy={busy} available={!!setup?.connection_available} action={action}/>
    </section>
}
