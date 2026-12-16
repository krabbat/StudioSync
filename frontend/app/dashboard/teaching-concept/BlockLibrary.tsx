'use client'

import {useEffect,useId,useLayoutEffect,useMemo,useRef,useState,type ReactNode,type Ref} from 'react'
import {useLocale,useTranslations} from 'next-intl'
import Link from 'next/link'
import {BookOpen,Check,ChevronDown,ChevronRight,FileText,Link2,Pencil,Plus,Trash2,X} from 'lucide-react'
import {Button} from '@/components/ui/button'
import {BackButton} from '@/components/ui/back-navigation'
import {ClearableSearchInput} from '@/components/ui/search-input'
import {WorkspacePanel} from '@/components/ui/workspace'
import api from '@/services/api'
import {useUser} from '@/contexts/UserContext'
import {catalogTopics,domains,instrumentKind,scopedTechniqueId,techniqueExtras,type Block,type BlockExternalLink,type BlockReference,type Domain,type PlanItem,type Topic} from './concept'
import {endpoint} from './useConceptPersistence'

const instrumentKeys=Object.keys(techniqueExtras)
const header='teaching-panel-header teaching-panel-header-top flex h-14 shrink-0 items-center gap-2 px-3 py-1'
const control='workspace-control block w-full min-w-0 max-w-full'
// Match StudentPersonalFields referenceForm: grouped muted surfaces, card fields, template radii.
const editorGroup='min-w-0 rounded-design-control border border-border bg-muted p-6 space-y-4'
const editorField='block w-full min-w-0 max-w-full box-border rounded-design-control border border-border bg-card px-4 py-3 text-foreground'
const editorLabel='block min-w-0 space-y-1 text-sm font-medium text-secondary-foreground'
const editorChoice=editorField.replace('py-3','py-0')+' h-10 min-h-10 text-sm leading-5 font-normal'
const navRow='flex min-h-9 w-full min-w-0 items-center gap-2 rounded-design-control px-2 py-1 text-left text-sm focus-visible:outline focus-visible:outline-ring'
const activeClass=(active:boolean)=>active?'bg-accent text-accent-foreground':'hover:bg-muted/50'
const matchesInstrument=(block:Block,filter:string)=>!filter||(filter==='general'?!(block.instruments??[]).length:!(block.instruments??[]).length||block.instruments!.includes(filter))
const matchesTopic=(block:Block,topic:string)=>!topic||block.topics.some(id=>id===topic||id.startsWith(topic+':'))
const safeUrl=(url:string)=>{try{const u=new URL(url);return u.protocol==='http:'||u.protocol==='https:'}catch{return false}}
type T=ReturnType<typeof useTranslations<'BlockLibrary'>>
type C=ReturnType<typeof useTranslations<'TeachingConcept'>>
type Draft={title:string;learning_goal:string;instructions:string;minutes:number;topics:string[];instruments:string[];materials:BlockReference[];library_links:BlockReference[];external_links:BlockExternalLink[]}
type Payload=Omit<Draft,'materials'|'library_links'>&{material_ids:string[];link_ids:string[]}
type ReferenceOptions={materials:BlockReference[];library_links:BlockReference[]}
type ReferenceKind=keyof ReferenceOptions
type Props={initialBlockId?:string;studentId:string;studentName:string;studentInstruments:string[];pupilTopics:Topic[];blocks:Block[];plan:PlanItem[];disabled:boolean;onPlan:(title:string,topics:string[],blockId:string)=>void;onSaved:(block:Block)=>void;onDeleted:(id:string)=>void;onPending:(value:boolean)=>void;readOnly?:boolean}

