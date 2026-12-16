'use client'
import BlockLibrary from './BlockLibrary'
import {ReaderContent} from './ReaderContent'
import GestureInfo from '@/components/ui/gesture-info'
import { BackButton } from '@/components/ui/back-navigation'
import {useCallback,useEffect,useMemo,useRef,useState,type ReactNode} from 'react'
import {usePathname,useRouter,useSearchParams} from 'next/navigation'
import {useTranslations,useLocale} from 'next-intl'
import Link from 'next/link'
import {format,addWeeks,startOfISOWeek,getISOWeek,parseISO,endOfISOWeek} from 'date-fns'
import {AlertCircle,ChevronRight,ChevronLeft,ChevronDown,Clock,Plus,Trash2,ArrowRight} from 'lucide-react'
import {Button,buttonVariants} from '@/components/ui/button'
import {PageHeading,WorkspacePanel} from '@/components/ui/workspace'
import {TopicPracticeWorkspace} from './TopicPracticeWorkspace'
import {PlanningWorkspace} from './PlanningWorkspace'
import {ProjectIdeas,projectStage,projectTone} from './ProjectIdeas'
import {useDashboardSubsection} from '@/contexts/DashboardLocationContext'
import ResponsiveProfileTabs from '@/components/ResponsiveProfileTabs'
import api from '@/services/api'
import {useUser} from '@/contexts/UserContext'
import {Metronome} from './ConceptTools'
import DrawingPad from './DrawingPad'
import StudentTextNotes from './StudentTextNotes'
import AbsenceReview from './AbsenceReview'
import {OverviewPieces,currentOverviewPieces,type OverviewPiece} from './OverviewPieces'
import RepertoireWorkspace from './RepertoireWorkspace'
import RepertoireBar from './RepertoireBar'
import {playRatingClasses,playRatingLabel,partStatusLabel,partStatusClass} from './playRatings'
import type {RepertoireSort} from './repertoire'
import {removeEvent,removeItem,removeTopic} from './deletion'
import {todayAppointment,eligibleAppointment,planningAppointment,compareHistory,historyDateLabel} from './history'
import {domains,views,statuses,statusClass,itemStatuses,starterBlocks,resolveView,domainForTopics,type View,type Domain,type Status,type Topic,type Block,type Entry,type ItemStatus} from './concept'
import PrivateImage from '@/components/PrivateImage'
import {useConceptPersistence,endpoint} from './useConceptPersistence'
import {pupilTopics,scopedTechniqueId,isLegacyProjectTopic,type Pupil,type PupilSnapshot} from './concept'

