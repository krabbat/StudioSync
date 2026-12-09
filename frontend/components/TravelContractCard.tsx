'use client'

import {useEffect,useState,type FormEvent} from 'react'
import {useLocale,useTranslations} from 'next-intl'
import {toast} from 'react-hot-toast'
import api from '@/services/api'
import ReferenceFormGroup from '@/components/ReferenceFormGroup'
import TravelAccountPanel from '@/components/TravelAccountPanel'
import {travelPreview,parseTravelNumber} from '@/lib/travelContract.mjs'

type Settings = {
    travel_enabled:boolean
    travel_rate:string
    travel_distance_km:string
    calendar_year:number
    calendar_year_quota:number
}

export default function TravelContractCard({studentId,readOnly,referenceForm,contractStart,contractEnd}: {
    studentId:string
    readOnly:boolean
    referenceForm:boolean
    contractStart:string
    contractEnd:string|null
}){
    const t=useTranslations('TravelContract'), locale=useLocale()
    const [data,setData]=useState<Settings|null>(null)
    const [enabled,setEnabled]=useState(false),[rate,setRate]=useState(''),[distance,setDistance]=useState('')
    const [loading,setLoading]=useState(true),[error,setError]=useState(false),[saving,setSaving]=useState(false)
    const [feedback,setFeedback]=useState('')
    const [retry,setRetry]=useState(0)
    const url='/students/'+encodeURIComponent(studentId)+'/contract-travel/'
    function adopt(value:Settings){
        setData(value);setEnabled(value.travel_enabled)
        setRate(locale.startsWith('de')?value.travel_rate.replace('.',','):value.travel_rate)
        setDistance(locale.startsWith('de')?value.travel_distance_km.replace('.',','):value.travel_distance_km)
    }
    useEffect(()=>{
        let active=true
        setLoading(true);setError(false);setFeedback('')
        void api.get<Settings|null>(url).then(({data})=>{
            if(!active)return
            if(data)adopt(data);else setError(true)
        },()=>{if(active)setError(true)}).finally(()=>{if(active)setLoading(false)})
        return()=>{active=false}
    },[url,contractStart,contractEnd,locale,retry])
    const preview=travelPreview(enabled,rate,distance)
    const currency=new Intl.NumberFormat(locale,{style:'currency',currency:'EUR'})
    const locked=readOnly||saving
    const inputClass='block w-full max-w-[10rem] rounded-design-control border border-input px-4 py-3 text-foreground outline-none '+(locked?'bg-muted/40 cursor-default':(referenceForm?'bg-card':'bg-background')+' focus:border-primary focus:ring-1 focus:ring-primary')
    async function save(e:FormEvent<HTMLFormElement>){
        e.preventDefault()
        if(locked)return
        const r=parseTravelNumber(rate),d=parseTravelNumber(distance)
        if(r===null||d===null||(enabled&&(!r||!d))){
            setFeedback(t('invalid'));return
        }
        setSaving(true);setFeedback('')
        try{
            const {data}=await api.put<Settings>(url,{travel_enabled:enabled,travel_rate:(r/100).toFixed(2),travel_distance_km:(d/100).toFixed(2)})
            adopt(data);toast.success(t('saved'))
        }catch(e:any){setFeedback(e?.response?.data?.code==='duplicate_travel_payer'?t('duplicatePayer'):t('saveFailed'))}finally{setSaving(false)}
    }
    return <section className={referenceForm?"bg-card text-card-foreground rounded-design-control shadow-design border border-border p-8 space-y-8":"rounded-design-group border border-border bg-card text-card-foreground p-6 sm:p-8 space-y-5"}>
        <header className="space-y-1">
            <h2 className="text-xl font-bold text-card-foreground">{t('heading')}</h2>
            <p className="text-sm text-muted-foreground">{t('hint')}</p>
        </header>
        {loading?<p className="text-sm text-muted-foreground">{t('loading')}</p>:error||!data?<div className="flex items-center gap-3"><p role="alert" className="text-sm text-error">{t('loadFailed')}</p><button type="button" className="text-sm underline" onClick={()=>setRetry(x=>x+1)}>{t('retry')}</button></div>:<form onSubmit={save} onChangeCapture={()=>setFeedback('')} className="space-y-5">
            <ReferenceFormGroup enabled={referenceForm}>
                <label className="flex items-center gap-2 text-sm font-medium"><input type="checkbox" checked={enabled} disabled={locked} onChange={e=>setEnabled(e.target.checked)}/>{t('enabled')}</label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <label className="block min-w-0 space-y-1 text-sm font-medium">{t('rate')}<input className={inputClass} type="text" inputMode="decimal" value={rate} readOnly={locked} disabled={!enabled} onChange={e=>setRate(e.target.value)}/></label>
                    <label className="block min-w-0 space-y-1 text-sm font-medium">{t('distance')}<input className={inputClass} type="text" inputMode="decimal" value={distance} readOnly={locked} disabled={!enabled} onChange={e=>setDistance(e.target.value)}/><span className="block text-xs text-muted-foreground">{t('distanceHint')}</span></label>
                </div>
                <dl className="space-y-2 text-sm">
                    <div className="flex items-center justify-between gap-3"><dt>{t('trip')}</dt><dd className="tabular-nums">{preview?currency.format(preview.trip/100):'–'}</dd></div>
                    <div className="flex items-center justify-between gap-3"><dt>{t('annual')}</dt><dd className="tabular-nums">{preview?currency.format(preview.annual/100):'–'}</dd></div>
                    <div className="flex items-center justify-between gap-3 font-semibold"><dt>{t('monthly')}</dt><dd className="tabular-nums">{preview?currency.format(preview.monthly/100):'–'}</dd></div>
                    <div className="flex items-center justify-between gap-3"><dt>{t('quotaPreview',{year:data.calendar_year})}</dt><dd className="tabular-nums">{t('units',{count:data.calendar_year_quota})}</dd></div>
                </dl>
                <p className="text-xs text-muted-foreground">{t('previewHint')}</p>
                {!readOnly&&<p className="text-xs text-muted-foreground">{t('sharedHint')}</p>}
            </ReferenceFormGroup>
            {!readOnly&&<div className="flex flex-col items-start gap-3"><button type="submit" disabled={saving} className="rounded-design-control bg-primary px-5 py-3 font-bold text-primary-foreground disabled:opacity-50">{t(saving?'saving':'save')}</button>{feedback&&<p role="alert" className="text-sm text-error">{feedback}</p>}</div>}
        </form>}
        {!readOnly&&data&&<TravelAccountPanel key={studentId} studentId={studentId}/>}
    </section>
}
