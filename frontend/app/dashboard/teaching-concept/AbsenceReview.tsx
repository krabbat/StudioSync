'use client'
import {useEffect,useRef,useState} from 'react'
import {useLocale,useTranslations} from 'next-intl'
import {Button} from '@/components/ui/button'
import api from '@/services/api'
import {endpoint} from './useConceptPersistence'

type Pending={id:string;student_id:string;name:string;start:string;end:string;attendance_seconds:number|null;tracking_uncertain:boolean;participants:{id:string;name:string}[]}
type Reason='student_cancelled'|'teacher_cancelled'|'non_teaching_day'|'tracking_error'|'other'
type Result={id:string;status:string;pending:Pending[]}

export default function AbsenceReview({studentId,view,onResolved}:{studentId?:string;view:string;onResolved:(id:string,status:Result['status'])=>void}){
 const t=useTranslations('TeachingConcept'),locale=useLocale(),dialog=useRef<HTMLDialogElement>(null)
 const url=studentId?endpoint+studentId+'/absence-reviews/':endpoint+'pending-absence-reviews/'
 const [queue,setQueue]=useState<Pending[]>([]),[reason,setReason]=useState<Reason|''>(''),[comment,setComment]=useState(''),[credit,setCredit]=useState<boolean|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState(false),[retry,setRetry]=useState(0)
 const [participant,setParticipant]=useState('')
 const current=queue[0],open=!!current||error
 useEffect(()=>{
  const abort=new AbortController()
  void api.get<Pending[]>(url,{signal:abort.signal}).then(({data})=>{
   if(!abort.signal.aborted){setQueue(data);setError(false)}
  },()=>{if(!abort.signal.aborted)setError(true)})
  return()=>abort.abort()
 },[url,view,retry])
 useEffect(()=>{
  setReason('');setComment('');setCredit(null);setParticipant('')
 },[current?.id,current?.participants.length])
 useEffect(()=>{
  const el=dialog.current;if(!el)return
  if(open&&!el.open)el.showModal()
  if(!open&&el.open)el.close()
  return()=>{if(el.open)el.close()}
 },[open])
 async function save(){
  if(!current||!reason||busy||(reason==='other'&&(credit===null||!comment.trim())))return
  setBusy(true);setError(false)
  try{
   const target=endpoint+current.student_id+'/absence-reviews/'
   const {data}=await api.post<Result>(target,{lesson_id:current.id,reason,comment,...(reason==='other'?{credited:credit}:{}),...(participant?{participant_id:participant}:{})})
   onResolved(data.id,data.status);setReason('');setComment('');setCredit(null);setParticipant('')
   if(studentId)setQueue(data.pending)
   else {const refreshed=await api.get<Pending[]>(url);setQueue(refreshed.data)}
  }catch(e){
   const response=(e as {response?:{status?:number;data?:{pending?:Pending[]}}}).response
   if(response?.status===409&&Array.isArray(response.data?.pending)){if(studentId)setQueue(response.data.pending);setRetry(v=>v+1)}
   else setError(true)
  }finally{setBusy(false)}
 }
 const day=new Intl.DateTimeFormat(locale,{dateStyle:'medium',timeZone:'Europe/Berlin'})
 const time=new Intl.DateTimeFormat(locale,{hour:'2-digit',minute:'2-digit',timeZone:'Europe/Berlin'})
 return <dialog ref={dialog} onCancel={e=>e.preventDefault()} aria-labelledby="absence-review-title"
  className="m-auto w-[min(34rem,calc(100vw-2rem))] max-h-[90dvh] overflow-auto rounded-design-panel border border-border bg-card p-5 text-card-foreground shadow-design-raised backdrop:bg-black/50">
  <h2 id="absence-review-title" className="text-lg font-bold">{t('absenceReviewTitle')}</h2>
  {current&&<form className="mt-3 space-y-3" onSubmit={e=>{e.preventDefault();void save()}}>
   <p className="text-sm font-semibold tabular-nums">{day.format(new Date(current.start))} · {time.format(new Date(current.start))}–{time.format(new Date(current.end))}{queue.length>1&&' · '+t('absenceReviewCount',{count:queue.length})}</p>
   <p className="font-semibold">{current.name}</p>
   <p className="text-sm text-muted-foreground">{t(current.tracking_uncertain?'absenceUncertainHint':'absenceReviewHint')}</p>
   {!!current.participants.length&&<div className="space-y-2 rounded-design-control border border-border p-3">
    <p className="text-xs font-semibold">{t('absenceParticipants')}</p>
    <p className="text-sm">{current.participants.map(p=>p.name).join(', ')}</p>
    <label className="block space-y-1 text-sm">{t('absenceApplyTo')}<select className="workspace-control block w-full" value={participant} disabled={busy} onChange={e=>setParticipant(e.target.value)}>
     <option value="">{t('absenceAllParticipants')}</option>
     {current.participants.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}
    </select></label>
   </div>}
   <fieldset className="space-y-2" disabled={busy}>
    {(['student_cancelled','teacher_cancelled','non_teaching_day','tracking_error','other'] as const).map(item=><label key={item} className="flex items-center gap-2 text-sm"><input type="radio" name="absence-reason" className="size-4 accent-primary" checked={reason===item} onChange={()=>{setReason(item);setCredit(null)}} required/>{t('absenceReason_'+item)}</label>)}
   </fieldset>
   {reason==='other'&&<fieldset className="space-y-2" disabled={busy}><legend className="text-sm font-semibold">{t('absenceOtherCredit')}</legend>{[true,false].map(value=><label key={String(value)} className="flex gap-2 items-center text-sm"><input type="radio" name="absence-credit" checked={credit===value} onChange={()=>setCredit(value)} className="size-4 accent-primary" required/>{t(value?'absenceCreditYes':'absenceCreditNo')}</label>)}</fieldset>}
   <label className="block space-y-1 text-sm">{t('absenceComment')}<textarea className="workspace-control block w-full min-w-0" rows={2} maxLength={1000} value={comment} disabled={busy} required={reason==='other'} onChange={e=>setComment(e.target.value)}/></label>
   <p className="text-sm font-medium">{t(reason==='tracking_error'?'absenceCreditTaught':reason==='teacher_cancelled'||reason==='non_teaching_day'||(reason==='other'&&credit===false)?'absenceCreditNo':reason==='student_cancelled'||(reason==='other'&&credit===true)?'absenceCreditYes':current.tracking_uncertain||current.participants.length?'absenceAwaitingCredit':'absenceProvisional')}</p>
   <Button type="submit" disabled={busy||!reason||(reason==='other'&&(credit===null||!comment.trim()))}>{t(busy?'save_saving':'absenceSave')}</Button>
  </form>}
  {error&&<div role="alert" className="mt-3 flex flex-wrap items-center gap-2 text-sm text-error"><span>{t('absenceReviewError')}</span><Button variant="outline" type="button" disabled={busy} onClick={()=>setRetry(x=>x+1)}>{t('retry')}</Button></div>}
 </dialog>
}
