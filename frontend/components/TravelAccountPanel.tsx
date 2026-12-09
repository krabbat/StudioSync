'use client'

import {useState} from 'react'
import {useLocale,useTranslations} from 'next-intl'
import {toast} from 'react-hot-toast'
import api from '@/services/api'
import {Button} from '@/components/ui/button'

type State = 'occurred'|'none'|'review'
type Journey = {id:number;day:string;state:State;amount:string;note:string;manual:boolean}
type Posting = {kind:'monthly'|'manual'|'annual'|'final';through:string;amount:string;invoice:string|null}
type Account = {through:string;closed:boolean;actual:string;billed:string;settled:string;balance:string;unresolved:number;journeys:Journey[];postings:Posting[];invoice?:string|null;invoice_number?:string|null}

function berlinDate(){
    const parts=new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Berlin',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date())
    return ['year','month','day'].map(k=>parts.find(p=>p.type===k)?.value||'').join('-')
}

export default function TravelAccountPanel({studentId}:{studentId:string}){
    const t=useTranslations('TravelAccount'),locale=useLocale()
    const [opened,setOpened]=useState(false),[busy,setBusy]=useState(false)
    const [through,setThrough]=useState(berlinDate),[day,setDay]=useState(berlinDate)
    const [note,setNote]=useState(''),[data,setData]=useState<Account|null>(null)
    const [error,setError]=useState('')
    const endpoint='/students/'+encodeURIComponent(studentId)+'/travel-account/'
    const money=(v:string)=>new Intl.NumberFormat(locale,{style:'currency',currency:'EUR'}).format(Number(v))
    const displayDate=(v:string)=>new Intl.DateTimeFormat(locale,{dateStyle:'medium'}).format(new Date(v+'T12:00:00'))
    const control='block w-full min-w-0 max-w-[12rem] rounded-design-control border border-input bg-card text-card-foreground px-3 py-2'
    async function perform(action:string,extra:Record<string,unknown>={}){
        if(busy||!through)return
        setBusy(true);setError('')
        try{
            const res=await api.post<Account>(endpoint,{action,through,...extra})
            setData(res.data);setThrough(res.data.through)
            if(action==='settle')toast.success(res.data.invoice_number?t('created',{number:res.data.invoice_number}):t('balanced'))
            if(action==='add')setNote('')
        }catch(e:any){
            const code=e?.response?.data?.code
            setError(typeof code==='string'&&['unresolved_travel','travel_cutoff_before_settlement','travel_recipient_changed','travel_balance_changed'].includes(code)?t(code):t('failed'))
        }finally{setBusy(false)}
    }
    const current=data?.through===through
    return <div className="space-y-3">
        <Button type="button" variant="outline" aria-expanded={opened} onClick={()=>{setOpened(!opened);if(!opened&&!data)void perform('refresh')}}>{t('heading')}</Button>
        {opened&&<div className="rounded-design-control border border-border bg-card text-card-foreground p-4 space-y-4">
            <div className="flex flex-wrap gap-3 items-end">
                <label className="text-sm space-y-1"><span>{t('through')}</span><input type="date" className={control} max={berlinDate()} value={through} disabled={busy} onChange={e=>setThrough(e.target.value)}/></label>
                <Button type="button" variant="outline" disabled={busy||!through} onClick={()=>void perform('refresh')}>{t('refresh')}</Button>
            </div>
            {error&&<p role="alert" className="text-sm text-error">{error}</p>}
            {busy&&!data&&<p className="text-sm text-muted-foreground">{t('loading')}</p>}
            {data&&current&&<>
                <dl className="grid grid-cols-2 gap-3 text-sm">
                    <div><dt className="text-muted-foreground">{t('actual')}</dt><dd className="font-semibold tabular-nums">{money(data.actual)}</dd></div>
                    <div><dt className="text-muted-foreground">{t('billed')}</dt><dd className="font-semibold tabular-nums">{money(data.billed)}</dd></div>
                    <div><dt className="text-muted-foreground">{t('settled')}</dt><dd className="font-semibold tabular-nums">{money(data.settled)}</dd></div>
                    <div><dt className="text-muted-foreground">{t(Number(data.balance)<0?'credit':'balance')}</dt><dd className="font-semibold tabular-nums">{money(data.balance)}</dd></div>
                </dl>
                {data.closed&&<p className="text-sm text-muted-foreground">{t('closed')}</p>}
                {data.unresolved>0&&<p className="text-sm text-warning">{t('unresolved',{count:data.unresolved})}</p>}
                <div className="flex flex-wrap gap-3 items-center">
                    <Button type="button" disabled={busy||data.unresolved>0||Number(data.balance)===0} onClick={()=>{if(window.confirm(t('confirmSettle',{amount:money(data.balance),date:displayDate(through)})))void perform('settle',{expected_balance:data.balance})}}>{t('settle')}</Button>
                    <span className="text-xs text-muted-foreground">{t('draftHint')}</span>
                </div>
                <div className="space-y-2">
                    <h3 className="text-sm font-semibold">{t('journeys')}</h3>
                    <div className="max-h-72 overflow-y-auto space-y-2">
                        {data.journeys.length===0&&<p className="text-sm text-muted-foreground">{t('empty')}</p>}
                        {data.journeys.map(row=><div key={row.id} className="flex flex-wrap items-center justify-between gap-2 text-sm">
                            <span>{displayDate(row.day)}{row.manual?' · '+t('manual'):''}{row.note?' · '+row.note:''}</span>
                            <div className="flex gap-2 items-center"><span className="tabular-nums">{money(row.state==='occurred'?row.amount:'0')}</span>
                                <select aria-label={t('state')} disabled={busy} value={row.state} className={control} onChange={e=>void perform('resolve',{id:row.id,state:e.target.value,note:row.note})}>
                                    {(['review','occurred','none'] as State[]).map(status=><option key={status} value={status}>{t(status)}</option>)}
                                </select>
                            </div>
                        </div>)}
                    </div>
                    <div className="flex flex-wrap gap-3 items-end">
                        <label className="text-sm space-y-1"><span>{t('journeyDate')}</span><input type="date" className={control} min={through.slice(0,4)+'-01-01'} max={through} value={day} disabled={busy} onChange={e=>setDay(e.target.value)}/></label>
                        <label className="text-sm space-y-1 flex-1 min-w-[8rem]"><span>{t('note')}</span><input type="text" maxLength={1000} className={control+' max-w-none'} value={note} disabled={busy} onChange={e=>setNote(e.target.value)}/></label>
                        <Button type="button" variant="outline" disabled={busy||!day||day>through||day.slice(0,4)!==through.slice(0,4)} onClick={()=>void perform('add',{day,note,token:crypto.randomUUID()})}>{t('addJourney')}</Button>
                    </div>
                </div>
                {data.postings.length>0&&<details className="space-y-2"><summary className="cursor-pointer text-sm font-semibold">{t('postings')}</summary><div className="max-h-48 overflow-y-auto space-y-2">{data.postings.map((row,index)=><div key={index} className="flex justify-between gap-3 text-sm"><span>{displayDate(row.through)} · {t(row.kind)}</span><span className="tabular-nums">{money(row.amount)}</span></div>)}</div></details>}
            </>}
        </div>}
    </div>
}
