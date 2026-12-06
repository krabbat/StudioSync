'use client'
import { useEffect, useState } from 'react'
import { useTranslations } from 'next-intl'
import api from '@/services/api'
import { STUDENTS, control, button, type Material, type RepertoireCreator, type RepertoireDraft, type RepertoireWork } from './board'

export const blankRepertoire: RepertoireDraft = {kind:'person',first_name:'',last_name:'',group_name:'',title:''}
export const repertoireName = (value: RepertoireDraft) => value.kind === 'group' ? value.group_name.trim() : [value.first_name.trim(),value.last_name.trim()].filter(Boolean).join(' ')

export default function RepertoireFields({student, value, changed, materials, addMaterial, onWorkSelected}: {
    student: string; value: RepertoireDraft; changed: (v: RepertoireDraft) => void; materials: Material[]; addMaterial: (m: Material) => void; onWorkSelected?: (w: RepertoireWork) => void
}) {
    const t = useTranslations('Repertoire')
    const [creators,setCreators] = useState<RepertoireCreator[]>([])
    const [works,setWorks] = useState<RepertoireWork[]>([])
    const [creatorId,setCreatorId] = useState('')
    const [suggested,setSuggested] = useState<Material[]>([])
    const [failed,setFailed] = useState(false)
    const name = repertoireName(value)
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
    const selectCreator = (c: RepertoireCreator) => {setCreatorId(c.id);changed({...value,kind:c.kind,first_name:c.first_name,last_name:c.last_name,group_name:c.group_name})}
    const selectWork = (w: RepertoireWork) => {setCreatorId(w.creator.id);changed({kind:w.creator.kind,first_name:w.creator.first_name,last_name:w.creator.last_name,group_name:w.creator.group_name,title:w.title});onWorkSelected?.(w)}
    const edit = (field: keyof RepertoireDraft, text: string) => {if(field!=='title')setCreatorId('');changed({...value,[field]:text})}
    return <section className="space-y-3 rounded-design-group border border-border p-3">
        <label className="grid gap-1 text-sm font-medium">{t('creatorType')}<select className={control} value={value.kind} onChange={e=>{setCreatorId('');changed({...blankRepertoire,kind:e.target.value as RepertoireDraft['kind'],title:value.title})}}><option value="person">{t('person')}</option><option value="group">{t('group')}</option></select></label>
        {value.kind==='person'?<div className="grid grid-cols-2 gap-2"><label className="grid gap-1 text-sm">{t('firstName')}<input className={control} maxLength={100} value={value.first_name} onChange={e=>edit('first_name',e.target.value)}/></label><label className="grid gap-1 text-sm">{t('lastName')}<input className={control} maxLength={100} value={value.last_name} onChange={e=>edit('last_name',e.target.value)}/></label></div>:<label className="grid gap-1 text-sm">{t('groupName')}<input className={control} maxLength={200} value={value.group_name} onChange={e=>edit('group_name',e.target.value)}/></label>}
        {creators.length>0&&<label className="grid gap-1 text-sm">{t('knownCreators')}<select className={control} value="" onChange={e=>{const c=creators.find(c=>c.id===e.target.value);if(c)selectCreator(c)}}><option value="">{t('choose')}</option>{creators.map(c=><option key={c.id} value={c.id}>{c.display_name}</option>)}</select></label>}
        <label className="grid gap-1 text-sm">{t('workTitle')}<input className={control} required maxLength={200} value={value.title} onChange={e=>edit('title',e.target.value)}/></label>
        {works.length>0&&<label className="grid gap-1 text-sm">{t('knownWorks')}<select className={control} value="" onChange={e=>{const w=works.find(w=>w.id===e.target.value);if(w)selectWork(w)}}><option value="">{t('choose')}</option>{works.map(w=><option key={w.id} value={w.id}>{w.creator.display_name} – {w.title}</option>)}</select></label>}
        {suggested.length>0&&<div className="space-y-1"><p className="font-medium text-sm">{t('materials')}</p>{suggested.map(m=><button type="button" className={button+' w-full justify-start text-left'} key={m.id} disabled={materials.some(old=>old.id===m.id)} onClick={()=>addMaterial(m)}>+ {m.title}</button>)}</div>}
        {failed&&<p role="status" className="text-sm text-muted-foreground">{t('failed')}</p>}
    </section>
}
