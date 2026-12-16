'use client'
import {useCallback,useEffect,useId,useLayoutEffect,useRef,useState,type ReactNode} from 'react'
import {useLocale,useTranslations} from 'next-intl'
import {createPortal} from 'react-dom'
import {Bold,Italic,Underline,Heading2,ListOrdered,ListChecks,List,Plus,Check,Save,ChevronRight,ChevronDown,Trash2,Code,Type,Maximize2,Minimize2} from 'lucide-react'
import {Button} from '@/components/ui/button'
import {WorkspacePanel} from '@/components/ui/workspace'
import {useUser} from '@/contexts/UserContext'
import api from '@/services/api'
import {endpoint} from './useConceptPersistence'
import {HistoryList} from './HistoryList'
import {parseBlocks,serializeBlocks,escapeInline,parseInline,isSimpleMarkdown,type NoteBlock,type InlineToken} from './textNoteMarkdown.mjs'

type Contribution={author:string;last_editor?:string;created_at:string;updated_at:string;version:string;markdown:string}
type Note={id:string;title:string;version:string;created_at:string;updated_at:string;has_contribution?:boolean;contribution?:Contribution|null}
type DocumentNote=Note&{markdown:string}
type Draft={id:string;version:string;markdown:string;saved:string;existing?:boolean;layer?:boolean;document?:DocumentNote;queued?:{markdown:string;version:string};task?:Promise<boolean>}
type SaveStatus='saved'|'dirty'|'saving'|'error'|'conflict'
type MaterialMode={id:string;title:string;close:()=>void}
type Props={studentId:string;onPending:(value:boolean)=>void;registerSave:(save:(()=>Promise<boolean>)|null)=>void;material?:MaterialMode}
const drafts=new Map<string,Draft>()
const noop=()=>{}
const fresh=(layer=false):Draft=>({id:crypto.randomUUID(),version:'',markdown:'',saved:'',layer})
const fromDocument=(note:DocumentNote,layer:boolean):Draft=>({id:note.id,existing:true,layer,document:note,version:layer?note.contribution?.version??'':note.version,markdown:layer?note.contribution?.markdown??'':note.markdown,saved:layer?note.contribution?.markdown??'':note.markdown})
const dirty=(d:Draft)=>Boolean(d.queued||d.markdown!==d.saved)
const MAX_BYTES=256000

