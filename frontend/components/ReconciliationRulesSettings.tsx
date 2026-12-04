'use client'

import { Save } from 'lucide-react'

import {useEffect,useState,type FormEvent} from 'react'
import api from '@/services/api'

type Rules={automatic:boolean;frequency:number;first_time:string;second_time:string;lookback_days:number;cutoff_day:number;retry_minutes:number;last_auto_attempt:string|null;last_auto_success:string|null}
const endpoint='/billing/reconciliation/rules/'
const field = 'technical-field'
export default function ReconciliationRulesSettings(){
    const [rules,setRules]=useState<Rules|null>(null)
    const [armed,setArmed]=useState(false)
    const [busy,setBusy]=useState(false)
    const [message,setMessage]=useState('')
    const [error,setError]=useState('')
    function fail(e:any){const d=e?.response?.data;setError(typeof d?.detail==='string'?d.detail:d&&typeof d==='object'?Object.values(d).flat().filter(v=>typeof v==='string').join(' ')||'Konfiguration konnte nicht gespeichert werden.':'Konfiguration konnte nicht geladen oder gespeichert werden.')}
    useEffect(()=>{api.get(endpoint).then(({data})=>{setRules(data);setArmed(data.automatic)}).catch(fail)},[])
    function change<K extends keyof Rules>(key:K,value:Rules[K]){setRules(p=>p?{...p,[key]:value}:p);setMessage('')}
    async function save(e:FormEvent){
        e.preventDefault();if(!rules)return
        if(rules.automatic&&!armed&&!window.confirm('Automatischen Abruf und echte Zahlungsbuchungen scharfschalten?'))return
        setBusy(true);setError('');setMessage('')
        try{const {data}=await api.put(endpoint,rules);setRules(data);setArmed(data.automatic);setMessage('Konfiguration gespeichert.')}
        catch(e){fail(e)}finally{setBusy(false)}
    }
    return <section className="space-y-4">
        <h3 className="text-base font-semibold text-foreground">Konfiguration des automatischen Abrufes und der Verbuchung</h3>
        {error&&<p role="alert" className="text-sm text-error">{error}</p>}
        {!rules?<p className="text-sm">Konfiguration wird geladen …</p>:<form onSubmit={save} className="technical-form-group">
            <label className="technical-checkbox-row font-semibold"><input type="checkbox" checked={rules.automatic} onChange={e=>change('automatic',e.target.checked)}/> Automatik scharfschalten</label>
            <p className={armed?'text-sm text-success':'text-sm text-secondary-foreground'}>Gespeicherter Status: {armed?'Automatik aktiv':'Automatik ausgeschaltet'}. Manuelle Buchungen bleiben möglich.</p>
            <div className="grid gap-4 sm:grid-cols-2 min-w-0">
                <label className="technical-field-label">Abrufhäufigkeit<select className={field} value={rules.frequency} onChange={e=>change('frequency',Number(e.target.value))}><option value={1}>Einmal täglich</option><option value={2}>Zweimal täglich</option></select></label>
                <label className="technical-field-label">Erste Abrufzeit (Berlin)<input type="time" required className={field} value={rules.first_time.slice(0,5)} onChange={e=>change('first_time',e.target.value)}/></label>
                {Number(rules.frequency)===2&&<label className="technical-field-label">Zweite Abrufzeit (Berlin)<input type="time" required className={field} value={rules.second_time.slice(0,5)} onChange={e=>change('second_time',e.target.value)}/></label>}
                <label className="technical-field-label">Rückwirkender Abruf (Kalendertage)<input className={field} type="number" min={1} max={90} required value={rules.lookback_days} onChange={e=>change('lookback_days',Number(e.target.value))}/></label>
                <label className="technical-field-label">Frühzahlung für nächsten Monat ab Tag<input className={field} type="number" min={20} max={28} required value={rules.cutoff_day} onChange={e=>change('cutoff_day',Number(e.target.value))}/></label>
                <label className="technical-field-label">Wiederholung bei Fehler (Minuten)<input className={field} type="number" min={15} max={1440} required value={rules.retry_minutes} onChange={e=>change('retry_minutes',Number(e.target.value))}/></label>
            </div>
            <p className="text-sm text-secondary-foreground">Bei einem Ausfall wird der Abruf bis zum letzten erfolgreichen automatischen Abruf erweitert, jedoch nicht vor den gespeicherten Abrufbeginn. Die ältesten offenen Rechnungen werden zuerst beglichen. Teilbeträge bleiben offen; überschüssige Zahlungsteile bleiben nachvollziehbar und werden nicht doppelt gebucht. Unklare Namen und möglicherweise bereits manuell erfasste Zahlungen erfordern Prüfung.</p>
            <p className="text-sm text-secondary-foreground">PayPal: verfügbar. Sparkasse: FinTS noch nicht verfügbar; dieselbe Konfiguration ist für die spätere Anbindung vorgesehen.</p>
            {rules.last_auto_success&&<p className="text-sm">Letzter erfolgreicher automatischer Abruf: {new Date(rules.last_auto_success).toLocaleString('de-DE')}</p>}
            <button type="submit" disabled={busy} className="technical-action technical-action-primary"><Save className="w-4 h-4 shrink-0" aria-hidden="true"/>Speichern</button>
            {message&&<p role="status" className="text-sm text-success">{message}</p>}
        </form>}
    </section>
}
