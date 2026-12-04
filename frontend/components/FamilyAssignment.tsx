'use client'
import { useEffect, useEffectEvent, useState } from 'react'
import { useTranslations } from 'next-intl'
import api from '@/services/api'
import { Button } from '@/components/ui/button'
import { toast } from 'react-hot-toast'

export default function FamilyAssignment({studentId, familyId, onSaved}: {studentId:string; familyId:string|null; onSaved:(id:string|null,name:string|null)=>void}) {
    const t = useTranslations('FamilyManagement')
    const studentT = useTranslations('StudentAdd')
    const notifyLoadError = useEffectEvent(() => toast.error(studentT('familyLoadFailed')))
    const [families,setFamilies] = useState<{id:string;display_name:string}[]>([])
    const [value,setValue] = useState(familyId || '')
    const [saving,setSaving] = useState(false)
    const [loaded,setLoaded] = useState(false)
    useEffect(()=>{setValue(familyId||'')},[familyId])
    useEffect(()=>{api.get('/students/families/').then(({data})=>{setFamilies(data.results||data);setLoaded(true)}).catch(()=>notifyLoadError())},[])
    const save = async ()=>{
        setSaving(true)
        try {
            await api.patch('/students/'+studentId+'/', {family:value||null})
            onSaved(value||null,families.find(f=>f.id===value)?.display_name||null)
            toast.success(t('assignmentSaved'))
        } catch(e:any) {toast.error(e?.response?.data?.family?.[0]||t('assignmentFailed'))}
        finally {setSaving(false)}
    }
    return <div className="rounded-design-control border border-border bg-card p-4 flex flex-wrap gap-3 items-end">
        <label className="flex-1 min-w-[200px] text-sm font-semibold space-y-1"><span>{studentT('familyMembership')}</span>
            <select disabled={!loaded||saving} className="block w-full rounded-design-control border border-border p-2" value={value} onChange={e=>setValue(e.target.value)}>
                <option value="">{studentT('noFamily')}</option>{families.map(f=><option key={f.id} value={f.id}>{f.display_name}</option>)}
            </select>
        </label>
        <Button disabled={!loaded||saving||value===(familyId||'')} onClick={()=>void save()}>{t('saveAssignment')}</Button>
    </div>
}
