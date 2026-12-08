'use client'

import {useEffect,useRef,useState,type ReactNode} from 'react'
import {useLocale,useTranslations} from 'next-intl'
import {Check,ChevronDown,ChevronRight,Plus,Trash2} from 'lucide-react'
import {Button} from '@/components/ui/button'
import {WorkspacePanel,WorkspaceTable} from '@/components/ui/workspace'
import {HistoryList} from './HistoryList'
import {compareHistory,historyDateLabel} from './history'
import {statuses,statusClass,type Entry,type Status,type Topic} from './concept'

type Props={
 topics:Topic[];chosen:Topic;labelFor:(topic:Topic)=>string;stage:(id:string)=>Status;
 draft:string;onDraft:(value:string)=>void;onAdd:(done:()=>void)=>void;onDelete:(id:string)=>void;customIds:Set<string>;
 onSelect:(id:string,done:()=>void)=>void;onRate:(value:Status)=>void;onPlan:()=>string;
 planIds:string[];saveStatus:'saved'|'saving'|'error'|'conflict';history:Entry[];
 topicName:(id:string)=>string;eventLabel:(entry:Entry)=>string;eventResult:(entry:Entry)=>string;
 onDeleteEvent:(entry:Entry)=>void;onClearNote:(entry:Entry)=>void;children:ReactNode
}
const statusTone:Record<Status,string>={open:'bg-muted text-muted-foreground',introduced:'bg-information-soft text-information',working:'bg-warning-soft text-warning',secure:'bg-success-soft text-success',difficulty:'bg-error-soft text-error'}
const ratingTone=['','bg-error-soft text-error','bg-warning-soft text-warning','bg-information-soft text-information','bg-success-soft text-success']