function topicLabel(t:C,id:string){
 const topic=catalogTopics.find(x=>x.id===id)
 return topic?t(topic.domain)+' · '+t('topic.'+topic.labelKey):id
}
function instrumentLabel(t:T,id:string){return instrumentKeys.includes(id)?t('instruments.'+id):id}
function initialDraft(block:Block|undefined,category:string,filter:string):Draft{
 return {title:block?.title??'',learning_goal:block?.learning_goal??'',instructions:block?.instructions??'',minutes:block?.minutes??5,
  topics:block?[...block.topics]:category.includes(':')?[category]:[],
  instruments:block?[...(block.instruments??[])]:category.startsWith('technique')&&instrumentKeys.includes(filter)?[filter]:[],
  materials:[...(block?.materials??[])],library_links:[...(block?.library_links??[])],external_links:[...(block?.external_links??[])]}
}
function Section({title,action,children}:{title:string;action?:ReactNode;children:ReactNode}){
 return <section className="min-w-0 space-y-2"><div className="flex flex-wrap items-center justify-between gap-2"><h3 className="text-sm font-bold">{title}</h3>{action}</div>{children}</section>
}
function EditorSection({title,action,children}:{title:string;action?:ReactNode;children:ReactNode}){
 return <section className={editorGroup}><div className="flex flex-wrap items-center justify-between gap-2"><h3 className="text-lg font-bold text-foreground">{title}</h3>{action}</div>{children}</section>
}
function ReferenceList({items,kind,onRemove}:{items:BlockReference[];kind:ReferenceKind;onRemove?:(id:string)=>void}){
 const t=useTranslations('BlockLibrary')
 const {currentUser}=useUser()
 return <div className="space-y-0.5">{items.map(row=><div key={row.id} className="flex min-w-0 items-center gap-2 rounded-design-control px-1 py-1 text-sm">
  {kind==='materials'?<FileText size={16} className="shrink-0 text-muted-foreground"/>:<Link2 size={16} className="shrink-0 text-muted-foreground"/>}
  <Link className="min-w-0 flex-1 truncate text-primary-text hover:underline" title={row.title} href={currentUser?.role==='parent'?'/dashboard/family/materials':kind==='materials'?'/dashboard/resources?resource='+encodeURIComponent(row.id):'/dashboard/resources?view=links&entry='+encodeURIComponent(row.id)} target="_blank" rel="noopener noreferrer">{row.title}</Link>
  {onRemove&&<Button type="button" size="list-icon" variant="ghost" aria-label={t('removeReference')+' · '+row.title} onClick={()=>onRemove(row.id)}><X size={15}/></Button>}
 </div>)}</div>
}

// Fit the content even on devices without a native textarea resize handle.
function GrowingEditorTextarea({value,onChange,rows}:{value:string;onChange:(value:string)=>void;rows:number}){
 const ref=useRef<HTMLTextAreaElement>(null)
 useLayoutEffect(()=>{
  const el=ref.current
  if(!el)return
  let width=el.clientWidth
  const fit=()=>{
   el.style.height='auto'
   const css=getComputedStyle(el)
   const border=(parseFloat(css.borderTopWidth)||0)+(parseFloat(css.borderBottomWidth)||0)
   el.style.height=Math.ceil(el.scrollHeight+border)+'px'
  }
  fit()
  const observer=new ResizeObserver(()=>{
   if(el.clientWidth!==width){width=el.clientWidth;fit()}
  })
  observer.observe(el)
  return()=>observer.disconnect()
 },[value,rows])
 return <textarea ref={ref} className={editorField+' mt-1 resize-y leading-6'} rows={rows} maxLength={16000} value={value} onChange={e=>onChange(e.target.value)}/>
}

