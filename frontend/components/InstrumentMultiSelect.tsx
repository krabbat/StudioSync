'use client'

import {useEffect,useId,useRef,useState} from 'react'
import {ChevronDown} from 'lucide-react'
import {useTranslations} from 'next-intl'
import api from '@/services/api'
import {Button} from '@/components/ui/button'

export function instrumentOptions(catalog:string[],original:string[],selected:string[]){
 return [...new Set([...catalog,...original,...selected].filter(name=>typeof name==='string'&&name.trim().length>0))]
}
export default function InstrumentMultiSelect({studioId,label,selected,original,disabled,onToggle}:{studioId:string;label:string;selected:string[];original:string[];disabled:boolean;onToggle:(instrument:string,checked:boolean)=>void}){
 const t=useTranslations('InstrumentSelect'),id=useId(),root=useRef<HTMLDivElement>(null)
 const [open,setOpen]=useState(false),[catalog,setCatalog]=useState<string[]>([])
 const [status,setStatus]=useState<'loading'|'ready'|'error'>('loading'),[retry,setRetry]=useState(0)
 useEffect(()=>{
  let active=true
  setStatus('loading');setCatalog([])
  if(!studioId){setStatus('error');return}
  api.get('/core/studios/'+encodeURIComponent(studioId)+'/').then(({data})=>{
   if(!active)return
   const values=data.settings?.instruments
   setCatalog(Array.isArray(values)?values.filter((value:unknown):value is string=>typeof value==='string'&&!!value.trim()):[])
   setStatus('ready')
  }).catch(()=>{if(active)setStatus('error')})
  return()=>{active=false}
 },[studioId,retry])
 useEffect(()=>{
  if(!open)return
  const close=(e:PointerEvent)=>{if(root.current&&!root.current.contains(e.target as Node))setOpen(false)}
  const key=(e:KeyboardEvent)=>{if(e.key==='Escape'){setOpen(false);root.current?.querySelector('button')?.focus()}}
  document.addEventListener('pointerdown',close);document.addEventListener('keydown',key)
  return()=>{document.removeEventListener('pointerdown',close);document.removeEventListener('keydown',key)}
 },[open])
 const options=instrumentOptions(catalog,original,selected)
 return <div ref={root} className="min-w-0 space-y-2" data-instrument-multiselect>
  <label id={id+'-label'} htmlFor={id+'-trigger'} className="text-design-10 font-black text-muted-foreground uppercase tracking-widest">{label}</label>
  <button id={id+'-trigger'} type="button" aria-labelledby={id+'-label '+id+'-value'} aria-expanded={open} aria-controls={id+'-options'} disabled={disabled} onClick={()=>setOpen(v=>!v)} className="flex items-center justify-between gap-3 text-left w-full min-w-0 box-border px-4 py-3 bg-card border-2 border-input focus:border-primary rounded-design-group font-bold text-card-foreground outline-none transition-all">
   <span id={id+'-value'} className={'flex-1 min-w-0 break-words '+(!selected.length?'text-muted-foreground':'')}>{selected.length?selected.join(', '):t('choose')}</span><ChevronDown size={18} className={'shrink-0 '+(open?'rotate-180':'')}/>
  </button>
  {open&&<div id={id+'-options'} role="group" aria-labelledby={id+'-label'} className="workspace-panel min-w-0 p-2 max-h-60 overflow-y-auto overscroll-contain shadow-design-raised">
   {status==='loading'&&<p role="status" className="p-2 text-sm text-muted-foreground">{t('loading')}</p>}
   {status==='error'&&<div role="alert" className="flex items-center gap-2 p-2 text-xs text-error"><span className="flex-1">{t('loadError')}</span><Button type="button" variant="outline" size="sm" onClick={()=>setRetry(x=>x+1)}>{t('retry')}</Button></div>}
   {status==='ready'&&!catalog.length&&<p className="p-2 text-sm text-muted-foreground">{t('empty')}</p>}
   {options.map(instrument=><label key={instrument} className="flex items-center gap-2 px-2 py-1.5 rounded-design-control hover:bg-muted/40 text-sm cursor-pointer">
    <input type="checkbox" className="h-4 w-4 shrink-0 accent-primary" checked={selected.includes(instrument)} disabled={disabled} onChange={e=>onToggle(instrument,e.target.checked)}/>
    <span className="flex-1 min-w-0 break-words">{instrument}</span>
    {status==='ready'&&!catalog.includes(instrument)&&<span className="text-xs text-muted-foreground">{t('legacy')}</span>}
   </label>)}
   <div className="flex justify-end pt-1"><Button type="button" size="sm" variant="ghost" onClick={()=>setOpen(false)}>{t('close')}</Button></div>
  </div>}
  {status==='error'&&!open&&<p className="text-xs text-error">{t('loadError')}</p>}
 </div>
}
