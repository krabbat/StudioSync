'use client'
import { useEffect, useRef, useState } from 'react'
import { useTranslations } from 'next-intl'
import api from '@/services/api'
import { STUDENTS, control, button, type Material, type RepertoireCreator, type RepertoireDraft, type RepertoireWork } from './board'

export const blankRepertoire: RepertoireDraft = {kind:'person',first_name:'',last_name:'',group_name:'',title:''}
export const repertoireName = (value: RepertoireDraft) => value.kind === 'group' ? value.group_name.trim() : [value.first_name.trim(),value.last_name.trim()].filter(Boolean).join(' ')

export const materialDisplayName=(m:{title:string;file_extension?:string})=>m.file_extension&&!m.title.toLowerCase().endsWith(m.file_extension.toLowerCase())?m.title+m.file_extension:m.title

export default function RepertoireFields({student, value, changed, materials, addMaterial, onWorkSelected,showFileTypes=false,referenceForm=false}: {
    student: string; value: RepertoireDraft; changed: (v: RepertoireDraft) => void; materials: Material[]; addMaterial: (m: Material) => void; onWorkSelected?: (w: RepertoireWork) => void; showFileTypes?:boolean; referenceForm?:boolean
}) {
    const t = useTranslations('Repertoire')
    const [creators,setCreators] = useState<RepertoireCreator[]>([])
    const [works,setWorks] = useState<RepertoireWork[]>([])
    const [creatorId,setCreatorId] = useState('')
    const [suggested,setSuggested] = useState<Material[]>([])
    const [failed,setFailed] = useState(false)
    const name = repertoireName(value)
    const [activeField,setActiveField] = useState<keyof RepertoireDraft|null>(null)
    const section = useRef<HTMLElement>(null)
    useEffect(()=>{const close=(e:PointerEvent)=>{if(e.target instanceof Node&&!section.current?.contains(e.target))setActiveField(null)};document.addEventListener('pointerdown',close);return()=>document.removeEventListener('pointerdown',close)},[])
    useEffect(() => {
        if (!student) return
        const abort = new AbortController()
        const timer = window.setTimeout(async () => {
            try {
                const {data} = await api.get<{creators:RepertoireCreator[];works:RepertoireWork[]}>(STUDENTS+student+'/repertoire/', {signal:abort.signal,params:{creator:name,title:value.title,creator_id:creatorId||undefined}})
                if (!abort.signal.aborted) {setCreators(data.creators);setWorks(data.works);setFailed(false)}
            } catch {if (!abort.signal.aborted) setFailed(true)}
        },200)
        return () => {abort.abort();window.clearTimeout(timer)}
    },[student,name,value.title,creatorId])
    useEffect(() => {
        setSuggested([])
        if (!student || !name || !value.title.trim()) return
        const abort = new AbortController()
        const timer = window.setTimeout(async () => {
            try {const {data}=await api.get<Material[]>(STUDENTS+student+'/repertoire-materials/',{signal:abort.signal,params:{creator:name,title:value.title,surname:value.kind==='person'?value.last_name:undefined}});if(!abort.signal.aborted)setSuggested(data)}
            catch {if(!abort.signal.aborted)setFailed(true)}
        },250)
        return () => {abort.abort();window.clearTimeout(timer)}
    },[student,name,value.title,value.kind,value.last_name])
    const selectCreator = (c: RepertoireCreator) => {setActiveField(null);setCreatorId(c.id);changed({...value,kind:c.kind,first_name:c.first_name,last_name:c.last_name,group_name:c.group_name})}
    const selectWork = (w: RepertoireWork) => {setActiveField(null);setCreatorId(w.creator.id);changed({kind:w.creator.kind,first_name:w.creator.first_name,last_name:w.creator.last_name,group_name:w.creator.group_name,title:w.title});onWorkSelected?.(w)}
    const edit = (field: keyof RepertoireDraft, text: string) => {setActiveField(field);setWorks([]);if(field!=='title'){setCreatorId('');setCreators([])}changed({...value,[field]:text})}
    const inputField = (field:'first_name'|'last_name'|'group_name'|'title',label:string,max:number) => {
        const isTitle=field==='title'
        const matching=creators.filter(c=>c.kind===value.kind&&[c.first_name,c.last_name,c.group_name,c.display_name].some(n=>n.toLocaleLowerCase().includes(value[field].trim().toLocaleLowerCase())))
        const matchingWorks=works.filter(w=>(!creatorId||w.creator.id===creatorId)&&w.title.toLocaleLowerCase().includes(value.title.trim().toLocaleLowerCase()))
        const show=activeField===field&&(isTitle?Boolean(name&&matchingWorks.length):Boolean(value[field].trim()&&matching.length))
        return <div className="relative min-w-0">
            <label className="grid gap-1 text-sm">{label}<input className={control} autoComplete="off" maxLength={max} required={isTitle} value={value[field]} onFocus={()=>setActiveField(field)} onChange={e=>edit(field,e.target.value)} onKeyDown={e=>{if(e.key==='Escape')setActiveField(null)}} aria-expanded={show} aria-controls={show?'repertoire-suggestions-'+field:undefined}/></label>
            {show&&<div id={'repertoire-suggestions-'+field} aria-label={t(isTitle?'knownWorks':'knownCreators')} className="absolute z-30 left-0 right-0 top-full mt-1 max-h-52 overflow-y-auto rounded-design-control border border-border bg-card shadow-lg">
                {isTitle?matchingWorks.map(w=><button type="button" className="block w-full text-left px-3 py-2 min-h-10 text-sm hover:bg-muted focus:bg-muted" key={w.id} onClick={()=>selectWork(w)}>{w.title}<span className="block text-xs text-muted-foreground">{w.creator.display_name}</span></button>):matching.map(c=><button type="button" className="block w-full text-left px-3 py-2 min-h-10 text-sm hover:bg-muted focus:bg-muted" key={c.id} onClick={()=>selectCreator(c)}>{c.display_name}</button>)}
            </div>}
        </div>
    }
    return <section ref={section} className={referenceForm?'rounded-design-control border border-border bg-muted p-3 space-y-3 min-w-0':"space-y-3 rounded-design-group border border-border p-3"}>
        <label className="grid gap-1 text-sm font-medium">{t('creatorType')}<select className={control} value={value.kind} onChange={e=>{setActiveField(null);setCreatorId('');setCreators([]);setWorks([]);changed({...blankRepertoire,kind:e.target.value as RepertoireDraft['kind'],title:value.title})}}><option value="person">{t('person')}</option><option value="group">{t('group')}</option></select></label>
        {value.kind==='person'?<div className="grid grid-cols-2 gap-2">{inputField('first_name',t('firstName'),100)}{inputField('last_name',t('lastName'),100)}</div>:inputField('group_name',t('groupName'),200)}
        {inputField('title',t('workTitle'),200)}
        {suggested.length>0&&<div className="space-y-1"><p className="font-medium text-sm">{t('materials')}</p>{suggested.map(m=><button type="button" className={button+' w-full justify-start text-left'} key={m.id} disabled={materials.some(old=>old.id===m.id)} onClick={()=>addMaterial(m)}>+ <span className="min-w-0 break-words">{showFileTypes?materialDisplayName(m):m.title}</span></button>)}</div>}
        {failed&&<p role="status" className="text-sm text-muted-foreground">{t('failed')}</p>}
    </section>
}
