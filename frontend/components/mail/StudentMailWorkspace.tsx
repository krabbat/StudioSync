'use client'
import {useEffect,useRef,useState,Fragment,type CSSProperties} from 'react'
import {useLocale,useTranslations} from 'next-intl'
import {Archive,ChevronDown,Filter,Inbox,Mail,Menu,Paperclip,Pencil,RefreshCw,Search,Send,Trash2,X,ArrowLeft,Reply,Forward,Upload} from 'lucide-react'
import api from '@/services/api'
import {ClearableSearchInput} from '@/components/ui/search-input'

const FOLDERS=[{id:'inbox',icon:Inbox},{id:'sent',icon:Send},{id:'drafts',icon:Pencil},{id:'outbox',icon:Mail},{id:'archive',icon:Archive},{id:'spam',icon:Filter},{id:'trash',icon:Trash2}] as const
type Folder=typeof FOLDERS[number]['id']
type Attachment={id?:string;name:string}
type Message={id:string;folder:Folder;original_folder?:Folder;subject:string;date:string;from:string;to:string;preview:string;unread:boolean;internal:boolean;sender_id?:string;recipient_id?:string;has_attachment:boolean;body?:string;attachments?:Attachment[]}
type Recipient={id:string;name:string;address?:string;studio:string}
type Page={messages:Message[];counts:Record<Folder,number>;enabled:boolean;recipients:Recipient[];peer_enabled:boolean;admin:boolean}
type Draft={id?:string;recipient:string;subject:string;body:string;attachments:Attachment[];files:File[]}
const blank=(recipient=''):Draft=>({recipient,subject:'',body:'',attachments:[],files:[]})

