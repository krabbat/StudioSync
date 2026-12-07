'use client'

import {useEffect,useMemo,useState} from 'react'
import {useLocale,useTranslations} from 'next-intl'
import Link from 'next/link'
import {ArrowDown,ArrowUp,ArrowUpDown,CheckCircle2,ChevronLeft,EyeOff,Eye,Loader2,Search} from 'lucide-react'
import {Button} from '@/components/ui/button'
import {PageHeading,PageAction,WorkspacePanel,WorkspaceInput,WorkspaceSelect,WorkspaceTable} from '@/components/ui/workspace'
import {useUser} from '@/contexts/UserContext'
import api from '@/services/api'

type Calendar={url:string;name:string;color:string}
type Pupil={id:string;name:string;active:boolean;address:string}
type Row={id:string;token:string;title:string;first_name:string;last_name:string;first_date:string;last_date:string;lesson_count:number;address:string;other_addresses:string;instrument:string;hint:string;target:string;imported:boolean;partial:boolean;selected:boolean;edited?:boolean;error?:string}
type Sort='name'|'first_date'|'last_date'|'lesson_count'
const endpoint='/core/calendar/icloud/alumni-import/'
const field='w-full min-w-0 rounded-design-control border border-border bg-card px-2 py-2 text-sm text-foreground focus:border-primary focus:outline-none'

function errorText(error:unknown,fallback:string){
 const data=(error as {response?:{data?:{detail?:unknown;non_field_errors?:unknown}}})?.response?.data
 const detail=data?.detail??data?.non_field_errors
 if(typeof detail==='string')return detail
 if(Array.isArray(detail)&&typeof detail[0]==='string')return detail[0]
 return fallback
}

