'use client'

import { ClearableSearchInput } from '@/components/ui/search-input'
import { BackLink } from '@/components/ui/back-navigation'
import {useEffect,useMemo,useRef,useState} from 'react'
import {useLocale,useTranslations} from 'next-intl'
import {ArrowDown,ArrowUp,ArrowUpDown,CheckCircle2,EyeOff,Eye,Loader2,Save,Search} from 'lucide-react'
import {PageHeading,PageAction,WorkspacePanel,WorkspaceInput,WorkspaceSelect,WorkspaceTable} from '@/components/ui/workspace'
import {useUser} from '@/contexts/UserContext'
import api from '@/services/api'

type Calendar={url:string;name:string;color:string}
type Pupil={id:string;name:string;active:boolean;address:string}
type Row={id:string;token:string;title:string;first_name:string;last_name:string;first_date:string;last_date:string;lesson_count:number;address:string;other_addresses:string;instrument:string;hint:string;target:string;imported:boolean;partial:boolean;selected:boolean;edited?:boolean;error?:string}
type Sort='first_name'|'last_name'|'first_date'|'last_date'|'lesson_count'|'address'|'target'|'selected'|'hidden'
type Scope={calendar:string;from_date:string}
type Draft={state:Scope&{rows:Row[];hidden:string[];search:string;sort_key:Sort;sort_asc:boolean;show_hidden:boolean;scroll_top:number};revision:number;updated_at:string}
const endpoint='/core/calendar/icloud/alumni-import/'
const field='workspace-control w-full min-w-0 px-2 py-1.5'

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
 const [scope,setScope]=useState<Scope|null>(null)
 const [draftSaving,setDraftSaving]=useState(false),[draftError,setDraftError]=useState('')
 const [savedAt,setSavedAt]=useState(''),[revision,setRevision]=useState(0)
 const [version,setVersion]=useState(0),[savedVersion,setSavedVersion]=useState(0)
 const [draftReady,setDraftReady]=useState(false)
 const savingRef=useRef(false),pageRef=useRef<HTMLDivElement>(null),restoreScroll=useRef<number|null>(null)
 const storageKey=currentUser?.id?'studiosync:alumni-hidden:v1:'+currentUser.id:''
 const dirty=()=>setVersion(v=>v+1)
 const unsaved=version!==savedVersion
 function toggleHidden(id:string){
  const next=new Set(hidden)
  if(next.has(id))next.delete(id)
  else {
   next.add(id)
   setRows(old=>old.map(r=>r.id===id?{...r,selected:false}:r))
  }
  setHidden(next);dirty()
 }
 const hiddenCount=rows.filter(r=>hidden.has(r.id)).length
 const [sort,setSort]=useState<{key:Sort;asc:boolean}>({key:'last_name',asc:true})
 const [loading,setLoading]=useState(true),[querying,setQuerying]=useState(false),[saving,setSaving]=useState(false)
 const [queried,setQueried]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('')
 const [repairing,setRepairing]=useState(false),[repairNotice,setRepairNotice]=useState('')
 const busy=loading||querying||saving||repairing
 const blocked=busy||draftSaving||!draftReady
 const collator=useMemo(()=>new Intl.Collator(locale,{sensitivity:'base',numeric:true}),[locale])
 useEffect(()=>{
  if(currentUser?.role!=='admin')return
  let alive=true
  setLoading(true);setError('');setDraftError('');setDraftReady(false)
  const load=async()=>{
   try{
    const {data}=await api.get(endpoint,{params:{draft:1}})
    if(!alive)return
    setStudents(data.students)
    const draft:Draft|null=data.draft
    if(draft){
     const d=draft.state
     setRows(d.rows);setHidden(new Set(d.hidden));setSearch(d.search);setShowHidden(d.show_hidden)
     setSort({key:d.sort_key,asc:d.sort_asc});setCalendar(d.calendar);setFrom(d.from_date)
     setScope({calendar:d.calendar,from_date:d.from_date});setQueried(true)
     setRevision(draft.revision);setSavedAt(draft.updated_at)
     restoreScroll.current=d.scroll_top
    }else{
     let saved:unknown=[]
     try{if(storageKey)saved=JSON.parse(window.localStorage.getItem(storageKey)||'[]')}catch{}
     setHidden(new Set(Array.isArray(saved)?saved.filter((id):id is string=>typeof id==='string'&&/^[a-f0-9]{64}$/.test(id)):[]))
    }
    setDraftReady(true);setLoading(false)
    try{
     const {data:calendarData}=await api.get(endpoint)
     if(!alive)return
     setCalendars(calendarData.calendars)
     if(!draft&&calendarData.calendars.length===1)setCalendar(calendarData.calendars[0].url)
    }catch(e){if(alive)setError(errorText(e,t('loadError')))}
   }catch(e){if(alive)setDraftError(errorText(e,t('draftLoadError')))}
   finally{if(alive)setLoading(false)}
  }
  void load()
  return()=>{alive=false}
 },[currentUser?.id,currentUser?.role])
 useEffect(()=>{
  if(!queried||loading||restoreScroll.current===null)return
  const top=restoreScroll.current;restoreScroll.current=null
  const id=requestAnimationFrame(()=>{const main=pageRef.current?.closest('main');if(main)main.scrollTop=top})
  return()=>cancelAnimationFrame(id)
 },[queried,loading])
 const targetNames=useMemo(()=>new Map(students.map(s=>[s.id,s.name])),[students])
 const visible=useMemo(()=>rows.filter(r=>(showHidden||!hidden.has(r.id))&&[r.title,r.first_name,r.last_name,r.address].join(' ').toLocaleLowerCase(locale).includes(search.trim().toLocaleLowerCase(locale))).sort((a,b)=>{
  const key=sort.key
  const compare=key==='lesson_count'?a.lesson_count-b.lesson_count:
   key==='selected'?Number(a.imported?2:a.partial?3:a.selected?1:0)-Number(b.imported?2:b.partial?3:b.selected?1:0):
   key==='hidden'?Number(hidden.has(a.id))-Number(hidden.has(b.id)):
   key==='target'?collator.compare(targetNames.get(a.target)||t('new'),targetNames.get(b.target)||t('new')):
   collator.compare(a[key],b[key])
  return (sort.asc?1:-1)*compare||collator.compare(a.last_name,b.last_name)||collator.compare(a.first_name,b.first_name)||a.id.localeCompare(b.id)
 }),[rows,search,sort,collator,locale,hidden,showHidden,targetNames,t])
 const picked=rows.filter(r=>r.selected&&!r.imported&&!r.partial&&!hidden.has(r.id))
 async function persist(){
  if(!scope||!draftReady||savingRef.current||busy)return false
  savingRef.current=true;setDraftSaving(true);setDraftError('')
  const snapshotVersion=version
  try{
   const {data}=await api.post(endpoint,{action:'save_draft',revision,...scope,rows,hidden:[...hidden],search,sort_key:sort.key,sort_asc:sort.asc,show_hidden:showHidden,scroll_top:Math.max(0,Math.round(pageRef.current?.closest('main')?.scrollTop||0))},{timeout:30000})
   setRevision(data.revision);setSavedAt(data.updated_at);setSavedVersion(snapshotVersion)
   return true
  }catch(e){setDraftError(errorText(e,t('draftSaveError')));return false}
  finally{savingRef.current=false;setDraftSaving(false)}
 }
 useEffect(()=>{
  if(!queried||!scope||!unsaved||blocked||draftError)return
  const timer=window.setTimeout(()=>void persist(),900)
  return()=>window.clearTimeout(timer)
 },[version,savedVersion,queried,scope,blocked,draftError,revision])
 useEffect(()=>{
  if(!unsaved)return
  const warn=(e:BeforeUnloadEvent)=>{e.preventDefault();e.returnValue=''}
  window.addEventListener('beforeunload',warn);return()=>window.removeEventListener('beforeunload',warn)
 },[unsaved])
 const update=(id:string,patch:Partial<Row>)=>{setRows(old=>old.map(r=>r.id===id?{...r,...patch,edited:!patch.imported}:r));dirty()}
 const toggleSort=(key:Sort)=>{setSort(old=>({key,asc:old.key===key?!old.asc:true}));dirty()}
 const SortHead=({name,label}:{name:Sort;label:string})=><button type="button" className="inline-flex max-w-full items-center gap-1 text-left" disabled={busy} onClick={()=>toggleSort(name)}>{label}{sort.key===name?(sort.asc?<ArrowUp size={14}/>:<ArrowDown size={14}/>):<ArrowUpDown size={14}/>}</button>
 async function query(){
  if(!calendar||!from||blocked)return
  if(queried&&!window.confirm(t('replaceDraft')))return
  setQuerying(true);setError('');setNotice('')
  try{
   const {data}=await api.post(endpoint,{action:'preview',calendar,from_date:from},{timeout:180000})
   setRows(data.rows.map((r:Omit<Row,'selected'>)=>({...r,selected:false})));setStudents(data.students);setScope({calendar,from_date:from});setQueried(true);setDraftError('');dirty()
  }catch(e){setError(errorText(e,t('queryError')))}finally{setQuerying(false)}
 }
 async function repairDates(){
  if(blocked)return
  setRepairing(true);setError('');setRepairNotice('')
  try{
   const {data}=await api.post(endpoint,{action:'repair_dates'},{timeout:120000})
   setRepairNotice(t('repairResult',{updated:data.updated,unchanged:data.unchanged,protected:data.protected}))
  }catch(e){setError(errorText(e,t('repairError')))}finally{setRepairing(false)}
 }
 async function transfer(){
  if(!picked.length||blocked||!window.confirm(t('confirm',{count:picked.length})))return
  setSaving(true);setError('');setNotice('')
  if(!await persist()){setSaving(false);return}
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
 return <div ref={pageRef} className="w-full min-w-0 space-y-4 pb-8">
  <PageHeading title={<span className="flex items-center gap-2"><BackLink href="/dashboard/settings" onClick={e=>{if(unsaved&&!window.confirm(t('discard')))e.preventDefault()}} aria-label={t('back')} iconOnly/>{t('title')}</span>}/>
  <WorkspacePanel className="p-4 space-y-3">
   <div className="flex flex-wrap items-end gap-3">
    <label className="space-y-1 min-w-0"><span className="block text-xs font-medium text-muted-foreground">{t('from')}</span><WorkspaceInput type="date" value={from} disabled={busy} onChange={e=>setFrom(e.target.value)} className="max-w-[12rem]"/></label>
    <label className="space-y-1 flex-1 min-w-[14rem] max-w-lg"><span className="block text-xs font-medium text-muted-foreground">{t('calendar')}</span><div className="flex items-center gap-2">{calendars.find(c=>c.url===calendar)?.color&&<span className="size-4 shrink-0 rounded-full border border-border" style={{backgroundColor:calendars.find(c=>c.url===calendar)?.color}}/>}<WorkspaceSelect className="w-full" value={calendar} disabled={busy} onChange={e=>setCalendar(e.target.value)}><option value="">{t('chooseCalendar')}</option>{calendars.map(c=><option key={c.url} value={c.url}>{c.name}{c.color?' ('+c.color+')':''}</option>)}</WorkspaceSelect></div></label>
    <PageAction onClick={()=>void query()} disabled={blocked||!calendar||!from}>{querying?<Loader2 size={16} className="animate-spin"/>:<Search size={16}/>} {t('query')}</PageAction>
    <PageAction variant="outline" onClick={()=>void repairDates()} disabled={blocked}>{repairing?<Loader2 size={16} className="animate-spin"/>:<CheckCircle2 size={16}/>} {t('repairDates')}</PageAction>
   </div>
   {repairNotice&&<p role="status" className="text-sm text-success">{repairNotice}</p>}
   <p className="text-sm text-muted-foreground">{t('filterNote')}</p>
   {loading&&<p className="text-sm text-muted-foreground">{t('loading')}</p>}
   {error&&<p role="alert" className="text-sm text-error">{error}</p>}
   {!queried&&draftError&&<p role="alert" className="text-sm text-error">{draftError}</p>}
  </WorkspacePanel>
  {queried&&<WorkspacePanel className="space-y-3 p-3">
   <div className="sticky top-0 z-10 flex flex-wrap items-center justify-between gap-3 bg-card py-2">
    <h2 className="font-bold">{t('results',{count:showHidden?rows.length:rows.length-hiddenCount})}</h2>
    <label className="flex items-center gap-2 text-sm text-muted-foreground"><input type="checkbox" className="size-4 accent-primary" checked={showHidden} onChange={e=>{setShowHidden(e.target.checked);dirty()}} disabled={busy}/>{t('showHidden',{count:hiddenCount})}</label>
    <ClearableSearchInput type="search" value={search} onChange={e=>{setSearch(e.target.value);dirty()}} placeholder={t('search')} className="workspace-control" onClear={()=>{setSearch('');dirty()}} wrapperClassName="max-w-xs"/>
    <div className="flex flex-wrap items-center justify-end gap-2"><PageAction variant="outline" onClick={()=>void persist()} disabled={blocked}>{draftSaving?<Loader2 size={16} className="animate-spin"/>:<Save size={16}/>} {t('saveDraft')}</PageAction>
    <PageAction onClick={()=>void transfer()} disabled={blocked||!picked.length}>{saving&&<Loader2 size={16} className="animate-spin"/>}{t('transfer',{count:picked.length})}</PageAction></div>
    <p role="status" className="w-full text-xs text-muted-foreground">{draftSaving?t('draftSaving'):unsaved?t('draftDirty'):savedAt?t('draftSaved',{time:new Date(savedAt).toLocaleString(locale)}):t('draftNotSaved')}</p>
    {draftError&&<p role="alert" className="w-full text-sm text-error">{draftError}</p>}
   </div>
   {notice&&<p role="status" className="text-sm text-muted-foreground">{notice}</p>}
   <div className="overflow-x-auto">
    <WorkspaceTable className="alumni-table w-full min-w-[1120px] table-fixed">
     <colgroup><col style={{width:'13%'}}/><col style={{width:'13%'}}/><col style={{width:'11%'}}/><col style={{width:'11%'}}/><col style={{width:'8%'}}/><col style={{width:'22%'}}/><col style={{width:'14%'}}/><col style={{width:'5%'}}/><col style={{width:'3%'}}/></colgroup>
     <thead><tr className="text-left text-muted-foreground">
      {([{key:'first_name',label:t('firstName')},{key:'last_name',label:t('lastName')},{key:'first_date',label:t('first')},{key:'last_date',label:t('last')},{key:'lesson_count',label:t('countShort')},{key:'address',label:t('address')},{key:'target',label:t('addTo')},{key:'selected',label:t('selectShort')},{key:'hidden',label:t('hiddenShort')} ] as {key:Sort;label:string}[]).map(h=><th key={h.key} className="px-1.5 py-3" aria-sort={sort.key===h.key?(sort.asc?'ascending':'descending'):'none'}><SortHead name={h.key} label={h.label}/></th>)}
     </tr></thead>
     <tbody>{visible.map(r=>{
      const isHidden=hidden.has(r.id)
      const locked=busy||r.imported||r.partial||isHidden
      const target=students.find(s=>s.id===r.target)
      return <tr key={r.id} className={'align-top hover:bg-accent/20'+(isHidden?' opacity-60':'')}>
       <td className="px-1.5 py-2"><input aria-label={t('firstName')} placeholder={t('firstName')} className={field} maxLength={100} disabled={locked||!!r.target} value={r.first_name} onChange={e=>update(r.id,{first_name:e.target.value})}/>{(r.title!==[r.first_name,r.last_name].filter(Boolean).join(' ')||r.hint)&&<p className="mt-1 text-xs text-muted-foreground break-words">{r.title!==[r.first_name,r.last_name].filter(Boolean).join(' ')?r.title:''}{r.hint&&<span className="block">{r.hint}</span>}</p>}</td>
       <td className="px-1.5 py-2"><input aria-label={t('lastName')} placeholder={t('lastName')} className={field} maxLength={100} disabled={locked||!!r.target} value={r.last_name} onChange={e=>update(r.id,{last_name:e.target.value})}/></td>
       <td className="px-1.5 py-2"><input aria-label={t('first')} type="date" className={field} disabled={locked} value={r.first_date} onChange={e=>update(r.id,{first_date:e.target.value})}/></td>
       <td className="px-1.5 py-2"><input aria-label={t('last')} type="date" className={field} disabled={locked} value={r.last_date} onChange={e=>update(r.id,{last_date:e.target.value})}/></td>
       <td className="px-1.5 py-2"><input aria-label={t('count')} type="number" min={0} max={999999} step={1} className={field} disabled={locked} value={r.lesson_count} onChange={e=>update(r.id,{lesson_count:Math.max(0,Math.min(999999,Math.trunc(Number(e.target.value)||0)))})}/></td>
       <td className="px-1.5 py-2"><textarea aria-label={t('address')} className={field} rows={1} maxLength={500} disabled={locked} value={r.address} onChange={e=>update(r.id,{address:e.target.value})}/>{r.other_addresses&&<p className="text-xs text-muted-foreground break-words">{t('otherAddresses')}: {r.other_addresses}</p>}</td>
       <td className="px-1.5 py-2"><select aria-label={t('addTo')} className={field} disabled={locked} value={r.target} onChange={e=>update(r.id,{target:e.target.value})}><option value="">{t('new')}</option>{students.map(s=><option value={s.id} key={s.id}>{s.name} ({s.active?t('active'):t('inactive')})</option>)}</select>{target&&<><p className="text-xs text-muted-foreground">{target.active?t('keepActive'):t('keepInactive')}</p>{target.address&&<p className="text-xs text-muted-foreground break-words">{t('existingAddress')}: {target.address}</p>}</>}</td>
       <td className="px-1 py-2 text-center">{r.imported?<span className="inline-flex flex-col items-center text-success"><CheckCircle2 size={22}/><span className="text-xs">{t('imported')}</span></span>:r.partial?<span className="text-xs text-muted-foreground">{t('partial')}</span>:<input type="checkbox" className="size-5 accent-primary" aria-label={t('select')+' '+r.title} disabled={locked} checked={r.selected} onChange={e=>update(r.id,{selected:e.target.checked,error:undefined})}/>}
       {r.error&&<p role="alert" className="mt-1 text-xs text-error">{r.error}</p>}</td>
       <td className="px-1 py-2 text-center"><button type="button" className="inline-flex size-9 items-center justify-center rounded-design-control text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-40" aria-label={t(isHidden?'restore':'hide')+' '+r.title} title={t(isHidden?'restore':'hide')} disabled={busy} onClick={()=>toggleHidden(r.id)}>{isHidden?<Eye size={18}/>:<EyeOff size={18}/>}</button></td>
      </tr>
     })}</tbody>
    </WorkspaceTable>
   </div>
   {!visible.length&&<p className="p-3 text-sm text-muted-foreground">{t('empty')}</p>}
   <p className="text-xs text-muted-foreground">{t('reviewNote')}</p>
  </WorkspacePanel>}
 </div>
}