export function TopicPracticeWorkspace({topics,chosen,labelFor,stage,draft,onDraft,onAdd,onDelete,customIds,onSelect,onRate,onPlan,planIds,saveStatus,history,topicName,eventLabel,eventResult,onDeleteEvent,onClearNote,children}:Props){
 const t=useTranslations('TeachingConcept'),locale=useLocale()
 const [open,setOpen]=useState(false),[planId,setPlanId]=useState<string|null>(null)
 const topicBox=useRef<HTMLDivElement>(null),toggle=useRef<HTMLButtonElement>(null)
 const rows=[...history].sort(compareHistory)
 const dateFormat=new Intl.DateTimeFormat(locale,{day:'2-digit',month:'2-digit',year:'numeric',timeZone:'Europe/Berlin'})
 const timeFormat=new Intl.DateTimeFormat(locale,{hour:'2-digit',minute:'2-digit',hourCycle:'h23',timeZone:'Europe/Berlin'})
 function recordedTime(entry:Entry){if(!entry.recordedAt)return '–';const recorded=new Date(entry.recordedAt);if(!Number.isFinite(recorded.getTime()))return '–';const day=dateFormat.format(recorded),eventDay=historyDateLabel({...entry,recordedAt:undefined},locale);return (day!==eventDay?day+' · ':'')+timeFormat.format(recorded)}
 const planConfirmed=Boolean(planId&&planIds.includes(planId)&&saveStatus==='saved')
 useEffect(()=>{
  if(!open)return
  const dismiss=(e:PointerEvent)=>{if(e.target instanceof Node&&!topicBox.current?.contains(e.target))setOpen(false)}
  const escape=(e:KeyboardEvent)=>{if(e.key==='Escape'){setOpen(false);toggle.current?.focus()}}
  document.addEventListener('pointerdown',dismiss,true);document.addEventListener('keydown',escape)
  return()=>{document.removeEventListener('pointerdown',dismiss,true);document.removeEventListener('keydown',escape)}
 },[open])
 useEffect(()=>{
  if(!planConfirmed)return
  const timer=window.setTimeout(()=>setPlanId(null),3500)
  return()=>window.clearTimeout(timer)
 },[planConfirmed,planId])
 return <div className="min-w-0 space-y-3" data-topic-practice-workspace>
  <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,2fr)] items-stretch gap-3">
   <div ref={topicBox} className="relative min-w-0 z-30">
    <WorkspacePanel className="h-full min-w-0 overflow-visible p-3">
     <h2 className="text-base font-bold break-words"><button ref={toggle} type="button" aria-expanded={open} aria-controls="practice-topic-options" onClick={()=>setOpen(v=>!v)} className="flex items-center gap-2 text-left"><span>{t('topics')}</span><ChevronDown size={18} className={'shrink-0 transition-transform '+(open?'rotate-180':'')}/></button></h2>
     <div className="relative min-w-0 mt-2">
      <div className={open?'invisible space-y-1':'space-y-1'} aria-hidden={open||undefined} role="list">
       {topics.slice(0,2).map(topic=><div role="listitem" key={topic.id}><button type="button" aria-pressed={topic.id===chosen.id} tabIndex={open?-1:undefined} className={'flex min-h-7 w-full min-w-0 items-center gap-2 rounded-design-control text-left text-sm '+(topic.id===chosen.id?'font-bold':'hover:bg-muted')} onClick={()=>onSelect(topic.id,()=>{setOpen(false);setPlanId(null)})}><span className={'h-2.5 w-2.5 shrink-0 rounded-full '+statusClass[stage(topic.id)]}/><span className="min-w-0 break-words">{labelFor(topic)}</span></button></div>)}
      </div>
      {open&&<div id="practice-topic-options" className="workspace-panel absolute top-0 -inset-x-3 flex min-w-0 max-h-[min(60dvh,32rem)] flex-col overflow-hidden shadow-design-raised rounded-t-none">
       <div className="min-h-0 overflow-y-auto overscroll-contain px-3" role="list">
        {topics.map(topic=><div role="listitem" key={topic.id} className="flex items-center gap-1">
         <button type="button" aria-pressed={topic.id===chosen.id} className={'flex min-h-7 min-w-0 flex-1 items-center gap-2 rounded-design-control text-left text-sm '+(topic.id===chosen.id?'font-bold':'hover:bg-muted')} onClick={()=>onSelect(topic.id,()=>{setOpen(false);setPlanId(null)})}>
          <span className={'h-2.5 w-2.5 shrink-0 rounded-full '+statusClass[stage(topic.id)]}/><span className="min-w-0 flex-1 break-words">{labelFor(topic)}</span><ChevronRight size={14} className="shrink-0 text-muted-foreground"/>
         </button>
         {customIds.has(topic.id)&&<Button type="button" variant="ghost" size="icon" className="shrink-0 text-error" aria-label={t('deleteEntry')+' · '+labelFor(topic)} onClick={()=>onDelete(topic.id)}><Trash2 size={16}/></Button>}
        </div>)}
       </div>
       <form className="flex shrink-0 flex-wrap gap-2 border-t border-border p-2 bg-card" onSubmit={e=>{e.preventDefault();onAdd(()=>{setOpen(false);setPlanId(null)})}}>
        <input className="workspace-control flex-1 min-w-0" value={draft} onChange={e=>onDraft(e.target.value)} placeholder={t('topicName')} aria-label={t('topicName')}/>
        <Button type="submit" size="sm" disabled={!draft.trim()}><Plus size={14}/>{t('addTopic')}</Button>
       </form>
      </div>}
     </div>
    </WorkspacePanel>
   </div>
   <WorkspacePanel className="min-w-0 p-3 flex flex-col gap-2">
    <h2 className="text-base font-bold break-words">{labelFor(chosen)}</h2>
    <div className="flex flex-wrap items-center gap-1.5">
     {statuses.map(value=><button type="button" key={value} aria-pressed={stage(chosen.id)===value} className={'inline-flex items-center gap-1.5 min-h-9 px-2 py-1 rounded-design-control border text-xs '+(stage(chosen.id)===value?'border-primary bg-muted':'border-border')} onClick={()=>onRate(value)}><span className={'h-2.5 w-2.5 shrink-0 rounded-full '+statusClass[value]}/>{t(value)}</button>)}
     <Button type="button" size="sm" className="ml-auto shrink-0" disabled={Boolean(planId&&saveStatus==='saving')} onClick={()=>setPlanId(onPlan())}>{t('practicePlan')}</Button>
    </div>
    <div role="status" aria-live="polite" className={'min-h-10 flex items-center gap-1.5 text-xs '+(planConfirmed?'text-success':planId&&(saveStatus==='error'||saveStatus==='conflict')?'text-error':'text-muted-foreground')}>
     {planConfirmed?<><Check size={16} className="shrink-0"/>{t('practicePlanAdded')}</>:planId&&saveStatus==='saving'?t('save_saving'):planId&&(saveStatus==='error'||saveStatus==='conflict')?t('save_'+saveStatus):t('practiceHint')}
    </div>
   </WorkspacePanel>
  </div>
  <WorkspacePanel className="min-w-0 p-2" data-practice-drawing>{children}</WorkspacePanel>
  <WorkspacePanel className="min-w-0 overflow-hidden">
   <div className="flex min-h-11 items-center gap-2 bg-muted/50 border-b border-border px-3 py-2"><h2 className="text-base font-bold text-secondary-foreground">{t('exercises')}</h2><span className="text-xs text-muted-foreground tabular-nums">{rows.length}</span></div>
   {rows.length?<HistoryList count={rows.length} label={t('exercises')}><WorkspaceTable><thead><tr><th className="px-3 py-2 text-sm font-semibold">{t('repDate')}</th><th className="px-3 py-2 text-sm font-semibold">{t('practiceTime')}</th><th className="px-3 py-2 text-sm font-semibold">{t('topics')}</th><th className="px-3 py-2 text-sm font-semibold">{t('rating')}</th><th className="w-px"><span className="sr-only">{t('deleteEntry')}</span></th></tr></thead><tbody>
    {rows.map(entry=><tr key={entry.id}><td className="px-3 py-2 text-sm text-muted-foreground align-top">{historyDateLabel({...entry,recordedAt:undefined},locale)}</td><td className="px-3 py-2 text-sm text-muted-foreground align-top">{recordedTime(entry)}</td><td className="px-3 py-2 text-sm break-words align-top"><span>{entry.topics.map(topicName).join(', ')||eventLabel(entry)}</span>{entry.kind==='attempt'&&entry.title&&<p className="text-xs text-muted-foreground break-words">{entry.title}</p>}{entry.note&&<div className="flex items-start gap-1"><p className="flex-1 text-xs text-muted-foreground whitespace-pre-wrap break-words">{entry.note}</p><Button type="button" size="icon" variant="ghost" className="text-error" aria-label={t('deleteNote')} onClick={()=>onClearNote(entry)}><Trash2 size={14}/></Button></div>}</td><td className="px-3 py-2 text-sm align-top"><span className={'inline-flex rounded-design-control px-2 py-1 text-xs '+(entry.kind==='attempt'?ratingTone[entry.rating??0]:statusTone[entry.status as Status]??'bg-muted text-muted-foreground')}>{eventResult(entry)}</span></td><td className="px-2 py-2 align-top text-right"><Button type="button" size="icon" variant="ghost" className="text-error" aria-label={t('deleteEntry')} onClick={()=>onDeleteEvent(entry)}><Trash2 size={16}/></Button></td></tr>)}
   </tbody></WorkspaceTable></HistoryList>:<p className="p-3 text-sm text-muted-foreground">{t('empty')}</p>}
  </WorkspacePanel>
 </div>
}