function appendInline(target:HTMLElement,tokens:InlineToken[]){
 for(const token of tokens){
  if(token.type==='text'){target.append(document.createTextNode(token.value));continue}
  const el=document.createElement(token.type==='bold'?'strong':token.type==='italic'?'em':'u')
  appendInline(el,token.children);target.append(el)
 }
}
function inlineMarkdown(node:Node):string{
 if(node.nodeType===Node.TEXT_NODE)return escapeInline((node.textContent??'').replace(/\u00a0/g,' '))
 if(!(node instanceof HTMLElement))return ''
 if(node.tagName==='BR')return '\n'
 let value=Array.from(node.childNodes).map(inlineMarkdown).join('')
 if(!value)return ''
 const bold=node.tagName==='B'||node.tagName==='STRONG'||node.style.fontWeight==='bold'||Number(node.style.fontWeight)>=600
 const italic=node.tagName==='I'||node.tagName==='EM'||node.style.fontStyle==='italic'
 const underline=node.tagName==='U'||node.style.textDecorationLine.includes('underline')||node.style.textDecoration.includes('underline')
 if(underline)value='<u>'+value+'</u>'
 if(italic)value='_'+value+'_'
 if(bold)value='**'+value+'**'
 return value
}
function editableMarkdown(el:HTMLElement){
 let value=''
 for(const node of Array.from(el.childNodes)){
  const block=node instanceof HTMLElement&&['DIV','P','LI'].includes(node.tagName)
  if(block&&value&&!value.endsWith('\n'))value+='\n'
  value+=inlineMarkdown(node)
  if(block&&!value.endsWith('\n'))value+='\n'
 }
 return value.replace(/\n+$/,'')
}
function formattedInline(tokens:InlineToken[]):ReactNode{
 return tokens.map((token,index)=>token.type==='text'?<span key={index}>{token.value}</span>:token.type==='bold'?<strong key={index}>{formattedInline(token.children)}</strong>:token.type==='italic'?<em key={index}>{formattedInline(token.children)}</em>:<u key={index}>{formattedInline(token.children)}</u>)
}
function ProtectedText({source}:{source:string}){
 if(!isSimpleMarkdown(source))return <div className="whitespace-pre-wrap break-words">{source}</div>
 return <div className="space-y-1">{parseBlocks(source).map((b,i)=><div key={i} className={'flex gap-2 whitespace-pre-wrap break-words '+(b.kind==='heading'?'font-bold text-base':'text-sm')}>{b.kind==='task'?' '+(b.checked?'☑':'☐'):b.kind==='bullet'?'•':b.kind==='numbered'?(b.number??1)+'.':null}<span>{formattedInline(parseInline(b.text))}</span></div>)}</div>
}
function EditableLine({block,index,disabled,onEdit,onFocus,onEnter,onBackspace}:{block:NoteBlock;index:number;disabled:boolean;onEdit:(index:number,text:string)=>void;onFocus:(index:number)=>void;onEnter:(index:number,before:string,after:string)=>void;onBackspace:(index:number)=>void}){
 const ref=useRef<HTMLDivElement>(null)
 useLayoutEffect(()=>{
  const el=ref.current
  if(!el)return
  if(editableMarkdown(el)!==block.text){el.replaceChildren();appendInline(el,parseInline(block.text))}
 },[block.text])
 return <div ref={ref} data-note-line={index} contentEditable={!disabled} suppressContentEditableWarning role="textbox" aria-multiline={false} aria-label={String(index+1)} className={'min-w-0 flex-1 min-h-6 whitespace-pre-wrap break-words outline-none '+(block.kind==='heading'?'font-bold '+(block.level===1?'text-xl':'text-lg'):'text-sm')} onFocus={()=>onFocus(index)} onInput={e=>{if(!disabled)onEdit(index,editableMarkdown(e.currentTarget))}} onPaste={e=>{e.preventDefault();if(disabled)return;document.execCommand('insertText',false,e.clipboardData.getData('text/plain').replace(/\r\n?/g,'\n'));onEdit(index,editableMarkdown(e.currentTarget))}} onKeyDown={e=>{
  if(disabled||e.nativeEvent.isComposing)return
  if(e.key==='Enter'){e.preventDefault();const selection=window.getSelection(),el=e.currentTarget
   if(selection?.rangeCount&&el.contains(selection.getRangeAt(0).startContainer)&&el.contains(selection.getRangeAt(0).endContainer)){
    const range=selection.getRangeAt(0),left=range.cloneRange(),right=range.cloneRange()
    left.selectNodeContents(el);left.setEnd(range.startContainer,range.startOffset)
    right.selectNodeContents(el);right.setStart(range.endContainer,range.endOffset)
    const a=document.createElement('span'),b=document.createElement('span');a.append(left.cloneContents());b.append(right.cloneContents())
    onEnter(index,editableMarkdown(a),editableMarkdown(b))
   }else onEnter(index,editableMarkdown(el),'')
  }else if(e.key==='Backspace'&&!e.currentTarget.textContent&&index>0){e.preventDefault();onBackspace(index)}
 }}/>
}

