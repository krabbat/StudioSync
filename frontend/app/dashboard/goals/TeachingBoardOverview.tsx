'use client'

import Link from 'next/link'
import {useEffect,useState} from 'react'
import {useRouter} from 'next/navigation'
import {useFormatter,useTranslations} from 'next-intl'
import {ArrowRight,Plus,Music,ListMusic,Clock,Music2} from 'lucide-react'
import MetricCard from '@/components/ui/MetricCard'
import {PageHeading,PageAction} from '@/components/ui/workspace'
import {useDashboardSubsection} from '@/contexts/DashboardLocationContext'
import api from '@/services/api'
import {endpoint} from '../teaching-concept/useConceptPersistence'
import type {ItemStatus,Pupil} from '../teaching-concept/concept'
import {isCurrentPiece} from '../teaching-concept/repertoire'
import {button,control} from './board'

type BoardRow={id:string;student:string;student_name:string;title:string;composer:string;status:ItemStatus;last_played:string|null}
const statuses=['','planned','working','paused','done','abandoned'] as const
const pageSize=50

export function profileHref(student:string,view='overview',piece?:string,add=false,legacy?:string){
 const params=new URLSearchParams()
 if(student)params.set('student',student)
 if(piece)params.set('piece',piece)
 if(add)params.set('new','1')
 if(legacy)params.set('legacy',legacy)
 return '/dashboard/teaching-concept/'+view+(params.size?'?'+params:'')
}

