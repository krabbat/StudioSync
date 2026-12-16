'use client'

import { ClearableSearchInput } from '@/components/ui/search-input'
import { BackButton } from '@/components/ui/back-navigation'
import {useEffect,useRef,useState,type ReactNode} from 'react'
import {useLocale,useTranslations} from 'next-intl'
import {toast} from 'react-hot-toast'
import Link from 'next/link'
import {differenceInCalendarDays,format,parseISO} from 'date-fns'
import {ArrowDown,ArrowUp,ChevronDown,ChevronRight,FileText,Headphones,Pencil,Plus,Trash2} from 'lucide-react'
import {Button} from '@/components/ui/button'
import {Dialog,DialogContent,DialogFooter,DialogHeader} from '@/components/ui/dialog'
import {FilterGroup,WorkspacePanel,WorkspaceTable} from '@/components/ui/workspace'
import {type ConceptState,type Entry,type Item,type ItemStatus,type PiecePart,type PupilProfile,type ExistingMaterial,type PartStatus,repertoireStatuses} from './concept'
import {effectivePartStatus,lastPartPlay,flattenParts,instantiateSectionTemplate,isCurrentPiece,pieceDates,pieceHistory,repertoireItems,sortRepertoire,type RepertoireSort} from './repertoire'
import {removeEvent,removeItem,removePart} from './deletion'
import {historyDateLabel} from './history'
import {HistoryList} from './HistoryList'
import api from '@/services/api'
import {useUser} from '@/contexts/UserContext'
import RepertoireFields,{blankRepertoire,repertoireName,materialDisplayName} from '../goals/RepertoireFields'
import type {RepertoireDraft,RepertoireWork} from '../goals/board'
import {endpoint} from './useConceptPersistence'
import {playRatingClasses as ratingClasses,playRatingLabel,partStatusLabel,partStatusColor,partStatusClass} from './playRatings'

type T=ReturnType<typeof useTranslations<'TeachingConcept'>>
type Context={date:string;lessonId?:string;recordedAt?:string}
type Update=(update:ConceptState|((old:ConceptState)=>ConceptState))=>void
type Props={state:ConceptState;setState:Update;profile:PupilProfile;selected:string|null;onSelect:(id:string|null)=>void;uid:()=>string;eventContext:()=>Context;sort:RepertoireSort;onSort:(sort:RepertoireSort)=>void;openNew?:boolean;readOnly?:boolean;templateReady?:boolean}
const control='workspace-control block w-full min-w-0 max-w-full box-border'
const header='teaching-panel-header bg-muted/50 border-b border-border px-3 py-2 flex flex-wrap items-center gap-2 min-h-11 text-lg font-bold text-secondary-foreground'
const headingText='min-w-0 break-words font-bold'
const actionsCell='px-3 py-1 align-middle w-px whitespace-nowrap text-right'
const filterClass='workspace-filter normal-case tracking-normal'
const cell='px-3 py-1 text-sm align-middle'
const th='px-3 py-2 bg-card text-sm font-semibold text-muted-foreground text-left border-b border-border'
const presetKeys=['Intro','Verse','Chorus','Bridge','Outro','Exposition','Development','Recap','Coda','Start','Middle','End','Passage','Movement','FinalChorus','KeyChangeChorus','PreChorus'] as const
const today=()=>format(new Date(),'yyyy-MM-dd')

function Header({title,count,actions}:{title:string;count?:number;actions?:ReactNode}){
 return <div className={header+' teaching-panel-header-top'}><h2 className={headingText}>{title}{count!==undefined&&<span className="ml-2 text-sm font-medium text-muted-foreground tabular-nums">· {count}</span>}</h2>{actions&&<div className="flex flex-wrap items-center gap-2">{actions}</div>}</div>
}
function Dot({status}:{status:PartStatus}){return <span aria-hidden className={'inline-block h-2.5 w-2.5 shrink-0 rounded-full '+partStatusColor(status)}/>}
function Quality({rating,t}:{rating?:number;t:T}){return rating?<span className={'inline-flex rounded-design-control px-2 py-1 text-xs '+ratingClasses[rating]}>{t(playRatingLabel(rating))}</span>:<span className="text-xs text-muted-foreground">{t('repNotRated')}</span>}

