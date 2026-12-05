'use client'
import {useEffect,useState} from 'react'
import {useTranslations} from 'next-intl'
import api from '@/services/api'
import {Button} from '@/components/ui/button'

export default function StudentMailGrant({studentId,referenceForm=false}:{studentId:string;referenceForm?:boolean}) {
    const t=useTranslations('StudentMail')
    const [address,setAddress]=useState('')
    const [saved,setSaved]=useState('')
    const [candidates,setCandidates]=useState<string[]>([])
    const [ready,setReady]=useState(false)
    const [busy,setBusy]=useState(false)
    const [error,setError]=useState(false)
    const url='/core/student-mail-grants/'+studentId+'/'
    useEffect(()=>{
        let active=true
        setReady(false);setError(false)
        api.get(url).then(({data})=>{if(active){setAddress(data.address);setSaved(data.address);setCandidates(data.candidates);setReady(true)}}).catch(()=>{if(active)setError(true)})
        return ()=>{active=false}
    },[url])
    async function save(next:string){
        if(busy||(!next&&!saved)||!window.confirm(t(next?'confirmGrant':'confirmRevoke')))return
        setBusy(true);setError(false)
        try{await api.put(url,{address:next,confirmed:true});setAddress(next);setSaved(next)}
        catch{setError(true)}finally{setBusy(false)}
    }
    return <div className={referenceForm?"mb-5 rounded-design-control border border-border bg-muted p-6 space-y-4":"mb-5 rounded-design-group border border-border bg-muted p-4 space-y-2"}>
        <h3 className="font-bold text-sm">{t('grantTitle')}</h3>
        <p className="text-sm text-secondary-foreground">{t('grantHint')}</p>
        {ready&&<div className="flex flex-wrap gap-2 items-center">
            <select aria-label={t('personalAddress')} className="rounded-design-control border bg-card px-3 py-2 text-sm min-w-0" value={address} onChange={e=>setAddress(e.target.value)}>
                <option value="">{t('chooseAddress')}</option>
                {[...new Set([...(saved?[saved]:[]),...candidates])].map(a=><option key={a} value={a}>{a}</option>)}
            </select>
            <Button size="sm" disabled={busy||!address||address===saved||!candidates.includes(address)} onClick={()=>save(address)}>{t('grant')}</Button>
            {saved&&<Button size="sm" variant="ghost" disabled={busy} onClick={()=>save('')}>{t('revoke')}</Button>}
        </div>}
        {error&&<p role="alert" className="text-sm text-error">{t('error')}</p>}
    </div>
}