// A single label/control layout for native selects and the multi-select.
function EditorChoiceField({label,id,children,rootRef,instruments=false}:{label:string;id:string;children:ReactNode;rootRef?:Ref<HTMLDivElement>;instruments?:boolean}){
 return <div ref={rootRef} data-block-instrument-dropdown={instruments?true:undefined} className="grid min-w-0 self-start gap-1 text-sm font-medium text-secondary-foreground">
  <label id={id+'-label'} htmlFor={id} className="block">{label}</label>
  <div className="relative min-w-0">{children}</div>
 </div>
}
function BlockInstrumentDropdown({selected,onToggle,onGeneral}:{selected:string[];onToggle:(id:string)=>void;onGeneral:()=>void}){
 const t=useTranslations('BlockLibrary'),id=useId(),root=useRef<HTMLDivElement>(null),trigger=useRef<HTMLButtonElement>(null)
 const [open,setOpen]=useState(false)
 useEffect(()=>{
  if(!open)return
  const outside=(event:PointerEvent)=>{if(root.current&&!root.current.contains(event.target as Node))setOpen(false)}
  const escape=(event:KeyboardEvent)=>{if(event.key==='Escape'){setOpen(false);trigger.current?.focus()}}
  document.addEventListener('pointerdown',outside)
  document.addEventListener('keydown',escape)
  return()=>{document.removeEventListener('pointerdown',outside);document.removeEventListener('keydown',escape)}
 },[open])
 const summary=selected.length?selected.map(key=>instrumentLabel(t,key)).join(', '):t('general')
 return <EditorChoiceField rootRef={root} instruments label={t('instrumentLabel')} id={id}>
  <button ref={trigger} id={id} type="button" aria-labelledby={id+'-label '+id+'-value'} aria-expanded={open} aria-controls={id+'-options'} className={editorChoice.replace('block','flex')+' items-center justify-between gap-2 text-left'} onClick={()=>setOpen(value=>!value)}>
   <span id={id+'-value'} className="min-w-0 flex-1 truncate" title={summary}>{summary}</span><ChevronDown size={16} className={'shrink-0 '+(open?'rotate-180':'')}/>
  </button>
  {open&&<div id={id+'-options'} role="group" aria-labelledby={id+'-label'} className="workspace-panel absolute z-20 top-full inset-x-0 mt-1 min-w-0 max-h-[min(26rem,60dvh)] flex flex-col shadow-design-raised p-2">
   <div className="min-h-0 overflow-y-auto overscroll-contain">
   <label className="flex items-center gap-2 px-2 py-1.5 rounded-design-control hover:bg-muted/40 text-sm font-normal cursor-pointer"><input type="checkbox" className="h-4 w-4 shrink-0 accent-primary" checked={!selected.length} onChange={()=>onGeneral()}/><span className="min-w-0 flex-1 break-words">{t('general')}</span></label>
   {instrumentKeys.map(key=><label key={key} className="flex items-center gap-2 px-2 py-1.5 rounded-design-control hover:bg-muted/40 text-sm font-normal cursor-pointer"><input type="checkbox" className="h-4 w-4 shrink-0 accent-primary" checked={selected.includes(key)} onChange={()=>onToggle(key)}/><span className="min-w-0 flex-1 break-words">{instrumentLabel(t,key)}</span></label>)}
   </div>
   <div className="flex shrink-0 justify-end pt-1"><Button type="button" size="sm" variant="ghost" onClick={()=>{setOpen(false);trigger.current?.focus()}}>{t('done')}</Button></div>
  </div>}
 </EditorChoiceField>
}