export default function RepertoireWorkspace({state,setState,profile,selected,onSelect,uid,eventContext,sort,onSort,openNew=false,readOnly=false,templateReady=true}:Props){
 const t=useTranslations('TeachingConcept'),locale=useLocale()
 const [search,setSearch]=useState(''),[other,setOther]=useState<'all'|'planned'|'paused'|'abandoned'>('all')
 const [editing,setEditing]=useState<Item|null>(null)
 const pieces=repertoireItems(state,profile.board)
 const current=pieces.find(p=>p.id===selected)
 const legacy=current?.id.startsWith('legacy:')
 function deletePiece(item:Item){if(!window.confirm(t(item.legacyId?'deleteLegacyConfirm':'deletePieceConfirm')))return;setState(s=>removeItem(s,item.id,item.legacyId));onSelect(null)}
 const contentRef=useRef<HTMLDivElement>(null)
 const previousSelection=useRef<string|null>(null)
 useEffect(()=>{if(selected!==null||previousSelection.current!==null){const main=contentRef.current?.closest('.dashboard-main');main?.scrollTo({top:0,behavior:'instant'})}previousSelection.current=selected},[selected])
 const dateLabel=(value?:string|null)=>value?new Intl.DateTimeFormat(locale,{day:'2-digit',month:'2-digit',year:'numeric'}).format(parseISO(value)):t('repUnknown')
 const history=(p:Item)=>pieceHistory(state,p.id)
 const matches=pieces.filter(p=>[p.title,p.composer,p.instrument].filter(Boolean).join(' ').toLocaleLowerCase(locale).includes(search.trim().toLocaleLowerCase(locale)))
 const sorted=(items:Item[])=>sortRepertoire(items,state,sort,locale)
 function savePiece(draft:Item){
  const existing=state.items.find(i=>i.id===draft.id)
  const adopted=draft.id.startsWith('legacy:')
  const item={...draft,id:adopted?uid():draft.id}
  const createStatus=!adopted&&(!existing||existing.status!==item.status)
  const event:Entry={id:uid(),...eventContext(),kind:'item',topics:[],domains:['repertoire'],itemId:item.id,title:item.title,itemStatus:item.status}
  setState(old=>({...old,items:existing?old.items.map(i=>i.id===item.id?item:i):[...old.items,item],events:createStatus?[event,...old.events]:old.events}))
  setEditing(null);onSelect(item.id)
 }
 function newPiece(){setEditing({id:uid(),domain:'repertoire',title:'',composer:'',instrument:profile.instruments.length===1?profile.instruments[0]:'',status:'planned',note:'',parts:[]})}
 const consumedNew=useRef(false)
 useEffect(()=>{if(!readOnly&&openNew&&!consumedNew.current){consumedNew.current=true;newPiece()}},[openNew,readOnly])
 function table(items:Item[],group:'current'|'completed'|'other'){
  return <div className="overflow-x-auto max-w-full"><WorkspaceTable className="repertoire-table min-w-[34rem]"><thead className="bg-card"><tr><th className={th}>{t('repTitle')}</th><th className={th}>{t(group==='completed'?'repCompletedDate':'repStart')}</th><th className={th}>{t('repLast')}</th><th className={th}>{t(group==='other'?'status':'repLastQuality')}</th>{group==='current'&&<th className={th}>{t('repParts')}</th>}<th className={th+' w-px text-right'}><span className="sr-only">{t('details')}</span></th></tr></thead><tbody>
  {sorted(items).map(p=>{const events=history(p),dates=pieceDates(p,events),parts=p.parts??[],roots=parts.filter(x=>!x.parentId);return <tr key={p.id} className="hover:bg-muted/20">
   <td className={cell}><button type="button" className="text-left w-full min-h-6" onClick={()=>onSelect(p.id)}><span className="font-bold block break-words">{p.title}</span><span className="text-xs text-muted-foreground block">{[p.composer,p.instrument,group==='current'?t(p.status):'',p.isExercise?t('repExercise'):dates.whole?.rating===5?t('repReady'):''].filter(Boolean).join(' · ')}</span></button></td>
   <td className={cell+' whitespace-nowrap'}>{dateLabel(group==='completed'?dates.completed:dates.start)}</td>
   <td className={cell+' whitespace-nowrap'}>{dateLabel(dates.last?.date)}{dates.last?.partIds?.length? <span className="block text-xs text-muted-foreground">{t('repSelected')}</span>:null}</td>
   <td className={cell+' whitespace-nowrap'}>{group==='other'?t(p.status):<div className="flex flex-wrap items-center justify-start gap-2"><span className="shrink-0"><Quality rating={dates.last?.rating} t={t}/></span>{dates.last&&<span className="text-xs text-muted-foreground">{dates.last.partIds?.length?dates.last.partIds.map(id=>parts.find(part=>part.id===id)?.title??t('repPart')).join(', '):t('repWhole')}</span>}</div>}</td>
   {group==='current'&&<td className={cell}><button type="button" onClick={()=>onSelect(p.id)} aria-label={t('repParts')+' · '+p.title} className="w-full min-w-[6rem] min-h-6">{roots.length?<span className="flex gap-1">{roots.map(part=><span key={part.id} className={'flex-1 h-2 rounded-full '+partStatusColor(effectivePartStatus(part,events))} aria-label={part.title+' · '+t(partStatusLabel(effectivePartStatus(part,events)))}/>)}</span>:<span className="text-muted-foreground">–</span>}</button></td>}
   <td className={actionsCell}><Button type="button" size="list-icon" variant="ghost" aria-label={t('details')+' · '+p.title} onClick={()=>onSelect(p.id)}><ChevronRight size={16}/></Button>{!readOnly&&<DeleteButton t={t} onDelete={()=>deletePiece(p)}/>}</td>
  </tr>})}
  {!items.length&&<tr><td className="p-3 text-sm text-muted-foreground" colSpan={group==='current'?6:5}>{t('empty')}</td></tr>}
  </tbody></WorkspaceTable></div>
 }
 return <div ref={contentRef} className="min-w-0 h-auto max-h-none overflow-visible space-y-3" data-repertoire-view={current?'detail':'list'}>
 {current?legacy?<WorkspacePanel className="overflow-hidden shadow-design-raised"><div className="flex flex-wrap items-center gap-2 border-b border-border p-3 bg-secondary text-secondary-foreground"><BackToList t={t} onBack={()=>onSelect(null)}/><h2 className="flex-1 min-w-0 text-lg font-bold break-words">{current.title}</h2>{!readOnly&&<Button type="button" onClick={()=>setEditing(current)}><Pencil size={16}/>{t('repEdit')}</Button>}{!readOnly&&<DeleteButton t={t} onDelete={()=>deletePiece(current)} compact={false}/>}</div><div className="p-3 space-y-3"><p className="text-sm">{current.composer}</p><p className="text-sm">{t('status')}: {t(current.status)} · {t('repStart')}: {dateLabel(current.startDate)}</p></div></WorkspacePanel>:<PieceDetail readOnly={readOnly} templateReady={templateReady} key={current.id} item={current} history={history(current)} profile={profile} uid={uid} eventContext={eventContext} setState={setState} onEdit={()=>setEditing(current)} onBack={()=>onSelect(null)} onDelete={()=>deletePiece(current)}/>:<>
  <WorkspacePanel className="p-3 flex flex-wrap items-center gap-2 shadow-design-raised"><h2 className="text-lg font-bold text-card-foreground mr-2">{t('repListTitle')}</h2>
   <ClearableSearchInput aria-label={t('repSearch')} placeholder={t('repSearch')} className="workspace-control max-w-full" value={search} onChange={e=>setSearch(e.target.value)} onClear={()=>setSearch('')} wrapperClassName="flex-1 w-auto min-w-[12rem] max-w-full"/>
   <label className="flex items-center gap-2 text-xs text-muted-foreground">{t('repSort')}<select className="workspace-control max-w-full" value={sort} onChange={e=>onSort(e.target.value as RepertoireSort)}><option value="last">{t('repSortLast')}</option><option value="title">{t('repSortTitle')}</option><option value="start">{t('repSortStart')}</option></select></label>
   {!readOnly&&<Button type="button" onClick={newPiece}><Plus size={16}/>{t('repAdd')}</Button>}
  </WorkspacePanel>
  <WorkspacePanel className="overflow-hidden shadow-design-raised"><Header title={t('currentPieces')} count={matches.filter(p=>isCurrentPiece(p.status)).length}/>{table(matches.filter(p=>isCurrentPiece(p.status)),'current')}</WorkspacePanel>
  <WorkspacePanel className="overflow-hidden shadow-design-raised"><Header title={t('repCompleted')} count={matches.filter(p=>p.status==='done').length}/>{table(matches.filter(p=>p.status==='done'),'completed')}</WorkspacePanel>
  <WorkspacePanel className="overflow-hidden shadow-design-raised"><Header title={t('repOther')} count={matches.filter(p=>!isCurrentPiece(p.status)&&p.status!=='done').length} actions={<FilterGroup role="group" aria-label={t('status')}>{(['all','planned','paused','abandoned'] as const).map(x=><button type="button" key={x} className={filterClass} aria-pressed={other===x} onClick={()=>setOther(x)}>{t(x)}</button>)}</FilterGroup>}/>{table(matches.filter(p=>!isCurrentPiece(p.status)&&p.status!=='done'&&(other==='all'||p.status===other)),'other')}</WorkspacePanel>
 </>}
 {!readOnly&&editing&&<PieceEditor key={editing.id} item={editing} isNew={!state.items.some(i=>i.id===editing.id)} uid={uid} profile={profile} instruments={profile.instruments} materials={profile.materials} onClose={()=>setEditing(null)} onSave={savePiece}/>}
 </div>
}

