'use client'

import {useState} from 'react'
import {useLocale,useTranslations} from 'next-intl'
import {ArrowDown,ArrowUp,ArrowRight,Check,ChevronDown,Plus,Trash2} from 'lucide-react'
import {Button} from '@/components/ui/button'
import {WorkspacePanel} from '@/components/ui/workspace'
import {domains,statusClass,isLegacyProjectTopic,type ConceptState,type Domain,type Item,type PlanItem,type PupilProfile,type Status,type Topic} from './concept'
import {isCurrentPiece,pieceDates,pieceHistory,repertoireItems,sortRepertoire} from './repertoire'
import {playRatingColors,playRatingLabel} from './playRatings'

type Props={
 state:ConceptState;profile:PupilProfile;topics:Topic[];labelFor:(topic:Topic)=>string;stage:(id:string)=>Status;
 setState:(update:(old:ConceptState)=>ConceptState)=>void;
 onAdd:(title:string,topics:string[],blockId?:string,pieceId?:string)=>string;
 onOpen:(domain:Domain,topic?:string,block?:string,pieceId?:string)=>void;onBlocks:()=>void;sharedBlockIds:string[];onOpenBlock:(id:string)=>void;
 appointmentDate:(date:string)=>string;disabled:boolean
}
export function movePlan(plan:PlanItem[],id:string,delta:number):PlanItem[]{
 const index=plan.findIndex(p=>p.id===id),target=index+delta
 if(index<0||target<0||target>=plan.length||index===target)return plan
 const next=[...plan];[next[index],next[target]]=[next[target],next[index]];return next
}
export function findPlannedPiece(pieces:Item[],id?:string){
 return id?pieces.find(p=>p.id===id||('legacy:'+p.legacyId===id&&Boolean(p.legacyId))):undefined
}
export function PlanningWorkspace({state,profile,topics,labelFor,stage,setState,onAdd,onOpen,onBlocks,sharedBlockIds,onOpenBlock,appointmentDate,disabled}:Props){
 const t=useTranslations('TeachingConcept'),p=useTranslations('LessonPlanning'),locale=useLocale()
 const [expanded,setExpanded]=useState<Domain[]>([])
 const pieces=sortRepertoire(repertoireItems(state,profile.board),state,'title',locale)
 const pieceGroups=[{key:'current',items:pieces.filter(x=>isCurrentPiece(x.status))},{key:'planned',items:pieces.filter(x=>x.status==='planned')},{key:'done',items:pieces.filter(x=>x.status==='done')},{key:'paused',items:pieces.filter(x=>x.status==='paused')},{key:'abandoned',items:pieces.filter(x=>x.status==='abandoned')}] as const
 const topicById=(id:string)=>topics.find(x=>x.id===id)
 const plannedTopic=(id:string)=>state.plan.some(row=>!row.done&&!row.pieceId&&!row.blockId&&row.topics.length===1&&row.topics[0]===id)
 const plannedPiece=(item:Item)=>state.plan.some(row=>!row.done&&findPlannedPiece(pieces,row.pieceId)?.id===item.id)
 const full=state.plan.length>=1000
 function addChoice(title:string,ids:string[],already:boolean,pieceId?:string){if(!already&&!full&&!disabled)onAdd(title,ids,undefined,pieceId)}
 function planDomains(row:PlanItem){
  const found=[...new Set(row.topics.map(id=>topicById(id)?.domain??domains.find(d=>id.startsWith(d+':'))).filter((d):d is Domain=>Boolean(d)))]
  return row.pieceId?[...new Set<Domain>(['repertoire',...found])]:found
 }
 function move(id:string,delta:number){setState(old=>{const plan=movePlan(old.plan,id,delta);return plan===old.plan?old:{...old,plan}})}
 const boxClass='min-w-0 h-[clamp(18rem,45dvh,28rem)] flex flex-col overflow-hidden'
 const headerClass='teaching-panel-header teaching-panel-header-top flex min-h-11 shrink-0 items-center gap-2 px-3 py-2'
 const listClass='min-h-0 min-w-0 flex-1 overflow-y-auto overscroll-y-contain px-3 py-2'
 const addButton=(title:string,already:boolean,action:()=>void)=><Button type="button" size="list-icon" variant="ghost" disabled={disabled||already||full} aria-label={(already?p('alreadyPlanned'):t('addToPlan'))+' · '+title} title={already?p('alreadyPlanned'):t('addToPlan')} onClick={action}>{already?<Check size={16} className="text-success"/>:<Plus size={16}/>}</Button>
 function topicRow(topic:Topic){
  const title=labelFor(topic),value=stage(topic.id),already=plannedTopic(topic.id)
  return <div key={topic.id} role="listitem" className="flex items-center gap-2 min-w-0 py-0.5">
   <span className={'h-2.5 w-2.5 shrink-0 rounded-full '+statusClass[value]} aria-label={t(value)} title={t(value)}/>
   <span className="flex-1 min-w-0 text-sm break-words">{title}</span>
   {addButton(title,already,()=>addChoice(title,[topic.id],already))}
  </div>
 }
 function pieceRow(item:Item){
  const rating=pieceDates(item,pieceHistory(state,item.id)).whole?.rating??0
  const color=playRatingColors[rating]??playRatingColors[0],already=plannedPiece(item)
  const label=rating? t(playRatingLabel(rating)):t(item.status)
  return <div key={item.id} role="listitem" className="flex items-center gap-2 min-w-0 py-0.5">
   <span className={'h-2.5 w-2.5 shrink-0 rounded-full '+color} aria-label={label} title={label}/>
   <span className="flex-1 min-w-0 text-sm break-words">{item.title}{item.composer&&<span className="text-xs text-muted-foreground"> · {item.composer}</span>}</span>
   {addButton(item.title,already,()=>addChoice(item.title,['repertoire:pieces'],already,item.id))}
  </div>
 }
 return <div className="grid grid-cols-2 gap-3 items-stretch min-w-0" data-lesson-planning>
  <WorkspacePanel className={boxClass}>
   <div className={headerClass}><h2 className="flex-1 min-w-0 text-design-10 font-black uppercase tracking-widest text-muted-foreground">{p('contents')}</h2><Button type="button" size="sm" variant="ghost" onClick={onBlocks}>{t('blocks')}<ArrowRight size={14}/></Button></div>
   <div className={listClass} tabIndex={0} aria-label={p('contents')}>
    {domains.map(domain=>{
     const open=expanded.includes(domain),entries=topics.filter(x=>x.domain===domain&&!isLegacyProjectTopic(x)&&(domain!=='repertoire'||Boolean(x.title)))
     return <div key={domain} className="mb-1">
      <button type="button" className="flex items-center gap-2 w-full min-w-0 bg-muted rounded-design-control px-2 py-1 text-left text-sm font-medium text-secondary-foreground" aria-expanded={open} aria-controls={'plan-domain-'+domain} onClick={()=>setExpanded(old=>old.includes(domain)?old.filter(x=>x!==domain):[...old,domain])}><span className="flex-1 min-w-0">{t(domain)}</span><ChevronDown size={16} className={'shrink-0 '+(open?'rotate-180':'')}/></button>
      {open&&<div id={'plan-domain-'+domain} role="list" className="pl-2 pr-1 py-1">
       {domain==='repertoire'&&pieceGroups.filter(g=>g.items.length).map(g=><div key={g.key}><h3 className="text-xs font-medium text-muted-foreground pt-1">{p('pieceGroup.'+g.key)}</h3>{g.items.map(pieceRow)}</div>)}
       {entries.map(topicRow)}
       {!entries.length&&(domain!=='repertoire'||!pieces.length)&&<p className="text-xs text-muted-foreground">{t('empty')}</p>}
      </div>}
     </div>
    })}
   </div>
  </WorkspacePanel>
  <WorkspacePanel className={boxClass}>
   <div className={headerClass}><h2 className="flex-1 min-w-0 text-design-10 font-black uppercase tracking-widest text-muted-foreground">{p('planned')}</h2><span className="text-xs text-muted-foreground tabular-nums">{state.plan.filter(row=>!row.done).length}</span></div>
   <div className={listClass} role="list" tabIndex={0} aria-label={p('planned')}>
    {state.plan.length?state.plan.map((row,index)=>{
     const piece=findPlannedPiece(pieces,row.pieceId),topic=topicById(row.topics[0]),categories=planDomains(row)
     const linked=row.lessonId?[...(profile.next_appointment?[profile.next_appointment]:[]),...profile.lessons].find(l=>l.id===row.lessonId):undefined
     const title=piece?.title??row.title
     const sharedBlock=row.blockId&&sharedBlockIds.includes(row.blockId)?row.blockId:undefined
     return <div key={row.id} role="listitem" className="flex items-center gap-1 min-w-0 py-1">
      <input type="checkbox" className="h-4 w-4 shrink-0 accent-primary" aria-label={t('finished')+' · '+title} checked={row.done} disabled={disabled} onChange={e=>{const done=e.target.checked;setState(old=>({...old,plan:old.plan.map(i=>i.id===row.id?{...i,done}:i)}))}}/>
      <div className="flex-1 min-w-0">
       <div className="text-xs text-muted-foreground">{categories.map(d=>t(d)).join(' · ')||p('other')}</div>
       <div className={'text-sm break-words '+(row.done?'line-through text-muted-foreground':'')}>{title}</div>
       {row.lessonId&&<div className="text-xs text-muted-foreground">{linked?appointmentDate(linked.date):t('linkedAppointment')}</div>}
      </div>
      {(sharedBlock||piece||(!row.pieceId&&topic))&&<Button type="button" size="list-icon" variant="ghost" aria-label={t('details')+' · '+title} onClick={()=>sharedBlock?onOpenBlock(sharedBlock):piece?onOpen('repertoire',undefined,undefined,piece.id):topic&&onOpen(topic.domain,topic.id,row.blockId)}><ArrowRight size={14}/></Button>}
      <Button type="button" size="list-icon" variant="ghost" disabled={disabled||index===0} aria-label={p('moveUp')+' · '+title} onClick={()=>move(row.id,-1)}><ArrowUp size={14}/></Button>
      <Button type="button" size="list-icon" variant="ghost" disabled={disabled||index===state.plan.length-1} aria-label={p('moveDown')+' · '+title} onClick={()=>move(row.id,1)}><ArrowDown size={14}/></Button>
      <Button type="button" size="list-icon" variant="ghost" className="text-error" disabled={disabled} aria-label={t('remove')+' · '+title} onClick={()=>{if(window.confirm(t('deleteEntryConfirm')))setState(old=>({...old,plan:old.plan.filter(i=>i.id!==row.id)}))}}><Trash2 size={16}/></Button>
     </div>
    }):<p className="text-sm text-muted-foreground">{p('empty')}</p>}
   </div>
  </WorkspacePanel>
 </div>
}