export default function StudentMailWorkspace({family=false}:{family?:boolean}){
 const t=useTranslations('StudentMail'),locale=useLocale()
 const endpoint='/core/portal-mail/'
 const params={family:family?'1':'0'}
 const [folder,setFolder]=useState<Folder>('inbox'),[menu,setMenu]=useState(false),[search,setSearch]=useState(false),[query,setQuery]=useState(''),[filter,setFilter]=useState(false),[unread,setUnread]=useState(false)
 const [page,setPage]=useState<Page|null>(null),[detail,setDetail]=useState<Message|null>(null),[draft,setDraft]=useState<Draft|null>(null)
 const [loading,setLoading]=useState(true),[reading,setReading]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState(false),[rev,setRev]=useState(0)
 const generation=useRef(0),readGeneration=useRef(0),fileInput=useRef<HTMLInputElement>(null)
 const refresh=()=>setRev(v=>v+1)
 useEffect(()=>{
  const token=++generation.current,abort=new AbortController()
  setLoading(true);setError(false)
  const timer=window.setTimeout(async()=>{
   try{const {data}=await api.get<Page>(endpoint,{params:{family:family?'1':'0',folder,q:query},signal:abort.signal});if(token===generation.current&&!abort.signal.aborted)setPage(data)}
   catch{if(token===generation.current&&!abort.signal.aborted)setError(true)}
   finally{if(token===generation.current&&!abort.signal.aborted)setLoading(false)}
  },180)
  return()=>{abort.abort();window.clearTimeout(timer)}
 },[family,folder,query,rev])
 useEffect(()=>{
  const timer=window.setInterval(()=>{if(!document.hidden&&!draft&&!busy&&!reading)refresh()},20000)
  return()=>window.clearInterval(timer)
 },[draft,busy,reading])
 const canLeave=()=>!draft||(!draft.subject&&!draft.body&&!draft.files.length)||window.confirm(t('discardChanges'))
 function selectFolder(next:Folder){readGeneration.current++;setFolder(next);setMenu(false);setDetail(null);setDraft(null);setReading(false);setQuery('');setUnread(false)}
 function navigate(next:Folder){if(!busy&&canLeave())selectFolder(next)}
 async function open(row:Message){
  if(busy||!canLeave())return
  const token=++readGeneration.current
  setDraft(null);setDetail(row);setReading(true);setError(false)
  try{
   const {data}=await api.get<Message>(endpoint+encodeURIComponent(row.id)+'/',{params})
   if(token!==readGeneration.current)return
   if(row.original_folder==='drafts'||row.original_folder==='outbox'||folder==='drafts'||folder==='outbox'){
    setDraft({id:row.id.slice(2),recipient:data.recipient_id||'',subject:data.subject,body:data.body||'',attachments:data.attachments||[],files:[]});setDetail(null)
   }else{setDetail(data);setPage(old=>old?{...old,messages:old.messages.map(m=>m.id===row.id?{...m,unread:false}:m)}:old)}
  }catch{if(token===readGeneration.current){setError(true);setDetail(null)}}
  finally{if(token===readGeneration.current)setReading(false)}
 }
 const studio=page?.recipients.find(r=>r.address)
 function compose(reply?:Message,forward=false){
  if(busy||!canLeave())return
  readGeneration.current++;setReading(false);setError(false)
  const recipient=reply&&!forward?(reply.internal?reply.sender_id:studio?.id):forward?'':studio?.id
  setDraft({...blank(page?.recipients.some(r=>r.id===recipient)?recipient:''),subject:reply?(forward?'Fwd: ':'Re: ')+reply.subject.slice(0,215):'',body:reply?'\n\n'+reply.from+'\n'+(reply.body||''):''})
  setDetail(null)
 }
 async function save(action:'draft'|'queue'|'send'){
  if(!draft||busy)return
  setBusy(true);setError(false)
  try{
   const data=new FormData()
   if(draft.id)data.append('id',draft.id)
   data.append('action',action);data.append('recipient_id',draft.recipient);data.append('subject',draft.subject);data.append('body',draft.body)
   for(const file of draft.files)data.append('attachments',file)
   await api.post(endpoint,data,{params})
   setDraft(null);setDetail(null);selectFolder(action==='send'?'sent':action==='queue'?'outbox':'drafts');refresh()
  }catch{setError(true)}finally{setBusy(false)}
 }
 async function move(target:''|'archive'|'spam'|'trash'){
  if(!detail||busy)return
  setBusy(true);setError(false)
  try{await api.patch(endpoint+encodeURIComponent(detail.id)+'/',{folder:target},{params});setDetail(null);refresh()}
  catch{setError(true)}finally{setBusy(false)}
 }
 async function deleteDraft(){
  if(!draft?.id||!window.confirm(t('deleteConfirm')))return
  setBusy(true)
  try{await api.delete(endpoint+encodeURIComponent('i:'+draft.id)+'/',{params});setDraft(null);refresh()}
  catch{setError(true)}finally{setBusy(false)}
 }
 async function download(a:Attachment){
  if(!detail||!a.id)return
  try{
   const {data}=await api.get<Blob>(endpoint+encodeURIComponent(detail.id)+'/files/'+a.id+'/',{params,responseType:'blob'})
   const url=URL.createObjectURL(data),link=document.createElement('a');link.href=url;link.download=a.name;link.click();window.setTimeout(()=>URL.revokeObjectURL(url),2000)
  }catch{setError(true)}
 }
 async function removeAttachment(a:Attachment){
  if(!draft?.id||!a.id||busy)return
  setBusy(true)
  try{await api.delete(endpoint+encodeURIComponent('i:'+draft.id)+'/files/'+a.id+'/',{params});setDraft(old=>old?{...old,attachments:old.attachments.filter(item=>item.id!==a.id)}:old)}
  catch{setError(true)}finally{setBusy(false)}
 }
 async function togglePeer(){
  setBusy(true)
  try{await api.put(endpoint+'settings/',{peer_enabled:!page?.peer_enabled},{params});refresh()}
  catch{setError(true)}finally{setBusy(false)}
 }
 const date=(iso:string,day=false)=>{const d=new Date(iso);return Number.isNaN(d.getTime())?'':new Intl.DateTimeFormat(locale,day?{day:'2-digit',month:'2-digit',year:'numeric',timeZone:'Europe/Berlin'}:{hour:'2-digit',minute:'2-digit',timeZone:'Europe/Berlin'}).format(d)}
 const rows=(page?.messages||[]).filter(r=>r.folder===folder&&(!unread||r.unread))
 const active=detail||draft
 const valid=!!draft?.recipient&&!!draft?.subject.trim()&&!!draft?.body.trim()
 return <section className={'mail-workspace mail-student-workspace portal-mail '+(active?'portal-mail-reading':'')} style={{'--mail-list-width':'27%'} as CSSProperties}>
  <div className="mail-list-pane workspace-panel">
   <div className="mail-toolbar mail-list-toolbar">
    <div className="mail-folder-anchor"><button type="button" className="mail-folder-button" aria-expanded={menu} onClick={()=>setMenu(!menu)}><Menu size={18}/><span>{t(folder)}</span><ChevronDown size={14}/></button>
    {menu&&<><button className="mail-popover-dismiss" aria-label={t('close')} onClick={()=>setMenu(false)}/><div className="mail-folder-popover" role="navigation">{FOLDERS.map(({id,icon:Icon})=><button type="button" key={id} className={'mail-folder-option '+(id===folder?'is-active':'')} onClick={()=>navigate(id)}><Icon size={17}/><span>{t(id)}</span><span className="mail-folder-count">{page?.counts[id]||''}</span></button>)}</div></>}</div>
    <div className="mail-toolbar-actions"><button className="mail-icon" aria-label={t('search')} onClick={()=>setSearch(!search)}><Search size={17}/></button><button className="mail-icon" aria-label={t('filter')} onClick={()=>setFilter(!filter)}><Filter size={17}/></button><button className="mail-secondary-button" onClick={refresh} aria-label={t('refresh')}><RefreshCw size={17}/><span className="hidden sm:inline">{t('refresh')}</span></button><button className="mail-primary-icon" disabled={!page?.enabled} aria-label={t('compose')} onClick={()=>compose()}><Pencil size={18}/></button></div>
   </div>
   {search&&<div className="mail-search-bar"><ClearableSearchInput value={query} onChange={e=>setQuery(e.target.value)} onClear={()=>setQuery('')} placeholder={t('search')} aria-label={t('search')}/></div>}
   {filter&&<div className="mail-filters"><label className="flex items-center gap-2"><input type="checkbox" checked={unread} onChange={e=>setUnread(e.target.checked)}/>{t('unreadOnly')}</label></div>}
   <div className="mail-list-summary"><span>{t(folder)}</span><span>{rows.length} / {page?.counts[folder]||0}</span></div>
   {page?.admin&&<div className="p-2 border-b border-border"><label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={page.peer_enabled} disabled={busy} onChange={()=>void togglePeer()}/>{t('peerMail')}</label></div>}
   <div className="mail-list-scroll">{loading&&!page?<p className="p-4">{t('loading')}</p>:!page?.enabled?<p className="p-4">{t('familyNotGranted')}</p>:!rows.length?<p className="p-4">{t('empty')}</p>:rows.map((row,i)=><Fragment key={row.id}>{(i===0||date(row.date,true)!==date(rows[i-1].date,true))&&<div className="mail-day-heading">{date(row.date,true)}</div>}<div className={'mail-message-row '+(detail?.id===row.id?'is-selected ':'')+(row.unread?'is-unread':'')}><button className="mail-message-content w-full text-left" onClick={()=>void open(row)}><div className="mail-message-topline"><span className="mail-message-sender">{(row.original_folder||row.folder)==='sent'||folder==='drafts'||folder==='outbox'?row.to:row.from}</span><span className="mail-message-date">{date(row.date)}</span></div><div className="mail-message-subject">{row.subject}</div><div className="mail-message-preview">{row.preview}{row.has_attachment&&<Paperclip size={14} className="inline ml-1"/>}</div></button></div></Fragment>)}</div>
  </div>
  <div className="mail-reader-pane workspace-panel">
   <div className="mail-toolbar mail-reader-toolbar">
    {active&&<button className="mail-icon" aria-label={t('close')} onClick={()=>{if(!busy&&canLeave()){readGeneration.current++;setDetail(null);setDraft(null);setReading(false)}}}><ArrowLeft size={17}/></button>}
    <div className="mail-reader-title">{draft?t('compose'):t(family?'familyTitle':'title')}</div>
    {detail&&!reading&&<div className="mail-reader-actions">{(detail.original_folder||detail.folder)==='inbox'&&<button className="mail-icon" aria-label={t('reply')} onClick={()=>compose(detail)}><Reply size={18}/></button>}<button className="mail-icon" aria-label={t('forward')} onClick={()=>compose(detail,true)}><Forward size={18}/></button><button className="mail-icon" aria-label={t('archive')} onClick={()=>void move('archive')}><Archive size={18}/></button><button className="mail-icon" aria-label={t('spam')} onClick={()=>void move('spam')}><Filter size={18}/></button><button className="mail-icon" aria-label={t('trash')} onClick={()=>void move('trash')}><Trash2 size={18}/></button>{['archive','spam','trash'].includes(folder)&&<button className="mail-secondary-button" onClick={()=>void move('')}>{t('restore')}</button>}</div>}
   </div>
   {error&&<p role="alert" className="p-3 text-error">{t('error')}</p>}
   {draft?<><div className="mail-compose-scroll"><div className="mail-compose-line"><label>{t('toLabel')}</label><select className="min-w-0 flex-1 bg-card rounded border p-2" value={draft.recipient} onChange={e=>setDraft({...draft,recipient:e.target.value})}><option value="">{t('chooseRecipient')}</option>{page?.recipients.map(r=><option key={r.id} value={r.id}>{r.name}{r.address?' · '+r.address:''}</option>)}</select></div><div className="mail-compose-line"><label>{t('subject')}</label><input maxLength={220} value={draft.subject} onChange={e=>setDraft({...draft,subject:e.target.value})}/></div><textarea className="mail-compose-body" aria-label={t('body')} value={draft.body} onChange={e=>setDraft({...draft,body:e.target.value})}/><div className="mail-reader-attachments">{draft.attachments.map((a,i)=><span key={i}><Paperclip size={15}/>{a.name}<button disabled={busy} aria-label={t('remove')} onClick={()=>void removeAttachment(a)}><X size={15}/></button></span>)}{draft.files.map((file,i)=><span key={i}><Paperclip size={15}/>{file.name}<button aria-label={t('remove')} onClick={()=>setDraft({...draft,files:draft.files.filter((_,j)=>j!==i)})}><X size={15}/></button></span>)}</div></div><div className="mail-compose-footer flex-wrap"><input hidden multiple type="file" ref={fileInput} onChange={e=>{setDraft({...draft,files:[...draft.files,...Array.from(e.target.files||[])]});e.target.value=''}}/><button className="mail-secondary-button" onClick={()=>fileInput.current?.click()}><Upload size={16}/>{t('attachments')}</button><button className="mail-secondary-button" disabled={busy} onClick={()=>void save('draft')}>{t('saveDraft')}</button><button className="mail-secondary-button" disabled={!valid||busy} onClick={()=>void save('queue')}>{t('queue')}</button>{draft.id&&<button className="mail-icon" disabled={busy} aria-label={t('remove')} onClick={()=>void deleteDraft()}><Trash2 size={17}/></button>}<button className="mail-send-button" disabled={!valid||busy} onClick={()=>void save('send')}><Send size={17}/>{t('send')}</button></div></>:detail?<div className="mail-reader-scroll"><h2 className="mail-reader-subject">{detail.subject}</h2><div className="mail-reader-from"><div className="mail-sender-details"><strong>{t('fromLabel')}: {detail.from}</strong><span>{t('toLabel')}: {detail.to}</span><span>{date(detail.date,true)} · {date(detail.date)}</span></div></div><div className="mail-body-text whitespace-pre-wrap break-words">{reading?t('loading'):detail.body||''}</div>{!!detail.attachments?.length&&<div className="mail-reader-attachments"><strong>{t('attachments')}</strong>{detail.attachments.map((a,i)=>a.id?<button className="mail-secondary-button" key={i} onClick={()=>void download(a)}><Paperclip size={15}/>{a.name}</button>:<span key={i}><Paperclip size={15}/>{a.name}</span>)}</div>}</div>:<div className="mail-reader-empty"><Mail size={36}/><strong>{t('select')}</strong><span>{t('portalHint')}</span></div>}
  </div>
 </section>
}