function BlockEditor({block,category,filter,studentId,onClose,onSaved}:{block?:Block;category:string;filter:string;studentId:string;onClose:()=>void;onSaved:(block:Block)=>void}){
 const t=useTranslations('BlockLibrary'),c=useTranslations('TeachingConcept'),locale=useLocale()
 const choiceId=useId()
 const [draft,setDraft]=useState(()=>initialDraft(block,category,filter))
 const [domain,setDomain]=useState<Domain|''>(()=>catalogTopics.find(x=>x.id===block?.topics[0])?.domain??domains.find(d=>category===d||category.startsWith(d+':'))??'')
 const [options,setOptions]=useState<ReferenceOptions>({materials:[],library_links:[]}),[optionsStatus,setOptionsStatus]=useState<'loading'|'ready'|'error'>('loading'),[retry,setRetry]=useState(0)
 const [picker,setPicker]=useState<ReferenceKind|null>(null),[referenceQuery,setReferenceQuery]=useState('')
 const [linkTitle,setLinkTitle]=useState(''),[linkUrl,setLinkUrl]=useState(''),[linkError,setLinkError]=useState(false)
 const [busy,setBusy]=useState(false),[error,setError]=useState(false)
 const path=endpoint+studentId+'/blocks/'
 useEffect(()=>{
  const abort=new AbortController();setOptionsStatus('loading')
  void api.get<ReferenceOptions>(path,{signal:abort.signal}).then(({data})=>{if(!abort.signal.aborted){setOptions(data);setOptionsStatus('ready')}},()=>{if(!abort.signal.aborted)setOptionsStatus('error')})
  return()=>abort.abort()
 },[path,retry])
 const field=<K extends keyof Draft>(key:K,value:Draft[K])=>setDraft(old=>({...old,[key]:value}))
 function toggleInstrument(id:string){setDraft(old=>({...old,instruments:old.instruments.includes(id)?old.instruments.filter(x=>x!==id):[...old.instruments,id]}))}
 function addTopic(id:string){if(id&&!draft.topics.includes(id)&&draft.topics.length<30)field('topics',[...draft.topics,id])}
 function togglePicker(kind:ReferenceKind){setReferenceQuery('');setPicker(old=>old===kind?null:kind)}
 function toggleReference(kind:ReferenceKind,row:BlockReference){setDraft(old=>({...old,[kind]:old[kind].some(x=>x.id===row.id)?old[kind].filter(x=>x.id!==row.id):old[kind].length<100?[...old[kind],row]:old[kind]}))}
 function addExternal(){
  const url=linkUrl.trim()
  if(!safeUrl(url)){setLinkError(true);return}
  if(draft.external_links.length>=50)return
  if(!draft.external_links.some(x=>x.url===url))field('external_links',[...draft.external_links,{title:linkTitle.trim(),url}])
  setLinkTitle('');setLinkUrl('');setLinkError(false)
 }
 async function save(){
  if(!draft.title.trim()||!draft.topics.length||busy)return
  if(linkUrl.trim()){setLinkError(true);return}
  setBusy(true);setError(false)
  const {materials,library_links,...values}=draft
  const payload:Payload={...values,title:values.title.trim(),learning_goal:values.learning_goal.trim(),instructions:values.instructions.trim(),material_ids:materials.map(x=>x.id),link_ids:library_links.map(x=>x.id)}
  try{const response=block?await api.patch<Block>(path+block.id+'/',payload):await api.post<Block>(path,payload);onSaved(response.data)}
  catch{setError(true)}finally{setBusy(false)}
 }
 function referencePicker(kind:ReferenceKind){
  if(picker!==kind)return null
  const choices=options[kind].filter(x=>x.title.toLocaleLowerCase(locale).includes(referenceQuery.trim().toLocaleLowerCase(locale)))
  return <div className="rounded-design-control border border-border bg-muted/30 p-2 space-y-2">
   <ClearableSearchInput type="search" className={control} placeholder={t('searchReferences')} aria-label={t('searchReferences')} value={referenceQuery} onChange={e=>setReferenceQuery(e.target.value)} onClear={()=>setReferenceQuery('')}/>
   {optionsStatus==='loading'?<p role="status" className="text-sm text-muted-foreground">{t('loadingReferences')}</p>:optionsStatus==='error'?<div role="alert" className="flex flex-wrap items-center gap-2 text-sm text-error">{t('referenceError')}<Button type="button" size="sm" variant="outline" onClick={()=>setRetry(x=>x+1)}>{c('retry')}</Button></div>:<div role="list" className="max-h-52 overflow-y-auto overscroll-contain space-y-0.5">{choices.length?choices.map(row=>{const selected=draft[kind].some(x=>x.id===row.id);return <button type="button" key={row.id} aria-pressed={selected} className={navRow+' '+activeClass(selected)} onClick={()=>toggleReference(kind,row)}><span className="min-w-0 flex-1 truncate">{row.title}</span>{selected?<Check size={16} className="shrink-0"/>:<Plus size={16} className="shrink-0"/>}</button>}):<p className="p-2 text-sm text-muted-foreground">{t('noReferences')}</p>}</div>}
   <div className="flex justify-end"><Button type="button" size="sm" variant="outline" onClick={()=>setPicker(null)}>{t('done')}</Button></div>
  </div>
 }
 return <WorkspacePanel className="min-w-0 overflow-hidden" data-block-editor>
  <div className={header}><BackButton iconOnly aria-label={c('cancel')} disabled={busy} onClick={onClose}/><h2 className="min-w-0 flex-1 truncate text-base font-bold">{block?t('editBlock'):c('newBlock')}</h2></div>
  <form className="p-6 sm:p-8 space-y-8" onSubmit={e=>{e.preventDefault();void save()}}>
   <section className={editorGroup}>
   <label className={editorLabel}>{c('blockTitle')}<input className={editorField+' mt-1'} maxLength={200} required value={draft.title} onChange={e=>field('title',e.target.value)}/></label>
   <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 min-w-0 items-start">
    <div className="min-w-0 space-y-2">
     <div className="grid grid-cols-1 gap-2 min-w-0 xl:grid-cols-2">
      <EditorChoiceField label={t('theme')} id={choiceId+'-theme'}><select id={choiceId+'-theme'} className={editorChoice+' appearance-none pr-10'} value={domain} onChange={e=>setDomain(e.target.value as Domain|'')}><option value="">{t('chooseTheme')}</option>{domains.map(d=><option key={d} value={d}>{c(d)}</option>)}</select><ChevronDown size={16} aria-hidden className="pointer-events-none absolute right-4 top-1/2 -translate-y-1/2 text-foreground"/></EditorChoiceField>
      <EditorChoiceField label={t('subtopic')} id={choiceId+'-subtopic'}><select id={choiceId+'-subtopic'} className={editorChoice+' appearance-none pr-10'} value="" disabled={!domain||draft.topics.length>=30} onChange={e=>addTopic(e.target.value)}><option value="">{t('chooseSubtopic')}</option>{catalogTopics.filter(x=>x.domain===domain&&!draft.topics.includes(x.id)).map(x=><option key={x.id} value={x.id}>{c('topic.'+x.labelKey)}</option>)}</select><ChevronDown size={16} aria-hidden className="pointer-events-none absolute right-4 top-1/2 -translate-y-1/2 text-foreground"/></EditorChoiceField>
     </div>
    </div>
    <BlockInstrumentDropdown selected={draft.instruments} onToggle={toggleInstrument} onGeneral={()=>field('instruments',[])}/>
   </div>
   <div data-block-topic-tags className="flex w-full min-w-0 max-w-full flex-nowrap gap-1 overflow-x-auto overscroll-x-contain">{draft.topics.map(id=><button type="button" key={id} className="inline-flex shrink-0 whitespace-nowrap min-h-8 items-center gap-1 rounded-design-control border border-border px-2 text-xs hover:bg-muted" aria-label={t('removeReference')+' · '+topicLabel(c,id)} onClick={()=>field('topics',draft.topics.filter(x=>x!==id))}><span className="whitespace-nowrap">{topicLabel(c,id)}</span><X size={13} className="shrink-0"/></button>)}</div>
   </section>
   <section className={editorGroup}>
   <div className="grid grid-cols-1 gap-4 sm:grid-cols-[minmax(0,1fr)_8rem] items-stretch"><label className={editorLabel}>{t('learningGoal')}<GrowingEditorTextarea rows={1} value={draft.learning_goal} onChange={value=>field('learning_goal',value)}/></label><label className={editorLabel+' flex flex-col'}>{c('duration')}<input type="number" min={0} max={240} className={editorField+' mt-1 leading-6 flex-1'} value={draft.minutes} onChange={e=>field('minutes',Math.max(0,Math.min(240,Number(e.target.value)||0)))}/></label></div>
   <label className={editorLabel}>{t('instructions')}<GrowingEditorTextarea rows={10} value={draft.instructions} onChange={value=>field('instructions',value)}/></label>
   </section>
   <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 min-w-0 items-start">
    <EditorSection title={t('materials')} action={<Button type="button" size="sm" variant="outline" aria-expanded={picker==='materials'} onClick={()=>togglePicker('materials')}><Plus size={15}/>{t('chooseMaterial')}</Button>}>
     <ReferenceList items={draft.materials} kind="materials" onRemove={id=>field('materials',draft.materials.filter(x=>x.id!==id))}/>{referencePicker('materials')}
    </EditorSection>
    <EditorSection title={t('libraryLinks')} action={<Button type="button" size="sm" variant="outline" aria-expanded={picker==='library_links'} onClick={()=>togglePicker('library_links')}><Plus size={15}/>{t('chooseLink')}</Button>}>
     <ReferenceList items={draft.library_links} kind="library_links" onRemove={id=>field('library_links',draft.library_links.filter(x=>x.id!==id))}/>{referencePicker('library_links')}
    </EditorSection>
   </div>
   <EditorSection title={t('externalLinks')}>
    {draft.external_links.map((row,i)=><div key={row.url+i} className="flex items-center min-w-0 gap-2 text-sm"><Link2 size={16} className="shrink-0 text-muted-foreground"/><a href={row.url} target="_blank" rel="noopener noreferrer" className="min-w-0 flex-1 truncate text-primary-text hover:underline" title={row.url}>{row.title||row.url}</a><Button type="button" variant="ghost" size="list-icon" aria-label={t('removeReference')+' · '+(row.title||row.url)} onClick={()=>field('external_links',draft.external_links.filter((_,index)=>index!==i))}><X size={15}/></Button></div>)}
    <div className="flex flex-wrap items-end gap-2"><label className={editorLabel+' min-w-[8rem] flex-1'}>{t('linkTitle')}<input className={editorField+' mt-1'} maxLength={300} value={linkTitle} onChange={e=>setLinkTitle(e.target.value)}/></label><label className={editorLabel+' min-w-[10rem] flex-[2]'}>{t('linkUrl')}<input className={editorField+' mt-1'} inputMode="url" maxLength={2048} value={linkUrl} onChange={e=>{setLinkUrl(e.target.value);setLinkError(false)}}/></label><Button type="button" variant="outline" disabled={!linkUrl.trim()||draft.external_links.length>=50} onClick={addExternal}><Plus size={16}/>{t('addLink')}</Button></div>
    {linkError&&<p role="alert" className="text-sm text-error">{t(safeUrl(linkUrl.trim())?'addLinkBeforeSave':'invalidLink')}</p>}
   </EditorSection>
   {error&&<p role="alert" className="text-sm text-error">{c('blockSaveError')}</p>}
   <div className="flex flex-wrap items-center justify-end gap-2"><Button type="button" variant="outline" disabled={busy} onClick={onClose}>{c('cancel')}</Button><Button type="submit" disabled={busy||!draft.title.trim()||!draft.topics.length}>{c(busy?'save_saving':'save')}</Button></div>
  </form>
 </WorkspacePanel>
}

