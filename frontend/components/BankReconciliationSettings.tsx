'use client'

import { Save, RefreshCw, CheckCircle2 } from 'lucide-react'

import { useEffect, useState, type FormEvent } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import api from '@/services/api'
import PaymentReconciliationResults, {type ReconciliationResults} from '@/components/PaymentReconciliationResults'

type Setup = ReconciliationResults & {
    automatic:boolean; last_success:string|null; product_saved:boolean; product_valid:boolean; pin_saved:boolean
    login_name:string; iban:string; tan_medium:string; import_from:string|null; bank_name:string; bank_code:string
    server_url:string; protocol:string; tan_method:string; connection_available:boolean
    run_state:string; error:string; approval_requested:boolean
}
const endpoint = '/billing/reconciliation/bank/'
const field = 'technical-field'
const button = 'technical-action technical-action-secondary'
const activeStates = ['queued','running','approval','approval_manual']

export default function BankReconciliationSettings(){
    const t=useTranslations('BankReconciliation')
    const locale=useLocale()
    const [setup,setSetup]=useState<Setup|null>(null)
    const [product,setProduct]=useState('')
    const [pin,setPin]=useState('')
    const [busy,setBusy]=useState(false)
    const [dirty,setDirty]=useState(false)
    const [error,setError]=useState('')
    const [saved,setSaved]=useState(false)
    const [resultVersion,setResultVersion]=useState(0)
    const running=activeStates.includes(setup?.run_state||'')
    function failure(e:any){
        const d=e?.response?.data
        setError(typeof d?.detail==='string'?d.detail:d&&typeof d==='object'?Object.values(d).flat().filter(v=>typeof v==='string').join(' ')||t('failed'):t('failed'))
    }
    function load(){setError('');api.get<Setup>(endpoint).then(r=>setSetup(r.data)).catch(failure)}
    useEffect(()=>{load()},[])
    useEffect(()=>{
        if(!running)return
        let live=true
        let timer:ReturnType<typeof setTimeout>
        let controller:AbortController|undefined
        const poll=async()=>{
            if(!live)return
            controller=new AbortController()
            try{
                const {data}=await api.get<Setup>(endpoint,{signal:controller.signal,timeout:15000})
                if(!live)return
                setSetup(data);setError('')
                if(!activeStates.includes(data.run_state)){
                    setResultVersion(v=>v+1)
                    return
                }
            }catch(e){if(live)failure(e)}
            if(live)timer=setTimeout(poll,2500)
        }
        timer=setTimeout(poll,2000)
        return()=>{live=false;clearTimeout(timer);controller?.abort()}
    },[running])
    function markDirty(){setDirty(true);setSaved(false)}
    function update(key:'login_name'|'iban'|'tan_medium'|'import_from',value:string){
        markDirty();setSetup(p=>p?{...p,[key]:value}:p)
    }
    async function save(event:FormEvent){
        event.preventDefault()
        if(!setup||running)return
        setBusy(true);setError('');setSaved(false)
        try{
            const {data}=await api.put<Setup>(endpoint,{
                ...(product?{product_id:product}:{}),...(pin?{pin}:{}),
                login_name:setup.login_name,iban:setup.iban,tan_medium:setup.tan_medium,import_from:setup.import_from||null
            })
            setSetup(data);setProduct('');setPin('');setSaved(true);setDirty(false)
        }catch(e){failure(e)}finally{setBusy(false)}
    }
    async function action(body:Record<string,unknown>){
        if(!setup)return
        setBusy(true);setError('')
        try{
            const {data}=await api.post<Setup>(endpoint,body,{timeout:30000})
            setSetup(data)
            if(body.action==='clear'||body.action==='sync')setResultVersion(v=>v+1)
        }catch(e){failure(e)}finally{setBusy(false)}
    }
    const state=setup?.run_state||'idle'
    const status=activeStates.includes(state)||['success','error','idle'].includes(state)?state:'idle'
    return <section className="border-t border-border pt-6 space-y-4">
        <h3 className="text-base font-semibold text-foreground">{t('title')}</h3>
        <p className="text-sm text-secondary-foreground">{t('intro')}</p>
        {error&&<p role="alert" className="text-sm text-error">{error}</p>}
        {!setup?<button type="button" className={button} onClick={load}>{t('load')}</button>:<form onSubmit={save} className="technical-form-group">
            <fieldset disabled={busy||running} className="grid gap-4 sm:grid-cols-2 min-w-0 disabled:opacity-75">
                <label className="technical-field-label">{t('bank')}<input className={field} readOnly value={setup.bank_name}/></label>
                <label className="technical-field-label">{t('bankCode')}<input className={field} readOnly value={setup.bank_code}/></label>
                <label className="technical-field-label sm:col-span-2">{t('server')}<input className={field} readOnly value={setup.server_url}/></label>
                <label className="technical-field-label">{t('protocol')}<input className={field} readOnly value={setup.protocol}/></label>
                <label className="technical-field-label">{t('tanMethod')}<input className={field} readOnly value={setup.tan_method}/></label>
                <label className="technical-field-label sm:col-span-2">{t('product')}<input className={field} type="password" maxLength={25} minLength={product?25:undefined} value={product} onChange={e=>{setProduct(e.target.value);markDirty()}} autoComplete="new-password" placeholder={setup.product_valid?t('secretSaved'):t('productPlaceholder')}/></label>
                <label className="technical-field-label">{t('login')}<input className={field} maxLength={100} value={setup.login_name} autoComplete="off" onChange={e=>update('login_name',e.target.value)}/></label>
                <label className="technical-field-label">{t('pin')}<input className={field} type="password" maxLength={100} value={pin} onChange={e=>{setPin(e.target.value);markDirty()}} placeholder={setup.pin_saved?t('secretSaved'):t('pinPlaceholder')} autoComplete="new-password"/></label>
                <label className="technical-field-label">{t('iban')}<input className={field} maxLength={42} value={setup.iban} onChange={e=>update('iban',e.target.value)} placeholder="DE…"/></label>
                <label className="technical-field-label">{t('tanMedium')}<input className={field} maxLength={100} value={setup.tan_medium} onChange={e=>update('tan_medium',e.target.value)} autoComplete="off" placeholder={t('tanMediumPlaceholder')}/></label>
                <label className="technical-field-label">{t('from')}<input className={field} type="date" value={setup.import_from||''} onChange={e=>update('import_from',e.target.value)}/></label>
            </fieldset>
            <div className="flex flex-wrap gap-2">
                <button type="submit" disabled={busy||running} className="technical-action technical-action-primary"><Save className="w-4 h-4 shrink-0" aria-hidden="true"/>{t('save')}</button>
                <button type="button" disabled={busy||running||dirty||!setup.connection_available||!setup.import_from} onClick={()=>void action({action:'sync',from_date:setup.import_from})} className={button}><RefreshCw className="w-4 h-4 shrink-0" aria-hidden="true"/>{t('sync')}</button>
                {state==='approval_manual'&&<button type="button" disabled={busy||setup.approval_requested} onClick={()=>void action({action:'confirm_approval'})} className={button}><CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true"/>{t('confirmed')}</button>}
            </div>
            {dirty&&<p className="text-sm text-secondary-foreground">{t('saveFirst')}</p>}
            {saved&&<p role="status" className="text-sm text-success">{t('saved')}</p>}
            <p role="status" className={'text-sm '+(running?'text-warning':state==='success'?'text-success':'text-muted-foreground')}>{t('state_'+status)}</p>
            {setup.error&&<p role="alert" className="text-sm text-error">{setup.error}</p>}
        </form>}
        {setup?.last_success&&<p className="text-sm">{t('lastSuccess',{date:new Date(setup.last_success).toLocaleString(locale)})}</p>}
        <PaymentReconciliationResults key={resultVersion} data={setup} busy={busy||running} available={!!setup} action={action}/>
    </section>
}
