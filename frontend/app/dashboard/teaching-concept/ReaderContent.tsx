'use client'

import {useEffect,useState,type ReactNode} from 'react'
import {useLocale,useTranslations} from 'next-intl'
import {ChevronRight,CheckCircle2,Circle} from 'lucide-react'
import {Button} from '@/components/ui/button'
import {WorkspacePanel} from '@/components/ui/workspace'
import {starterBlocks,domains,statusClass,type View,type Topic,type Status,type ConceptState,type PupilProfile,type Drawing} from './concept'
import {projectStage} from './ProjectIdeas'
import {repertoireItems} from './repertoire'
import NoteSurface from './NoteSurface'
import {parseBlocks,parseInline,isSimpleMarkdown,type InlineToken} from './textNoteMarkdown.mjs'
import {endpoint} from './useConceptPersistence'
import api from '@/services/api'

type ReaderProps={
 view:View;state:ConceptState;profile:PupilProfile;topics:Topic[];chosen?:Topic
 onTopic?:(id:string)=>void;labelFor:(topic:Topic)=>string;stage:(id:string)=>Status
 history:ReactNode;onOpen:(view:View,topic?:string,block?:string,piece?:string|null)=>void
}
const heading='teaching-panel-header teaching-panel-header-top bg-muted/50 border-b border-border px-3 py-2 text-sm font-bold'
export function ReaderContent({view,state,profile,topics,chosen,onTopic,labelFor,stage,history,onOpen}:ReaderProps){
 const t=useTranslations('TeachingConcept'),p=useTranslations('ProjectIdeas'),locale=useLocale()
 const blocks=[...starterBlocks,...profile.studio_blocks,...state.blocks]
 if(view==='planning'){
  const pieces=repertoireItems(state,profile.board)
  return <WorkspacePanel className="min-w-0 overflow-hidden"><h2 className={heading}>{t('plan')}</h2>
   <div className="p-3 space-y-2">{state.plan.length?state.plan.map(row=>{
    const topic=topics.find(x=>row.topics.includes(x.id))
    const piece=pieces.find(x=>x.id===row.pieceId)
    const block=blocks.find(b=>b.id===row.blockId)
    const target=piece?'repertoire':block&&profile.studio_blocks.some(b=>b.id===block.id)?'blocks':topic?.domain
    return <div key={row.id} className="flex items-start gap-3 rounded-design-control bg-muted/40 p-3 text-sm">
     {row.done?<CheckCircle2 size={18} className="text-success shrink-0"/>:<Circle size={18} className="text-muted-foreground shrink-0"/>}
     <div className="flex-1 min-w-0"><p className="font-semibold break-words">{row.title}</p><p className="text-xs text-muted-foreground">{row.topics.map(id=>topics.find(x=>x.id===id)).filter((x):x is Topic=>!!x).map(labelFor).join(' · ')}</p>
      {block&&(block.instructions||block.instructionsKey)&&<p className="mt-2 whitespace-pre-wrap break-words">{block.instructions??t('block.'+block.instructionsKey)}</p>}
      {row.lessonId&&<p className="text-xs text-muted-foreground">{profile.lessons.find(l=>l.id===row.lessonId)?new Date(profile.lessons.find(l=>l.id===row.lessonId)!.date).toLocaleDateString(locale):''}</p>}
     </div>{target&&<Button variant="ghost" size="list-icon" aria-label={t('details')} onClick={()=>onOpen(target,topic?.id,block?.id,piece?.id)}><ChevronRight size={16}/></Button>}
    </div>
   }):<p className="text-sm text-muted-foreground">{t('empty')}</p>}</div>
  </WorkspacePanel>
 }
 const relevant=state.items.filter(i=>i.domain===view)
 const assignedIds=new Set([...state.plan.filter(r=>!chosen||r.topics.includes(chosen.id)).map(r=>r.blockId),...state.events.filter(e=>!chosen||e.topics.includes(chosen.id)).map(e=>e.blockId)])
 const assigned=blocks.filter(b=>assignedIds.has(b.id))
 return <div className="space-y-3">
  <div className="grid min-w-0 grid-cols-1 sm:grid-cols-[minmax(0,1fr)_minmax(0,2fr)] gap-3">
   <WorkspacePanel className="min-w-0 overflow-hidden"><h2 className={heading}>{t(view)}</h2><div className="p-2 max-h-80 overflow-y-auto">{topics.map(topic=><button type="button" key={topic.id} onClick={()=>onTopic?.(topic.id)} aria-pressed={topic.id===chosen?.id} className={'flex min-w-0 w-full items-center gap-2 rounded-design-control px-2 py-2 text-left text-sm '+(topic.id===chosen?.id?'bg-accent text-accent-foreground':'hover:bg-muted')}><span className={'w-2.5 h-2.5 shrink-0 rounded-full '+statusClass[stage(topic.id)]}/><span className="min-w-0 flex-1 break-words">{labelFor(topic)}</span><ChevronRight size={14}/></button>)}</div></WorkspacePanel>
   <WorkspacePanel className="min-w-0 overflow-hidden"><h2 className={heading}>{chosen?labelFor(chosen):t(view)}</h2><div className="p-3 space-y-3">{chosen&&<p className="flex items-center gap-2 text-sm"><span className={'w-2.5 h-2.5 rounded-full '+statusClass[stage(chosen.id)]}/>{t(stage(chosen.id))}</p>}
    {assigned.map(block=><div key={block.id} className="rounded-design-control border border-border p-3 space-y-2"><h3 className="font-bold text-sm">{block.title??t('block.'+block.labelKey)}</h3><p className="text-sm whitespace-pre-wrap break-words">{block.instructions??(block.instructionsKey?t('block.'+block.instructionsKey):'')}</p>{profile.studio_blocks.some(b=>b.id===block.id)&&<Button variant="outline" size="sm" onClick={()=>onOpen('blocks',undefined,block.id)}>{t('details')}<ChevronRight size={14}/></Button>}</div>)}
    {!assigned.length&&<p className="text-sm text-muted-foreground">{t('empty')}</p>}</div></WorkspacePanel>
  </div>
  {!!relevant.length&&<WorkspacePanel className="overflow-hidden"><h2 className={heading}>{t(view==='projects'?'projects':'works')}</h2><div className="p-3 space-y-3">{relevant.map(i=><div key={i.id} className="rounded-design-control bg-muted/40 p-3"><div className="flex flex-wrap items-center justify-between gap-2"><strong>{i.title}</strong><span className="text-xs text-muted-foreground">{view==='projects'?p('stage.'+projectStage(i.status)):t(i.status)}</span></div>{i.note&&<p className="text-sm whitespace-pre-wrap break-words mt-2">{i.note}</p>}</div>)}</div></WorkspacePanel>}
  <WorkspacePanel className="overflow-hidden"><h2 className={heading}>{t('history')}</h2><div className="p-3">{history}</div></WorkspacePanel>
  <ReaderNotes studentId={profile.id} drawings={state.drawings}/>
 </div>
}