export default function TeachingBoardOverview(){
 const t=useTranslations('LessonBoard'),tc=useTranslations('TeachingConcept'),format=useFormatter(),router=useRouter()
 const [students,setStudents]=useState<Pupil[]>([]),[rows,setRows]=useState<BoardRow[]>([]),[loading,setLoading]=useState(true),[failed,setFailed]=useState(false),[retry,setRetry]=useState(0)
 const [selected,setSelected]=useState(''),[status,setStatus]=useState<typeof statuses[number]>(''),[page,setPage]=useState(1)
 useDashboardSubsection('')
 useEffect(()=>{
  const abort=new AbortController();setLoading(true);setFailed(false)
  void Promise.all([api.get<Pupil[]>(endpoint,{signal:abort.signal}),api.get<BoardRow[]>(endpoint+'board-overview/',{signal:abort.signal})]).then(([p,r])=>{
   if(!abort.signal.aborted){setStudents(p.data);setRows(r.data);setLoading(false)}
  },()=>{if(!abort.signal.aborted){setFailed(true);setLoading(false)}})
  return()=>abort.abort()
 },[retry])
 const studentRows=rows.filter(row=>!selected||row.student===selected)
 const counts={
  current:studentRows.filter(row=>isCurrentPiece(row.status)).length,
  planned:studentRows.filter(row=>row.status==='planned').length,
  deferred:studentRows.filter(row=>row.status==='abandoned').length,
  begun:studentRows.filter(row=>row.status==='begun').length,
 }
 const metricValue=(value:number)=>loading||failed?'–':value
 const filtered=studentRows.filter(row=>!status||(status==='working'?isCurrentPiece(row.status):row.status===status))
 const visible=filtered.slice((page-1)*pageSize,page*pageSize)
 return <section className="flex max-h-full w-full max-w-[1600px] mx-auto flex-col gap-4 px-4 sm:px-6 lg:px-8 pb-8 pt-4">
  <PageHeading className="shrink-0" title={t('overview')} description={t('overviewSubtitle')} actions={<PageAction disabled={students.length===0} onClick={()=>router.push(profileHref(selected,'repertoire',undefined,true))}><Plus size={16}/>{t('newEntry')}</PageAction>}/>
  <div className="grid shrink-0 auto-rows-fr items-stretch grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4" style={{paddingBottom: 'calc(1rem * var(--design-utility-density, 1) + 10px)'}}>
   <MetricCard title={tc('currentPieces')} value={metricValue(counts.current)} icon={<Music size={24}/>} color="blue"/>
   <MetricCard title={t('statPlannedPieces')} value={metricValue(counts.planned)} icon={<ListMusic size={24}/>} color="purple"/>
   <MetricCard title={t('statDeferredPieces')} value={metricValue(counts.deferred)} icon={<Clock size={24}/>} color="orange"/>
   <MetricCard title={t('statBegunPieces')} value={metricValue(counts.begun)} subtitle={tc('begun')} icon={<Music2 size={24}/>} color="green"/>
  </div>
  <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 rounded-design-panel border border-border bg-card p-3 shadow-design-raised">
   <div className="flex items-center gap-1 rounded-design-group bg-muted border border-border p-1">
    <select className={control} aria-label={t('student')} value={selected} onChange={event=>{setSelected(event.target.value);setPage(1)}}>
     <option value="">{t('allStudents')}</option>{students.map(item=><option value={item.id} key={item.id}>{item.name}</option>)}
    </select>
    <button className={button} type="button" disabled={!selected} onClick={()=>router.push(profileHref(selected))}>{t('openProfile')}</button>
   </div>
   <div className="flex flex-wrap items-center gap-1 p-1 bg-muted rounded-design-group border border-border" aria-label={t('status')}>
    {statuses.map(item=><button key={item} type="button" aria-pressed={status===item} className={`px-3 py-2 rounded-design-control text-design-10 font-black uppercase tracking-wide whitespace-nowrap transition-colors ${status===item?'bg-card text-primary-text shadow-design':'text-muted-foreground hover:text-foreground'}`} onClick={()=>{setStatus(item);setPage(1)}}>{item?tc(item):t('allStatuses')}</button>)}
   </div>
  </div>
  {loading?<p role="status" className="text-sm text-secondary-foreground">{t('loading')}</p>:failed?<div className="space-y-2"><p role="alert" className="text-sm text-error">{t('loadFailed')}</p><button className={button} onClick={()=>setRetry(x=>x+1)}>{tc('retry')}</button></div>:visible.length===0?<p className="rounded-design-panel border border-border bg-card p-4 text-sm shadow-design">{t('noEntries')}</p>:
   <div className={`overflow-auto rounded-design-panel border border-border bg-card shadow-design-raised ${visible.length>1?'min-h-28':'shrink-0'}`}><div className="min-w-[34rem]">
    <div className="sticky top-0 z-10 grid grid-cols-[1fr_1.7fr_1.2fr_.8fr_1fr_auto] items-center gap-2 border-b border-border bg-muted px-3 py-3 text-xs font-bold text-muted-foreground" aria-hidden="true">
     <span>{t('student')}</span><span>{t('entryTitle')}</span><span>{t('category')}</span><span>{t('status')}</span><span>{tc('repLast')}</span><span className="w-4"/>
    </div>
    <ul>{visible.map(row=><li key={row.student+':'+row.id}><Link href={profileHref(row.student,'repertoire',row.id)} className="grid min-h-11 grid-cols-[1fr_1.7fr_1.2fr_.8fr_1fr_auto] items-center gap-2 px-3 py-2 text-sm hover:bg-muted/70">
     <span className="break-words">{row.student_name}</span><span className="min-w-0 break-words font-medium">{[row.composer,row.title].filter(Boolean).join(' – ')}</span>
     <span className="break-words">{tc(isCurrentPiece(row.status)?'currentPieces':row.status==='done'?'repCompleted':'repOther')}</span><span>{tc(row.status)}</span>
     {row.last_played?<time dateTime={row.last_played} className="text-xs text-secondary-foreground">{format.dateTime(new Date(row.last_played+'T12:00:00'),{dateStyle:'medium'})}</time>:<span className="text-xs text-muted-foreground">{tc('repUnknown')}</span>}
     <ArrowRight size={16} className="text-muted-foreground" aria-hidden/>
    </Link></li>)}</ul>
   </div></div>}
  {(page>1||filtered.length>page*pageSize)&&<nav aria-label={t('pages')} className="flex shrink-0 gap-2">
   <button className={button} type="button" disabled={page===1||loading} onClick={()=>setPage(page-1)}>{t('previous')}</button>
   <button className={button} type="button" disabled={filtered.length<=page*pageSize||loading} onClick={()=>setPage(page+1)}>{t('next')}</button>
  </nav>}
 </section>
}