export default function AlumniImportPage(){
 const t=useTranslations('AlumniImport'),locale=useLocale(),{currentUser}=useUser()
 const [calendars,setCalendars]=useState<Calendar[]>([]),[students,setStudents]=useState<Pupil[]>([])
 const [calendar,setCalendar]=useState(''),[from,setFrom]=useState('2012-01-01')
 const [rows,setRows]=useState<Row[]>([]),[search,setSearch]=useState('')
 const [hidden,setHidden]=useState<Set<string>>(()=>new Set())
 const [showHidden,setShowHidden]=useState(false)
 const storageKey=currentUser?.id?'studiosync:alumni-hidden:v1:'+currentUser.id:''
 useEffect(()=>{
  let saved:unknown=[]
  try{if(storageKey)saved=JSON.parse(window.localStorage.getItem(storageKey)||'[]')}catch{}
  setHidden(new Set(Array.isArray(saved)?saved.filter((id):id is string=>typeof id==='string'&&/^[a-f0-9]{64}$/.test(id)):[]))
  setShowHidden(false)
 },[storageKey])
 function toggleHidden(id:string){
  const next=new Set(hidden)
  if(next.has(id))next.delete(id)
  else {
   next.add(id)
   setRows(old=>old.map(r=>r.id===id?{...r,selected:false}:r))
  }
  setHidden(next)
  try{if(storageKey)window.localStorage.setItem(storageKey,JSON.stringify([...next]))}catch{}
 }
 const hiddenCount=rows.filter(r=>hidden.has(r.id)).length
 const [sort,setSort]=useState<{key:Sort;asc:boolean}>({key:'name',asc:true})
 const [loading,setLoading]=useState(true),[querying,setQuerying]=useState(false),[saving,setSaving]=useState(false)
 const [queried,setQueried]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('')
 const busy=loading||querying||saving
 const collator=useMemo(()=>new Intl.Collator(locale,{sensitivity:'base',numeric:true}),[locale])
 useEffect(()=>{
  if(currentUser?.role!=='admin')return
  let alive=true
  setLoading(true);setError('')
  api.get(endpoint).then(({data})=>{
   if(!alive)return
   setCalendars(data.calendars);setStudents(data.students)
   // Calendar names and colors are hints, not permission to choose a private calendar.
   if(data.calendars.length===1)setCalendar(data.calendars[0].url)
  }).catch(e=>{if(alive)setError(errorText(e,t('loadError')))}).finally(()=>{if(alive)setLoading(false)})
  return()=>{alive=false}
 },[currentUser?.id,currentUser?.role,t])
 const visible=useMemo(()=>rows.filter(r=>(showHidden||!hidden.has(r.id))&&[r.title,r.first_name,r.last_name,r.address].join(' ').toLocaleLowerCase(locale).includes(search.trim().toLocaleLowerCase(locale))).sort((a,b)=>{
  const key=sort.key
  const compare=key==='lesson_count'?a.lesson_count-b.lesson_count:key==='name'?collator.compare(a.last_name||a.first_name||a.title,b.last_name||b.first_name||b.title)||collator.compare(a.first_name,b.first_name):collator.compare(a[key],b[key])
  return (sort.asc?1:-1)*compare
 }),[rows,search,sort,collator,locale,hidden,showHidden])
 const picked=rows.filter(r=>r.selected&&!r.imported&&!r.partial&&!hidden.has(r.id))
 const unsaved=rows.some(r=>!r.imported&&(r.selected||r.edited))
 useEffect(()=>{
  if(!unsaved)return
  const warn=(e:BeforeUnloadEvent)=>{e.preventDefault();e.returnValue=''}
  window.addEventListener('beforeunload',warn);return()=>window.removeEventListener('beforeunload',warn)
 },[unsaved])
 const update=(id:string,patch:Partial<Row>)=>setRows(old=>old.map(r=>r.id===id?{...r,...patch,edited:!patch.imported}:r))
 const toggleSort=(key:Sort)=>setSort(old=>({key,asc:old.key===key?!old.asc:true}))
 const SortHead=({name,label}:{name:Sort;label:string})=><button type="button" className="inline-flex items-center gap-1 whitespace-nowrap" onClick={()=>toggleSort(name)}>{label}{sort.key===name?(sort.asc?<ArrowUp size={14}/>:<ArrowDown size={14}/>):<ArrowUpDown size={14}/>}</button>
 async function query(){
  if(!calendar||!from||busy)return
  if(unsaved&&!window.confirm(t('discard')))return
  setQuerying(true);setError('');setNotice('')
  try{
   const {data}=await api.post(endpoint,{action:'preview',calendar,from_date:from},{timeout:180000})
   setRows(data.rows.map((r:Omit<Row,'selected'>)=>({...r,selected:false})));setStudents(data.students);setQueried(true)
  }catch(e){setError(errorText(e,t('queryError')))}finally{setQuerying(false)}
 }
 async function transfer(){
  if(!picked.length||busy||!window.confirm(t('confirm',{count:picked.length})))return
  setSaving(true);setError('');setNotice('')
  let count=0
  for(const r of picked){
   try{
    const {data}=await api.post(endpoint,{action:'import',token:r.token,target:r.target||null,first_name:r.first_name,last_name:r.last_name,first_date:r.first_date,last_date:r.last_date,lesson_count:r.lesson_count,address:r.address,instrument:r.instrument})
    update(r.id,{imported:true,selected:false,target:data.student_id,error:undefined});setStudents(data.students);count++
   }catch(e){update(r.id,{error:errorText(e,t('importError'))})}
  }
  setNotice(t('result',{done:count,total:picked.length}));setSaving(false)
 }
 if(!currentUser)return null
 if(currentUser.role!=='admin')return <p role="alert">{t('forbidden')}</p>
 return <div className="w-full min-w-0 space-y-4 pb-8">
  <PageHeading title={<span className="flex items-center gap-2"><Link href="/dashboard/settings" onClick={e=>{if(unsaved&&!window.confirm(t('discard')))e.preventDefault()}} aria-label={t('back')} className="rounded-design-control p-2 hover:bg-muted"><ChevronLeft size={20}/></Link>{t('title')}</span>}/>
  <WorkspacePanel className="p-4 space-y-3">
   <div className="flex flex-wrap items-end gap-3">
    <label className="space-y-1 min-w-0"><span className="block text-xs font-medium text-muted-foreground">{t('from')}</span><WorkspaceInput type="date" value={from} disabled={busy} onChange={e=>setFrom(e.target.value)} className="max-w-[12rem]"/></label>
    <label className="space-y-1 flex-1 min-w-[14rem] max-w-lg"><span className="block text-xs font-medium text-muted-foreground">{t('calendar')}</span><div className="flex items-center gap-2">{calendars.find(c=>c.url===calendar)?.color&&<span className="size-4 shrink-0 rounded-full border border-border" style={{backgroundColor:calendars.find(c=>c.url===calendar)?.color}}/>}<WorkspaceSelect className="w-full" value={calendar} disabled={busy} onChange={e=>setCalendar(e.target.value)}><option value="">{t('chooseCalendar')}</option>{calendars.map(c=><option key={c.url} value={c.url}>{c.name}{c.color?' ('+c.color+')':''}</option>)}</WorkspaceSelect></div></label>
    <PageAction onClick={()=>void query()} disabled={busy||!calendar||!from}>{querying?<Loader2 size={16} className="animate-spin"/>:<Search size={16}/>} {t('query')}</PageAction>
   </div>
   <p className="text-sm text-muted-foreground">{t('filterNote')}</p>
   {loading&&<p className="text-sm text-muted-foreground">{t('loading')}</p>}
   {error&&<p role="alert" className="text-sm text-error">{error}</p>}
  </WorkspacePanel>
  {queried&&<WorkspacePanel className="space-y-3 p-3">
   <div className="flex flex-wrap items-center justify-between gap-3">
    <h2 className="font-bold">{t('results',{count:showHidden?rows.length:rows.length-hiddenCount})}</h2>
    <label className="flex items-center gap-2 text-sm text-muted-foreground"><input type="checkbox" className="size-4 accent-primary" checked={showHidden} onChange={e=>setShowHidden(e.target.checked)} disabled={busy}/>{t('showHidden',{count:hiddenCount})}</label>
    <WorkspaceInput type="search" value={search} onChange={e=>setSearch(e.target.value)} placeholder={t('search')} className="max-w-xs"/>
    <PageAction onClick={()=>void transfer()} disabled={busy||!picked.length}>{saving&&<Loader2 size={16} className="animate-spin"/>}{t('transfer',{count:picked.length})}</PageAction>
   </div>
   {notice&&<p role="status" className="text-sm text-muted-foreground">{notice}</p>}
   <div className="overflow-x-auto">
    <WorkspaceTable className="w-full min-w-[920px] text-sm">
     <thead><tr className="text-left text-muted-foreground"><th className="p-2"><SortHead name="name" label={t('name')}/></th><th className="p-2"><SortHead name="first_date" label={t('first')}/></th><th className="p-2"><SortHead name="last_date" label={t('last')}/></th><th className="p-2"><SortHead name="lesson_count" label={t('count')}/></th><th className="p-2">{t('address')}</th><th className="p-2">{t('addTo')}</th><th className="p-2 text-center">{t('select')}</th><th className="p-2 w-12"><span className="sr-only">{t('hide')}</span></th></tr></thead>
     <tbody>{visible.map(r=>{
      const isHidden=hidden.has(r.id)
      const locked=busy||r.imported||r.partial||isHidden
      const target=students.find(s=>s.id===r.target)
      return <tr key={r.id} className={'align-top border-t border-border'+(isHidden?' opacity-60':'')}>
       <td className="p-2 min-w-[145px]"><div className="space-y-1"><input aria-label={t('firstName')} placeholder={t('firstName')} className={field} maxLength={100} disabled={locked||!!r.target} value={r.first_name} onChange={e=>update(r.id,{first_name:e.target.value})}/><input aria-label={t('lastName')} placeholder={t('lastName')} className={field} maxLength={100} disabled={locked||!!r.target} value={r.last_name} onChange={e=>update(r.id,{last_name:e.target.value})}/><p className="text-xs text-muted-foreground break-words">{r.title}</p>{r.hint&&<p className="text-xs text-muted-foreground">{r.hint}</p>}</div></td>
       <td className="p-2 min-w-[120px]"><input aria-label={t('first')} type="date" className={field} disabled={locked} value={r.first_date} onChange={e=>update(r.id,{first_date:e.target.value})}/></td>
       <td className="p-2 min-w-[120px]"><input aria-label={t('last')} type="date" className={field} disabled={locked} value={r.last_date} onChange={e=>update(r.id,{last_date:e.target.value})}/></td>
       <td className="p-2 w-24"><input aria-label={t('count')} type="number" min={0} max={999999} step={1} className={field} disabled={locked} value={r.lesson_count} onChange={e=>update(r.id,{lesson_count:Math.max(0,Math.min(999999,Math.trunc(Number(e.target.value)||0)))})}/></td>
       <td className="p-2 min-w-[160px]"><textarea aria-label={t('address')} className={field} rows={2} maxLength={500} disabled={locked} value={r.address} onChange={e=>update(r.id,{address:e.target.value})}/>{r.other_addresses&&<p className="text-xs text-muted-foreground break-words">{t('otherAddresses')}: {r.other_addresses}</p>}</td>
       <td className="p-2 min-w-[155px]"><select aria-label={t('addTo')} className={field} disabled={locked} value={r.target} onChange={e=>update(r.id,{target:e.target.value})}><option value="">{t('new')}</option>{students.map(s=><option value={s.id} key={s.id}>{s.name} ({s.active?t('active'):t('inactive')})</option>)}</select>{target&&<><p className="text-xs text-muted-foreground">{target.active?t('keepActive'):t('keepInactive')}</p>{target.address&&<p className="text-xs text-muted-foreground break-words">{t('existingAddress')}: {target.address}</p>}</>}</td>
       <td className="p-2 text-center">{r.imported?<span className="inline-flex flex-col items-center text-success"><CheckCircle2 size={22}/><span className="text-xs">{t('imported')}</span></span>:r.partial?<span className="text-xs text-muted-foreground">{t('partial')}</span>:<input type="checkbox" className="size-5 accent-primary" aria-label={t('select')+' '+r.title} disabled={locked} checked={r.selected} onChange={e=>update(r.id,{selected:e.target.checked,error:undefined})}/>}
       {r.error&&<p role="alert" className="mt-1 text-xs text-error">{r.error}</p>}</td>
       <td className="p-2 text-center"><button type="button" className="inline-flex size-9 items-center justify-center rounded-design-control text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-40" aria-label={t(isHidden?'restore':'hide')+' '+r.title} title={t(isHidden?'restore':'hide')} disabled={busy} onClick={()=>toggleHidden(r.id)}>{isHidden?<Eye size={18}/>:<EyeOff size={18}/>}</button></td>
      </tr>
     })}</tbody>
    </WorkspaceTable>
   </div>
   {!visible.length&&<p className="p-3 text-sm text-muted-foreground">{t('empty')}</p>}
   <p className="text-xs text-muted-foreground">{t('reviewNote')}</p>
  </WorkspacePanel>}
 </div>
}