function DeleteButton({t,onDelete,label,framed=false,compact=true}:{t:T;onDelete:()=>void;label?:string;framed?:boolean;compact?:boolean}){return <Button type="button" size={framed||!compact?'icon':'list-icon'} variant={framed?'secondary':'ghost'} className={'text-error shrink-0 '+(framed?'min-h-11 w-11 border border-border':'')} aria-label={label??t('deleteEntry')} onClick={onDelete}><Trash2 size={16}/></Button>}

function BackToList({t,onBack}:{t:T;onBack:()=>void}){return <BackButton iconOnly aria-label={t('repBack')} onClick={onBack}/>}

function PieceEditor({item,profile,instruments,materials,onClose,onSave,isNew,uid}:{item:Item;isNew:boolean;uid:()=>string;profile:PupilProfile;instruments:string[];materials:ExistingMaterial[];onClose:()=>void;onSave:(item:Item)=>void}){
 const t=useTranslations('TeachingConcept')
 const [draft,setDraft]=useState<Item>({...item,materialIds:item.materialIds??profile.board.find(b=>b.id===item.legacyId)?.materials.map(m=>m.id)??[]})
 const availableMaterials=[...new Map([...materials,...(profile.board.find(b=>b.id===item.legacyId)?.materials??[])].map(m=>[m.id,m] as const)).values()]
 const [workDraft,setWorkDraft]=useState<RepertoireDraft>({...blankRepertoire,title:item.title}),[selectedWorkId,setSelectedWorkId]=useState(item.workId??''),[workLoading,setWorkLoading]=useState(Boolean(item.workId)),[workError,setWorkError]=useState(false),[saving,setSaving]=useState(false)
 useEffect(()=>{if(!item.workId)return;const abort=new AbortController();void api.get<RepertoireWork>(endpoint+profile.id+'/works/'+item.workId+'/',{signal:abort.signal}).then(({data})=>{if(!abort.signal.aborted){setWorkDraft({...data.creator,title:data.title});setSelectedWorkId(data.id);setWorkLoading(false)}},()=>{if(!abort.signal.aborted){setSelectedWorkId('');setWorkError(true);setWorkLoading(false)}});return()=>abort.abort()},[profile.id,item.workId])
 const set=(change:Partial<Item>)=>setDraft(p=>({...p,...change}))
 const invalid=Boolean(draft.startDate&&draft.completionDate&&draft.startDate>draft.completionDate)
 const future=Boolean((draft.startDate&&draft.startDate>today())||(draft.completionDate&&draft.completionDate>today()))
 const submit=async()=>{
  if(invalid||future||saving||workLoading||!workDraft.title.trim()||!repertoireName(workDraft))return
  setSaving(true);setWorkError(false)
  try{
   const {data}=selectedWorkId?await api.get<RepertoireWork>(endpoint+profile.id+'/works/'+selectedWorkId+'/'):await api.post<RepertoireWork>(endpoint+profile.id+'/works/',workDraft)
   const parts=isNew&&!(draft.parts?.length)&&data.section_template?.length
    ?instantiateSectionTemplate(data.section_template,uid):draft.parts
   onSave({...draft,workId:data.id,title:data.title,composer:data.creator.display_name,parts})
  }catch{setWorkError(true)}finally{setSaving(false)}
 }
 return <Dialog open onOpenChange={v=>{if(!v&&!saving)onClose()}} size="lg"><DialogHeader title={t(item.title?'repEdit':'repAdd')}/><DialogContent className="repertoire-piece-editor space-y-3 min-w-0 max-w-full overflow-x-hidden overscroll-x-none">
  <p className="text-xs text-muted-foreground">{t('repCentralHint')}</p>{!item.workId&&item.composer&&<p className="text-sm">{t('repComposer')}: {item.composer}</p>}
  {workLoading?<p role="status">{t('loading')}</p>:<RepertoireFields referenceForm showFileTypes student={profile.id} value={workDraft} changed={value=>{setSelectedWorkId('');setWorkDraft(value)}} onWorkSelected={w=>setSelectedWorkId(w.id)} materials={availableMaterials.filter(m=>draft.materialIds?.includes(m.id)).map(m=>({...m,resource_type:m.resource_type??''}))} addMaterial={m=>{if(availableMaterials.some(x=>x.id===m.id))setDraft(old=>({...old,materialIds:[...new Set([...(old.materialIds??[]),m.id])]}))}}/>}
  {workError&&<p role="alert" className="text-error text-sm">{t('repCentralError')}</p>}
  <div className="rounded-design-control border border-border bg-muted p-3 space-y-3 min-w-0">
  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3"><label className="block min-w-0 text-sm">{t('instrument')}<select className={control} value={draft.instrument??''} onChange={e=>set({instrument:e.target.value})}><option value="">{t('repNoInstrument')}</option>{[...new Set([...instruments,...(draft.instrument?[draft.instrument]:[])])].map(i=><option key={i}>{i}</option>)}</select></label><label className="block min-w-0 text-sm">{t('status')}<select className={control} value={draft.status} onChange={e=>set({status:e.target.value as ItemStatus})}>{repertoireStatuses.map(s=><option key={s} value={s}>{t(s)}</option>)}</select></label></div>
  <div className="repertoire-date-grid grid grid-cols-1 sm:grid-cols-2 gap-3"><label className="block min-w-0 text-sm">{t('repStartDate')}<input type="date" max={today()} className={control} value={draft.startDate??''} onChange={e=>set({startDate:e.target.value||undefined})}/></label><label className="block min-w-0 text-sm">{t('repCompletedDate')}<input type="date" max={today()} className={control} value={draft.completionDate??''} onChange={e=>set({completionDate:e.target.value||undefined})}/></label></div>
  <div className="flex flex-wrap items-center gap-x-6 gap-y-2"><label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={Boolean(draft.isExercise)} onChange={e=>set({isExercise:e.target.checked,...(e.target.checked?{performanceReady:false}:{})})}/>{t('repExercise')}</label></div>
  <p className="text-xs text-muted-foreground">{t('repDateHint')}</p>{(invalid||future)&&<p role="alert" className="text-sm text-error">{t(invalid?'repDateError':'repFutureError')}</p>}
  </div>
  <div className="rounded-design-control border border-border bg-muted p-3 space-y-3 min-w-0">
  {availableMaterials.length>0&&<details className="border border-border rounded-design-control p-2 bg-card text-card-foreground"><summary className="cursor-pointer text-sm font-medium">{t('repLinkMaterials')} ({draft.materialIds?.length??0})</summary><div className="max-h-40 overflow-y-auto space-y-1 pt-2">{availableMaterials.map(m=><label key={m.id} className="flex gap-2 min-h-8 items-center text-sm"><input type="checkbox" checked={draft.materialIds?.includes(m.id)??false} onChange={e=>set({materialIds:e.target.checked?[...(draft.materialIds??[]),m.id]:(draft.materialIds??[]).filter(id=>id!==m.id)})}/><span className="min-w-0 break-words">{materialDisplayName(m)}</span></label>)}</div></details>}
  <label className="block text-sm">{t('repNotes')}<textarea className={control} rows={3} maxLength={16000} value={draft.note} onChange={e=>set({note:e.target.value})}/></label>
  </div>
 </DialogContent><DialogFooter><Button type="button" variant="outline" disabled={saving} onClick={onClose}>{t('cancel')}</Button><Button type="button" disabled={!workDraft.title.trim()||!repertoireName(workDraft)||invalid||future||workLoading||saving} onClick={()=>void submit()}>{t('save')}</Button></DialogFooter></Dialog>
}