const root='/dashboard/teaching-concept'
const control='workspace-control block w-full min-w-0 max-w-full box-border'
const panel='p-3 sm:p-4 min-w-0 space-y-3'
const dateNow=()=>format(new Date(),'yyyy-MM-dd')
const weekKey=(date:string)=>format(startOfISOWeek(parseISO(date)),'yyyy-MM-dd')
const ratingClass=['','text-error bg-error-soft','text-warning bg-warning-soft','text-information bg-information-soft','text-success bg-success-soft']
type T=ReturnType<typeof useTranslations<'TeachingConcept'>>
const topicLabel=(t:T,topic:Topic)=>(topic.title??t('topic.'+topic.labelKey))+(topic.instrument?' · '+topic.instrument:'')
const blockLabel=(t:T,block:Block)=>block.title??t('block.'+block.labelKey)
const blockText=(t:T,block:Block)=>block.instructions??t('block.'+block.instructionsKey)
function Heading({children}:{children:ReactNode}){return <h2 className="text-base font-bold">{children}</h2>}
function PanelHeading({children,first=true}:{children:ReactNode;first?:boolean}){return <h2 className={'text-base font-bold teaching-panel-header -mx-3 sm:-mx-4 px-3 sm:px-4 py-2 '+(first?'teaching-panel-header-top -mt-3 sm:-mt-4':'')}>{children}</h2>}
function Empty({t}:{t:T}){return <p className="text-sm text-muted-foreground">{t('empty')}</p>}
function StatusDot({status}:{status:Status}){return <span aria-hidden className={'inline-block h-2.5 w-2.5 shrink-0 rounded-full '+statusClass[status]}/>}
export default function ConceptWorkspace({readOnly=false,individual:individualAccount=false}:{readOnly?:boolean;individual?:boolean}){
 const t=useTranslations('TeachingConcept'),router=useRouter(),pathname=usePathname(),params=useSearchParams()
 const familyMode=params.get('family')==='1'
 const individual=individualAccount&&!familyMode
 const selected=params.get('student')??''
 useEffect(()=>{if(!individual&&pathname.replace(/\/+$/,'')===root&&!selected)router.replace(readOnly?'/dashboard/family/board':'/dashboard/goals')},[pathname,selected,router,readOnly,individual])
 const [listRetry,setListRetry]=useState(0)
 const [students,setStudents]=useState<Pupil[]>([]),[listStatus,setListStatus]=useState<'loading'|'ready'|'error'>('loading'),[load,setLoad]=useState<{id:string;data?:PupilSnapshot;error?:boolean}>(),[retryToken,setRetryToken]=useState(0),[pending,setPending]=useState(false)
 const pendingRef=useRef(false)
 const markPending=useCallback((value:boolean)=>{pendingRef.current=value;setPending(value)},[])
 useEffect(()=>{const abort=new AbortController();setListStatus('loading');void api.get<Pupil[]>(endpoint,{signal:abort.signal,params:familyMode?{family:'1'}:undefined}).then(({data})=>{if(!abort.signal.aborted){setStudents(data);setListStatus('ready')}},()=>{if(!abort.signal.aborted)setListStatus('error')});return()=>abort.abort()},[listRetry,familyMode])
 useEffect(()=>{if(!selected)return;const abort=new AbortController();setLoad(undefined);void api.get<PupilSnapshot>(endpoint+selected+'/',{signal:abort.signal}).then(({data})=>{if(!abort.signal.aborted)setLoad({id:selected,data})},()=>{if(!abort.signal.aborted)setLoad({id:selected,error:true})});return()=>abort.abort()},[selected,retryToken])
 useEffect(()=>{if(individual&&listStatus==='ready'&&students.length===1&&selected!==students[0].id){const next=new URLSearchParams({student:students[0].id});router.replace(root+'/overview?'+next)}},[individual,listStatus,students,selected,router])
 const current=load?.id===selected?load.data:undefined
 const {currentUser}=useUser()
 useEffect(()=>{
  if((currentUser?.role!=='parent'&&!familyMode)||!current?.profile.family_id)return
  try{
   const key='studiosync-family:'+currentUser.id
   sessionStorage.setItem(key,current.profile.family_id)
   sessionStorage.setItem(key+':member',current.profile.id)
  }catch{}
 },[currentUser?.role,currentUser?.id,current?.profile.family_id,current?.profile.id,familyMode])
 const selector=individual?null:<label className="block min-w-0 flex-1 text-sm"><span className="sr-only">{t('chooseStudent')}</span><select className={control} disabled={pending||listStatus!=='ready'} value={selected} onChange={e=>{if(!pendingRef.current){const next=new URLSearchParams(params.toString());if(e.target.value)next.set('student',e.target.value);else next.delete('student');next.delete('piece');next.delete('legacy');if(selected)next.delete('new');setLoad(undefined);router.replace(pathname+(next.size?'?'+next:''))}}}><option value="">{t('chooseStudent')}</option>{students.map(student=><option key={student.id} value={student.id}>{student.name}{student.active?'':' ('+t('inactive')+')'}</option>)}</select></label>
 if(current)return <StudentWorkspace key={selected+':'+retryToken} initial={current} selector={selector} readOnly={readOnly} individual={individual} onPending={markPending} reload={()=>{if(window.confirm(t('discardReload'))){markPending(false);setLoad(undefined);setRetryToken(x=>x+1)}}}/>
 return <section className="w-full min-w-0 max-w-[1600px] mx-auto px-3 sm:px-5 pb-[calc(2rem+env(safe-area-inset-bottom))] pt-4 space-y-4 flow-root"><PageHeading title={t('title')}/><WorkspacePanel className="p-3 space-y-2">{selector}{listStatus==='loading'||(selected&&!load)?<p role="status">{t('loading')}</p>:listStatus==='error'||load?.error?<p role="alert" className="text-error">{t('profileLoadError')}</p>:<p className="text-sm text-muted-foreground">{t('selectStudentHint')}</p>}{(load?.error||listStatus==='error')&&<Button variant="outline" onClick={()=>listStatus==='error'?setListRetry(x=>x+1):setRetryToken(x=>x+1)}>{t('retry')}</Button>}</WorkspacePanel></section>
}
function StudentWorkspace({initial,selector,onPending,reload,readOnly=false,individual=false}:{initial:PupilSnapshot;selector:ReactNode;onPending:(value:boolean)=>void;reload:()=>void;readOnly?:boolean;individual?:boolean}){
 const t=useTranslations('TeachingConcept'),locale=useLocale(),router=useRouter(),pathname=usePathname(),params=useSearchParams()
 const view=resolveView(pathname.split('/').filter(Boolean)[2]??'overview')
 const [studentLinksOpen,setStudentLinksOpen]=useState(false)
 const [compactNavigation,setCompactNavigation]=useState(false)
 const [compactNavigationTarget,setCompactNavigationTarget]=useState<HTMLDivElement|null>(null)
 useEffect(()=>setStudentLinksOpen(false),[view])
 const [profile,setProfile]=useState(initial.profile)
 const uid=()=>crypto.randomUUID()
 const pendingParts=useRef({concept:false,notes:false,text:false,blocks:false}),noteSaver=useRef<(()=>Promise<boolean>)|null>(null),textSaver=useRef<(()=>Promise<boolean>)|null>(null)
 const conceptPending=useCallback((value:boolean)=>{pendingParts.current.concept=value;onPending(value||pendingParts.current.notes||pendingParts.current.text||pendingParts.current.blocks)},[onPending])
 const notePending=useCallback((value:boolean)=>{pendingParts.current.notes=value;onPending(value||pendingParts.current.concept||pendingParts.current.text||pendingParts.current.blocks)},[onPending])
 const registerNoteSave=useCallback((save:(()=>Promise<boolean>)|null)=>{noteSaver.current=save},[])
 const textPending=useCallback((value:boolean)=>{pendingParts.current.text=value;onPending(value||pendingParts.current.concept||pendingParts.current.notes||pendingParts.current.blocks)},[onPending])
 const registerTextSave=useCallback((save:(()=>Promise<boolean>)|null)=>{textSaver.current=save},[])
 const afterNoteSave=useCallback(async(action:()=>void)=>{if((!noteSaver.current||await noteSaver.current())&&(!textSaver.current||await textSaver.current()))action()},[])
 useEffect(()=>{
  const guard=(event:MouseEvent)=>{
   if((!pendingParts.current.notes&&!pendingParts.current.text)||event.defaultPrevented||event.ctrlKey||event.metaKey||event.shiftKey||event.altKey||event.button!==0)return
   const target=event.target instanceof Element?event.target.closest('a[href]'):null
   if(!(target instanceof HTMLAnchorElement)||target.target==='_blank'||target.hasAttribute('download'))return
   const href=new URL(target.href,window.location.href)
   if(!['http:','https:'].includes(href.protocol))return
   event.preventDefault();event.stopPropagation()
   void afterNoteSave(()=>{if(href.origin===window.location.origin)router.push(href.pathname+href.search+href.hash);else window.location.assign(href.href)})
  }
  window.addEventListener('click',guard,true)
  return()=>window.removeEventListener('click',guard,true)
 },[afterNoteSave,router])
 const {state,setState,saveStatus,retry}=useConceptPersistence(profile.id,initial,conceptPending,t('leaveWarning'),readOnly)
 const hasOpenPlan=state.plan.some(row=>!row.done)
 const [studioBlocks,setStudioBlocks]=useState(profile.studio_blocks),[blockSaving,setBlockSaving]=useState(false),[metro,setMetro]=useState(false),[lessonId,setLessonId]=useState(()=>todayAppointment(profile.lessons)?.id??''),[instrument,setInstrument]=useState(profile.instruments[0]??'')
 const blockPending=useCallback((value:boolean)=>{setBlockSaving(value);pendingParts.current.blocks=value;onPending(value||pendingParts.current.concept||pendingParts.current.notes||pendingParts.current.text)},[onPending])
 const blockT=useTranslations('BlockLibrary')
 const [selectedTopic,setSelectedTopic]=useState(''),[selectedBlock,setSelectedBlock]=useState(''),[note,setNote]=useState(''),[topicDraft,setTopicDraft]=useState(''),[newTitle,setNewTitle]=useState(''),[newNote,setNewNote]=useState(''),[chronologyCount,setChronologyCount]=useState(6),[weekShift,setWeekShift]=useState(0),[filter,setFilter]=useState<Domain|'all'>('all'),[cell,setCell]=useState<{domain:Domain;week:string}|null>(null)
 useDashboardSubsection(t(view))
 const projectT=useTranslations('ProjectIdeas')
 const topics=useMemo(()=>pupilTopics(profile,state),[profile,state])
 const visibleTopics=topics.filter(x=>!isLegacyProjectTopic(x))
 const templates=profile.templates
 const blocks=useMemo(()=>[...starterBlocks,...templates,...studioBlocks,...state.blocks],[templates,studioBlocks,state.blocks])
 const getScope=(b:Block,topic?:Topic)=>b.topics.map(id=>scopedTechniqueId(id,topic?.instrument||instrument)).filter(id=>topics.some(t=>t.id===id))
 const selectedAppointment=profile.lessons.find(l=>l.id===lessonId)
 const eventContext=()=>({recordedAt:new Date().toISOString(),...(selectedAppointment?{lessonId:selectedAppointment.id,date:format(parseISO(selectedAppointment.date),'yyyy-MM-dd')}:{date:dateNow()})})
 const appointmentDate=(date:string)=>new Intl.DateTimeFormat(locale,{dateStyle:'medium',timeStyle:'short'}).format(parseISO(date))
 const getTopic=(id:string)=>topics.find(x=>x.id===id)
 const getBlock=(id:string)=>blocks.find(x=>x.id===id)
 const topicName=(id:string)=>{const topic=getTopic(id);return topic?topicLabel(t,topic):id}
 const stage=(id:string)=>state.statuses[id]??'open'
 const clearLegacyDrawing=useCallback((id:string)=>setState(s=>{if(!s.drawings[id])return s;const drawings={...s.drawings};delete drawings[id];return {...s,drawings}}),[setState])
 const sharedDrawing=<DrawingPad requireActivation key={profile.id+':shared-drawing'} studentId={profile.id} topicId="student:shared" topicTitle={t('sharedDrawing')} legacyDrawings={Object.entries(state.drawings).filter(([,drawing])=>drawing.strokes.length>0).map(([topic,drawing])=>({topic,title:topicName(topic),drawing}))} onClearLegacy={clearLegacyDrawing} onPending={notePending} registerSave={registerNoteSave}/>
 const sharedText=<StudentTextNotes key={profile.id+':text-notes:'+view} studentId={profile.id} onPending={textPending} registerSave={registerTextSave}/>
 const dateLabel=(date:string)=>new Intl.DateTimeFormat(locale,{day:'2-digit',month:'2-digit',year:'numeric'}).format(parseISO(date))

 function go(next:View,topic?:string,block?:string,pieceId:string|null=null){if(blockSaving&&next!==view&&!window.confirm(t('leaveWarning')))return;const navigate=()=>{setPieceFocus(next==='repertoire'?pieceId:null);const target=topic?getTopic(topic):undefined;if(target?.instrument)setInstrument(target.instrument);setSelectedTopic(topic??'');setSelectedBlock(block??'');setNote('');setNewTitle('');setNewNote('');setTopicDraft('');const queryParams=new URLSearchParams({student:profile.id});if(params.get('family')==='1')queryParams.set('family','1');if(next==='repertoire'&&pieceId)queryParams.set('piece',pieceId);router.push(root+'/'+next+'?'+queryParams)};if(view==='blocks')navigate();else void afterNoteSave(navigate)}
 const domain=(domains as readonly string[]).includes(view)&&view!=='repertoire'?view as Domain:null
 const techniqueInstruments=[...new Set([...profile.instruments,...topics.filter(x=>x.domain==='technique'&&x.instrument).map(x=>x.instrument!)])]
 const techniqueScope=instrument||techniqueInstruments[0]||''
 const domainTopics=domain?topics.filter(x=>(!isLegacyProjectTopic(x)||x.id===selectedTopic)&&x.domain===domain):[]
 const chosen=domainTopics.find(x=>x.id===selectedTopic)??domainTopics[0]
 const chosenBlock=getBlock(selectedBlock)
 const relevant=domain?state.events.filter(e=>e.domains.includes(domain)&&(domain!=='technique'||e.topics.some(id=>domainTopics.some(x=>x.id===id)))):state.events
 const difficulties=topics.filter(x=>stage(x.id)==='difficulty'),active=topics.filter(x=>['introduced','working'].includes(stage(x.id)))
 const overviewTopics=active.filter(x=>x.domain!=='repertoire'&&x.domain!=='projects')
 const overviewPieces=currentOverviewPieces(state,profile.board,dateNow())
 const projects=state.items.filter(i=>i.domain==='projects'&&projectStage(i.status)!=='abandoned')
 const otherActiveItems=state.items.filter(i=>i.status==='working'&&i.domain!=='repertoire'&&i.domain!=='projects')
 const requestedPiece=params.get('piece'),requestedLegacy=params.get('legacy')
 const [pieceFocus,setPieceFocus]=useState<string|null>(()=>requestedPiece??(requestedLegacy?initial.state.items.find(i=>i.legacyId===requestedLegacy)?.id??null:null))
 useEffect(()=>{setPieceFocus(requestedPiece??(requestedLegacy?initial.state.items.find(i=>i.legacyId===requestedLegacy)?.id??null:null))},[requestedPiece,requestedLegacy,initial.state.items])
 function selectPiece(id:string|null){setPieceFocus(id);const next=new URLSearchParams(params.toString());next.delete('legacy');next.delete('new');if(id)next.set('piece',id);else next.delete('piece');router.replace(pathname+'?'+next,{scroll:false})}
 const [repertoireSort,setRepertoireSort]=useState<RepertoireSort>('last')

 function openOverviewPiece(piece:OverviewPiece){go('repertoire',undefined,undefined,piece.id)}
 const overviewBack=()=>{void afterNoteSave(()=>{if((saveStatus==='saved'&&!blockSaving)||window.confirm(t('leaveWarning')))router.push(readOnly?'/dashboard/family/board':'/dashboard/goals')})}
 const overviewAlias=(topic:Topic)=>topic.title??t('overviewAlias.'+topic.labelKey)
 const overviewPanel='p-3 sm:p-3 min-w-0 space-y-2'
 const overviewListPanel='min-w-0 overflow-hidden flex flex-col'
 const overviewGroupHeader='flex min-h-11 items-center gap-2 bg-muted/50 border-b border-border px-3 py-2 text-design-10 font-black uppercase tracking-widest text-muted-foreground teaching-panel-header teaching-panel-header-top'
 const overviewFixedList='h-[8.5rem] min-h-0 shrink-0 overflow-y-auto overscroll-y-auto min-w-0 px-3 py-1'
 const overviewSectionHeader='-mx-3 -mt-3 mb-2 flex min-h-10 items-center gap-2 bg-muted/50 border-b border-border px-3 py-2 text-design-10 font-black uppercase tracking-widest text-muted-foreground teaching-panel-header teaching-panel-header-top'
 function status(id:string,value:Status,recordRepeat=false){const topic=getTopic(id);if(!topic||(!recordRepeat&&stage(id)===value))return;const entry:Entry={id:uid(),...eventContext(),kind:'status',topics:[id],domains:[topic.domain],status:value};setState(s=>({...s,statuses:{...s.statuses,[id]:value},events:[entry,...s.events]}));return entry.id}
 function rate(block:Block,rating:number,topicId?:string){const ids=[...new Set([...getScope(block,chosen),...(topicId?[topicId]:[])])];if(!ids.length)return;const entry:Entry={id:uid(),...eventContext(),kind:'attempt',topics:ids,domains:domainForTopics(ids,topics),blockId:block.id,title:blockLabel(t,block),rating,note:note.trim()||undefined};setState(s=>({...s,events:[entry,...s.events]}));setNote('')}
 function addPlan(title:string,ids:string[],blockId?:string,pieceId?:string){const id=uid(),appointment=planningAppointment(profile.lessons,profile.next_appointment,lessonId);setState(s=>({...s,plan:[...s.plan,{id,title,topics:ids,blockId,done:false,...(pieceId?{pieceId}:{}),...(appointment?{lessonId:appointment.id}:{})}]}));return id}
 function addTopic(onAdded?:()=>void){if(!domain||!topicDraft.trim())return;void afterNoteSave(()=>{const topic={id:uid(),domain,title:topicDraft.trim(),...(domain==='technique'&&(chosen?.instrument||techniqueScope)?{instrument:chosen?.instrument||techniqueScope}:{})};setState(s=>({...s,topics:[...s.topics,topic]}));setSelectedTopic(topic.id);setTopicDraft('');onAdded?.()})}
 function addItem(){if(!domain||!newTitle.trim())return;const item={id:uid(),domain,title:newTitle.trim(),note:newNote.trim(),status:'planned' as const};const entry:Entry={id:uid(),...eventContext(),kind:'item',topics:[],domains:[domain],title:item.title,itemStatus:'planned',itemId:item.id};setState(s=>({...s,items:[...s.items,item],events:[entry,...s.events]}));setNewTitle('');setNewNote('')}
 function itemStatus(id:string,value:ItemStatus){const item=state.items.find(i=>i.id===id);if(!item||item.status===value)return;const entry:Entry={id:uid(),...eventContext(),kind:'item',topics:[],domains:[item.domain],title:item.title,itemStatus:value,itemId:item.id};setState(s=>({...s,items:s.items.map(i=>i.id===id?{...i,status:value}:i),events:[entry,...s.events]}))}
 function deleteEvent(e:Entry){if(window.confirm(t('deleteEventConfirm')))setState(s=>removeEvent(s,e.id))}
 function clearEventNote(e:Entry){if(window.confirm(t('deleteNoteConfirm')))setState(s=>({...s,events:s.events.map(row=>row.id===e.id?{...row,note:undefined}:row)}))}
 function deleteTopic(id:string){if(!state.topics.some(x=>x.id===id)||!window.confirm(t('deleteTopicConfirm')))return;void afterNoteSave(()=>{setState(s=>removeTopic(s,id));setSelectedTopic('');setSelectedBlock('')})}
 function eventLabel(e:Entry){return e.title??e.topics.map(topicName).join(', ')}
 function eventResult(e:Entry){if(e.kind==='item'&&e.domains.includes('projects')&&e.itemStatus)return projectT('stage.'+projectStage(e.itemStatus));return e.rating?t(e.kind==='play'?playRatingLabel(e.rating):'r'+e.rating):e.status?t(e.kind==='part'?partStatusLabel(e.status):e.status):e.itemStatus?t(e.itemStatus):t(e.kind==='attempt'?'attempt':e.kind==='part'?'repStatusEvent':'added')}
 function eventList(entries:Entry[]){return entries.length?<div>{[...entries].sort(compareHistory).map(e=><div key={e.id} className="py-1 flex flex-wrap items-center gap-2 text-sm"><span className="text-muted-foreground shrink-0">{historyDateLabel(e,locale)}</span><div className="flex-1 min-w-[8rem] break-words"><span className="font-medium">{eventLabel(e)}</span>{e.note&&<p className="text-xs text-muted-foreground whitespace-pre-wrap">{e.note}</p>}</div><span className={'text-xs rounded-design-control px-2 py-1 '+(e.rating?(e.kind==='play'?playRatingClasses[e.rating]:ratingClass[e.rating]):e.kind==='part'&&e.status?partStatusClass(e.status):'bg-muted text-card-foreground')}>{eventResult(e)}</span>{!readOnly&&e.note&&<Button type="button" size="list-icon" variant="ghost" className="text-error" aria-label={t('deleteNote')} onClick={()=>clearEventNote(e)}><Trash2 size={14}/></Button>}{!readOnly&&<Button type="button" size="list-icon" variant="ghost" className="text-error" aria-label={t('deleteEntry')} onClick={()=>deleteEvent(e)}><Trash2 size={16}/></Button>}</div>)}</div>:<Empty t={t}/>}
 const startWeek=addWeeks(startOfISOWeek(new Date()),1-chronologyCount+weekShift)
 const weeks=Array.from({length:chronologyCount},(_,i)=>addWeeks(startWeek,i))
 const cellEvents=cell?state.events.filter(e=>e.domains.includes(cell.domain)&&weekKey(e.date)===cell.week):[]
 return <section data-teaching-concept-workspace className="w-full min-w-0 max-w-[1600px] mx-auto px-3 sm:px-5 pb-[calc(2rem+env(safe-area-inset-bottom))] pt-4 space-y-4 flow-root">
  <PageHeading title={(view==='overview'&&!individual)||view==='repertoire'?<span className="flex items-center gap-2"><BackButton iconOnly aria-label={t(view==='repertoire'?'repOverview':'overviewBack')} onClick={()=>view==='repertoire'?go('overview'):overviewBack()}/><span className="font-black">{t(view)}</span></span>:view==='blocks'?<span className="flex items-center gap-2">{t(view)}<GestureInfo title={t('blocks')}><p>{blockT('info')}</p></GestureInfo></span>:t(view)} actions={<>{!readOnly&&<span role="status" className={'text-xs '+(saveStatus==='saved'?'text-success':saveStatus==='saving'?'text-muted-foreground':'text-error')}>{t('save_'+saveStatus)}</span>}<Button variant="outline" onClick={()=>setMetro(true)}><Clock size={16}/>{t('metronome')}</Button></>}/>
  <div className="relative min-w-0" data-student-board-header>
  <WorkspacePanel className="min-w-0 shadow-design-raised"><div className="flex flex-wrap items-center gap-3 p-3 bg-secondary text-secondary-foreground rounded-t-[var(--design-panel-radius)] border-b border-border">{profile.avatar?<PrivateImage src={profile.avatar} alt="" className="w-12 h-12 object-cover rounded-design-control"/>:null}<div className="flex-1 min-w-[10rem]"><strong className="text-xl font-bold text-secondary-foreground">{profile.name}</strong><p className="text-sm text-muted-foreground">{[profile.instruments.join(', '),profile.teacher].filter(Boolean).join(' · ')}</p><p className="text-xs text-muted-foreground">{t('enrolled')} {dateLabel(profile.enrollment_date)}</p></div>{hasOpenPlan&&<Link href={root+'/planning?student='+encodeURIComponent(profile.id)} data-open-plan-badge className="inline-flex shrink-0 items-center justify-center rounded-full bg-red-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-red-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring" onClick={e=>{if(e.metaKey||e.ctrlKey||e.shiftKey||e.altKey||e.button!==0)return;e.preventDefault();go('planning')}}>{t(readOnly?'readerPlan':'openPlanWarning')}</Link>}{view==='overview'&&<div className="min-w-0 text-sm"><p className="text-xs text-muted-foreground">{t('next')}</p><p className="font-medium">{profile.next_lesson?appointmentDate(profile.next_lesson):t('noAppointment')}</p></div>}{selector&&<div className="w-full sm:w-64 min-w-0">{selector}</div>}</div>
  <div className="p-2 sm:px-3 space-y-2" data-student-board-navigation>
   <div className="flex flex-wrap sm:flex-nowrap items-center gap-2 sm:gap-3">
    <div ref={setCompactNavigationTarget} className={compactNavigation?"min-w-0 flex-1":"hidden"}/>
    {!readOnly&&<Button type="button" variant="ghost" size="sm" className={(compactNavigation?"ml-auto ":"")+"shrink-0 whitespace-nowrap"} aria-expanded={studentLinksOpen} aria-controls="student-board-links" onClick={()=>setStudentLinksOpen(open=>!open)}>{t('overviewLinks')}{studentLinksOpen?<ChevronDown size={16}/>:<ChevronRight size={16}/>}</Button>}
   </div>
   {!readOnly&&<div id="student-board-links" hidden={!studentLinksOpen} className="pt-2 border-t border-border"><div className="flex flex-wrap items-center gap-3 text-sm"><Link href={'/dashboard/students/'+profile.id} className={buttonVariants({variant:'secondary',size:'sm'})}>{t('studentProfile')}</Link><Link href={'/dashboard/resources'+(profile.material_folder?'?folder='+profile.material_folder:'')} className={buttonVariants({variant:'secondary',size:'sm'})}>{t('resourceLibrary')}</Link><label className="w-full sm:w-auto sm:max-w-[26rem] min-w-0"><span className="sr-only">{t('lessonContext')}</span><select className={control} value={lessonId} onChange={e=>setLessonId(e.target.value)}><option value="">{t('todayWithoutAppointment')}</option>{profile.lessons.filter(l=>eligibleAppointment(l)).map(l=><option key={l.id} value={l.id}>{appointmentDate(l.date)}</option>)}</select></label></div></div>}
  {(saveStatus==='error'||saveStatus==='conflict')&&<div role="alert" className="rounded-design-control border border-error p-2 flex flex-wrap gap-2 items-center"><span className="text-sm flex-1">{t(saveStatus==='conflict'?'conflictHint':'saveErrorHint')}</span>{saveStatus==='error'&&<Button size="sm" onClick={retry}>{t('retry')}</Button>}<Button size="sm" variant="outline" onClick={reload}>{t('reloadSaved')}</Button></div>}</div></WorkspacePanel>
  <ResponsiveProfileTabs compactMenu compactMenuAlign="left" compactTarget={compactNavigationTarget} onOverflowChange={setCompactNavigation} label={t('navigation')} active={view} tabs={views.map(id=>({id,label:t(id)}))} onChange={id=>go(resolveView(id))}/>
  </div>
  <div key={view} data-concept-view={view} className="min-w-0 space-y-4">
  {view==='blocks'?<BlockLibrary readOnly={readOnly} key={profile.id} initialBlockId={selectedBlock} studentId={profile.id} studentName={profile.name} studentInstruments={profile.instruments} pupilTopics={topics} blocks={studioBlocks} plan={state.plan} disabled={saveStatus==='error'||saveStatus==='conflict'} onPlan={(title,ids,blockId)=>{addPlan(title,ids,blockId)}} onSaved={block=>setStudioBlocks(old=>old.some(b=>b.id===block.id)?old.map(b=>b.id===block.id?block:b):[...old,block])} onDeleted={id=>{setStudioBlocks(old=>old.filter(b=>b.id!==id));setSelectedBlock(old=>old===id?'':old)}} onPending={blockPending}/>:<>
  {view==='overview'&&<>
   <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-stretch">
    <WorkspacePanel className={overviewListPanel}>
     <div className={overviewGroupHeader}><h2 className="flex-1 min-w-0">{t('current')}</h2><span className="tabular-nums">{overviewTopics.length+otherActiveItems.length}</span></div>
     <div className={overviewFixedList} tabIndex={0} aria-label={t('current')}>{overviewTopics.length||otherActiveItems.length?<>{domains.filter(d=>overviewTopics.some(x=>x.domain===d)||otherActiveItems.some(i=>i.domain===d)).map(d=><section key={d} className="py-1">
      <h3 className="text-secondary-foreground px-2 py-1 text-design-10 font-black uppercase tracking-wide">{t(d)}:</h3>
      {overviewTopics.filter(x=>x.domain===d).map(x=><button type="button" key={x.id} className="flex w-full items-center gap-2 text-sm text-left min-h-7 px-2" onClick={()=>go(d,x.id)}><StatusDot status={stage(x.id)}/><span className="flex-1 min-w-0 break-words">{topicLabel(t,x)}</span><ChevronRight size={14} className="shrink-0 text-muted-foreground"/></button>)}
      {otherActiveItems.filter(i=>i.domain===d).map(i=><button key={i.id} type="button" className="flex w-full gap-2 items-center text-left text-sm min-h-7 px-2" onClick={()=>go(d)}><StatusDot status="working"/><span className="flex-1 min-w-0 break-words">{i.title}</span><ChevronRight size={14} className="shrink-0 text-muted-foreground"/></button>)}</section>)}</>:<Empty t={t}/>}</div>
    </WorkspacePanel>
    <WorkspacePanel className={overviewListPanel}>
     <div className={overviewGroupHeader}><h2 className="flex flex-1 items-center gap-2 min-w-0 text-error"><AlertCircle size={16} className="shrink-0"/>{t('problems')}</h2><span className="tabular-nums">{difficulties.length}</span></div>
     <div className={overviewFixedList} tabIndex={0} aria-label={t('problems')}>{difficulties.length?difficulties.map(x=><button type="button" className="flex w-full items-center gap-2 text-sm text-left min-h-7 px-2" key={x.id} onClick={()=>go(x.domain,x.id)}><StatusDot status="difficulty"/><span className="flex-1 min-w-0 break-words">{topicLabel(t,x)}</span><ChevronRight className="shrink-0 text-muted-foreground" size={14}/></button>):<Empty t={t}/>}</div>
    </WorkspacePanel>
   </div>
   <OverviewPieces pieces={overviewPieces} onOpen={openOverviewPiece} onRepertoire={()=>go('repertoire')}/>
   <WorkspacePanel className={overviewPanel+' overflow-hidden'}><div className={overviewSectionHeader}><h2>{t('profile')}</h2></div>
    <div className="space-y-1">
    {domains.map(d=>d==='repertoire'?<RepertoireBar key={d} state={state} board={profile.board} sort={repertoireSort} onOpen={id=>go('repertoire',undefined,undefined,id)} onList={()=>go('repertoire')}/>:<div key={d} className="grid grid-cols-[minmax(9rem,15%)_minmax(0,1fr)] items-start gap-2 min-w-0">
     <div className="min-w-0"><button type="button" className="flex items-center gap-1 text-left text-sm font-medium min-h-8 w-full whitespace-nowrap" onClick={()=>go(d)}><span className="min-w-0 truncate">{t(d)}</span><ChevronRight size={14} className="shrink-0"/></button>{d==='technique'&&techniqueInstruments.length>1&&<select aria-label={t('overviewInstrument')} className="workspace-control block w-full min-w-0 max-w-full text-xs" value={instrument} onChange={e=>setInstrument(e.target.value)}>{techniqueInstruments.map(i=><option key={i} value={i}>{i}</option>)}</select>}</div>
     <div className="overflow-x-auto overscroll-x-contain min-w-0" tabIndex={0} aria-label={t(d)}><div className="flex flex-nowrap gap-1 min-w-full w-max">
      {visibleTopics.filter(x=>x.domain===d&&(d!=='technique'||!x.instrument||x.instrument===instrument)).map(x=><button type="button" key={x.id} className="flex flex-1 flex-col items-stretch justify-start gap-1 min-w-max min-h-9 pt-1.5 px-0.5" onClick={()=>go(d,x.id)} aria-label={topicLabel(t,x)+' – '+t(stage(x.id))}><span className={'block w-full h-2.5 shrink-0 rounded-full '+statusClass[stage(x.id)]}/><span className="text-xs leading-none text-muted-foreground whitespace-nowrap">{overviewAlias(x)}</span></button>)}
     </div></div>
    </div>)}
    </div>
    <div className="flex flex-wrap gap-x-4 gap-y-1 border-t border-border pt-2">{statuses.map(st=><span key={st} className="flex items-center gap-1.5 text-xs"><StatusDot status={st}/>{t(st)}</span>)}</div>
   </WorkspacePanel>
   {sharedText}
   {readOnly&&<WorkspacePanel className={panel}><PanelHeading>{t('sharedDrawing')}</PanelHeading>{sharedDrawing}</WorkspacePanel>}
   <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-stretch">
    <WorkspacePanel className={overviewPanel+' overflow-hidden flex flex-col'}><div className={overviewSectionHeader.replace('min-h-10','h-12 shrink-0')}><h2>{t('recent')}</h2></div><div className="h-[8.5rem] min-h-0 shrink-0 overflow-y-auto overscroll-y-auto min-w-0" tabIndex={0} aria-label={t('recent')}>{eventList([...state.events].sort(compareHistory).slice(0,12))}</div></WorkspacePanel>
    <WorkspacePanel className={overviewPanel+' overflow-hidden flex flex-col'}><div className={overviewSectionHeader.replace('min-h-10','h-12 shrink-0')}><h2 className="min-w-0 truncate">{t('projects')}</h2><Button className="ml-auto" variant="ghost" size="sm" onClick={()=>go('planning')}>{t('planning')}<ArrowRight size={14}/></Button></div><div className="h-[8.5rem] min-h-0 shrink-0 overflow-y-auto overscroll-y-auto min-w-0" tabIndex={0} aria-label={t('projects')}>{projects.length?projects.map(i=><button type="button" key={i.id} className="flex items-center gap-2 w-full min-h-7 text-sm text-left" onClick={()=>go('projects')}><span className="flex-1 min-w-0 break-words">{i.title}</span><span className={'text-xs shrink-0 '+projectTone[projectStage(i.status)]}>{projectT('stage.'+projectStage(i.status))}</span><ChevronRight size={14} className="shrink-0"/></button>):<Empty t={t}/>}</div></WorkspacePanel>
   </div>
  </>}
  {view==='chronology'&&<><WorkspacePanel className={panel}><div className="flex flex-wrap items-center gap-2 teaching-panel-header teaching-panel-header-top -mx-3 sm:-mx-4 -mt-3 sm:-mt-4 px-3 sm:px-4 py-2"><Button size="sm" variant="outline" aria-label={t('previous')} onClick={()=>{setWeekShift(s=>s-chronologyCount);setCell(null)}}><ChevronLeft size={16}/></Button><Button size="sm" variant="outline" aria-label={t('forward')} onClick={()=>{setWeekShift(s=>s+chronologyCount);setCell(null)}}><ChevronRight size={16}/></Button><Button size="sm" variant="outline" onClick={()=>{setWeekShift(0);setCell(null)}}>{t('today')}</Button><strong className="text-sm">{dateLabel(format(startWeek,'yyyy-MM-dd'))} – {dateLabel(format(endOfISOWeek(weeks[weeks.length-1]),'yyyy-MM-dd'))}</strong><select className="workspace-control" value={chronologyCount} onChange={e=>{setChronologyCount(Number(e.target.value));setCell(null)}}>{[6,12,26,52].map(n=><option value={n} key={n}>{t('weeks',{count:n})}</option>)}</select><select className="workspace-control" value={filter} onChange={e=>{setFilter(e.target.value as Domain|'all');setCell(null)}}><option value="all">{t('all')}</option>{domains.map(d=><option value={d} key={d}>{t(d)}</option>)}</select></div>
   <div className="overflow-x-auto max-w-full rounded-design-control border border-border bg-card"><table data-design-grid className="border-collapse text-xs w-full text-card-foreground" style={{minWidth:144+weeks.length*104}}><thead className="bg-muted text-secondary-foreground"><tr><th className="sticky left-0 z-10 bg-muted border-b border-r border-border p-2 text-left min-w-[9rem]">{t('profile')}</th>{weeks.map(w=><th key={w.toISOString()} className="border-b border-r border-border p-2 min-w-[6.5rem]"><div>{t('week',{week:getISOWeek(w)})}</div><div className="text-muted-foreground font-normal">{format(w,'dd.MM.')}</div></th>)}</tr></thead><tbody>{domains.filter(d=>filter==='all'||filter===d).map(d=><tr key={d}><th className="sticky left-0 z-10 bg-card border-b border-r border-border text-left p-2"><button type="button" onClick={()=>go(d)}>{t(d)}</button></th>{weeks.map(w=>{const key=format(w,'yyyy-MM-dd'),entries=state.events.filter(e=>e.domains.includes(d)&&weekKey(e.date)===key);return <td key={key} className="border-b border-r border-border p-1 align-top"><button type="button" onClick={()=>setCell({domain:d,week:key})} className={'min-h-12 w-full rounded-design-control p-1 text-left '+(cell?.domain===d&&cell.week===key?'ring-2 ring-primary':'bg-muted/40')} aria-label={t(d)+' '+t('week',{week:getISOWeek(w)})}>{entries.length?entries.slice(0,3).map(e=><span key={e.id} className={'block rounded px-1 py-0.5 mb-0.5 break-words '+(e.rating?(e.kind==='play'?playRatingClasses[e.rating]:ratingClass[e.rating]):e.kind==='part'&&e.status?partStatusClass(e.status):'bg-card')}>{eventLabel(e)}{e.rating?' · '+e.rating:''}</span>):<span className="block text-center text-muted-foreground">–</span>}{entries.length>3&&<span>+{entries.length-3}</span>}</button></td>})}</tr>)}</tbody></table></div>
   {cell?<div><Heading>{t(cell.domain)} · {t('week',{week:getISOWeek(parseISO(cell.week))})}</Heading>{cellEvents.length?eventList(cellEvents):<p className="text-sm text-muted-foreground">{t('noWeek')}</p>}</div>:<p className="text-sm text-muted-foreground">{t('chooseWeek')}</p>}</WorkspacePanel>{sharedText}</>}
  {readOnly&&domain&&<ReaderContent view={view} state={state} profile={profile} topics={domainTopics} chosen={chosen} onTopic={setSelectedTopic} labelFor={x=>topicLabel(t,x)} stage={stage} history={eventList(relevant)} onOpen={(next,topic,block,piece)=>go(next,topic,block,piece??null)}/>}
  {readOnly&&domain&&<><WorkspacePanel className={panel}><PanelHeading>{t('sharedDrawing')}</PanelHeading>{sharedDrawing}</WorkspacePanel>{sharedText}</>}
  {!readOnly&&domain&&chosen&&<TopicPracticeWorkspace key={profile.id+':'+view} topics={domainTopics} chosen={chosen} labelFor={x=>topicLabel(t,x)} stage={stage} draft={topicDraft} onDraft={setTopicDraft} onAdd={addTopic} onDelete={deleteTopic} customIds={new Set(state.topics.map(x=>x.id))} onSelect={(id,done)=>{void afterNoteSave(()=>{setSelectedTopic(id);setSelectedBlock('');setNote('');done()})}} onRate={value=>status(chosen.id,value,true)} onPlan={()=>addPlan(topicLabel(t,chosen),[chosen.id])} planIds={state.plan.map(p=>p.id)} saveStatus={saveStatus} history={relevant.filter(e=>e.kind==='status'||e.kind==='attempt'||(domain==='projects'&&e.kind==='item'))} topicName={topicName} eventLabel={eventLabel} eventResult={eventResult} onDeleteEvent={deleteEvent} onClearNote={clearEventNote} textNotes={sharedText} projectIdeas={domain==='projects'?<ProjectIdeas key={profile.id} state={state} setState={setState} uid={uid} disabled={saveStatus==='error'||saveStatus==='conflict'}/>:undefined} historyTitle={domain==='projects'?projectT('history'):undefined}>
   {domain!=='projects'&&sharedDrawing}
  </TopicPracticeWorkspace>}
  {!readOnly&&domain&&<>
   {(['composition','improvisation'] as Domain[]).includes(domain)&&<WorkspacePanel className={panel}><PanelHeading>{t('works')}</PanelHeading>{state.items.filter(i=>i.domain===domain).map(i=><div id={'concept-piece-'+i.id} className="flex flex-wrap items-center gap-2 py-1" key={i.id}><div className="flex-1 min-w-[8rem]"><strong className="text-sm">{i.title}</strong><div className="flex items-start gap-1"><p className="text-xs text-muted-foreground whitespace-pre-wrap flex-1">{i.note}</p>{i.note&&<Button type="button" size="list-icon" variant="ghost" className="text-error" aria-label={t('deleteNote')} onClick={()=>{if(window.confirm(t('deleteNoteConfirm')))setState(s=>({...s,items:s.items.map(row=>row.id===i.id?{...row,note:''}:row)}))}}><Trash2 size={14}/></Button>}</div></div><select className="workspace-control" aria-label={t('status')} value={i.status} onChange={e=>itemStatus(i.id,e.target.value as ItemStatus)}>{itemStatuses.map(s=><option key={s} value={s}>{t(s)}</option>)}</select><Button type="button" size="list-icon" variant="ghost" className="text-error" aria-label={t('deleteEntry')} onClick={()=>{if(window.confirm(t('deleteItemConfirm')))setState(s=>removeItem(s,i.id))}}><Trash2 size={16}/></Button></div>)}<form className="grid gap-2" onSubmit={e=>{e.preventDefault();addItem()}}><input className={control} placeholder={t('workTitle')} aria-label={t('workTitle')} value={newTitle} onChange={e=>setNewTitle(e.target.value)}/><textarea className={control} placeholder={t('note')} value={newNote} onChange={e=>setNewNote(e.target.value)} rows={2}/><Button type="submit" disabled={!newTitle.trim()} className="w-fit"><Plus size={16}/>{t('newEntry')}</Button></form></WorkspacePanel>}
   {view!=='reading'&&chosenBlock&&chosen&&(chosenBlock.template||getScope(chosenBlock,chosen).some(id=>domainTopics.some(x=>x.id===id)))&&<WorkspacePanel className={panel}><div className="rounded-design-control border border-border bg-muted/40 p-3 space-y-3"><Heading>{blockLabel(t,chosenBlock)}</Heading><p className="text-sm whitespace-pre-wrap">{blockText(t,chosenBlock)}</p><label className="block text-sm">{t('note')}<textarea className={control} rows={2} value={note} onChange={e=>setNote(e.target.value)}/></label><div className="grid grid-cols-2 sm:grid-cols-4 gap-2">{[1,2,3,4].map(n=><button key={n} type="button" className={'border border-border rounded-design-control p-2 min-h-16 '+ratingClass[n]} onClick={()=>rate(chosenBlock,n,chosenBlock.topics.length?undefined:chosen.id)}><strong className="block text-lg">{n}</strong><span className="text-xs">{t('r'+n)}</span></button>)}</div><div className="flex flex-wrap items-end gap-2" aria-label={t('history')}>{[...relevant.filter(e=>e.blockId===chosenBlock.id&&e.rating)].reverse().slice(-16).map(e=><div key={e.id} className="flex flex-col items-center gap-1 min-w-[2.5rem]"><div className="h-16 flex items-end"><span className={'w-6 rounded-t '+ratingClass[e.rating??0]} style={{height:(e.rating??0)*16}} aria-label={t('r'+e.rating)}>{e.rating}</span></div><span className="text-[10px] text-muted-foreground">{format(parseISO(e.date),'dd.MM.')}</span></div>)}</div>{eventList(relevant.filter(e=>e.blockId===chosenBlock.id))}</div></WorkspacePanel>}
  </>}
  {readOnly&&view==='planning'&&<><ReaderContent view={view} state={state} profile={profile} topics={topics} labelFor={x=>topicLabel(t,x)} stage={stage} history={null} onOpen={(next,topic,block,piece)=>go(next,topic,block,piece??null)}/>{sharedText}</>}
  {!readOnly&&view==='planning'&&<><PlanningWorkspace key={profile.id} state={state} profile={profile} topics={topics} labelFor={x=>topicLabel(t,x)} stage={stage} setState={setState} onAdd={addPlan} onOpen={(domain,topic,block,piece)=>go(domain,topic,block,piece??null)} onBlocks={()=>go('blocks')} sharedBlockIds={studioBlocks.map(b=>b.id)} onOpenBlock={id=>go('blocks',undefined,id)} appointmentDate={appointmentDate} disabled={saveStatus==='error'||saveStatus==='conflict'}/>{sharedText}</>}
  {view==='repertoire'&&<><RepertoireWorkspace readOnly={readOnly} templateReady={saveStatus==='saved'} state={state} setState={setState} profile={profile} selected={pieceFocus} onSelect={selectPiece} openNew={!readOnly&&params.get('new')==='1'} uid={uid} eventContext={eventContext} sort={repertoireSort} onSort={setRepertoireSort}/>{sharedText}</>} 

  {view==='chronology'&&<WorkspacePanel className={panel}><PanelHeading>{t('existingAppointments')}</PanelHeading><p className="text-xs text-muted-foreground">{t('appointmentsHint')}</p>{profile.next_appointment&&<div className="text-sm font-medium">{t('next')} · {appointmentDate(profile.next_appointment.date)}</div>}{profile.lessons.filter(l=>weeks.some(w=>format(w,'yyyy-MM-dd')===weekKey(format(parseISO(l.date),'yyyy-MM-dd')))).slice(0,100).map(l=><div className="flex flex-wrap gap-2 items-center text-sm py-2" key={l.id}><span>{appointmentDate(l.date)}</span><span className="text-xs text-muted-foreground">{t('appointment_'+l.status)}</span>{l.summary&&<span className="flex-1 break-words">{l.summary}</span>}</div>)}</WorkspacePanel>}

  </>}
  </div>
  <Metronome visible={metro} onClose={()=>setMetro(false)}/>
  {!readOnly&&<AbsenceReview key={profile.id} studentId={profile.id} view={view} onResolved={(id,status)=>setProfile(previous=>({...previous,lessons:previous.lessons.map(row=>row.id===id?{...row,status}:row)}))}/>}
 </section>
}
