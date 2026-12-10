'use client'

import {useEffect,useState} from 'react'
import {useTranslations} from 'next-intl'
import {Server,CheckCircle2} from 'lucide-react'
import api from '@/services/api'
import {useUser} from '@/contexts/UserContext'
import {BackLink} from '@/components/ui/back-navigation'
import {PageHeading,PageAction,WorkspacePanel,WorkspaceInput} from '@/components/ui/workspace'
import {errorCode} from '../../resources/LinkLibraryDialogs'
import {parseStorageConfig,type Config} from './storageConfig.mjs'

const endpoint='/resources/link-library/storage/'
const initial:Config={name:'Manitu',host:'',port:23,username:'',fingerprint:'',root:'',gateway:'',quota_gb:40}
const label='block min-w-0 space-y-1 text-sm font-medium'
export default function MediaStoragePage(){
 const t=useTranslations('MediaStorage'),common=useTranslations('LinkLibrary'),{currentUser}=useUser()
 const [draft,setDraft]=useState<Config>(initial),[password,setPassword]=useState(''),[secret,setSecret]=useState('')
 const [loading,setLoading]=useState(true),[loaded,setLoaded]=useState(false),[busy,setBusy]=useState(false),[saved,setSaved]=useState(false),[dirty,setDirty]=useState(false),[connected,setConnected]=useState(false),[error,setError]=useState(''),[reload,setReload]=useState(0)
 const admin=currentUser?.role==='admin'
 useEffect(()=>{if(!admin)return;const abort=new AbortController();setLoading(true);setLoaded(false);setError('');api.get<unknown>(endpoint,{signal:abort.signal}).then(({data})=>{if(!abort.signal.aborted){const config=parseStorageConfig(data);setDraft(config??initial);setSaved(config!==null);setDirty(false);setConnected(false);setLoaded(true)}}).catch(()=>{if(!abort.signal.aborted)setError('requestFailed')}).finally(()=>{if(!abort.signal.aborted)setLoading(false)});return()=>abort.abort()},[admin,reload])
 const update=<K extends keyof Config,>(key:K,value:Config[K])=>{setDraft(old=>({...old,[key]:value}));setDirty(true);setConnected(false)}
 const ready=!!(loaded&&draft.name.trim()&&draft.host.trim()&&draft.username.trim()&&draft.fingerprint.trim()&&draft.root.trim()&&draft.gateway.trim()&&draft.port>=1&&draft.port<=65535&&draft.quota_gb>=1&&(password||draft.password_set)&&(secret||draft.gateway_secret_set))
 async function save(){setBusy(true);setError('');setConnected(false);try{
 const {name,host,port,username,fingerprint,root,gateway,quota_gb}=draft
 const {data}=await api.put<Config>(endpoint,{name,host,port,username,fingerprint,root,gateway,quota_gb,...(password?{password}:{}),...(secret?{gateway_secret:secret}:{})})
 const config=parseStorageConfig(data);if(!config)throw new TypeError('Missing saved storage configuration')
 setDraft(config);setPassword('');setSecret('');setSaved(true);setDirty(false)
 }catch(e){setError(errorCode(e))}finally{setBusy(false)}}
 async function test(){setBusy(true);setError('');setConnected(false);try{await api.post(endpoint+'test/',{});setConnected(true)}catch(e){setError(errorCode(e))}finally{setBusy(false)}}
 if(!currentUser)return null
 if(!admin)return <div className="p-4 text-sm text-muted-foreground">{t('adminOnly')}</div>
 return <div className="mx-auto max-w-4xl min-w-0 space-y-3 px-4 pb-6 pt-4">
  <BackLink href="/dashboard/settings/">{t('back')}</BackLink>
  <PageHeading title={t('title')} description={t('description')}/>
  <WorkspacePanel className="overflow-hidden">
   <div className="teaching-panel-header teaching-panel-header-top flex items-center gap-2 px-4 py-3"><Server size={18}/><h2 className="font-bold text-sm">{t('sftp')}</h2></div>
   {loading?<p className="p-4 text-sm text-muted-foreground">{t('loading')}</p>:<div className="space-y-4 p-4">
    <label className={label}>{t('name')}<WorkspaceInput className="block w-full" value={draft.name} onChange={e=>update('name',e.target.value)}/></label>
    <div className="grid grid-cols-2 gap-3">
     <label className={label}>{t('host')}<WorkspaceInput className="block w-full" value={draft.host} onChange={e=>update('host',e.target.value)} autoComplete="off"/></label>
     <label className={label}>{t('port')}<WorkspaceInput className="block w-full" type="number" min={1} max={65535} value={draft.port||''} onChange={e=>update('port',Number(e.target.value))}/></label>
     <label className={label}>{t('username')}<WorkspaceInput className="block w-full" value={draft.username} onChange={e=>update('username',e.target.value)} autoComplete="off"/></label>
     <label className={label}>{t('password')}<WorkspaceInput className="block w-full" type="password" autoComplete="new-password" value={password} placeholder={draft.password_set?t('secretSaved'):''} onChange={e=>{setPassword(e.target.value);setDirty(true);setConnected(false)}}/></label>
    </div>
    <label className={label}>{t('fingerprint')}<WorkspaceInput className="block w-full" value={draft.fingerprint} placeholder="SHA256:…" onChange={e=>update('fingerprint',e.target.value)}/><span className="text-xs font-normal text-muted-foreground">{t('fingerprintHint')}</span></label>
    <label className={label}>{t('root')}<WorkspaceInput className="block w-full" value={draft.root} onChange={e=>update('root',e.target.value)}/><span className="text-xs font-normal text-muted-foreground">{t('rootHint')}</span></label>
    <div className="teaching-panel-header -mx-4 px-4 py-2 text-sm font-bold">{t('playback')}</div>
    <label className={label}>{t('gateway')}<WorkspaceInput type="url" className="block w-full" value={draft.gateway} placeholder="https://media.example.org/media.php" onChange={e=>update('gateway',e.target.value)}/></label>
    <label className={label}>{t('gatewaySecret')}<WorkspaceInput className="block w-full" type="password" autoComplete="new-password" value={secret} placeholder={draft.gateway_secret_set?t('secretSaved'):''} onChange={e=>{setSecret(e.target.value);setDirty(true);setConnected(false)}}/><span className="text-xs font-normal text-muted-foreground">{t('gatewayHint')}</span></label>
    <label className={label}>{t('quota')}<WorkspaceInput className="block w-full" type="number" min={1} max={100000} value={draft.quota_gb||''} onChange={e=>update('quota_gb',Number(e.target.value))}/><span className="text-xs font-normal text-muted-foreground">{t('quotaHint')}</span></label>
    {error&&<div role="alert" className="flex items-center gap-2 text-sm text-error">{common(error)}<PageAction variant="outline" onClick={()=>setReload(i=>i+1)}>{common('retry')}</PageAction></div>}
    {connected&&<p role="status" className="flex items-center gap-2 text-sm text-success"><CheckCircle2 size={16}/>{t('connected')}</p>}
    {saved&&!dirty&&!connected&&<p role="status" className="text-sm text-muted-foreground">{t('saved')}</p>}
    <div className="flex flex-wrap justify-end gap-2"><PageAction variant="outline" disabled={!loaded||!saved||dirty||busy} onClick={test}>{t('test')}</PageAction><PageAction disabled={!ready||busy} onClick={save}>{common('save')}</PageAction></div>
   </div>}
  </WorkspacePanel>
 </div>
}
