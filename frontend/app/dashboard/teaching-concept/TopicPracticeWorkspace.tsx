'use client'

import {useEffect,useLayoutEffect,useRef,useState,type ReactNode} from 'react'
import {useLocale,useTranslations} from 'next-intl'
import {Check,ChevronDown,ChevronRight,Plus,Trash2} from 'lucide-react'
import {Button} from '@/components/ui/button'
import {WorkspacePanel,WorkspaceTable} from '@/components/ui/workspace'
import {HistoryList} from './HistoryList'
import {compareHistory,historyDateLabel,lastTopicRating} from './history'
import {statuses,statusClass,type Entry,type Status,type Topic} from './concept'

type Props={
 topics:Topic[];chosen:Topic;labelFor:(topic:Topic)=>string;stage:(id:string)=>Status;
 draft:string;onDraft:(value:string)=>void;onAdd:(done:()=>void)=>void;onDelete:(id:string)=>void;customIds:Set<string>;
 onSelect:(id:string,done:()=>void)=>void;onRate:(value:Status)=>string|undefined;onPlan:()=>string;
 planIds:string[];saveStatus:'saved'|'saving'|'error'|'conflict';history:Entry[];
 topicName:(id:string)=>string;eventLabel:(entry:Entry)=>string;eventResult:(entry:Entry)=>string;
 onDeleteEvent:(entry:Entry)=>void;onClearNote:(entry:Entry)=>void;children:ReactNode;textNotes:ReactNode;projectIdeas?:ReactNode;historyTitle?:string
}
const statusTone:Record<Status,string>={open:'bg-muted text-muted-foreground',introduced:'bg-information-soft text-information',working:'bg-warning-soft text-warning',secure:'bg-success-soft text-success',difficulty:'bg-error-soft text-error'}
const projectHistoryTone:Record<string,string>={planned:'bg-information-soft text-information',working:'bg-warning-soft text-warning',done:'bg-success-soft text-success',abandoned:'bg-muted text-muted-foreground'}
const ratingTone=['','bg-error-soft text-error','bg-warning-soft text-warning','bg-information-soft text-information','bg-success-soft text-success']

