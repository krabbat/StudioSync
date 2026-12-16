'use client'

import GestureInfo from '@/components/ui/gesture-info'
import {useCallback,useEffect,useLayoutEffect,useRef,useState,type MouseEvent,type PointerEvent,type ReactNode} from 'react'
import {createPortal} from 'react-dom'
import {useLocale,useTranslations} from 'next-intl'
import {useRouter} from 'next/navigation'
import {Pencil,PenTool,Pen,Highlighter,Eraser,Undo2,Redo2,Layers,Maximize2,Minimize2,Droplet,Hand,Check,LoaderCircle,AlertCircle,CloudUpload,Plus,Trash2,FileImage,Music,Grid3X3,AlignJustify,File,Keyboard,ListMusic} from 'lucide-react'
import {Button} from '@/components/ui/button'
import {useUser} from '@/contexts/UserContext'
import api from '@/services/api'
import type {MaterialFile} from '@/lib/materialManager'
import type {Drawing,PenKind} from './concept'
import NoteSurface from './NoteSurface'
import {endpoint} from './useConceptPersistence'
import {clamp} from './noteGeometry.mjs'

type Contribution={author:string;last_editor?:string;created_at:string;updated_at:string;version:string;drawing:Drawing}
type Note=MaterialFile&{version:string;topic:string;preview_version?:string;has_contribution?:boolean;contribution?:Contribution|null}
type DocumentNote=Note&{drawing:Drawing}
type Draft={id:string;version:string;drawing:Drawing;saved:Drawing|null;actions:number;topic?:string;legacy?:boolean;note?:Note;existing?:boolean;layer?:boolean;document?:DocumentNote;task?:Promise<boolean>;queued?:{drawing:Drawing;version:string}}
type Status='saved'|'dirty'|'saving'|'error'|'conflict'
type Menu='pen'|'width'|'opacity'|'paper'|'color'
type Props={requireActivation?:boolean;studentId:string;topicId:string;topicTitle:string;value?:Drawing;legacyDrawings?:{topic:string;title:string;drawing:Drawing}[];onClearLegacy:(topic:string)=>void;onPending:(value:boolean)=>void;registerSave:(save:(()=>Promise<boolean>)|null)=>void}
const pens=[{id:'pencil',Icon:Pencil},{id:'fountain',Icon:PenTool},{id:'felt',Icon:Pen},{id:'marker',Icon:Highlighter}] as const
const papers=[{id:'blank',Icon:File},{id:'grid',Icon:Grid3X3},{id:'lined',Icon:AlignJustify},{id:'staff',Icon:Music},{id:'piano',Icon:Keyboard},{id:'tab',Icon:ListMusic}] as const
const colors=['#252525','#214cb0','#bf2739','#21824d','#e9ae19','#713da5']
const empty=(paper:Drawing['paper']='piano'):Drawing=>({paper,strokes:[],musicHeader:true,pianoLayout:2})
function fresh(drawing:Drawing,legacy=false,layer=false):Draft{return {id:crypto.randomUUID(),version:'',drawing,saved:legacy?drawing:null,actions:0,legacy,layer}}
function fromDocument(note:DocumentNote,layer:boolean):Draft{
 const base=note.drawing
 const drawing=layer?{...(note.contribution?.drawing??{...base,strokes:[]}),paper:base.paper,musicHeader:base.musicHeader,pianoLayout:base.pianoLayout,height:Math.max(base.height??450,note.contribution?.drawing.height??450)}:base
 return {id:note.id,existing:true,layer,document:note,version:layer?note.contribution?.version??'':note.version,topic:note.topic,drawing,saved:drawing,actions:0,note}
}
function dirty(d:Draft){return Boolean(d.queued||((d.version||d.drawing.strokes.length)&&d.drawing!==d.saved))}
function statusCode(error:unknown){return (error as {response?:{status?:number}})?.response?.status}
// A failed save during browser back-navigation stays recoverable in RAM until
// the same authenticated user returns to this pupil/topic. No ink in localStorage.
function NoteThumbnail({url,version,userId}:{url:string;version:string;userId:string}){
 const ref=useRef<HTMLSpanElement>(null)
 const [preview,setPreview]=useState<{key:string;src:string}|null>(null)
 const key=JSON.stringify([userId,url,version])
 useEffect(()=>{
  if(!ref.current||!userId)return
  const controller=new AbortController()
  let objectUrl=''
  const load=async()=>{
   try{
    const {data}=await api.get<Blob>(url,{responseType:'blob',signal:controller.signal})
    if(controller.signal.aborted||data.type!=='image/png')return
    objectUrl=URL.createObjectURL(data);setPreview({key,src:objectUrl})
   }catch{}
  }
  const observer=new IntersectionObserver(([entry])=>{if(entry.isIntersecting){observer.disconnect();void load()}},{rootMargin:'200px'})
  observer.observe(ref.current)
  return()=>{observer.disconnect();controller.abort();if(objectUrl)URL.revokeObjectURL(objectUrl)}
 },[key,url,userId])
 return <span ref={ref} className="flex h-full w-full items-center justify-center bg-card">
  {preview?.key===key?<img src={preview.src} alt="" draggable={false} className="block h-full w-full object-contain"/>:<FileImage size={20} className="text-muted-foreground"/>}
 </span>
}
const recovering=new Map<string,Draft>()
const preferredDrawing=new Map<string,string>()
export default function DrawingPad({studentId,topicId,topicTitle,value,onClearLegacy,onPending,registerSave,requireActivation=false,legacyDrawings=[]}:Props){
 const t=useTranslations('TeachingConcept'),locale=useLocale(),router=useRouter(),{currentUser}=useUser()
 const pupil=['student','parent'].includes(currentUser?.role??''),parent=!['admin','student','parent'].includes(currentUser?.role??'')
 const [documentNote,setDocumentNote]=useState<DocumentNote|null>(null),[editingLayer,setEditingLayer]=useState(false),[legacySelected,setLegacySelected]=useState(false),[showOther,setShowOther]=useState(true)
 const url=endpoint+studentId+'/notes/',scope=(currentUser?.id??'')+':'+studentId+':'+topicId
 const initial=useRef(value),legacyInitial=useRef(legacyDrawings),legacyClear=useRef(onClearLegacy),draft=useRef<Draft|null>(null),mounted=useRef(false),timer=useRef<ReturnType<typeof setTimeout>|null>(null),press=useRef<ReturnType<typeof setTimeout>|null>(null),held=useRef(false),pressType=useRef(''),toolbar=useRef<HTMLDivElement>(null),popover=useRef<HTMLDivElement>(null),fullRoot=useRef<HTMLDialogElement>(null)
 legacyClear.current=onClearLegacy
 const [drawing,setDrawing]=useState<Drawing>(value??empty()),[notes,setNotes]=useState<Note[]>([]),[selected,setSelected]=useState(''),[load,setLoad]=useState<'loading'|'ready'|'error'>('loading'),[retry,setRetry]=useState(0),[switching,setSwitching]=useState(false),[status,setStatus]=useState<Status>('saved'),[limit,setLimit]=useState(false),[actionError,setActionError]=useState<'noteOpenError'|'noteDeleteError'|null>(null)
 const [expanded,setExpanded]=useState(false),[pen,setPen]=useState<PenKind>('fountain'),[eraser,setEraser]=useState(false),[color,setColor]=useState('#252525'),[penWidth,setPenWidth]=useState(3),[penOpacity,setPenOpacity]=useState(1),[eraserWidth,setEraserWidth]=useState(24),[eraserOpacity,setEraserOpacity]=useState(1),[pencilOnly,setPencilOnly]=useState(true),[menu,setMenu]=useState<{name:Menu;left:number;top:number}|null>(null)
 const [activated,setActivated]=useState(false)
 const writingEnabled=!requireActivation||expanded||activated
 const [undo,setUndo]=useState<Drawing[]>([]),[redo,setRedo]=useState<Drawing[]>([]),[surfaceKey,setSurfaceKey]=useState(0)
 const width=eraser?eraserWidth:penWidth,opacity=eraser?eraserOpacity:penOpacity
 const setWidth=eraser?setEraserWidth:setPenWidth,setOpacity=eraser?setEraserOpacity:setPenOpacity
 const disabled=load!=='ready'||switching
 const locked=parent||(pupil&&legacySelected)
 const paperLocked=Boolean(documentNote&&(editingLayer||documentNote.contribution))
 const clearTimer=()=>{if(timer.current!==null)clearTimeout(timer.current);timer.current=null}
 const report=useCallback((next:Status)=>{if(mounted.current){setStatus(next);onPending(next!=='saved')}},[onPending])
 const flush=useCallback(async():Promise<boolean>=>{
  clearTimer()
  const d=draft.current
  if(!d||parent)return true
  if(d.task){const ok=await d.task;if(mounted.current){if(d.note){setSelected(d.note.id);setNotes(rows=>[d.note!,...rows.filter(row=>row.id!==d.note!.id)].sort((a,b)=>b.created_at.localeCompare(a.created_at)))}report(ok?'saved':'error')}return ok}
  if(!dirty(d)){report('saved');return true}
  recovering.set(scope,d)
  const run=async()=>{
   report('saving')
   try{
    while(dirty(d)){
     const q=d.queued??{drawing:d.drawing,version:d.version}
     d.queued=q
     const {data}=await api.post<Note>(url,{id:d.id,version:q.version,topic:d.topic??topicId,title:topicTitle.slice(0,150),drawing:q.drawing,...(d.layer?{layer:'student'}:{})})
     d.version=data.version;d.note=data;d.existing=true;d.saved=q.drawing;
     if(d.layer&&data.contribution){d.document={...(d.document??{...data,drawing:{...q.drawing,strokes:[]}}),...data,version:d.document?.version??'',contribution:data.contribution};if(mounted.current)setDocumentNote(d.document)}
     d.queued=undefined;d.actions=0
     if(d.legacy&&mounted.current){d.legacy=false;initial.current=undefined;legacyClear.current(d.topic??topicId)}
     if(mounted.current){setSelected(data.id);preferredDrawing.set(scope,data.id);setNotes(rows=>[data,...rows.filter(row=>row.id!==data.id)].sort((a,b)=>b.created_at.localeCompare(a.created_at)))}
    }
    recovering.delete(scope);report('saved');return true
   }catch(error){recovering.set(scope,d);report(statusCode(error)===409?'conflict':'error');return false}
  }
  const promise=run();d.task=promise
  try{return await promise}finally{if(d.task===promise)d.task=undefined}
 },[url,topicId,topicTitle,scope,report,parent])
 const flushLatest=useRef(flush);flushLatest.current=flush
 const clearPress=()=>{if(press.current!==null)clearTimeout(press.current);press.current=null}
 function adopt(next:Draft){draft.current=next;setDocumentNote(next.document??null);setEditingLayer(Boolean(next.layer));setLegacySelected(Boolean(next.legacy));setShowOther(true);preferredDrawing.set(scope,next.version||next.existing?next.id:next.legacy?'legacy:'+(next.topic??topicId):'');setDrawing(next.drawing);setSelected(next.version||next.existing?next.id:'');setUndo([]);setRedo([]);setLimit(false);setActionError(null);setSurfaceKey(v=>v+1)}
 useEffect(()=>{
  mounted.current=true
  return()=>{mounted.current=false;clearPress();clearTimer();onPending(false);if(draft.current&&dirty(draft.current))void flushLatest.current()}
 },[onPending])
 useEffect(()=>{
  const abort=new AbortController();setLoad('loading')
  void (async()=>{
   try{
    const {data}=await api.get<Note[]>(url,{params:{all:'1'},signal:abort.signal})
    if(abort.signal.aborted)return
    setNotes(data)
    const recovered=recovering.get(scope),preferred=preferredDrawing.get(scope)
    if(recovered&&!parent){adopt(recovered);report('dirty');void flushLatest.current()}
    else{
     const existing=data.find(note=>note.id===preferred)
     const legacy=legacyInitial.current.find(row=>'legacy:'+row.topic===preferred)
     if(existing){
      const {data:note}=await api.get<Note&{drawing:Drawing}>(url+existing.id+'/',{params:{topic:existing.topic},signal:abort.signal})
      if(abort.signal.aborted)return
      adopt(fromDocument(note,pupil))
     }else if(legacy)adopt({...fresh(legacy.drawing,true),topic:legacy.topic})
     else adopt(fresh(initial.current?.strokes.length?initial.current:empty(),!!initial.current?.strokes.length,pupil))
     report('saved')
    }
    setLoad('ready')
   }catch{if(!abort.signal.aborted)setLoad('error')}
  })()
  return()=>abort.abort()
 },[url,topicId,scope,retry,report,pupil,parent])
 useEffect(()=>{registerSave(()=>flushLatest.current());return()=>registerSave(null)},[registerSave])
 useEffect(()=>{
  const unload=(event:BeforeUnloadEvent)=>{if(draft.current&&dirty(draft.current)){event.preventDefault();event.returnValue=''}}
  const link=(event:globalThis.MouseEvent)=>{
   if(!draft.current||!dirty(draft.current)||event.defaultPrevented||event.ctrlKey||event.metaKey||event.shiftKey||event.altKey)return
   const target=event.target instanceof Element?event.target.closest('a[href]'):null
   if(!(target instanceof HTMLAnchorElement)||target.target==='_blank')return
   event.preventDefault();event.stopPropagation()
   const href=new URL(target.href,window.location.href)
   void flushLatest.current().then(ok=>{if(ok){if(href.origin===window.location.origin)router.push(href.pathname+href.search+href.hash);else window.location.assign(href.href)}})
  }
  window.addEventListener('beforeunload',unload);document.addEventListener('click',link,true)
  return()=>{window.removeEventListener('beforeunload',unload);document.removeEventListener('click',link,true)}
 },[router])
 useEffect(()=>{
  if(!menu)return
  const outside=(e:globalThis.PointerEvent)=>{if(e.target instanceof Node&&!toolbar.current?.contains(e.target)&&!popover.current?.contains(e.target))setMenu(null)}
  document.addEventListener('pointerdown',outside,true);return()=>document.removeEventListener('pointerdown',outside,true)
 },[menu])
 useLayoutEffect(()=>{
  if(!expanded)return
  const dialog=fullRoot.current
  if(!dialog)return
  // Use the browser top layer, like the material viewer. The dashboard rail
  // has its own stacking context and must never cover the exit control.
  const roots=[document.documentElement,document.body]
  const saved=roots.map(root=>({overflow:root.style.overflow,overscroll:root.style.overscrollBehavior}))
  if(!dialog.open)dialog.showModal()
  roots.forEach(root=>{root.style.overflow='hidden';root.style.overscrollBehavior='none'})
  dialog.querySelector<HTMLElement>('button:not([disabled])')?.focus({preventScroll:true})
  return()=>{
   if(dialog.open)dialog.close()
   roots.forEach((root,i)=>{root.style.overflow=saved[i].overflow;root.style.overscrollBehavior=saved[i].overscroll})
  }
 },[expanded])
 function change(next:Drawing,history=true){
  const d=draft.current;if(!d||disabled||locked)return
  if(history){setUndo(a=>[...a,d.drawing].slice(-50));setRedo([])}
  d.drawing=next;d.actions++;setDrawing(next);setLimit(false);setActionError(null)
  if(dirty(d)){recovering.set(scope,d);report('dirty');clearTimer();if(d.actions>=5)void flush();else timer.current=setTimeout(()=>void flushLatest.current(),2500)}
  else{recovering.delete(scope);clearTimer();report('saved')}
 }
 async function leaveFullscreen(){if(await flush()){setExpanded(false);setActivated(false);setMenu(null)}}
 async function newNote(){if(disabled||parent)return;setSwitching(true);try{const d=draft.current;if(!pupil&&d?.legacy&&d.drawing.strokes.length)d.saved=null;if(await flush()){adopt(fresh(empty(),false,pupil));report('saved')}}finally{setSwitching(false)}}
 async function openNote(note:Note,layer=pupil,force=false){if(disabled||(selected===note.id&&!force))return;setSwitching(true)
  try{if(!await flush())return;const {data}=await api.get<Note&{drawing:Drawing}>(url+note.id+'/',{params:{topic:note.topic}});adopt(fromDocument(data,layer));report('saved')}
  catch{setActionError('noteOpenError')}finally{setSwitching(false)}}
 async function openLegacy(entry:{topic:string;title:string;drawing:Drawing}){
  if(disabled||draft.current?.legacy&&draft.current.topic===entry.topic)return
  setSwitching(true)
  try{if(await flush()){adopt({...fresh(entry.drawing,true),topic:entry.topic});report('saved')}}finally{setSwitching(false)}
 }
 async function removeNote(){if(disabled||locked||!draft.current)return
  const d=draft.current
  if(pupil||d.layer){
   if(!window.confirm(t('noteClearContribution')))return
   if(d.existing){change({...d.drawing,strokes:[]});await flushLatest.current()}
   else{recovering.delete(scope);adopt(fresh(empty(),false,pupil));report('saved')}
   return
  }
  if(!window.confirm(t('deleteDrawingConfirm')))return
  setSwitching(true)
  try{if((d.task||d.queued||d.version)&&!await flush())return
   if(d.version){await api.delete(url+d.id+'/',{params:{topic:d.topic??topicId,version:d.version}});setNotes(rows=>rows.filter(row=>row.id!==d.id))}
   if(d.legacy){legacyClear.current(d.topic??topicId);initial.current=undefined}
   recovering.delete(scope);adopt(fresh(empty()));report('saved')
  }catch{setActionError('noteDeleteError')}finally{setSwitching(false)}}
 async function saveCopy(){const d=draft.current;if(!d||parent||d.task||!d.drawing.strokes.length)return;adopt(fresh(d.drawing,false,pupil));report('dirty');await flush()}
 function show(name:Menu,el:HTMLElement,toggle=true){
  if(toggle&&menu?.name===name){setMenu(null);return}
  const rect=el.getBoundingClientRect(),w=name==='color'?216:196
  const h=name==='paper'?264:name==='pen'?184:name==='width'&&eraser?164:112
  setMenu({name,left:clamp(rect.left,6,Math.max(6,window.innerWidth-w-6)),top:rect.bottom+5+h<=window.innerHeight?rect.bottom+5:Math.max(6,rect.top-h-5)})
 }
 function penDown(e:PointerEvent<HTMLButtonElement>){clearPress();held.current=false;pressType.current=e.pointerType
  if(e.pointerType==='mouse')return
  const el=e.currentTarget;press.current=setTimeout(()=>{held.current=true;show('pen',el,false)},420)}
 function penClick(e:MouseEvent<HTMLButtonElement>){clearPress();if(held.current){held.current=false;return}
  if(pressType.current==='mouse'||e.detail===0)show('pen',e.currentTarget);else if(menu?.name==='pen')setMenu(null);setEraser(false)}
 function choosePen(id:PenKind){setPen(id);setEraser(false);setPenOpacity(id==='marker' ? .35 : 1);setMenu(null)}
 function undoLast(){const p=undo.at(-1);if(p&&!disabled){setUndo(a=>a.slice(0,-1));setRedo(a=>[...a,drawing].slice(-50));change(p,false)}}
 const PenIcon=pens.find(p=>p.id===pen)!.Icon
 const otherDrawing=editingLayer?documentNote?.drawing:documentNote?.contribution?.drawing
 const PaperIcon=papers.find(p=>p.id===drawing.paper)!.Icon
 const toolButton=(label:string,icon:ReactNode,action:()=>void,active=false,off=false)=><Button type="button" size="icon" variant={active?'default':'ghost'} className="h-9 w-9 shrink-0" title={label} aria-label={label} aria-pressed={active||undefined} disabled={disabled||off} onClick={action}>{icon}</Button>
 const menuButton=(name:Menu,label:string,icon:ReactNode)=><Button type="button" size="icon" variant={menu?.name===name?'default':'ghost'} className="h-9 w-9 shrink-0" aria-label={label} title={label} aria-expanded={menu?.name===name} disabled={disabled} onClick={e=>show(name,e.currentTarget)}>{icon}</Button>
 const bar=<div ref={toolbar} className="relative shrink-0 bg-card text-card-foreground border-b border-border">
  <div className={'flex h-11 min-w-0 items-center overflow-x-auto scrollbar-hide '+(expanded?'gap-3 px-3':'gap-1.5 px-1')}>
   {expanded&&toolButton(t('close'),<Minimize2 size={19}/>,()=>void leaveFullscreen())}
   {!locked&&<><Button type="button" size="icon" variant={!eraser?'default':'ghost'} className="h-9 w-9 shrink-0 touch-none select-none [-webkit-touch-callout:none]" disabled={disabled} aria-label={t('penChoice')} aria-expanded={menu?.name==='pen'} title={t('penChoice')} onPointerDown={penDown} onPointerUp={clearPress} onPointerCancel={clearPress} onPointerLeave={clearPress} onClick={penClick} onContextMenu={e=>{e.preventDefault();clearPress();held.current=true;show('pen',e.currentTarget,false)}}><PenIcon size={19}/></Button>
   {toolButton(t('eraser'),<Eraser size={19}/>,()=>{setEraser(true);setMenu(null)},eraser)}
   {menuButton('color',t('color'),<span className="block h-5 w-5 rounded-full border border-border" style={{background:color}}/>)}
   {menuButton('width',t('width'),<svg width="19" height="19" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M3 19V17L21 5V19Z"/></svg>)}
   {menuButton('opacity',t('opacity'),<Droplet size={19}/>)}
   {!paperLocked&&menuButton('paper',t('paperChoice'),<PaperIcon size={19}/>)}
   <span className="mx-0.5 h-5 shrink-0 border-l border-border"/>
   {toolButton(t('undo'),<Undo2 size={18}/>,undoLast,false,!undo.length)}
   {toolButton(t('redo'),<Redo2 size={18}/>,()=>{const n=redo.at(-1);if(n){setRedo(a=>a.slice(0,-1));setUndo(a=>[...a,drawing].slice(-50));change(n,false)}},false,!redo.length)}
   {toolButton(t(pencilOnly?'pencilOnly':'fingerDrawing'),<Hand size={19}/>,()=>setPencilOnly(p=>!p),!pencilOnly)}
   {requireActivation&&!expanded&&<button type="button" disabled={disabled} aria-pressed={activated} className={'ml-2 inline-flex shrink-0 items-center gap-1.5 rounded-design-control px-2 py-1 text-xs '+(activated?'text-success':'text-muted-foreground')} onClick={()=>{setActivated(v=>!v);setMenu(null)}}>{activated&&<Check size={14}/>}<span>{t(activated?'practiceWritingActive':'practiceWritingButton')}</span></button>}
   <GestureInfo gestures={requireActivation&&!expanded?['activateWriting','penChoice','undoDrawing','drawingZoom','straightLine']:['penChoice','undoDrawing','drawingZoom','straightLine']}/>
   </>}
   {locked&&<span className="text-xs text-muted-foreground whitespace-nowrap">{t('textNoteReadOnly')}</span>}
   {documentNote&&<span className="text-xs text-muted-foreground whitespace-nowrap">{t(editingLayer?'noteLayerContribution':'noteLayerOriginal')}{editingLayer&&documentNote.contribution?' · '+(documentNote.contribution.last_editor??documentNote.contribution.author):''}</span>}
   {!pupil&&!parent&&documentNote?.contribution&&<Button type="button" variant="outline" size="sm" disabled={disabled} onClick={()=>void openNote(documentNote,!editingLayer,true)}>{t(editingLayer?'noteLayerOriginal':'noteLayerContribution')}</Button>}
   {otherDrawing&&!pupil&&<Button type="button" variant="ghost" size="icon" aria-label={t('noteShowOtherLayer')} title={t('noteShowOtherLayer')} aria-pressed={showOther} onClick={()=>setShowOther(v=>!v)}><Layers size={18}/></Button>}
   <span className="flex-1"/>
   {!locked&&<Button type="button" size="icon" variant="ghost" className={'h-9 w-9 shrink-0 '+(status==='error'||status==='conflict'?'text-error':status==='saved'?'text-success':'text-muted-foreground')} title={t('save_'+(status==='dirty'?'saving':status))} aria-label={t('save_'+(status==='dirty'?'saving':status))} disabled={status==='saving'||status==='saved'||disabled} onClick={()=>void flush()}>{status==='saving'?<LoaderCircle className="animate-spin" size={18}/>:status==='saved'?<Check size={18}/>:status==='dirty'?<CloudUpload size={18}/>:<AlertCircle size={18}/>}</Button>}
   {!expanded&&toolButton(t('expand'),<Maximize2 size={19}/>,()=>{setMenu(null);setExpanded(true)})}
  </div>
  {menu&&<div ref={popover} className="fixed z-[110] workspace-panel bg-card text-card-foreground p-2 shadow-design-raised overflow-y-auto" style={{left:menu.left,top:menu.top,width:menu.name==='color'?216:196,maxHeight:'calc(100dvh - '+(menu.top+6)+'px)'}}>
   {menu.name==='pen'&&pens.map(({id,Icon})=><button type="button" key={id} onClick={()=>choosePen(id)} className={'flex min-h-10 w-full items-center gap-2 rounded-design-control px-2 text-sm '+(id===pen?'bg-accent text-accent-foreground':'hover:bg-muted')}><Icon size={18}/><span className="flex-1 text-left">{t(id)}</span>{id===pen&&<Check size={14}/>}</button>)}
   {menu.name==='paper'&&papers.map(({id,Icon})=><button type="button" key={id} onClick={()=>{change({...drawing,paper:id,...(!drawing.strokes.length?{musicHeader:true,pianoLayout:2 as const}:{})});setMenu(null)}} className={'flex min-h-10 w-full items-center gap-2 rounded-design-control px-2 text-sm '+(id===drawing.paper?'bg-accent text-accent-foreground':'hover:bg-muted')}><Icon size={18}/><span className="flex-1 text-left">{t(id)}</span>{id===drawing.paper&&<Check size={14}/>}</button>)}
   {menu.name==='width'&&<div className="space-y-2"><div className="flex justify-between text-xs"><span>{t('width')}</span><span>{width}</span></div><input aria-label={t('width')} type="range" min={1} max={eraser?100:10} step={eraser?1:.5} value={width} className="block w-full accent-primary" onChange={e=>setWidth(Number(e.target.value))}/>{eraser?<svg viewBox="0 0 160 108" className="w-full h-20"><circle cx="80" cy="54" r={width/2} fill="none" stroke="currentColor" strokeWidth="1.5"/></svg>:<svg viewBox="0 0 160 18" className="w-full h-4"><line x1="10" x2="150" y1="9" y2="9" stroke="currentColor" strokeWidth={width} strokeLinecap="round"/></svg>}</div>}
   {menu.name==='opacity'&&<div className="space-y-2"><div className="flex justify-between text-xs"><span>{t('opacity')}</span><span>{Math.round(opacity*100)}%</span></div><input aria-label={t('opacity')} type="range" min={.05} max={1} step={.05} value={opacity} className="block w-full accent-primary" onChange={e=>setOpacity(Number(e.target.value))}/></div>}
   {menu.name==='color'&&<div className="flex items-center gap-1 flex-wrap">{colors.map(c=><button type="button" key={c} aria-label={c} className={'h-7 w-7 rounded-full border '+(c===color?'ring-2 ring-primary':'border-border')} style={{background:c}} onClick={()=>{setColor(c);setMenu(null)}}/>)}<input type="color" aria-label={t('color')} value={color} className="h-8 w-full" onChange={e=>setColor(e.target.value)}/></div>}
  </div>}
 </div>
 const notice=limit||actionError||status==='error'||status==='conflict'?<div role="alert" className="absolute z-20 bottom-2 left-2 right-2 bg-card text-error rounded-design-control border border-border px-2 py-1 text-xs shadow-design"><span>{t(limit?'noteLimit':actionError??(status==='conflict'?'noteConflict':'noteSaveError'))}</span>{status==='conflict'&&drawing.strokes.length>0&&<Button type="button" size="sm" variant="outline" className="ml-2" onClick={()=>void saveCopy()}>{t('noteSaveCopy')}</Button>}</div>:null
 const editor=<><div className={expanded?'shrink-0':'rounded-t-design-control'}>{bar}</div><div className={'relative min-w-0 '+(expanded?'flex flex-col flex-1 min-h-0':'')}>{load==='error'?<div className="p-3 text-sm text-error">{t('noteLoadError')} <Button type="button" variant="outline" size="sm" onClick={()=>setRetry(x=>x+1)}>{t('retry')}</Button></div>:<NoteSurface key={surfaceKey} drawing={drawing} otherDrawing={showOther?otherDrawing:undefined} otherBelow={editingLayer} expanded={expanded} tool={eraser?'eraser':pen} color={color} width={width} opacity={opacity} pencilOnly={pencilOnly} disabled={disabled||locked} interactionEnabled={writingEnabled&&!locked} onActivate={requireActivation&&!expanded?()=>setActivated(true):undefined} label={t('handwriting')} onChange={change} onUndo={undoLast} onLimit={()=>setLimit(true)}/>} {notice}</div></>
 if(expanded)return <>{createPortal(<dialog ref={fullRoot} aria-label={t('handwriting')} className="fixed inset-0 m-0 h-[100dvh] max-h-none w-full min-w-0 max-w-none overflow-hidden overscroll-none border-0 p-0 bg-card text-card-foreground backdrop:bg-card [--design-utility-density:var(--design-density,1)] [--design-utility-type-scale:var(--design-type-scale,1)]" onCancel={e=>{e.preventDefault();if(menu)setMenu(null);else void leaveFullscreen()}} onKeyDown={e=>{if(e.key==='Escape'){e.preventDefault();if(menu)setMenu(null);else void leaveFullscreen()}}}><div className="flex h-full w-full min-w-0 min-h-0 flex-col overflow-hidden">{editor}</div></dialog>,document.body)}</>
 return <div className="min-w-0 space-y-2"><div className="min-w-0 rounded-design-control border border-border">{editor}</div>
  <div className="flex items-center gap-1 min-w-0">
   {!parent&&<div className="flex shrink-0 flex-col gap-1">{toolButton(t('newNote'),<Plus size={19}/>,()=>void newNote())}{!locked&&toolButton(t(pupil||editingLayer?'noteClearContribution':'deleteDrawing'),<Trash2 size={17}/>,()=>void removeNote(),false,(!selected&&!drawing.strokes.length)||(pupil&&!drawing.strokes.length))}</div>}
   <div className="flex min-w-0 flex-1 items-start gap-2 overflow-x-auto overscroll-x-contain overscroll-y-auto py-1" aria-label={t('previousNotes')}>
    {notes.map(note=><button type="button" key={note.id} title={note.title} aria-label={note.title} aria-pressed={selected===note.id} disabled={disabled} onClick={()=>void openNote(note)} className="flex w-28 shrink-0 flex-col gap-1 text-center text-xs"><span className={'block h-16 w-full overflow-hidden rounded-design-control border '+(selected===note.id?'ring-2 ring-primary border-primary':'border-border')}><NoteThumbnail url={url+note.id+'/preview/'} version={note.preview_version??note.version} userId={currentUser?.id??''}/></span><span className="truncate text-muted-foreground">{new Intl.DateTimeFormat(locale,{dateStyle:'short'}).format(new Date(note.created_at))}</span></button>)}
    {legacyDrawings.map(entry=><button type="button" key={entry.topic} disabled={disabled} onClick={()=>void openLegacy(entry)} className="flex w-28 shrink-0 flex-col gap-1 text-center text-xs"><span className="flex h-16 w-full items-center justify-center rounded-design-control border border-border"><FileImage size={20}/></span><span className="truncate">{entry.title}</span></button>)}
    {!notes.length&&!legacyDrawings.length&&<span className="self-center text-xs text-muted-foreground">{t(load==='loading'?'loading':'noNotes')}</span>}
   </div>
  </div>
 </div>
}