export default function StudentTextNotes({studentId,onPending,registerSave,material}:Props){
 const t=useTranslations('TeachingConcept'),locale=useLocale(),{currentUser}=useUser()
 const pupil=!material&&['student','parent'].includes(currentUser?.role??''),parent=!material&&!['admin','student','parent'].includes(currentUser?.role??'')
 const [documentNote,setDocumentNote]=useState<DocumentNote|null>(null),[editingLayer,setEditingLayer]=useState(false)
 const scope=(currentUser?.id??'')+':'+(material?'material:'+material.id:studentId),url=endpoint+studentId+'/text-notes/'
 const materialUrl=material?'/resources/library/'+material.id+'/markdown/':''
 const [expanded,setExpanded]=useState(Boolean(material)),[canEdit,setCanEdit]=useState(!material&&!parent)
 const fullRoot=useRef<HTMLDialogElement>(null)
 const materialId=material?.id
 const closeMaterial=material?.close
 const [archiveOpen,setArchiveOpen]=useState(pupil||parent),archiveId=useId()
 const [notes,setNotes]=useState<Note[]>([]),[load,setLoad]=useState<'loading'|'ready'|'error'>('loading'),[retry,setRetry]=useState(0),[switching,setSwitching]=useState(false)
 const [blocks,setBlocks]=useState<NoteBlock[]>([{kind:'paragraph',text:''}]),[source,setSource]=useState(''),[raw,setRaw]=useState(false),[selected,setSelected]=useState(''),[active,setActive]=useState(0),[status,setStatus]=useState<SaveStatus>('saved'),[openError,setOpenError]=useState(false),[deleteError,setDeleteError]=useState(false)
 const draft=useRef<Draft|null>(null),timer=useRef<ReturnType<typeof setTimeout>|null>(null),mounted=useRef(false),root=useRef<HTMLDivElement>(null),selection=useRef<Range|null>(null),focusIndex=useRef<number|null>(null)
 const clearTimer=()=>{if(timer.current!==null)clearTimeout(timer.current);timer.current=null}
 const report=useCallback((value:SaveStatus)=>{if(mounted.current){setStatus(value);onPending(value!=='saved')}},[onPending])
 const flush=useCallback(async():Promise<boolean>=>{
  clearTimer()
  const d=draft.current
  if(!d||parent)return true
  if(d.task){
   const ok=await d.task
   if(mounted.current)report(ok?'saved':'error')
   return ok
  }
  if(!dirty(d)){report('saved');return true}
  if(!d.existing&&!d.version&&!d.markdown.trim()&&!d.queued){d.saved=d.markdown;drafts.delete(scope);report('saved');return true}
  if(new TextEncoder().encode(d.markdown).length>MAX_BYTES){report('error');return false}
  drafts.set(scope,d)
  const run=async()=>{
   report('saving')
   try{
    while(dirty(d)){
     const q=d.queued??{markdown:d.markdown,version:d.version};d.queued=q
     const {data}=materialUrl?await api.patch<Note>(materialUrl,q):d.layer?await api.post<Note>(url,{id:d.id,...q,layer:'student'}):await api.post<Note>(url,{id:d.id,...q})
     d.version=data.version;d.existing=true;d.saved=q.markdown;d.queued=undefined
     if(d.layer&&data.contribution){d.document={...(d.document??{...data,markdown:''}),...data,version:d.document?.version??'',contribution:data.contribution};if(mounted.current)setDocumentNote(d.document)}
     if(mounted.current){setSelected(data.id);setNotes(rows=>[data,...rows.filter(row=>row.id!==data.id)].sort((a,b)=>b.created_at.localeCompare(a.created_at)))}
    }
    drafts.delete(scope);report('saved');return true
   }catch(error){drafts.set(scope,d);report((error as {response?:{status?:number}})?.response?.status===409?'conflict':'error');return false}
  }
  const task=run();d.task=task
  try{return await task}finally{if(d.task===task)d.task=undefined}
 },[url,materialUrl,scope,report,parent])
 const flushLatest=useRef(flush);flushLatest.current=flush
 const adopt=useCallback((next:Draft)=>{
  draft.current=next;setDocumentNote(next.document??null);setEditingLayer(Boolean(next.layer));setSource(next.markdown);setBlocks(parseBlocks(next.markdown));setRaw(!isSimpleMarkdown(next.markdown));setSelected(next.version||next.existing?next.id:'');setActive(0);selection.current=null;focusIndex.current=null
 },[])
 useEffect(()=>{
  mounted.current=true
  return()=>{mounted.current=false;clearTimer();if(draft.current&&dirty(draft.current))void flushLatest.current();onPending(false)}
 },[onPending])
 useEffect(()=>{registerSave(()=>flushLatest.current());return()=>registerSave(null)},[registerSave])
 useEffect(()=>{
  const abort=new AbortController();setLoad('loading');setOpenError(false)
  void (async()=>{
   try{
    if(materialUrl){
     const {data:note}=await api.get<Note&{markdown:string;can_edit:boolean}>(materialUrl,{signal:abort.signal})
     if(abort.signal.aborted)return
     setCanEdit(note.can_edit);setNotes([note])
     const recovered=drafts.get(scope)
     if(recovered&&note.can_edit){adopt(recovered);report('dirty');void flushLatest.current()}
     else{adopt({id:note.id,version:note.version,markdown:note.markdown,saved:note.markdown});report('saved')}
    }else{
     const {data}=await api.get<Note[]>(url,{signal:abort.signal})
     if(abort.signal.aborted)return
     setNotes(data)
     let recovered=drafts.get(scope)
     // A save already in flight from the page just left may complete while
     // this page is loading. Do not reopen a successfully saved note.
     if(recovered?.task){
      await recovered.task
      if(abort.signal.aborted)return
      recovered=drafts.get(scope)
      const {data:updated}=await api.get<Note[]>(url,{signal:abort.signal})
      if(abort.signal.aborted)return
      setNotes(updated)
     }
     // Do not reopen a saved note automatically. Only recover unsaved data.
     if(recovered&&!parent){adopt(recovered);report('dirty');void flushLatest.current()}
     else{adopt(fresh(pupil));report('saved')}
    }
    setLoad('ready')
   }catch{if(!abort.signal.aborted)setLoad('error')}
  })()
  return()=>abort.abort()
 },[url,materialUrl,scope,retry,adopt,report,pupil,parent])
 useEffect(()=>{
  const warn=(e:BeforeUnloadEvent)=>{if(draft.current&&dirty(draft.current)){e.preventDefault();e.returnValue=''}}
  const remember=()=>{const sel=window.getSelection();if(sel?.rangeCount&&root.current?.contains(sel.getRangeAt(0).commonAncestorContainer))selection.current=sel.getRangeAt(0).cloneRange()}
  window.addEventListener('beforeunload',warn);document.addEventListener('selectionchange',remember)
  return()=>{window.removeEventListener('beforeunload',warn);document.removeEventListener('selectionchange',remember)}
 },[])
 useLayoutEffect(()=>{
  if(focusIndex.current===null)return
  const el=root.current?.querySelector<HTMLElement>('[data-note-line="'+focusIndex.current+'"]')
  focusIndex.current=null
  if(!el)return
  el.focus();const range=document.createRange();range.selectNodeContents(el);range.collapse(false);const sel=window.getSelection();sel?.removeAllRanges();sel?.addRange(range)
 },[blocks])
 function changed(markdown:string){
  const d=draft.current;if(!d||!canEdit)return
  d.markdown=markdown;setSource(markdown)
  if(dirty(d)){drafts.set(scope,d);report('dirty');clearTimer();timer.current=setTimeout(()=>void flushLatest.current(),1500)}
  else{drafts.delete(scope);clearTimer();report('saved')}
 }
 function apply(next:NoteBlock[]){setBlocks(next);changed(serializeBlocks(next))}
 function edit(index:number,text:string){
  // The keyboard may insert a newline through dictation. Keep it as a new block.
  const parts=text.split('\n'),next=[...blocks]
  next.splice(index,1,...parts.map((part,i)=>({...blocks[index],text:part,...(i?{checked:false,number:undefined}:{})})))
  apply(next)
 }
 function enter(index:number,before:string,after:string){
  const next=[...blocks],block=next[index]
  if(!before&&!after&&block.kind!=='paragraph'){next[index]={kind:'paragraph',text:''};apply(next);return}
  next.splice(index,1,{...block,text:before},{...block,kind:block.kind==='heading'?'paragraph':block.kind,text:after,checked:false,number:undefined})
  focusIndex.current=index+1;setActive(index+1);apply(next)
 }
 function backspace(index:number){const next=[...blocks];next.splice(index,1);focusIndex.current=index-1;setActive(index-1);apply(next)}
 function formatBlock(kind:NoteBlock['kind']){
  const index=Math.min(active,blocks.length-1),next=[...blocks],block=next[index]
  next[index]={...block,kind:block.kind===kind?'paragraph':kind,level:2,checked:false,number:undefined}
  focusIndex.current=index;apply(next)
 }
 function formatInline(command:'bold'|'italic'|'underline'){
  const el=root.current?.querySelector<HTMLElement>('[data-note-line="'+Math.min(active,blocks.length-1)+'"]')
  if(!el)return
  el.focus()
  const sel=window.getSelection(),range=selection.current
  if(range&&el.contains(range.commonAncestorContainer)){sel?.removeAllRanges();sel?.addRange(range)}
  document.execCommand('styleWithCSS',false,'false')
  if(!document.execCommand(command,false)&&sel?.rangeCount&&!sel.isCollapsed){
   const selectedRange=sel.getRangeAt(0)
   if(el.contains(selectedRange.commonAncestorContainer)){
    const tag=document.createElement(command==='bold'?'strong':command==='italic'?'em':'u')
    tag.append(selectedRange.extractContents());selectedRange.insertNode(tag);sel.removeAllRanges()
    const next=document.createRange();next.selectNodeContents(tag);sel.addRange(next)
   }
  }
  edit(Math.min(active,blocks.length-1),editableMarkdown(el))
 }
 async function openNote(note?:Note,layer=pupil,force=false){
  if(materialId||switching||load!=='ready'||(note&&note.id===selected&&!force))return
  setSwitching(true);setOpenError(false);setDeleteError(false)
  try{
   if(!await flush())return
   if(note){const {data}=await api.get<DocumentNote>(url+note.id+'/');adopt(fromDocument(data,layer))}
   else adopt(fresh(pupil))
   report('saved')
  }catch{setOpenError(true)}finally{setSwitching(false)}
 }
 async function removeNote(note:Note){
  if(materialId||switching||load!=='ready'||!canEdit||pupil||parent)return
  if(!window.confirm(t('deleteNoteConfirm')+'\n\n'+note.title))return
  setSwitching(true);setDeleteError(false);setOpenError(false)
  try{
   // Flush first, including any pending edit of this or a different note.
   // A failed save must never turn into an implicit deletion.
   if(!await flushLatest.current())return
   const current=draft.current
   const {data:latest}=await api.get<Note>(url+note.id+'/')
   if(current?.id===note.id&&current.version
     ? latest.version!==current.version
     : latest.updated_at!==note.updated_at){
    setDeleteError(true);return
   }
   await api.delete(url+note.id+'/',{params:{version:latest.version}})
   if(current?.id===note.id){
    drafts.delete(scope);adopt(fresh());report('saved')
   }
   setNotes(rows=>rows.filter(row=>row.id!==note.id))
  }catch{setDeleteError(true)}finally{setSwitching(false)}
 }
 const disabled=load!=='ready'||switching||!canEdit
 const toolbar=(label:string,icon:ReactNode,action:()=>void,pressed?:boolean)=><Button type="button" size="icon" variant={pressed?'default':'ghost'} className="h-9 w-9 shrink-0" title={label} aria-label={label} aria-pressed={pressed} disabled={disabled||raw} onMouseDown={e=>e.preventDefault()} onClick={action}>{icon}</Button>
 const date=new Intl.DateTimeFormat(locale,{dateStyle:'short',timeStyle:'short',timeZone:'Europe/Berlin'})
 const overLimit=new TextEncoder().encode(source).length>MAX_BYTES
 async function saveCopy(){const d=draft.current;if(materialId||parent||!d||d.task||!d.markdown.trim()||overLimit)return;const next={...fresh(pupil),markdown:d.markdown};adopt(next);drafts.set(scope,next);report('dirty');await flushLatest.current()}
 async function reloadMaterial(){
  const d=draft.current
  if(!materialUrl||switching||d?.task||!window.confirm(t('textNoteReloadConfirm')))return
  clearTimer();setSwitching(true)
  try{
   const {data:note}=await api.get<Note&{markdown:string;can_edit:boolean}>(materialUrl)
   drafts.delete(scope);setCanEdit(note.can_edit);setNotes([note])
   adopt({id:note.id,version:note.version,markdown:note.markdown,saved:note.markdown})
   setOpenError(false);report('saved')
  }catch{setOpenError(true)}finally{setSwitching(false)}
 }
 async function finishNote(){
  if(switching||load!=='ready'||!canEdit)return
  setSwitching(true)
  try{
   if(await flushLatest.current()&&!materialId){adopt(fresh(pupil));report('saved')}
  }finally{setSwitching(false)}
 }
 async function leaveFullscreen(){
  if(!await flushLatest.current())return
  if(closeMaterial)closeMaterial();else setExpanded(false)
 }
 useLayoutEffect(()=>{
  if(!expanded)return
  const dialog=fullRoot.current;if(!dialog)return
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
 const lockedText=editingLayer?documentNote?.markdown:documentNote?.contribution?.markdown
 const lockedLabel=editingLayer?t('noteOriginal'):t('noteContribution')
 const contributor=documentNote?.contribution
 const displayTitle=materialId?(notes.find(note=>note.id===materialId)?.title??material?.title??''):t('sharedTextNotes')
 const exitFullscreen=<Button type="button" size="icon" variant="ghost" className="h-9 w-9 shrink-0" aria-label={t('textNoteCloseFullscreen')} title={t('textNoteCloseFullscreen')} onClick={()=>void leaveFullscreen()}><Minimize2 size={19}/></Button>
 const content=<>
  {!expanded&&<div className={'flex shrink-0 items-center justify-between gap-2 '+(!materialId?'teaching-panel-header teaching-panel-header-top -mx-3 -mt-3 px-3 py-2':'')}><h2 className="min-w-0 truncate text-base font-bold" title={displayTitle}>{displayTitle}</h2><div className="flex shrink-0 items-center gap-2">
   {!materialId&&!parent&&<Button type="button" size="sm" disabled={disabled} onClick={()=>void openNote()}><Plus size={16}/>{t('newTextNote')}</Button>}
   <Button type="button" size="icon" variant="outline" aria-label={t('textNoteFullscreen')} title={t('textNoteFullscreen')} onClick={()=>setExpanded(true)}><Maximize2 size={18}/></Button>
  </div></div>}
  {expanded&&load!=='ready'&&<div className="relative shrink-0 bg-card text-card-foreground border-b border-border"><div className="flex h-11 min-w-0 items-center overflow-x-auto scrollbar-hide gap-3 px-3">{exitFullscreen}</div></div>}
  {load==='error'?<div role="alert" className="text-error text-sm">{t('textNoteLoadError')} <Button type="button" size="sm" variant="outline" onClick={()=>setRetry(x=>x+1)}>{t('retry')}</Button></div>:load==='loading'?<p className="text-sm text-muted-foreground">{t('loading')}</p>:<>
   <div className={expanded?'flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden':'border border-border rounded-design-control overflow-hidden min-w-0'}>
    <div className={expanded?'relative shrink-0 bg-card text-card-foreground border-b border-border':'flex shrink-0 flex-wrap items-center gap-1 px-2 py-1 bg-muted/50 border-b border-border'}>
     <div className={expanded?'flex h-11 min-w-0 items-center overflow-x-auto scrollbar-hide gap-3 px-3':'contents'}>
     {expanded&&exitFullscreen}
     {toolbar(t('textHeading'),<Heading2 size={19}/>,()=>formatBlock('heading'),blocks[active]?.kind==='heading')}
     {toolbar(t('textParagraph'),<Type size={18}/>,()=>formatBlock('paragraph'))}
     <span className="h-5 border-l border-border"/>
     {toolbar(t('textBold'),<Bold size={18}/>,()=>formatInline('bold'))}
     {toolbar(t('textItalic'),<Italic size={18}/>,()=>formatInline('italic'))}
     {toolbar(t('textUnderline'),<Underline size={18}/>,()=>formatInline('underline'))}
     <span className="h-5 border-l border-border"/>
     {toolbar(t('textNumbered'),<ListOrdered size={19}/>,()=>formatBlock('numbered'),blocks[active]?.kind==='numbered')}
     {toolbar(t('textBullets'),<List size={19}/>,()=>formatBlock('bullet'),blocks[active]?.kind==='bullet')}
     {toolbar(t('textChecklist'),<ListChecks size={19}/>,()=>formatBlock('task'),blocks[active]?.kind==='task')}
     <Button type="button" size="icon" variant={raw?'default':'ghost'} className="h-9 w-9 shrink-0" title={t('textNoteRaw')} aria-label={t('textNoteRaw')} aria-pressed={raw} disabled={load!=='ready'||switching||raw&&!isSimpleMarkdown(source)} onClick={()=>{if(raw)setBlocks(parseBlocks(source));selection.current=null;setRaw(v=>!v)}}><Code size={18}/></Button>
     {expanded&&materialId?<span className="min-w-0 flex-1 truncate text-sm font-medium" title={displayTitle}>{displayTitle}</span>:<span className="flex-1"/>}
     {expanded&&!materialId&&!parent&&<Button type="button" size="sm" variant="ghost" className="h-9 shrink-0 whitespace-nowrap" disabled={disabled} onClick={()=>void openNote()}><Plus size={16}/>{t('newTextNote')}</Button>}
     {!canEdit&&<span className="text-xs text-muted-foreground">{t('textNoteReadOnly')}</span>}
     {editingLayer&&canEdit&&!!source&&<Button type="button" size="icon" variant="ghost" className="text-error h-9 w-9 shrink-0" disabled={disabled} title={t('noteClearContribution')} aria-label={t('noteClearContribution')} onClick={()=>{if(window.confirm(t('noteClearContribution'))){setBlocks(parseBlocks(''));setRaw(false);changed('');void flushLatest.current()}}}><Trash2 size={16}/></Button>}
     {!materialId&&!pupil&&!parent&&documentNote?.contribution&&<Button type="button" variant="outline" size="sm" disabled={switching} onClick={()=>void openNote(documentNote,!editingLayer,true)}>{t(editingLayer?'noteOriginal':'noteContribution')}</Button>}
     <span role="status" className={'shrink-0 whitespace-nowrap text-xs '+(status==='saved'?'text-success':status==='error'||status==='conflict'?'text-error':'text-muted-foreground')}>{t(status==='dirty'?'textNoteUnsaved':'save_'+status)}</span>
     <Button type="button" size={materialId?'icon':'sm'} variant="ghost" className={materialId?'h-9 w-9 shrink-0':'h-9 shrink-0 whitespace-nowrap'} aria-label={t(materialId?'save':'textNoteFinish')} title={t(materialId?'save':'textNoteFinish')} disabled={disabled||status==='saving'||overLimit||(materialId?status==='saved':!source.trim()&&!selected)} onClick={()=>void finishNote()}>{status==='saved'?<Check size={18} className="text-success"/>:<Save size={18}/>} {!materialId&&t('textNoteFinishShort')}</Button>
     </div>
    </div>
    {editingLayer&&lockedText&&<div className="shrink-0 max-h-[35dvh] overflow-y-auto border-b border-border bg-muted/40 p-3"><p className="text-xs font-bold text-muted-foreground mb-2">{lockedLabel} · {t('textNoteReadOnly')}</p><ProtectedText source={lockedText}/></div>}
    {editingLayer&&<div className="px-3 py-1 text-xs font-semibold bg-muted/30 text-muted-foreground">{t('noteContribution')}{contributor?' · '+(contributor.last_editor??contributor.author)+' · '+date.format(new Date(contributor.updated_at)):''}</div>}
    {raw?<textarea aria-label={t('textNoteRaw')} className={'block w-full bg-card text-card-foreground p-3 text-sm outline-none '+(expanded?'min-h-0 flex-1 resize-none':'min-h-36 resize-y')} value={source} readOnly={disabled} onChange={e=>changed(e.target.value)}/>:<div ref={root} className={'min-w-0 bg-card text-card-foreground p-3 '+(expanded?'min-h-0 flex-1 overflow-y-auto overscroll-contain':'min-h-36')} aria-label={t('textNotePlaceholder')}>
     {blocks.map((block,index)=>{
      let number=1
      if(block.kind==='numbered'){let start=index;while(start>0&&blocks[start-1].kind==='numbered')start--;number=(blocks[start].number??1)+index-start}
      return <div key={index} className="flex items-start gap-2 min-w-0">
       {block.kind==='numbered'&&<span className="text-sm tabular-nums">{number}.</span>}
       {block.kind==='bullet'&&<span aria-hidden className="text-sm">•</span>}
       {block.kind==='task'&&<input type="checkbox" className="mt-1 shrink-0 accent-primary" aria-label={t('textNoteCheck')} disabled={disabled} checked={Boolean(block.checked)} onChange={e=>apply(blocks.map((row,i)=>i===index?{...row,checked:e.target.checked}:row))}/>}
       <EditableLine block={block} index={index} disabled={disabled} onEdit={edit} onFocus={setActive} onEnter={enter} onBackspace={backspace}/>
      </div>
     })}
    </div>}
    {!editingLayer&&lockedText&&<div className="shrink-0 max-h-[35dvh] overflow-y-auto border-t border-border bg-muted/40 p-3"><p className="text-xs font-bold text-muted-foreground mb-2">{lockedLabel}{contributor?' · '+(contributor.last_editor??contributor.author)+' · '+date.format(new Date(contributor.updated_at)):''}</p><ProtectedText source={lockedText}/></div>}
   </div>
   {(overLimit||openError||status==='error'||status==='conflict')&&<div role="alert" className="flex flex-wrap items-center gap-2 text-sm text-error"><span>{t(overLimit?'textNoteLimit':openError?'textNoteLoadError':status==='conflict'?'textNoteConflict':'textNoteSaveError')}</span>{!materialId&&status==='conflict'&&source.trim()&&!overLimit&&<Button type="button" size="sm" variant="outline" onClick={()=>void saveCopy()}>{t('noteSaveCopy')}</Button>}{materialId&&status==='conflict'&&<Button type="button" size="sm" variant="outline" disabled={switching} onClick={()=>void reloadMaterial()}>{t('reloadSaved')}</Button>}</div>}
   {!expanded&&!materialId&&<div className="min-w-0 space-y-1">
    <h3 className="text-sm font-bold"><button type="button" aria-expanded={archiveOpen} aria-controls={archiveId} onClick={()=>setArchiveOpen(v=>!v)} className="inline-flex items-center gap-2 text-left appearance-none border-0 bg-transparent p-0 shadow-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring" style={{font:'inherit',color:'inherit'}}><span>{t('previousTextNotes')}</span><ChevronDown size={16} className={'shrink-0 transition-transform '+(archiveOpen?'rotate-180':'')}/></button></h3>
    <div id={archiveId} hidden={!archiveOpen}>
   {deleteError&&<p role="alert" className="text-sm text-error">{t('noteDeleteError')}</p>}
   {archiveOpen&&(notes.length?<HistoryList count={notes.length} maxVisible={6} label={t('previousTextNotes')}><div>{notes.map(note=><div data-history-row key={note.id} className="flex min-w-0 items-center gap-1"><button type="button" aria-pressed={selected===note.id} disabled={load!=='ready'||switching} className={'flex min-h-6 min-w-0 flex-1 items-center gap-3 rounded-design-control px-2 text-left text-sm '+(selected===note.id?'bg-muted':'hover:bg-muted')} onClick={()=>void openNote(note)}><span className="shrink-0 whitespace-nowrap text-muted-foreground tabular-nums">{date.format(new Date(note.created_at))}</span><span className="flex-1 min-w-0 truncate">{note.title}</span><ChevronRight size={16} className="shrink-0 text-muted-foreground"/></button>{!pupil&&!parent&&<Button type="button" size="list-icon" variant="ghost" className="text-error" disabled={disabled} aria-label={t('deleteNote')+' · '+note.title} title={t('deleteNote')} onClick={()=>void removeNote(note)}><Trash2 size={16}/></Button>}</div>)}</div></HistoryList>:<p className="text-sm text-muted-foreground">{t('empty')}</p>)}
    </div>
   </div>}
  </>}
 </>
 if(expanded)return <>{createPortal(<dialog ref={fullRoot} aria-label={displayTitle} className="fixed inset-0 m-0 h-[100dvh] max-h-none w-full min-w-0 max-w-none overflow-hidden overscroll-none border-0 p-0 bg-card text-card-foreground backdrop:bg-card [--design-utility-density:var(--design-density,1)] [--design-utility-type-scale:var(--design-type-scale,1)]" onCancel={e=>{e.preventDefault();void leaveFullscreen()}} onKeyDown={e=>{if(e.key==='Escape'){e.preventDefault();void leaveFullscreen()}}}><div className="flex h-full w-full min-w-0 min-h-0 flex-col overflow-hidden">{content}</div></dialog>,document.body)}</>
 return <WorkspacePanel className="min-w-0 p-3 space-y-3" data-student-text-notes>{content}</WorkspacePanel>
}

// Both surfaces use exactly the same editor, serialization and save queue.
export function MaterialMarkdownEditor({file,close}:{file:{id:string;title:string};close:()=>void}){
 return <StudentTextNotes studentId="" onPending={noop} registerSave={noop} material={{id:file.id,title:file.title,close}}/>
}