function inline(tokens:InlineToken[]):ReactNode{
 return tokens.map((token,index)=>token.type==='text'?<span key={index}>{token.value}</span>:token.type==='bold'?<strong key={index}>{inline(token.children)}</strong>:token.type==='italic'?<em key={index}>{inline(token.children)}</em>:<u key={index}>{inline(token.children)}</u>)
}
function ReadMarkdown({source}:{source:string}){
 if(!isSimpleMarkdown(source))return <div className="whitespace-pre-wrap break-words">{source}</div>
 return <div className="space-y-1 break-words">{parseBlocks(source).map((block,index)=>{
  const value=inline(parseInline(block.text))
  if(block.kind==='heading')return <h3 key={index} className={block.level===1?'text-xl font-bold':'text-base font-bold'}>{value}</h3>
  if(block.kind==='task')return <div key={index} className="flex items-start gap-2"><span aria-hidden>{block.checked?'☑':'☐'}</span><span>{value}</span></div>
  if(block.kind==='bullet'||block.kind==='numbered')return <div key={index} className="flex items-start gap-2"><span className="shrink-0">{block.kind==='bullet'?'•':(block.number??1)+'.'}</span><span>{value}</span></div>
  return <p key={index} className="min-h-4 whitespace-pre-wrap">{value}</p>
 })}</div>
}