export default function BlockLibrary({initialBlockId,studentId,studentName,studentInstruments,pupilTopics,blocks,plan,disabled,onPlan,onSaved,onDeleted,onPending,readOnly=false}:Props){
 const t=useTranslations('BlockLibrary'),c=useTranslations('TeachingConcept'),locale=useLocale()
 const [category,setCategory]=useState(''),[expanded,setExpanded]=useState<Domain[]>([])
 const [filter,setFilter]=useState(()=>instrumentKind(studentInstruments[0]??''))
 const [query,setQuery]=useState(''),[focus,setFocus]=useState<string|null>(initialBlockId||null),[editor,setEditor]=useState<{block?:Block}|null>(null)
 const [planInstrument,setPlanInstrument]=useState(''),[deleting,setDeleting]=useState(false),[deleteError,setDeleteError]=useState(false)
 const selected=blocks.find(b=>b.id===focus)
 const editing=editor!==null
 useEffect(()=>{if(!editing&&!deleting)return;onPending(true);return()=>onPending(false)},[editing,deleting,onPending])
 const instrumentBlocks=useMemo(()=>blocks.filter(b=>matchesInstrument(b,filter)),[blocks,filter])
 const visible=useMemo(()=>instrumentBlocks.filter(b=>matchesTopic(b,category)&&[b.title,b.learning_goal,b.instructions,...b.topics.map(id=>topicLabel(c,id))].join(' ').toLocaleLowerCase(locale).includes(query.trim().toLocaleLowerCase(locale))).sort((a,b)=>(a.title??'').localeCompare(b.title??'',locale)),[instrumentBlocks,category,query,locale,c])
 const count=(id:string)=>instrumentBlocks.filter(b=>matchesTopic(b,id)).length
 const categoryTitle=category?(category.includes(':')?topicLabel(c,category):c(category)):t('allBlocks')
 function choose(id:string){setCategory(id);setFocus(null);setDeleteError(false)}
 function toggle(domain:Domain){setExpanded(old=>old.includes(domain)?old.filter(x=>x!==domain):[...old,domain])}
 function openBlock(block:Block){setFocus(block.id);setPlanInstrument('');setDeleteError(false)}
 function saved(block:Block){onSaved(block);setEditor(null);setCategory(block.topics[0]??'');const domain=catalogTopics.find(x=>x.id===block.topics[0])?.domain;if(domain)setExpanded(old=>old.includes(domain)?old:[...old,domain]);if(!matchesInstrument(block,filter))setFilter('');setQuery('');openBlock(block)}
 async function remove(block:Block){
  if(deleting||!window.confirm(c('deleteBlockConfirm')))return
  setDeleting(true);setDeleteError(false)
  try{await api.delete(endpoint+studentId+'/blocks/'+block.id+'/');onDeleted(block.id);setFocus(null)}
  catch{setDeleteError(true)}finally{setDeleting(false)}
 }
 if(!readOnly&&editor)return <BlockEditor block={editor.block} category={category} filter={filter} studentId={studentId} onClose={()=>setEditor(null)} onSaved={saved}/>
 const assigned=selected?.instruments??[]
 const eligible=studentInstruments.filter(i=>!assigned.length||assigned.includes(instrumentKind(i)))
 const actualInstrument=eligible.find(i=>i===planInstrument)??eligible.find(i=>instrumentKind(i)===filter)??eligible[0]??''
 const scope=selected?.topics.map(id=>scopedTechniqueId(id,actualInstrument)).filter(id=>pupilTopics.some(topic=>topic.id===id))??[]
 const compatible=!assigned.length||eligible.length>0
 const planned=!!selected&&plan.some(row=>!row.done&&row.blockId===selected.id&&row.topics.length===scope.length&&row.topics.every(id=>scope.includes(id)))
 const hasTechnique=selected?.topics.some(id=>id.startsWith('technique:'))
 return <div data-block-library data-block-library-list={!selected?true:undefined} className={'grid min-w-0 grid-cols-1 items-stretch gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]'+(!selected?' min-h-0 h-full grid-rows-[minmax(0,1fr)_minmax(0,2fr)] sm:grid-rows-[minmax(0,1fr)]':'')}>
  <WorkspacePanel className="min-w-0 flex flex-col overflow-hidden">
   <div className={header}><h2 className="min-w-0 flex-1 truncate text-sm font-bold">{t('topics')}</h2></div>
   <nav aria-label={t('topics')} className={'min-h-0 min-w-0 overflow-y-auto overscroll-contain p-2 space-y-0.5 '+(selected?'max-h-[60dvh]':'flex-1')}>
    <button type="button" aria-pressed={!category} className={navRow+' '+activeClass(!category)} onClick={()=>choose('')}><BookOpen size={16} className="shrink-0"/><span className="min-w-0 flex-1 truncate">{t('allBlocks')}</span><span className="shrink-0 text-xs tabular-nums">{count('')}</span></button>
    {domains.map(domain=>{const open=expanded.includes(domain);return <div key={domain}>
     <div className={'flex min-w-0 items-center rounded-design-control '+activeClass(category===domain)}>
      <Button type="button" size="list-icon" variant="ghost" className="shrink-0" aria-expanded={open} aria-label={c(domain)} onClick={()=>toggle(domain)}>{open?<ChevronDown size={16}/>:<ChevronRight size={16}/>}</Button>
      <button type="button" className="flex min-h-9 min-w-0 flex-1 items-center gap-2 rounded-design-control pr-2 text-left text-sm focus-visible:outline focus-visible:outline-ring" aria-pressed={category===domain} onClick={()=>{choose(domain);if(!open)toggle(domain)}}><span className="min-w-0 flex-1 truncate">{c(domain)}</span><span className="text-xs tabular-nums">{count(domain)}</span></button>
     </div>
     {open&&<div className="pl-5 space-y-0.5">{catalogTopics.filter(x=>x.domain===domain).map(x=><button key={x.id} type="button" aria-pressed={category===x.id} className={navRow+' '+activeClass(category===x.id)} onClick={()=>choose(x.id)}><span className="min-w-0 flex-1 truncate">{c('topic.'+x.labelKey)}</span><span className="text-xs tabular-nums">{count(x.id)}</span></button>)}</div>}
    </div>})}
   </nav>
  </WorkspacePanel>
  <WorkspacePanel className="min-w-0 flex flex-col overflow-hidden">
   <div className={header}>
    {selected&&<BackButton iconOnly aria-label={t('backToList')} onClick={()=>setFocus(null)}/>}
    <h2 className="min-w-0 flex-1 truncate text-sm font-bold" title={selected?.title??categoryTitle}>{selected?.title??categoryTitle}</h2>
    {!selected&&<span className="text-xs tabular-nums text-muted-foreground">{visible.length}</span>}
    {!readOnly&&!selected&&<Button type="button" size="sm" variant="ghost" className="shrink-0" onClick={()=>setEditor({})}><Plus size={16}/>{c('newBlock')}</Button>}
    {!readOnly&&selected&&<Button type="button" size="sm" variant="ghost" className="shrink-0" onClick={()=>setEditor({block:selected})}><Pencil size={15}/>{t('edit')}</Button>}
   </div>
   {selected?<div className="p-3 sm:p-4 space-y-4 min-w-0">
    <div className="space-y-1 text-sm text-muted-foreground"><p>{selected.topics.map(id=>topicLabel(c,id)).join(' · ')}</p><p>{assigned.length?assigned.map(id=>instrumentLabel(t,id)).join(', '):t('general')}{selected.minutes?' · '+t('minutes',{count:selected.minutes}):''}</p></div>
    {selected.learning_goal&&<Section title={t('learningGoal')}><p className="text-sm whitespace-pre-wrap break-words">{selected.learning_goal}</p></Section>}
    {selected.instructions&&<Section title={t('instructions')}><p className="text-sm whitespace-pre-wrap break-words">{selected.instructions}</p></Section>}
    {!!selected.materials?.length&&<Section title={t('materials')}><ReferenceList items={selected.materials} kind="materials"/></Section>}
    {!!selected.library_links?.length&&<Section title={t('libraryLinks')}><ReferenceList items={selected.library_links} kind="library_links"/></Section>}
    {!!selected.external_links?.length&&<Section title={t('externalLinks')}>{selected.external_links.filter(row=>safeUrl(row.url)).map((row,i)=><a key={row.url+i} href={row.url} target="_blank" rel="noopener noreferrer" className="flex min-w-0 items-center gap-2 text-sm text-primary-text hover:underline"><Link2 size={16} className="shrink-0"/><span className="min-w-0 truncate">{row.title||row.url}</span></a>)}</Section>}
    {!readOnly&&<><div className="rounded-design-control bg-muted/40 p-3 space-y-2 min-w-0">
     <div className="flex flex-wrap items-center gap-2"><span className="min-w-0 flex-1 truncate text-sm font-semibold">{t('planFor',{name:studentName})}</span>{hasTechnique&&eligible.length>1&&<select aria-label={t('instrumentLabel')} className="workspace-control max-w-full" value={actualInstrument} onChange={e=>setPlanInstrument(e.target.value)}>{eligible.map(i=><option key={i} value={i}>{i}</option>)}</select>}</div>
     {!compatible||!scope.length?<p className="text-xs text-muted-foreground">{t('incompatible')}</p>:null}
     <div className="flex flex-wrap items-center justify-end gap-2"><Button type="button" disabled={disabled||!compatible||!scope.length||planned||plan.length>=1000} onClick={()=>onPlan(selected.title??'',scope,selected.id)}>{planned?<Check size={16}/>:<Plus size={16}/>} {planned?t('alreadyPlanned'):c('addToPlan')}</Button></div>
    </div>
    <div className="flex flex-wrap items-center justify-end gap-2">{deleteError&&<span role="alert" className="text-sm text-error">{t('deleteError')}</span>}<Button type="button" size="sm" variant="ghost" className="text-error" disabled={deleting} onClick={()=>void remove(selected)}><Trash2 size={16}/>{t('delete')}</Button></div></>}
   </div>:<>
    <div className="flex shrink-0 flex-wrap items-center gap-2 p-2 min-w-0">
     <label className="min-w-[9rem] flex-1 text-xs text-muted-foreground">{t('instrumentLabel')}<select className={control+' mt-1 text-sm'} value={filter} onChange={e=>{setFilter(e.target.value);setFocus(null)}}><option value="">{t('allInstruments')}</option><option value="general">{t('general')}</option>{instrumentKeys.map(id=><option key={id} value={id}>{instrumentLabel(t,id)}</option>)}</select></label>
     <label className="min-w-[9rem] flex-[2] text-xs text-muted-foreground">{t('searchLabel')}<ClearableSearchInput type="search" className={control+' mt-1 text-sm'} placeholder={t('searchLabel')} aria-label={t('searchLabel')} value={query} onChange={e=>setQuery(e.target.value)} onClear={()=>setQuery('')}/></label>
    </div>
    <div role="list" className="min-w-0 min-h-0 flex-1 overflow-y-auto overscroll-contain px-2 pb-2 space-y-0.5">
     {visible.length?visible.map(block=><button type="button" key={block.id} className="flex min-w-0 w-full items-center gap-2 rounded-design-control px-2 py-2 text-left hover:bg-muted/50 focus-visible:outline focus-visible:outline-ring" onClick={()=>openBlock(block)}>
      <div className="min-w-0 flex-1"><div className="truncate text-sm font-semibold" title={block.title}>{block.title}</div>{(block.learning_goal||block.instructions)&&<p className="truncate text-xs text-muted-foreground">{block.learning_goal||block.instructions}</p>}<p className="truncate text-xs text-muted-foreground">{(block.instruments??[]).length?block.instruments!.map(id=>instrumentLabel(t,id)).join(', '):t('general')}{block.minutes?' · '+t('minutes',{count:block.minutes}):''}</p></div>
      <ChevronRight size={16} className="shrink-0 text-muted-foreground"/>
     </button>):<div className="flex min-h-40 flex-col items-center justify-center gap-2 text-center text-muted-foreground"><BookOpen size={28}/><p className="text-sm font-medium">{t(query.trim()?'noResults':'empty')}</p>{!readOnly&&!blocks.length&&<Button type="button" size="sm" variant="outline" onClick={()=>setEditor({})}><Plus size={15}/>{c('newBlock')}</Button>}</div>}
    </div>
   </>}
  </WorkspacePanel>
 </div>
}