function PieceDetail({item,history,profile,uid,eventContext,setState,onEdit,onBack,onDelete,readOnly=false,templateReady=true}:{readOnly?:boolean;templateReady?:boolean;item:Item;history:Entry[];profile:PupilProfile;uid:()=>string;eventContext:()=>Context;setState:Update;onEdit:()=>void;onBack:()=>void;onDelete:()=>void}){
 const t=useTranslations('TeachingConcept'),locale=useLocale()
 const {currentUser}=useUser()
 const parts=item.parts??[],rows=flattenParts(parts)
 const [selectedPart,setSelectedPart]=useState<string|null>(null),[partEditor,setPartEditor]=useState<PiecePart|null>(null),[showPlay,setShowPlay]=useState(false)
 const [notesOpen,setNotesOpen]=useState(true)
 const [templateBusy,setTemplateBusy]=useState(false)
 const templateLock=useRef(false)
 const chosen=parts.find(p=>p.id===selectedPart)
 const dates=pieceDates(item,history)
 const plays=history.filter(e=>e.kind==='play')
 const [playFilter,setPlayFilter]=useState<'whole'|'parts'>('whole')
 const shownPlays=plays.filter(e=>(playFilter==='whole'&&!e.partIds?.length)||(playFilter==='parts'&&Boolean(e.partIds?.length)))
 const dateLabel=(value?:string|null)=>value?new Intl.DateTimeFormat(locale,{day:'2-digit',month:'2-digit',year:'numeric'}).format(parseISO(value)):t('repUnknown')
 const lastPart=(id:string)=>lastPartPlay(id,history)
 const statusOf=(part:PiecePart)=>effectivePartStatus(part,history)
 const sectionDetailRef=useRef<HTMLDivElement>(null)
 const revealSection=useRef(false)
 function selectSection(id:string){revealSection.current=true;setSelectedPart(id);if(id===selectedPart)revealSelectedSection()}
 function revealSelectedSection(){const target=sectionDetailRef.current,main=target?.closest('.dashboard-main');if(target&&main){const r=target.getBoundingClientRect(),m=main.getBoundingClientRect();if(r.top<m.top||r.bottom>m.bottom)main.scrollTo({top:main.scrollTop+r.top-m.top,behavior:'instant'})}revealSection.current=false}
 useEffect(()=>{if(revealSection.current)revealSelectedSection()},[selectedPart])
 const material=item.materialIds===undefined?(profile.board.find(b=>b.id===item.legacyId)?.materials??[]):[...new Map([...profile.materials,...(profile.board.find(b=>b.id===item.legacyId)?.materials??[])].map(m=>[m.id,m] as const)).values()].filter(m=>item.materialIds?.includes(m.id))
 function deleteHistory(e:Entry){if(window.confirm(t('deleteEventConfirm')))setState(s=>removeEvent(s,e.id))}
 function clearHistoryNote(e:Entry){if(window.confirm(t('deleteNoteConfirm')))setState(s=>({...s,events:s.events.map(row=>row.id===e.id?{...row,note:undefined}:row)}))}
 function deletePart(part:PiecePart){if(window.confirm(t('deletePartConfirm'))){setState(s=>removePart(s,item.id,part.id));setSelectedPart(null);setPlayFilter('whole')}}
 function changeParts(update:(parts:PiecePart[])=>PiecePart[],event?:Entry){setState(old=>({...old,items:old.items.map(p=>p.id===item.id?{...p,parts:update(p.parts??[])}:p),events:event?[event,...old.events]:old.events}))}
 async function importTemplate(){
  if(!item.workId||templateLock.current||parts.length||!templateReady)return
  templateLock.current=true;setTemplateBusy(true)
  try{
   const {data}=await api.get<RepertoireWork>(endpoint+profile.id+'/works/'+item.workId+'/')
   if(!data.section_template?.length){toast.error(t('repTemplateMissing'));return}
   const imported=instantiateSectionTemplate(data.section_template,uid)
   setState(s=>({...s,items:s.items.map(p=>p.id===item.id&&p.workId===item.workId&&!p.parts?.length?{...p,parts:imported}:p)}))
  }catch{toast.error(t('repTemplateFailed'))}finally{templateLock.current=false;setTemplateBusy(false)}
 }
 async function saveTemplate(){
  if(!item.workId||templateLock.current||!parts.length||!templateReady||!window.confirm(t('repTemplateConfirm')))return
  templateLock.current=true;setTemplateBusy(true)
  try{
   await api.post(endpoint+profile.id+'/works/'+item.workId+'/section-template/',{itemId:item.id})
   toast.success(t('repTemplateSaved'))
  }catch{toast.error(t('repTemplateFailed'))}finally{templateLock.current=false;setTemplateBusy(false)}
 }
 function partEvent(part:PiecePart):Entry{return {id:uid(),...eventContext(),kind:'part',topics:[],domains:['repertoire'],title:(item.title+' · '+part.title).slice(0,300),itemId:item.id,partIds:[part.id],status:part.status}}
 function savePart(part:PiecePart){
  const old=parts.find(p=>p.id===part.id)
  changeParts(a=>old?a.map(p=>p.id===part.id?part:p):[...a,part],!old||old.status!==part.status?partEvent(part):undefined)
  selectSection(part.id);setPartEditor(null)
 }
 function move(part:PiecePart,delta:number){changeParts(a=>{const siblings=a.filter(p=>p.parentId===part.parentId),index=siblings.findIndex(p=>p.id===part.id),other=siblings[index+delta];if(!other)return a;const next=[...a],i=next.findIndex(p=>p.id===part.id),j=next.findIndex(p=>p.id===other.id);[next[i],next[j]]=[next[j],next[i]];return next})}
 function record(rating:number,partIds:string[],date:string,note:string){
  const ctx=eventContext()
  const scope=partIds.map(id=>parts.find(p=>p.id===id)?.title).filter(Boolean).join(', ')
  const e:Entry={id:uid(),date,recordedAt:ctx.recordedAt??new Date().toISOString(),...(ctx.date===date&&ctx.lessonId?{lessonId:ctx.lessonId}:{}),kind:'play',topics:[],domains:['repertoire'],itemId:item.id,partIds,title:(item.title+(scope?' · '+scope:'')).slice(0,300),rating,...(note.trim()?{note:note.trim()}:{})}
  setState(old=>({...old,events:[e,...old.events]}));setShowPlay(false)
 }
 const scopeLabel=(e:Entry)=>e.partIds?.length?e.partIds.map(id=>parts.find(p=>p.id===id)?.title??id).join(', '):t('repWhole')
 const days=dates.start?Math.max(0,differenceInCalendarDays(new Date(),parseISO(dates.start))):null
 return <>
  <WorkspacePanel className="min-w-0 h-auto max-h-none overflow-visible shadow-design-raised repertoire-detail-panel" data-repertoire-piece-detail={item.id}><div className="flex flex-wrap items-center gap-2 p-3 bg-secondary text-secondary-foreground rounded-t-[var(--design-panel-radius)] border-b border-border"><BackToList t={t} onBack={onBack}/><div className="flex-1 min-w-0"><h2 className="text-xl font-bold text-secondary-foreground break-words">{item.title}</h2><p className="text-sm text-muted-foreground">{[item.composer,item.instrument,t(item.status)].filter(Boolean).join(' · ')}</p></div>{!readOnly&&<div className="flex flex-wrap items-center gap-2"><div className="mr-2"><DeleteButton t={t} onDelete={onDelete} framed/></div><Button type="button" variant="secondary" className="gap-2 border border-border" onClick={onEdit}><Pencil size={16}/>{t('repEdit')}</Button></div>}</div>
  <div className="p-3 space-y-3">
   <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 border-b border-border pb-3">{[[t('repStartDate'),dateLabel(dates.start)],[t('repCompletedDate'),dateLabel(dates.completed)],[t('repLast'),dateLabel(dates.last?.date)],[t('repDuration'),days===null?t('repUnknown'):days<14?t('pieceDays',{count:days}):t('pieceWeeks',{count:Math.floor(days/7)})]].map(([label,value])=><div key={label} className="min-w-0"><p className="text-xs text-muted-foreground">{label}</p><strong className="text-sm tabular-nums">{value}</strong></div>)}</div>
   <div className="flex flex-wrap items-center gap-3 text-sm">{material.length?material.map(m=><Link className="inline-flex items-center gap-1.5 underline text-primary-text" key={m.id} href={currentUser?.role==='parent'?'/dashboard/family/materials':'/dashboard/resources?resource='+encodeURIComponent(m.id)}>{/\.(mp3|wav|m4a|ogg|flac)$/i.test(m.title)?<Headphones size={16}/>:<FileText size={16}/>} {m.title}</Link>):<span className="text-muted-foreground">{t('repNoMedia')}</span>}</div>
  </div>
  {item.note&&<details open={notesOpen} onToggle={e=>setNotesOpen(e.currentTarget.open)} className="group border-t border-border"><summary className={header+' cursor-pointer list-none [&::-webkit-details-marker]:hidden'}><span className={headingText}>{t('repNotes')}</span><ChevronDown size={18} className="shrink-0 transition-transform group-open:rotate-180"/></summary><div className="flex items-start gap-2 px-3 py-3"><p className="min-w-0 flex-1 whitespace-pre-wrap break-words text-sm text-card-foreground">{item.note}</p>{!readOnly&&<DeleteButton t={t} compact={false} label={t('deleteNote')} onDelete={()=>{if(window.confirm(t('deleteNoteConfirm')))setState(s=>({...s,items:s.items.map(i=>i.id===item.id?{...i,note:''}:i)}))}}/>}</div></details>}
  </WorkspacePanel>
  <WorkspacePanel className="min-w-0 h-auto max-h-none overflow-visible shadow-design-raised repertoire-detail-panel"><section><Header title={t('repParts')} count={parts.length} actions={readOnly?undefined:<><Button type="button" size="icon" variant="ghost" title={t('repPartAdd')} aria-label={t('repPartAdd')} onClick={()=>setPartEditor({id:uid(),title:'',kind:'section',bars:'',status:'open',note:''})}><Plus size={18}/></Button>{item.workId&&<Button type="button" size="sm" variant="outline" disabled={templateBusy||!templateReady} onClick={parts.length?()=>void saveTemplate():()=>void importTemplate()}>{t(parts.length?'repTemplateSave':'repTemplateUse')}</Button>}</>}/>
   {parts.length?<><div className="p-3 overflow-x-auto overscroll-x-contain"><div className="flex flex-nowrap gap-1 min-w-full w-max">{parts.filter(p=>!p.parentId).map(p=><button type="button" key={p.id} onClick={()=>selectSection(p.id)} className={'flex-1 min-w-[5rem] p-1 rounded-design-control border '+(selectedPart===p.id?'border-primary':'border-transparent')} aria-pressed={selectedPart===p.id}><span className={'block w-full h-3 rounded-full '+partStatusColor(statusOf(p))}/><span className="block text-xs whitespace-nowrap pt-1">{p.title}</span></button>)}</div></div>
   <div className="min-w-0 max-w-full overflow-x-auto border-t border-border"><WorkspaceTable className="repertoire-table min-w-[30rem]"><thead className="bg-card"><tr><th className={th}>{t('repPart')}</th><th className={th}>{t('repPartStatus')}</th><th className={th}>{t('repLast')}</th><th className={th+' w-px text-right'}><span className="sr-only">{t('details')}</span></th></tr></thead><tbody>{rows.map(({part,depth})=><tr key={part.id} className={selectedPart===part.id?'bg-muted/50':''}><td className={cell}><button type="button" className="flex items-center gap-2 w-full min-h-6 text-left" aria-pressed={selectedPart===part.id} onClick={()=>selectSection(part.id)}><span aria-hidden style={{width:Math.min(depth,8)*14}} className="shrink-0"/><Dot status={statusOf(part)}/><span className="min-w-0 flex-1"><span className="block font-bold break-words">{part.title}</span>{(part.bars||part.kind==='movement')&&<span className="block text-xs text-muted-foreground">{[part.kind==='movement'?t('repMovement'):'',part.bars].filter(Boolean).join(' · ')}</span>}</span></button></td><td className={cell}><span className={'inline-flex rounded-design-control px-2 py-1 text-xs '+partStatusClass(statusOf(part))}>{t(partStatusLabel(statusOf(part)))}</span></td><td className={cell+' whitespace-nowrap'}>{dateLabel(lastPart(part.id)?.date)}</td><td className={actionsCell}><Button type="button" variant="ghost" size="list-icon" aria-label={t('details')+' · '+part.title} onClick={()=>selectSection(part.id)}><ChevronRight size={14}/></Button>{!readOnly&&<DeleteButton t={t} onDelete={()=>deletePart(part)}/>}</td></tr>)}</tbody></WorkspaceTable></div></>:<p className="p-3 text-sm text-muted-foreground">{t('repNoParts')}</p>}
  {chosen&&<div ref={sectionDetailRef} className="border-t border-border bg-muted/20"><Header title={chosen.title} actions={readOnly?undefined:<><Button type="button" size="icon" variant="ghost" aria-label={t('repUp')} disabled={parts.filter(p=>p.parentId===chosen.parentId)[0]?.id===chosen.id} onClick={()=>move(chosen,-1)}><ArrowUp size={16}/></Button><Button type="button" size="icon" variant="ghost" aria-label={t('repDown')} disabled={parts.filter(p=>p.parentId===chosen.parentId).at(-1)?.id===chosen.id} onClick={()=>move(chosen,1)}><ArrowDown size={16}/></Button><Button type="button" size="icon" variant="ghost" aria-label={t('repPartEdit')} onClick={()=>setPartEditor(chosen)}><Pencil size={16}/></Button></>}/>
   <div className="p-3 space-y-2">{chosen.bars&&<p className="text-sm text-muted-foreground">{chosen.bars}</p>}<span className={'inline-flex rounded-design-control px-2 py-1 text-xs '+partStatusClass(statusOf(chosen))}>{t(partStatusLabel(statusOf(chosen)))}</span>{chosen.note&&<div className="flex gap-2 items-start"><p className="flex-1 text-sm whitespace-pre-wrap">{chosen.note}</p>{!readOnly&&<DeleteButton t={t} compact={false} label={t('deleteNote')} onDelete={()=>{if(window.confirm(t('deleteNoteConfirm')))changeParts(a=>a.map(part=>part.id===chosen.id?{...part,note:''}:part))}}/>}</div>}</div>
  </div>}
  {!readOnly&&<div className="flex flex-wrap items-center justify-end gap-2 p-3"><Button type="button" variant="secondary" className="border border-border" onClick={()=>setPartEditor({id:uid(),title:'',kind:'section',bars:'',status:'open',note:''})}><Plus size={16}/>{t('repPartAdd')}</Button><Button type="button" onClick={()=>setShowPlay(true)}>{t('repPlay')}</Button></div>}
  </section></WorkspacePanel>
  <WorkspacePanel className="min-w-0 h-auto max-h-none overflow-visible shadow-design-raised repertoire-detail-panel"><section id="repertoire-play-history" className="scroll-mt-24"><Header title={t('repPlayed')} count={shownPlays.length}/>
   <div className="p-3 space-y-2"><div className="overflow-x-auto"><FilterGroup role="group" aria-label={t('repScope')} className="w-max">{(['whole','parts'] as const).map(f=><button type="button" key={f} className={filterClass} aria-pressed={playFilter===f} onClick={()=>setPlayFilter(f)}>{t(f==='whole'?'repWhole':'repSelected')}</button>)}</FilterGroup></div>{shownPlays.length>0?<><p className="text-xs text-muted-foreground">{t('repHistoryGraph')} · {t('repWholeHint')}</p><div className="flex items-end gap-2 overflow-x-auto max-w-full" aria-label={t('repHistoryGraph')}>{[...shownPlays.slice(0,16)].reverse().map(e=><div className="flex flex-col items-center shrink-0 min-w-[3rem]" key={e.id}><div className="h-20 flex items-end"><span className={'w-6 rounded-t text-center text-xs '+ratingClasses[e.rating??0]} style={{height:(e.rating??0)*16}}>{e.rating}</span></div><span className="text-[10px] text-muted-foreground">{format(parseISO(e.date),'dd.MM.')}</span><span className="text-[10px] text-muted-foreground max-w-[8rem] text-center break-words">{scopeLabel(e)}</span></div>)}</div></>:!shownPlays.length?<p className="text-sm text-muted-foreground">{t('repNoRating')}</p>:null}</div>
   {shownPlays.length>0&&<HistoryList count={shownPlays.length} label={t('repPlayed')}><WorkspaceTable className="repertoire-table min-w-[28rem]"><thead className="bg-card"><tr>{(playFilter==='whole'?['repDate','repQuality']:['repDate','repScope','repQuality']).map(k=><th key={k} className={th}>{t(k)}</th>)}<th className={th+' w-px text-right'}><span className="sr-only">{t('deleteEntry')}</span></th></tr></thead><tbody>{shownPlays.map(e=><tr key={e.id}><td className={cell+' whitespace-nowrap'}>{historyDateLabel(e,locale)}</td>{playFilter!=='whole'&&<td className={cell}>{scopeLabel(e)}{e.note&&<div className="flex items-start gap-2"><p className="flex-1 text-xs text-muted-foreground whitespace-pre-wrap">{e.note}</p>{!readOnly&&<DeleteButton t={t} label={t('deleteNote')} onDelete={()=>clearHistoryNote(e)}/>}</div>}</td>}<td className={cell}><Quality rating={e.rating} t={t}/>{playFilter==='whole'&&e.note&&<div className="flex items-start gap-2"><p className="flex-1 text-xs text-muted-foreground whitespace-pre-wrap">{e.note}</p>{!readOnly&&<DeleteButton t={t} label={t('deleteNote')} onDelete={()=>clearHistoryNote(e)}/>}</div>}</td><td className={actionsCell}>{!readOnly&&<DeleteButton t={t} onDelete={()=>deleteHistory(e)}/>}</td></tr>)}</tbody></WorkspaceTable></HistoryList>}
  </section>
  {history.some(e=>e.kind==='item'||e.kind==='part')&&<details className="group border-t border-border"><summary className={header+' cursor-pointer list-none [&::-webkit-details-marker]:hidden rounded-b-[var(--design-panel-radius)] group-open:rounded-b-none'}><span className={headingText}>{t('repStatusHistory')}<span className="ml-2 text-sm font-medium text-muted-foreground tabular-nums">· {history.filter(e=>e.kind==='item'||e.kind==='part').length}</span></span><ChevronDown size={18} className="shrink-0 transition-transform group-open:rotate-180"/></summary><HistoryList count={history.filter(e=>e.kind==='item'||e.kind==='part').length} label={t('repStatusHistory')}>{history.filter(e=>e.kind==='item'||e.kind==='part').map(e=><div data-history-row key={e.id} className="flex flex-wrap items-center gap-2 px-3 py-1 text-sm"><span className="text-muted-foreground">{historyDateLabel(e,locale)}</span><span className="flex-1 min-w-0 break-words">{e.title}</span><span className={'text-xs rounded-design-control px-2 py-1 '+(e.kind==='part'&&e.status?partStatusClass(e.status):e.itemStatus==='done'?'bg-success-soft text-success':e.itemStatus==='working'?'bg-warning-soft text-warning':e.itemStatus==='begun'?'bg-information-soft text-information':'bg-muted text-muted-foreground')}>{e.status?t(partStatusLabel(e.status)):e.itemStatus?t(e.itemStatus):''}</span>{!readOnly&&<DeleteButton t={t} onDelete={()=>deleteHistory(e)}/>}</div>)}</HistoryList></details>}
  </WorkspacePanel>
  {!readOnly&&partEditor&&<PartEditor key={partEditor.id} draft={partEditor} parts={parts} onClose={()=>setPartEditor(null)} onSave={savePart}/>}
  {!readOnly&&showPlay&&<PlayEditor item={item} parts={parts} selectedPart={selectedPart} date={eventContext().date} onClose={()=>setShowPlay(false)} onSave={record}/>}
 </>
}