export function TopicPracticeWorkspace({topics,chosen,labelFor,stage,draft,onDraft,onAdd,onDelete,customIds,onSelect,onRate,onPlan,planIds,saveStatus,history,topicName,eventLabel,eventResult,onDeleteEvent,onClearNote,children,textNotes,projectIdeas,historyTitle}:Props){
 const t=useTranslations('TeachingConcept'),locale=useLocale()
 const [open,setOpen]=useState(false),[visibleCount,setVisibleCount]=useState(0),[listOffset,setListOffset]=useState(0)
 const [action,setAction]=useState<{kind:'rating'|'plan';id:string;value?:Status}|null>(null)
 const actionLock=useRef(false)
 const topicBox=useRef<HTMLDivElement>(null),toggle=useRef<HTMLButtonElement>(null),slot=useRef<HTMLDivElement>(null),list=useRef<HTMLDivElement>(null)
 const rows=[...history].sort(compareHistory)
 const lastRating=lastTopicRating(history,chosen.id)
 const dateFormat=new Intl.DateTimeFormat(locale,{day:'2-digit',month:'2-digit',year:'numeric',timeZone:'Europe/Berlin'})
 const timeFormat=new Intl.DateTimeFormat(locale,{hour:'2-digit',minute:'2-digit',hourCycle:'h23',timeZone:'Europe/Berlin'})
 function recordedTime(entry:Entry){if(!entry.recordedAt)return '–';const recorded=new Date(entry.recordedAt);if(!Number.isFinite(recorded.getTime()))return '–';const day=dateFormat.format(recorded),eventDay=historyDateLabel({...entry,recordedAt:undefined},locale);return (day!==eventDay?day+' · ':'')+timeFormat.format(recorded)}
 const actionConfirmed=Boolean(action&&saveStatus==='saved'&&(action.kind==='plan'?planIds.includes(action.id):history.some(entry=>entry.id===action.id&&entry.kind==='status')))
 const actionError=Boolean(action&&(saveStatus==='error'||saveStatus==='conflict'))
 const actionPending=Boolean(action&&!actionConfirmed&&!actionError)
 const actionDisabled=saveStatus!=='saved'||actionPending
 function perform(kind:'rating'|'plan',value?:Status){
  if(actionLock.current||actionDisabled)return
  actionLock.current=true
  const id=kind==='rating'&&value?onRate(value):kind==='plan'?onPlan():undefined
  if(id)setAction({kind,id,value})
  else actionLock.current=false
 }
 useLayoutEffect(()=>{
  const area=slot.current,items=list.current
  if(!area||!items||open)return
  const measure=()=>{
   items.scrollTop=0
   // Measure the actual clipped list viewport, not a parent with different padding.
   const viewport=items.getBoundingClientRect()
   const rows=Array.from(items.querySelectorAll<HTMLElement>('[data-topic-row]'))
   // Move the unused remainder above the preview, not below its last row.
   // Measure relative to the first row so the previous offset cannot reduce the count.
   const start=rows[0]?.getBoundingClientRect().top??viewport.top
   let count=0,used=0
   for(const row of rows){
    const end=row.getBoundingClientRect().bottom-start
    if(end>viewport.height+.1)break
    used=end
    count++
   }
   setVisibleCount(count)
   setListOffset(count>0&&count<rows.length?Math.max(0,viewport.height-used):0)
  }
  measure()
  const observer=new ResizeObserver(measure)
  observer.observe(area);observer.observe(items)
  for(const row of items.querySelectorAll('[data-topic-row]'))observer.observe(row)
  return()=>observer.disconnect()
 },[open,topics,chosen.id])
 useEffect(()=>{
  if(!open)return
  const dismiss=(e:PointerEvent)=>{if(e.target instanceof Node&&!topicBox.current?.contains(e.target))setOpen(false)}
  const escape=(e:KeyboardEvent)=>{if(e.key==='Escape'){setOpen(false);toggle.current?.focus()}}
  document.addEventListener('pointerdown',dismiss,true);document.addEventListener('keydown',escape)
  return()=>{document.removeEventListener('pointerdown',dismiss,true);document.removeEventListener('keydown',escape)}
 },[open])
 useEffect(()=>{
  if((saveStatus==='saved'&&(!action||actionConfirmed))||actionError)actionLock.current=false
  if(!actionConfirmed)return
  const timer=window.setTimeout(()=>setAction(null),3500)
  return()=>window.clearTimeout(timer)
 },[actionConfirmed,actionError,action,saveStatus])
 return <div className="min-w-0 space-y-3" data-topic-practice-workspace>
  <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,2fr)] items-stretch gap-3">
   {/* Only the right panel participates in the grid row's intrinsic height. */}
   <div ref={topicBox} className="relative min-w-0 min-h-0 z-30">
    <WorkspacePanel className="absolute inset-0 flex min-w-0 min-h-0 flex-col overflow-visible p-3">
      <h2 className="text-base font-bold break-words shrink-0 flex items-center teaching-panel-header teaching-panel-header-top -mx-3 -mt-3 px-3 py-2"><button ref={toggle} type="button" aria-expanded={open} aria-controls="practice-topic-options" onClick={()=>setOpen(v=>!v)} className="inline-flex items-center gap-2 text-left appearance-none border-0 bg-transparent p-0 shadow-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring" style={{font:'inherit',color:'inherit'}}><span>{t('topics')}</span><ChevronDown size={18} className={'shrink-0 transition-transform '+(open?'rotate-180':'')}/></button></h2>
      <div ref={slot} className="relative min-h-0 min-w-0 flex-1 mt-1">
       <div id="practice-topic-options" style={{left:'calc(-0.75rem * var(--design-utility-density, 1))',right:'calc(-0.75rem * var(--design-utility-density, 1))'}} className={'absolute top-0 flex min-w-0 flex-col border-0 overflow-hidden '+(open?'workspace-panel rounded-t-none ring-1 ring-border shadow-design-raised max-h-[min(60dvh,32rem)]':'bottom-0')}>
        <div ref={list} style={{paddingTop:listOffset}} className={'min-h-0 flex flex-col gap-0.5 px-3 [scrollbar-gutter:stable] '+(open?'overflow-y-auto overscroll-contain':'flex-1 overflow-hidden')} role="list">
         {topics.map((topic,index)=><div data-topic-row role="listitem" key={topic.id} aria-hidden={!open&&index>=visibleCount||undefined} className={'flex shrink-0 items-center gap-1 text-sm '+(!open&&index>=visibleCount?'invisible':'')}>
          <button type="button" aria-pressed={topic.id===chosen.id} tabIndex={!open&&index>=visibleCount?-1:undefined} className={'flex min-w-0 flex-1 items-center gap-2 rounded-design-control text-left text-sm '+(topic.id===chosen.id?'font-bold':'hover:bg-muted')} onClick={()=>onSelect(topic.id,()=>{setOpen(false);setAction(null)})}>
           <span className={'h-2.5 w-2.5 shrink-0 rounded-full '+statusClass[stage(topic.id)]}/><span className="min-w-0 flex-1 break-words">{labelFor(topic)}</span><ChevronRight size={14} className="shrink-0 text-muted-foreground"/>
          </button>
          {customIds.has(topic.id)&&<Button type="button" variant="ghost" size="list-icon" className={'h-[1lh] leading-[inherit] text-error '+(!open?'invisible':'')} tabIndex={open?undefined:-1} aria-label={t('deleteEntry')+' · '+labelFor(topic)} onClick={()=>onDelete(topic.id)}><Trash2 size={16}/></Button>}
         </div>)}
        </div>
        {open&&<form className="flex shrink-0 flex-wrap gap-2 border-t border-border p-2 bg-card" onSubmit={e=>{e.preventDefault();onAdd(()=>{setOpen(false);setAction(null)})}}>
         <input className="workspace-control flex-1 min-w-0" value={draft} onChange={e=>onDraft(e.target.value)} placeholder={t('topicName')} aria-label={t('topicName')}/>
         <Button type="submit" size="sm" disabled={!draft.trim()}><Plus size={14}/>{t('addTopic')}</Button>
        </form>}
       </div>
      </div>
    </WorkspacePanel>
   </div>
   <WorkspacePanel className="min-w-0 p-3 flex flex-col gap-3" data-practice-rating-panel>
    <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 teaching-panel-header teaching-panel-header-top -mx-3 -mt-3 px-3 py-2">
     <h2 className="text-base font-bold break-words">{labelFor(chosen)}</h2>
     {lastRating&&<span className="ml-auto inline-flex items-center gap-1.5 text-xs text-muted-foreground" aria-label={t('practiceLastRating')+' '+t(lastRating)}>{t('practiceLastRating')}<span className={'h-2.5 w-2.5 shrink-0 rounded-full '+statusClass[lastRating]} title={t(lastRating)}/></span>}
    </div>
    <div className="flex flex-wrap items-center gap-1.5" data-practice-status-choices>
     {statuses.map(value=><button type="button" key={value} disabled={actionDisabled} className={'inline-flex items-center gap-1.5 min-h-9 px-2 py-1 rounded-design-control border text-xs '+(actionPending&&action?.kind==='rating'&&action.value===value?'border-primary bg-muted':'border-border')} onClick={()=>perform('rating',value)}><span className={'h-2.5 w-2.5 shrink-0 rounded-full '+statusClass[value]}/>{t(value)}</button>)}
     <Button type="button" size="sm" className="ml-auto shrink-0" disabled={actionDisabled} onClick={()=>perform('plan')}>{t('practicePlan')}</Button>
    </div>
    <div role="status" aria-live="polite" className={'flex items-center gap-1.5 text-xs '+(actionConfirmed?'text-success':actionError?'text-error':'text-muted-foreground')}>
     {actionConfirmed?<><Check size={16} className="shrink-0"/>{t(action?.kind==='plan'?'practicePlanAdded':'practiceRatingSaved')}</>:actionError?t('save_'+saveStatus):actionPending?t('save_saving'):t('practiceHint')}
    </div>
   </WorkspacePanel>
  </div>
  {projectIdeas??<WorkspacePanel className="min-w-0 p-2" data-practice-drawing>{children}</WorkspacePanel>}
  {textNotes}
  <WorkspacePanel className="min-w-0 overflow-hidden">
   <div className="flex min-h-11 items-center gap-2 bg-muted/50 border-b border-border px-3 py-2 teaching-panel-header teaching-panel-header-top"><h2 className="text-base font-bold text-secondary-foreground">{historyTitle??t('exercises')}</h2><span className="text-xs text-muted-foreground tabular-nums">{rows.length}</span></div>
   {rows.length?<HistoryList count={rows.length} maxVisible={6} label={historyTitle??t('exercises')}><WorkspaceTable><thead><tr><th className="px-3 py-2 text-sm font-semibold">{t('repDate')}</th><th className="px-3 py-2 text-sm font-semibold">{t('practiceTime')}</th><th className="px-3 py-2 text-sm font-semibold">{t('topics')}</th><th className="px-3 py-2 text-sm font-semibold">{t('rating')}</th><th className="w-px"><span className="sr-only">{t('deleteEntry')}</span></th></tr></thead><tbody>
    {rows.map(entry=><tr key={entry.id}><td className="px-3 py-1 text-sm text-muted-foreground align-top">{historyDateLabel({...entry,recordedAt:undefined},locale)}</td><td className="px-3 py-1 text-sm text-muted-foreground align-top">{recordedTime(entry)}</td><td className="px-3 py-1 text-sm break-words align-top"><span>{entry.topics.map(topicName).join(', ')||eventLabel(entry)}</span>{entry.kind==='attempt'&&entry.title&&<p className="text-xs text-muted-foreground break-words">{entry.title}</p>}{entry.note&&<div className="flex items-start gap-1"><p className="flex-1 text-xs text-muted-foreground whitespace-pre-wrap break-words">{entry.note}</p><Button type="button" size="list-icon" variant="ghost" className="text-error" aria-label={t('deleteNote')} onClick={()=>onClearNote(entry)}><Trash2 size={14}/></Button></div>}</td><td className="px-3 py-1 text-sm align-top"><span className={'inline-flex rounded-design-control px-2 py-1 text-xs '+(entry.kind==='item'?(projectHistoryTone[entry.itemStatus??'']??'bg-warning-soft text-warning'):entry.kind==='attempt'?ratingTone[entry.rating??0]:statusTone[entry.status as Status]??'bg-muted text-muted-foreground')}>{eventResult(entry)}</span></td><td className="px-2 py-1 align-top text-right"><Button type="button" size="list-icon" variant="ghost" className="text-error" aria-label={t('deleteEntry')} onClick={()=>onDeleteEvent(entry)}><Trash2 size={16}/></Button></td></tr>)}
   </tbody></WorkspaceTable></HistoryList>:<p className="p-3 text-sm text-muted-foreground">{t('empty')}</p>}
  </WorkspacePanel>
 </div>
}