type Note={id:string;title:string;topic?:string;created_at:string}
export function ReaderNotes({studentId,drawings}:{studentId:string;drawings:Record<string,Drawing>}){
 const t=useTranslations('TeachingConcept'),locale=useLocale()
 const [text,setText]=useState<Note[]>([]),[ink,setInk]=useState<Note[]>([])
 const [opened,setOpened]=useState<{title:string;markdown?:string;drawing?:Drawing}|null>(null)
 const [error,setError]=useState(false),[busy,setBusy]=useState(false)
 const root=endpoint+encodeURIComponent(studentId)+'/'
 useEffect(()=>{
  const abort=new AbortController();setText([]);setInk([]);setOpened(null);setError(false)
  Promise.all([api.get<Note[]>(root+'text-notes/',{signal:abort.signal}),api.get<Note[]>(root+'notes/',{params:{all:'1'},signal:abort.signal})]).then(([a,b])=>{
   if(!abort.signal.aborted){setText(a.data);setInk(b.data)}
  }).catch(()=>{if(!abort.signal.aborted)setError(true)})
  return ()=>abort.abort()
 },[root])
 async function open(note:Note,kind:'text-notes'|'notes'){
  setBusy(true);setError(false);setOpened(null)
  try{const {data}=await api.get(root+kind+'/'+encodeURIComponent(note.id)+'/',{params:kind==='notes'?{topic:note.topic}:undefined});setOpened({title:note.title,markdown:data.markdown,drawing:data.drawing})}
  catch{setError(true)}finally{setBusy(false)}
 }
 const legacy=Object.entries(drawings).filter(([,drawing])=>drawing.strokes.length)
 if(!text.length&&!ink.length&&!legacy.length&&!error)return null
 const noteRow=(note:Note,kind:'text-notes'|'notes')=><button type="button" key={note.id} className="flex w-full min-w-0 items-center gap-2 py-2 text-left text-sm hover:bg-muted/40" disabled={busy} onClick={()=>void open(note,kind)}><span className="flex-1 min-w-0 truncate">{note.title}</span><span className="shrink-0 text-xs text-muted-foreground">{new Date(note.created_at).toLocaleDateString(locale)}</span><ChevronRight size={14}/></button>
 return <WorkspacePanel className="min-w-0 overflow-hidden"><h2 className={heading}>{t('sharedTextNotes')}</h2><div className="p-3 space-y-3">
  {error&&<p role="alert" className="text-error text-sm">{t('noteLoadError')}</p>}
  {!!text.length&&<section><h3 className="font-bold text-sm">{t('previousTextNotes')}</h3><div className="max-h-64 overflow-y-auto">{text.map(n=>noteRow(n,'text-notes'))}</div></section>}
  {!!(ink.length||legacy.length)&&<section><h3 className="font-bold text-sm">{t('sharedDrawing')}</h3><div className="max-h-64 overflow-y-auto">{ink.map(n=>noteRow(n,'notes'))}{legacy.map(([id,drawing])=><button key={id} type="button" className="flex gap-2 items-center text-sm py-2" onClick={()=>setOpened({title:t('sharedDrawing'),drawing})}>{t('sharedDrawing')}<ChevronRight size={14}/></button>)}</div></section>}
  {busy&&<p role="status">{t('loading')}</p>}
  {opened&&<section className="rounded-design-control border border-border overflow-hidden"><div className="flex items-center gap-2 bg-muted p-2"><strong className="flex-1 min-w-0 truncate">{opened.title}</strong><Button variant="outline" size="sm" onClick={()=>setOpened(null)}>{t('close')}</Button></div>
   {opened.markdown!==undefined&&<div className="p-4 text-sm"><ReadMarkdown source={opened.markdown}/></div>}
   {opened.drawing&&<div className="max-h-[70dvh] overflow-y-auto"><NoteSurface drawing={opened.drawing} expanded={true} tool="pencil" color="#000000" width={1} opacity={1} pencilOnly disabled interactionEnabled={false} label={opened.title} onChange={()=>{}} onUndo={()=>{}} onLimit={()=>{}}/></div>}
  </section>}
 </div></WorkspacePanel>
}