function PartEditor({draft,parts,onClose,onSave}:{draft:PiecePart;parts:PiecePart[];onClose:()=>void;onSave:(part:PiecePart)=>void}){
 const t=useTranslations('TeachingConcept'),existing=parts.some(p=>p.id===draft.id)
 const [part,setPart]=useState(draft),[mode,setMode]=useState<'preset'|'own'>(existing?'own':'preset')
 const update=(v:Partial<PiecePart>)=>setPart(p=>({...p,...v}))
 const descendants=new Set<string>([part.id])
 for(let i=0;i<parts.length;i++)for(const p of parts)if(p.parentId&&descendants.has(p.parentId))descendants.add(p.id)
 const parentOptions=flattenParts(parts).filter(x=>!descendants.has(x.part.id))
 return <Dialog open onOpenChange={v=>{if(!v)onClose()}} size="lg"><DialogHeader title={t(existing?'repPartEdit':'repPartAdd')}/><DialogContent className="space-y-3">
  {!existing&&<><FilterGroup role="group" aria-label={t('repPartAdd')} className="flex-wrap">{(['preset','own'] as const).map(m=><button type="button" key={m} className={filterClass} aria-pressed={mode===m} onClick={()=>setMode(m)}>{t(m==='preset'?'repPreset':'repOwn')}</button>)}</FilterGroup>{mode==='preset'&&<div className="flex flex-wrap gap-1.5">{presetKeys.map(k=><Button type="button" size="sm" variant="outline" key={k} onClick={()=>update({title:t('repPreset'+k),kind:k==='Movement'?'movement':'section'})}>{t('repPreset'+k)}</Button>)}</div>}</>}
  <label className="block text-sm">{t('repCustomTitle')}<input className={control} maxLength={200} value={part.title} onChange={e=>update({title:e.target.value})}/></label>
  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3"><label className="block min-w-0 text-sm">{t('repFormType')}<select className={control} value={part.kind} onChange={e=>update({kind:e.target.value as PiecePart['kind']})}><option value="section">{t('repPart')}</option><option value="movement">{t('repMovement')}</option></select></label><label className="block min-w-0 text-sm">{t('repParent')}<select className={control} value={part.parentId??''} onChange={e=>update({parentId:e.target.value||undefined})}><option value="">{t('repRoot')}</option>{parentOptions.map(({part:p,depth})=><option key={p.id} value={p.id}>{'– '.repeat(depth)+p.title}</option>)}</select></label></div>
  <label className="block text-sm">{t('repBars')}<input className={control} maxLength={100} value={part.bars} onChange={e=>update({bars:e.target.value})}/></label>
  <label className="block text-sm">{t('notes')}<textarea className={control} rows={2} maxLength={16000} value={part.note} onChange={e=>update({note:e.target.value})}/></label>
 </DialogContent><DialogFooter><Button type="button" variant="outline" onClick={onClose}>{t('cancel')}</Button><Button type="button" disabled={!part.title.trim()||(!existing&&parts.length>=200)} onClick={()=>onSave({...part,title:part.title.trim()})}>{t('save')}</Button></DialogFooter></Dialog>
}

