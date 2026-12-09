'use client'

import {useState} from 'react'
import {useLocale,useTranslations} from 'next-intl'
import {ChevronRight,Plus,Trash2} from 'lucide-react'
import {Button} from '@/components/ui/button'
import {WorkspacePanel} from '@/components/ui/workspace'
import {Dialog,DialogContent,DialogFooter,DialogHeader} from '@/components/ui/dialog'
import {type ConceptState,type Item,type ItemStatus,type Entry} from './concept'
import {removeItem} from './deletion'

export const projectCategories=['ownPlay','musicExperience','socialMedia','familyFriends','occasions','lessons','discoveries'] as const
const stages=['planned','working','done','abandoned'] as const
export type ProjectStage=typeof stages[number]
export function projectStage(status:ItemStatus):ProjectStage{
 return status==='done'||status==='abandoned'||status==='planned'?status:'working'
}
export const projectTone:Record<ProjectStage,string>={planned:'text-information',working:'text-warning',done:'text-success',abandoned:'text-muted-foreground'}
type Update=(update:(state:ConceptState)=>ConceptState)=>void
type Draft={id?:string;title:string;category:string;status:ProjectStage;note:string;newCategory:string}
const control='workspace-control block w-full min-w-0 max-w-full box-border'
function today(){const parts=new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Berlin',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date());return ['year','month','day'].map(key=>parts.find(p=>p.type===key)?.value||'').join('-')}
function createdOn(item:Item,events:Entry[]){
 return item.projectCreated??events.filter(e=>e.kind==='item'&&e.itemId===item.id).map(e=>e.date).sort()[0]
}

export function ProjectIdeas({state,setState,uid,disabled=false}:{state:ConceptState;setState:Update;uid:()=>string;disabled?:boolean}){
 const t=useTranslations('ProjectIdeas'),common=useTranslations('TeachingConcept'),locale=useLocale()
 const [draft,setDraft]=useState<Draft|null>(null)
 const categories=state.projectCategories??[]
 const ideas=state.items.filter(i=>i.domain==='projects')
 const categoryLabel=(id?:string)=>!id?t('uncategorized'):id.startsWith('custom:')?id.slice(7):t('category.'+id)
 const dateLabel=(date?:string)=>date?new Intl.DateTimeFormat(locale,{day:'2-digit',month:'2-digit',year:'numeric'}).format(new Date(date+'T12:00:00')):t('unknownDate')
 const categoryOptions=[...projectCategories,...categories.map(name=>'custom:'+name)]
 const add=()=>setDraft({title:'',category:'',status:'planned',note:'',newCategory:''})
 function edit(item:Item){setDraft({id:item.id,title:item.title,category:item.projectCategory??'',status:projectStage(item.status),note:item.note,newCategory:''})}
 function save(){
  if(!draft||disabled||!draft.title.trim())return
  const name=draft.newCategory.trim()
  const matching=categories.find(c=>c.toLocaleLowerCase(locale)===name.toLocaleLowerCase(locale))
  const builtin=projectCategories.find(c=>categoryLabel(c).toLocaleLowerCase(locale)===name.toLocaleLowerCase(locale))
  const category=draft.category==='new'?(name?(builtin??'custom:'+(matching??name)):''):draft.category
  if(!category)return
  const date=today(),id=draft.id??uid(),recordedAt=new Date().toISOString()
  setState(old=>{
   const existing=old.items.find(i=>i.id===id)
   const status=existing&&projectStage(existing.status)===draft.status?existing.status:draft.status
   const created=existing?createdOn(existing,old.events):date
   const item:Item={...existing,id,domain:'projects',title:draft.title.trim(),note:draft.note,status,projectCategory:category,...(created?{projectCreated:created}:{})}
   const event:Entry={id:uid(),date,recordedAt,kind:'item',topics:[],domains:['projects'],title:item.title,itemStatus:item.status,itemId:id}
   const custom=category.startsWith('custom:')?category.slice(7):null
   return {...old,projectCategories:custom?[...new Set([...(old.projectCategories??[]),custom])]:old.projectCategories,
    items:existing?old.items.map(i=>i.id===id?item:i):[item,...old.items],
    events:!existing||projectStage(existing.status)!==draft.status?[event,...old.events]:old.events}
  })
  setDraft(null)
 }
 const categoryReady=Boolean(draft&&(draft.category==='new'?draft.newCategory.trim():draft.category))
 const full=ideas.length>=2000||state.items.length>=2000
 const categoryLimit=categories.length>=100&&draft!==null&&draft.category==='new'&&!categories.some(c=>c.toLocaleLowerCase(locale)===draft.newCategory.trim().toLocaleLowerCase(locale))&&!projectCategories.some(c=>categoryLabel(c).toLocaleLowerCase(locale)===draft.newCategory.trim().toLocaleLowerCase(locale))
 return <WorkspacePanel className="min-w-0 overflow-hidden p-3 sm:p-4 space-y-3" data-project-ideas>
  <div className="flex items-center justify-between gap-3 teaching-panel-header teaching-panel-header-top -mx-3 sm:-mx-4 -mt-3 sm:-mt-4 px-3 sm:px-4 py-2">
   <h2 className="text-base font-bold min-w-0">{t('heading')}</h2>
   <Button type="button" className="shrink-0 gap-1" disabled={disabled||full} onClick={add}><Plus size={16}/>{t('newIdea')}</Button>
  </div>
  {ideas.length?<div role="list">{[...ideas].sort((a,b)=>(createdOn(b,state.events)??'').localeCompare(createdOn(a,state.events)??'')).map(item=><div role="listitem" key={item.id}>
   <button type="button" onClick={()=>edit(item)} className="flex w-full min-w-0 items-center gap-3 py-1.5 text-left rounded-design-control hover:bg-muted/40 focus-visible:outline focus-visible:outline-ring" aria-label={t('editIdea')+' · '+item.title}>
    <span className="flex-1 min-w-0"><span className="block font-semibold text-sm break-words">{item.title}</span><span className="block text-xs text-muted-foreground break-words">{categoryLabel(item.projectCategory)} · {dateLabel(createdOn(item,state.events))}</span></span>
    <span className={'text-sm shrink-0 '+projectTone[projectStage(item.status)]}>{t('stage.'+projectStage(item.status))}</span><ChevronRight size={16} className="shrink-0 text-muted-foreground"/>
   </button>
  </div>)}</div>:<p className="text-sm text-muted-foreground">{t('empty')}</p>}
  {draft&&<Dialog open size="lg" closeOnBackdrop={false} onOpenChange={open=>{if(!open)setDraft(null)}}>
   <DialogHeader title={draft.id?t('editIdea'):t('newIdea')}/>
   <DialogContent className="space-y-3 min-w-0">
     <label className="block text-sm space-y-1"><span>{t('idea')}</span><input className={control} maxLength={200} required value={draft.title} onChange={e=>setDraft({...draft,title:e.target.value})}/></label>
     <label className="block text-sm space-y-1"><span>{t('rubric')}</span><select className={control} required value={draft.category} onChange={e=>setDraft({...draft,category:e.target.value})}><option value="">{t('chooseCategory')}</option>{categoryOptions.map(id=><option key={id} value={id}>{categoryLabel(id)}</option>)}<option value="new">{t('addCategory')}</option></select></label>
     {draft.category==='new'&&<label className="block text-sm space-y-1"><span>{t('categoryName')}</span><input className={control} required maxLength={200} value={draft.newCategory} onChange={e=>setDraft({...draft,newCategory:e.target.value})}/></label>}
     <label className="block text-sm space-y-1"><span>{t('development')}</span><select className={control} value={draft.status} onChange={e=>setDraft({...draft,status:e.target.value as ProjectStage})}>{stages.map(status=><option key={status} value={status}>{t('stage.'+status)}</option>)}</select></label>
     {draft.id&&state.items.some(i=>i.id===draft.id&&i.note)&&<label className="block text-sm space-y-1"><span>{common('note')}</span><textarea className={control} maxLength={16000} rows={3} value={draft.note} onChange={e=>setDraft({...draft,note:e.target.value})}/></label>}
   </DialogContent>
   <DialogFooter>
    {draft.id&&<Button type="button" variant="ghost" className="mr-auto text-error gap-1" disabled={disabled} onClick={()=>{if(draft.id&&window.confirm(t('deleteConfirm'))){const id=draft.id;setState(old=>removeItem(old,id));setDraft(null)}}}><Trash2 size={16}/>{t('delete')}</Button>}
    <Button type="button" variant="outline" onClick={()=>setDraft(null)}>{t('cancel')}</Button>
    <Button type="button" disabled={disabled||!draft.title.trim()||!categoryReady||categoryLimit} onClick={save}>{t('save')}</Button>
   </DialogFooter>
  </Dialog>}
 </WorkspacePanel>
}
