'use client'
import {useEffect,useState} from 'react'
import api from '@/services/api'

type Status={enabled:boolean;required:boolean;recovery_remaining:number}
export default function TwoFactorSettings(){
    const [status,setStatus]=useState<Status|null>(null)
    const [password,setPassword]=useState('')
    const [code,setCode]=useState('')
    const [setup,setSetup]=useState<{secret:string;qr_code:string}|null>(null)
    const [codes,setCodes]=useState<string[]>([])
    const [busy,setBusy]=useState(false)
    const [error,setError]=useState('')
    const [message,setMessage]=useState('')
    const field='technical-field'
    const button='technical-action technical-action-secondary'
    const endpoint='/auth/two-factor/'
    const fail=(e:any)=>setError(typeof e?.response?.data?.detail==='string'?e.response.data.detail:'Sicherheitsaktion fehlgeschlagen.')
    useEffect(()=>{api.get(endpoint).then(r=>setStatus(r.data)).catch(fail)},[])
    async function action(action:string){
        setBusy(true);setError('');setMessage('')
        try{
            const {data}=await api.post(endpoint,{action,password,code})
            if(action==='setup'){setSetup(data);setCode('');return}
            if(data.refresh&&data.access){
                localStorage.setItem('refreshToken',data.refresh)
                localStorage.setItem('accessToken',data.access)
            }
            setStatus(data);setSetup(null);setCodes(data.recovery_codes||[]);setPassword('');setCode('')
            setMessage(action==='confirm'?'Zwei-Faktor-Authentifizierung aktiviert.':action==='revoke_others'?'Andere Sitzungen widerrufen.':'Sicherheitseinstellungen aktualisiert.')
        }catch(e){fail(e)}finally{setBusy(false)}
    }
    return <section className="technical-form-group">
        <h3 className="text-base font-semibold text-foreground">Zwei-Faktor-Authentifizierung (Authy)</h3>
        {error&&<p role="alert" className="text-error text-sm">{error}</p>}
        {message&&<p role="status" className="text-success text-sm">{message}</p>}
        {status&&<><p className="text-sm">{status.enabled?'2FA aktiv':'2FA nicht eingerichtet'}{status.required?' · Verpflichtend':''}{status.enabled?' · '+status.recovery_remaining+' Wiederherstellungscodes verfügbar':''}</p>
        <label className="technical-field-label">Aktuelles Passwort<input className={field} type="password" autoComplete="current-password" value={password} onChange={e=>setPassword(e.target.value)}/></label>
        {setup&&<div className="space-y-2"><p>QR-Code mit Authy scannen oder Schlüssel manuell eingeben. Danach den sechsstelligen Code bestätigen.</p><img src={setup.qr_code} alt="QR-Code für Authy" width={240} height={240}/><code className="break-all">{setup.secret}</code></div>}
        {(setup||status.enabled)&&<label className="technical-field-label">Sicherheitscode<input className={field} autoComplete="one-time-code" value={code} onChange={e=>setCode(e.target.value)}/></label>}
        <div className="flex flex-wrap gap-2">
        {!status.enabled&&!setup&&<button type="button" className="technical-action technical-action-primary" disabled={busy||!password} onClick={()=>void action('setup')}>2FA einrichten</button>}
        {setup&&<><button type="button" className="technical-action technical-action-primary" disabled={busy||!password||!code} onClick={()=>void action('confirm')}>Aktivieren</button><button type="button" className={button} onClick={()=>{setSetup(null);setPassword('');setCode('')}}>Abbrechen</button></>}
        {status.enabled&&<><button type="button" className={button} disabled={busy||!password||!code} onClick={()=>{if(confirm('Alle bisherigen Wiederherstellungscodes ersetzen?'))void action('recovery')}}>Neue Wiederherstellungscodes</button><button type="button" className={button} disabled={busy||!password||!code} onClick={()=>void action('revoke_others')}>Alle anderen Sitzungen abmelden</button>
        {!status.required&&<button type="button" className={button} disabled={busy||!password||!code} onClick={()=>{if(confirm('Zwei-Faktor-Authentifizierung deaktivieren?'))void action('disable')}}>2FA deaktivieren</button>}</>}
        </div></>}
        {!!codes.length&&<div className="technical-result-card"><strong>Wiederherstellungscodes – jetzt sicher aufbewahren</strong><p className="text-sm">Jeder Code ist nur einmal verwendbar und wird nur jetzt angezeigt.</p><div className="grid gap-1">{codes.map(c=><code key={c} className="break-all text-sm">{c}</code>)}</div><button type="button" className={button} onClick={()=>{const blob=new Blob([codes.join('\n')],{type:'text/plain'});const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download='StudioSync-Wiederherstellungscodes.txt';a.click();URL.revokeObjectURL(url)}}>Codes speichern</button><button type="button" className={button} onClick={()=>setCodes([])}>Sicher aufbewahrt</button></div>}
    </section>
}