function PlayEditor({item,parts,selectedPart,date,onClose,onSave}:{item:Item;parts:PiecePart[];selectedPart:string|null;date:string;onClose:()=>void;onSave:(rating:number,partIds:string[],date:string,note:string)=>void}){
 const t=useTranslations('TeachingConcept')
 const [scope,setScope]=useState<'all'|'parts'>(selectedPart?'parts':'all'),[ids,setIds]=useState<string[]>(selectedPart?[selectedPart]:[]),[rating,setRating]=useState<number|null>(null),[day,setDay]=useState(date),[note,setNote]=useState('')
 return <Dialog open onOpenChange={v=>{if(!v)onClose()}} size="lg"><DialogHeader title={item.title+' – '+t('repPlay')}/><DialogContent className="space-y-3">
  <label className="block text-sm max-w-[14rem]">{t('repDate')}<input className={control} type="date" max={today()} value={day} onChange={e=>setDay(e.target.value)}/></label>
  <FilterGroup role="group" aria-label={t('repScope')}>{(['all','parts'] as const).map(m=><button type="button" key={m} className={filterClass} aria-pressed={scope===m} disabled={m==='parts'&&!parts.length} onClick={()=>{setScope(m);if(m==='parts'&&rating===5)setRating(null)}}>{t(m==='all'?'repWhole':'repSelected')}</button>)}</FilterGroup>
  {scope==='parts'&&<div className="max-h-40 overflow-y-auto border border-border rounded-design-control p-2 space-y-1">{flattenParts(parts).map(({part,depth})=><label key={part.id} className="flex gap-2 items-center min-h-8 text-sm" style={{paddingLeft:Math.min(depth,8)*14}}><input type="checkbox" checked={ids.includes(part.id)} onChange={e=>setIds(a=>e.target.checked?[...a,part.id]:a.filter(i=>i!==part.id))}/>{part.title}</label>)}</div>}
  <p className="text-sm font-bold">{t('repQuality')}</p><div className={'grid grid-cols-2 gap-2 '+(scope==='all'&&!item.isExercise?'sm:grid-cols-5':'sm:grid-cols-4')}>{(scope==='all'&&!item.isExercise?[1,2,3,4,5]:[1,2,3,4]).map(n=><button type="button" key={n} aria-pressed={rating===n} onClick={()=>setRating(n)} className={'min-h-16 rounded-design-control border p-2 '+ratingClasses[n]+' '+(rating===n?'border-primary ring-1 ring-primary':'border-border')}><strong className="block text-lg">{n}</strong><span className="text-xs">{t(playRatingLabel(n))}</span></button>)}</div>
  <label className="block text-sm">{t('note')}<textarea className={control} rows={2} maxLength={16000} value={note} onChange={e=>setNote(e.target.value)}/></label>
 </DialogContent><DialogFooter><Button type="button" variant="outline" onClick={onClose}>{t('cancel')}</Button><Button type="button" disabled={rating===null||!day||day>today()||(scope==='parts'&&!ids.length)||(rating===5&&(scope!=='all'||item.isExercise))} onClick={()=>{if(rating!==null)onSave(rating,scope==='parts'?ids:[],day,note)}}>{t('repPlay')}</Button></DialogFooter></Dialog>
}
