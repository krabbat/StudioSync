'use client'

import { ClearableSearchInput } from '@/components/ui/search-input'
import {useEffect,useMemo,useRef,useState,type ReactNode,type PointerEvent,type MouseEvent,type KeyboardEvent} from 'react'
import {flushSync} from 'react-dom'
import {useLocale,useTranslations} from 'next-intl'
import {ArrowUpRight,Bookmark,Check,ChevronDown,ChevronRight,Folder,Globe,Grid2X2,Inbox,Instagram,Library,List,Music2,Plus,Search,Video,Youtube,Pencil,Trash2} from 'lucide-react'
import {Button} from '@/components/ui/button'
import {toast} from 'react-hot-toast'
import {PageHeading,PageAction,WorkspacePanel,WorkspaceInput,WorkspaceSelect,FilterGroup} from '@/components/ui/workspace'
import {useDashboardSubsection} from '@/contexts/DashboardLocationContext'
import {domains,catalogTopics} from '../teaching-concept/concept'
import ResourceSectionHeading from './ResourceSectionHeading'
import {CategoryDialog,CategoryDeleteDialog,LinkEntryDialog,EntryDeleteDialog,VideoImportDialog,VideoPlaybackDialog,errorCode} from './LinkLibraryDialogs'
import api from '@/services/api'
import {MaterialPopup} from './MaterialPopup'
import {useCategoryReorder,CategoryGrip} from './useCategoryReorder'
import LinkVideoThumbnail from './LinkVideoThumbnail'
import YoutubePlaylistDialog from './YoutubePlaylistDialog'
import YoutubePlaybackDialog from './YoutubePlaybackDialog'
import Link from 'next/link'
import {useSearchParams} from 'next/navigation'
import GestureInfo from '@/components/ui/gesture-info'
import {useUser} from '@/contexts/UserContext'
import {categoryContains,filterLinks,safeExternalUrl,youtubeVideoId,isIpadDevice,sortCategories,type LibraryCategory,type LibraryLink,type LibrarySort} from './linkLibraryModel.mjs'

const header='teaching-panel-header teaching-panel-header-top flex h-14 shrink-0 items-center gap-2 px-3 py-1'
const heading='text-design-10 font-black uppercase tracking-widest text-muted-foreground'

function LinkPreview({entry,userId,large=false}:{entry:LibraryLink;userId:string;large?:boolean}){
 const [failed,setFailed]=useState(false)
 const Icon=entry.kind==='video'?Video:entry.platform==='youtube'?Youtube:entry.platform==='instagram'?Instagram:entry.platform==='tiktok'?Music2:Globe
 // Same-origin previews or validated YouTube thumbnails from the API.
 const safeYoutubeThumbnail=entry.kind!=='video'&&entry.platform==='youtube'&&/^https:\/\/(?:i\.ytimg\.com|img\.youtube\.com)\//.test(entry.youtubeThumbnail||'')?entry.youtubeThumbnail:undefined
 const preview=safeYoutubeThumbnail??(entry.previewUrl?.startsWith('/')&&!entry.previewUrl.startsWith('//')&&!entry.previewUrl.includes('\\')?entry.previewUrl:undefined)
 useEffect(()=>setFailed(false),[preview])
 return <span className={'relative flex aspect-[4/3] shrink-0 items-center justify-center overflow-hidden rounded-design-control bg-muted text-muted-foreground '+(large?'w-full':'w-20')}>
  {entry.kind==='video'?<LinkVideoThumbnail entry={entry} userId={userId} fallback={<Icon size={large?36:24} aria-hidden="true"/>}/>:preview&&!failed?<img src={preview} referrerPolicy="no-referrer" alt="" className={'h-full w-full '+(large?'object-contain':'object-cover')} loading="lazy" draggable={false} onError={()=>setFailed(true)}/>:<Icon size={24} aria-hidden="true"/>}
 </span>
}

type MenuPoint={x:number;y:number}

function LinkRow({entry,tiles,locale,selected,toggle,play,userId,openMenu,externalYoutube}:{entry:LibraryLink;tiles:boolean;locale:string;selected:boolean;toggle?:()=>void;play:()=>void;userId:string;openMenu:(point:MenuPoint)=>void;externalYoutube:boolean}){
 const t=useTranslations('LinkLibrary')
 const youtubeId=entry.kind!=='video'?youtubeVideoId(entry.url):undefined
 const url=externalYoutube&&youtubeId?'https://www.youtube.com/watch?v='+youtubeId:safeExternalUrl(entry.url)
 const playable=entry.kind==='video'||(!!youtubeId&&!externalYoutube)
 const date=new Date(entry.createdAt)
 const dateText=Number.isNaN(date.getTime())?'':new Intl.DateTimeFormat(locale,{dateStyle:'short',timeStyle:'short'}).format(date)
 const hold=useRef<{timer:number;pointer:number;x:number;y:number}|null>(null)
 const suppress=useRef(false)
 const clearHold=()=>{if(hold.current){window.clearTimeout(hold.current.timer);hold.current=null}}
 useEffect(()=>()=>{if(hold.current)window.clearTimeout(hold.current.timer)},[])
 const showMenu=(point:MenuPoint)=>{clearHold();suppress.current=true;openMenu(point)}
 const interactions={
  onPointerDown:(e:PointerEvent<HTMLDivElement>)=>{
   if(!e.isPrimary||e.button!==0||(e.target instanceof Element&&e.target.closest('input[type="checkbox"]')))return
   clearHold();suppress.current=false
   const target=e.target instanceof Element?e.target:null
   const pending={pointer:e.pointerId,x:e.clientX,y:e.clientY,timer:0}
   pending.timer=window.setTimeout(()=>{if(hold.current!==pending)return;try{target?.setPointerCapture(pending.pointer)}catch{}showMenu({x:pending.x,y:pending.y})},500)
   hold.current=pending
  },
  onPointerMove:(e:PointerEvent<HTMLDivElement>)=>{const p=hold.current;if(p&&p.pointer===e.pointerId&&Math.hypot(e.clientX-p.x,e.clientY-p.y)>9)clearHold()},
  onPointerUp:clearHold,onPointerCancel:clearHold,onPointerLeave:clearHold,
  onContextMenu:(e:MouseEvent<HTMLDivElement>)=>{e.preventDefault();showMenu({x:e.clientX,y:e.clientY})},
  onKeyDown:(e:KeyboardEvent<HTMLDivElement>)=>{if(e.key==='ContextMenu'||(e.shiftKey&&e.key==='F10')){e.preventDefault();const rect=(e.target instanceof Element?e.target:e.currentTarget).getBoundingClientRect();showMenu({x:rect.left,y:rect.bottom})}},
  onClickCapture:(e:MouseEvent<HTMLDivElement>)=>{if(suppress.current){e.preventDefault();e.stopPropagation();suppress.current=false}},
 }
 if(tiles){
  const tile=<><LinkPreview entry={entry} userId={userId} large/><span className="block w-full min-w-0 truncate px-0.5 pt-1 text-left text-xs font-normal text-secondary-foreground">{entry.kind!=='video'&&entry.platform==='youtube'?'YouTube · ':''}{entry.youtubeTitle??entry.title}</span></>
  const cls='block w-full min-w-0 rounded-design-control text-left focus-visible:outline focus-visible:outline-ring'
  return <div id={'link-entry-'+entry.id} tabIndex={-1} role="listitem" {...interactions} className="relative min-w-0 select-none rounded-design-control p-1 [-webkit-touch-callout:none]">
   {playable?<button type="button" className={cls} aria-label={t('playVideo')+' · '+entry.title} onClick={play}>{tile}</button>:url?<a href={url} target="_blank" rel="noopener noreferrer" aria-label={t('openLink')+' · '+entry.title} className={cls}>{tile}</a>:tile}
   {toggle&&<input type="checkbox" checked={selected} onChange={toggle} aria-label={entry.title} className="absolute left-3 top-3 h-5 w-5 accent-primary"/>}
  </div>
 }
 return <div id={'link-entry-'+entry.id} tabIndex={-1} role="listitem" {...interactions} className="min-w-0 flex items-start gap-3 rounded-design-control p-2 hover:bg-muted/40 select-none [-webkit-touch-callout:none]">
  {toggle&&<input type="checkbox" checked={selected} onChange={toggle} aria-label={entry.title} className="mt-1 h-4 w-4 shrink-0 accent-primary"/>}
  {playable?<button type="button" className="inline-flex shrink-0 self-start rounded-design-control focus-visible:outline focus-visible:outline-ring" aria-label={t('playVideo')+' · '+entry.title} onClick={play}><LinkPreview entry={entry} userId={userId}/></button>:url?<a href={url} target="_blank" rel="noopener noreferrer" aria-label={t('openLink')+' · '+entry.title} className="inline-flex shrink-0 self-start rounded-design-control focus-visible:outline focus-visible:outline-ring"><LinkPreview entry={entry} userId={userId}/></a>:<LinkPreview entry={entry} userId={userId}/>}
  <div className="min-w-0 flex-1 space-y-1">
   {playable?<button type="button" className="block text-left break-words text-sm font-semibold hover:text-primary-text" onClick={play}>{entry.title}</button>:url?<a href={url} target="_blank" rel="noopener noreferrer" className="block break-words text-sm font-semibold text-card-foreground hover:text-primary-text focus-visible:outline focus-visible:outline-ring">{entry.title}</a>:<p className="break-words text-sm font-semibold">{entry.title}</p>}
   {entry.youtubeTitle&&entry.youtubeTitle!==entry.title&&<p className="break-words text-xs text-muted-foreground">YouTube · {entry.youtubeTitle}</p>}
   {entry.tags.length>0&&<div className="flex flex-wrap gap-1">{entry.tags.map(tag=><span key={tag} className="rounded-full bg-muted px-2 py-0.5 text-xs text-secondary-foreground">{tag}</span>)}</div>}
   <p className="break-words text-xs text-muted-foreground">{[entry.kind==='video'?t('storedVideo'):entry.domain,dateText].filter(Boolean).join(' · ')}</p>
  </div>
  {playable?<Button type="button" variant="ghost" size="icon" aria-label={t('playVideo')} onClick={play}><Video size={16}/></Button>:url&&<a href={url} target="_blank" rel="noopener noreferrer" aria-label={t('openLink')+' · '+entry.title} className="shrink-0 rounded-design-control p-1 text-muted-foreground hover:text-primary-text focus-visible:outline focus-visible:outline-ring"><ArrowUpRight size={16}/></a>}
 </div>
}

export default function LinkLibrary(){
 const linkedEntry=useSearchParams().get('entry')
 const t=useTranslations('LinkLibrary'),board=useTranslations('TeachingConcept'),locale=useLocale()
 useDashboardSubsection(t('links'))
 const {currentUser,setCurrentUser}=useUser()
 const [entries,setEntries]=useState<LibraryLink[]>([]),[customCategories,setCustomCategories]=useState<LibraryCategory[]>([]),[configured,setConfigured]=useState(false),[loaded,setLoaded]=useState(false),[error,setError]=useState(''),[reload,setReload]=useState(0)
 const [dialog,setDialog]=useState<'link'|'category'|'import'|'youtube'|null>(null),[playing,setPlaying]=useState<LibraryLink|null>(null)
 const [importMenu,setImportMenu]=useState(false)
 const [externalYoutube,setExternalYoutube]=useState(false)
 useEffect(()=>{setExternalYoutube(isIpadDevice(navigator.userAgent,navigator.platform,navigator.maxTouchPoints))},[])
 const [youtubePlaying,setYoutubePlaying]=useState<{entry:LibraryLink;videoId:string}|null>(null)
 const playerElement=useRef<HTMLVideoElement>(null)
 const [initialPlaybackUrl,setInitialPlaybackUrl]=useState('')
 function openVideo(entry:LibraryLink){
  if(entry.kind!=='video'){
   const videoId=youtubeVideoId(entry.url)
   if(videoId)setYoutubePlaying({entry,videoId})
   return
  }
  const url=entry.playbackUrl&&Number(entry.playbackExpiresAt)>Date.now()/1000+120?entry.playbackUrl:''
  // Mount the actual video and open its dialog before leaving the click/tap.
  // Awaiting an API request first would lose WebKit's user activation.
  flushSync(()=>{setInitialPlaybackUrl(url);setPlaying(entry)})
  if(url)void playerElement.current?.play().catch(()=>undefined)
 }
 const [entryMenuPoint,setEntryMenuPoint]=useState<MenuPoint|null>(null)
 const [entryMenu,setEntryMenu]=useState<LibraryLink|null>(null),[editingEntry,setEditingEntry]=useState<{entry:LibraryLink;moveOnly:boolean}|null>(null),[deletingEntry,setDeletingEntry]=useState<LibraryLink|null>(null)
 const [categoryParent,setCategoryParent]=useState(''),[categoryMenu,setCategoryMenu]=useState<LibraryCategory|null>(null),[editingCategory,setEditingCategory]=useState<LibraryCategory|null>(null),[deletingCategory,setDeletingCategory]=useState<LibraryCategory|null>(null)
 const hold=useRef<{id:string;pointer:number;x:number;y:number;timer:number}|null>(null),suppress=useRef<{id:string;until:number}|null>(null)
 const clearHold=()=>{if(hold.current){window.clearTimeout(hold.current.timer);hold.current=null}}
 useEffect(()=>()=>{if(hold.current)window.clearTimeout(hold.current.timer)},[])
 useEffect(()=>{const abort=new AbortController();setLoaded(false);setError('');api.get<{entries:LibraryLink[];categories:LibraryCategory[];storageConfigured:boolean}>('/resources/link-library/',{signal:abort.signal}).then(({data})=>{if(!abort.signal.aborted){setEntries(data.entries);setCustomCategories(data.categories);setConfigured(data.storageConfigured);setLoaded(true)}}).catch(e=>{if(!abort.signal.aborted)setError(errorCode(e))});return()=>abort.abort()},[reload])
 // Refresh expiring tickets without reloading the library or its selections.
 useEffect(()=>{
  if(!loaded||!configured||!currentUser)return
  const abort=new AbortController()
  let updated=Date.now(),busy=false
  const refresh=async()=>{
   if(busy||document.visibilityState!=='visible'||Date.now()-updated<25*60*1000)return
   busy=true
   try{
    const {data}=await api.get<{entries:LibraryLink[]}>('/resources/link-library/',{signal:abort.signal})
    if(abort.signal.aborted)return
    const tickets=new Map(data.entries.map(row=>[row.id,row]))
    setEntries(old=>old.map(row=>{const fresh=tickets.get(row.id);return fresh?.kind==='video'&&Number(fresh.playbackExpiresAt)>Number(row.playbackExpiresAt||0)?{...row,playbackUrl:fresh.playbackUrl,playbackExpiresAt:fresh.playbackExpiresAt}:row}))
    updated=Date.now()
   }catch{/* A fresh ticket is requested on opening if this refresh fails. */}finally{busy=false}
  }
  const timer=window.setInterval(()=>void refresh(),60000)
  const onVisible=()=>void refresh()
  document.addEventListener('visibilitychange',onVisible)
  window.addEventListener('focus',onVisible)
  return()=>{abort.abort();window.clearInterval(timer);document.removeEventListener('visibilitychange',onVisible);window.removeEventListener('focus',onVisible)}
 },[loaded,configured,currentUser?.id])
 const categories=useMemo<LibraryCategory[]>(()=>[
  ...domains.map(domain=>({id:domain,label:board(domain)})),
  ...catalogTopics.map(topic=>({id:topic.id,parentId:topic.domain,label:board('topic.'+topic.labelKey)})),
  {id:'pedagogy',label:t('pedagogy')},
  {id:'pedagogy:motivation',parentId:'pedagogy',label:t('motivation')},
  {id:'pedagogy:methods',parentId:'pedagogy',label:t('methods')},
  ...customCategories
 ],[board,t,customCategories])
 const alphabetical=currentUser?.preferences?.link_library_categories_alphabetical===true
 const [savingCategoryOrder,setSavingCategoryOrder]=useState(false)
 const manualOrder=currentUser?.preferences?.link_library_categories_manual_order
 const orderedCategories=useMemo(()=>sortCategories(categories,alphabetical,locale,manualOrder),[categories,alphabetical,locale,manualOrder])
 const canReorder=!!currentUser&&loaded&&!alphabetical&&!savingCategoryOrder
 const saveManualOrder=async (ids:string[])=>{
  if(!canReorder||!currentUser)return
  setSavingCategoryOrder(true)
  try{const {data}=await api.patch('/core/users/me/',{preferences:{link_library_categories_manual_order:ids}});if(data.id===currentUser.id)setCurrentUser(data)}
  catch{toast.error(t('requestFailed'))}
  finally{setSavingCategoryOrder(false)}
 }
 const reorder=useCategoryReorder(orderedCategories,canReorder,saveManualOrder)
 async function toggleCategoryOrder(){
  if(!currentUser||savingCategoryOrder)return
  setSavingCategoryOrder(true)
  try{const {data}=await api.patch('/core/users/me/',{preferences:{link_library_categories_alphabetical:!alphabetical}});if(data.id===currentUser.id)setCurrentUser(data)}
  catch{toast.error(t('requestFailed'))}
  finally{setSavingCategoryOrder(false)}
 }
 const [expanded,setExpanded]=useState<string[]>([])
 const [category,setCategory]=useState('all')
 const [query,setQuery]=useState('')
 const [focusedEntry,setFocusedEntry]=useState<string|null>(linkedEntry)
 useEffect(()=>{setFocusedEntry(linkedEntry)},[linkedEntry])
 useEffect(()=>{if(focusedEntry&&loaded){const row=entries.find(x=>x.id===focusedEntry);if(row){setCategory('all');setQuery(row.title)}}},[focusedEntry,loaded,entries])
 const [sort,setSort]=useState<LibrarySort>('newest')
 const [tiles,setTiles]=useState(false)
 const [multi,setMulti]=useState(false)
 const [selected,setSelected]=useState<string[]>([])
 const [youtubeMeta,setYoutubeMeta]=useState<Record<string,{title:string;thumbnail:string}|null>>({})
 const youtubeIds=useMemo(()=>JSON.stringify(entries.filter(entry=>entry.kind!=='video'&&entry.platform==='youtube').map(entry=>[entry.id,entry.url]).sort((a,b)=>a[0].localeCompare(b[0]))),[entries])
 useEffect(()=>{
  const ids=(JSON.parse(youtubeIds) as [string,string][]).map(([id])=>id)
  const abort=new AbortController()
  let busy=false
  setYoutubeMeta({})
  const refresh=async()=>{
   if(busy||!ids.length||document.visibilityState!=='visible')return
   busy=true
   try{
    for(let i=0;i<ids.length;i+=50){
     const chunk=ids.slice(i,i+50)
     try{
      const {data}=await api.post<{items:Record<string,{title:string;thumbnail:string}|null>}>('/resources/link-library/youtube/metadata/',{ids:chunk},{signal:abort.signal,timeout:15000})
      if(abort.signal.aborted)return
      setYoutubeMeta(old=>({...old,...Object.fromEntries(chunk.map(id=>[id,data.items[id]??null]))}))
     }catch{
      if(abort.signal.aborted)return
      setYoutubeMeta(old=>({...old,...Object.fromEntries(ids.slice(i).map(id=>[id,null]))}))
      // Missing credentials or an outage must not issue hundreds of requests.
      break
     }
    }
   }finally{busy=false}
  }
  void refresh()
  const timer=window.setInterval(()=>void refresh(),20*60*1000)
  const onVisible=()=>{if(document.visibilityState==='visible')void refresh()}
  document.addEventListener('visibilitychange',onVisible)
  return()=>{abort.abort();window.clearInterval(timer);document.removeEventListener('visibilitychange',onVisible)}
 },[youtubeIds,currentUser?.id])
 const displayEntries=useMemo(()=>entries.map(entry=>{
  const meta=youtubeMeta[entry.id]
  if(!meta)return entry
  return {...entry,title:entry.title===entry.url?meta.title:entry.title,youtubeTitle:meta.title,youtubeThumbnail:meta.thumbnail}
 }),[entries,youtubeMeta])
 const visible=useMemo(()=>focusedEntry?displayEntries.filter(row=>row.id===focusedEntry):filterLinks(displayEntries,categories,category,query,sort,locale),[displayEntries,categories,category,query,sort,locale,focusedEntry])
 const count=(id:string)=>entries.filter(entry=>categoryContains(categories,id,entry.categoryId)).length
 const name=(id:string)=>id==='all'?t('all'):id==='unsorted'?t('unsorted'):categories.find(c=>c.id===id)?.label??t('all')
 const initialCategory=category==='all'||category==='unsorted'?'':category
 const saved=(entry:LibraryLink)=>setEntries(old=>old.some(x=>x.id===entry.id)?old.map(x=>x.id===entry.id?entry:x):[entry,...old])
 const current=categories.find(c=>c.id===category)
 const currentTitle=current?.parentId?name(current.parentId)+' · '+name(category):name(category)
 const choose=(id:string)=>{if(focusedEntry){setFocusedEntry(null);setQuery('')}setCategory(id);setSelected([])}
 const expand=(id:string)=>setExpanded(old=>old.includes(id)?old.filter(x=>x!==id):[...old,id])
 const categoryCreated=(item:LibraryCategory)=>{setCustomCategories(old=>old.some(c=>c.id===item.id)?old.map(c=>c.id===item.id?item:c):[...old,item]);const ancestors:string[]=[];let parent=item.parentId;while(parent&&!ancestors.includes(parent)){ancestors.push(parent);parent=categories.find(c=>c.id===parent)?.parentId}if(ancestors.length)setExpanded(old=>[...new Set([...old,...ancestors])])}
 const startCategory=(parent:string)=>{setCategoryParent(parent);setCategoryMenu(null);setDialog('category')}
 const showCategoryMenu=(item:LibraryCategory)=>{clearHold();suppress.current={id:item.id,until:Date.now()+1000};setCategoryMenu(item)}
 function beginHold(event:PointerEvent<HTMLButtonElement>,item:LibraryCategory){
  if(!event.isPrimary||event.button!==0)return
  clearHold();suppress.current=null
  const p={id:item.id,pointer:event.pointerId,x:event.clientX,y:event.clientY,timer:0}
  p.timer=window.setTimeout(()=>{if(hold.current===p)showCategoryMenu(item)},500)
  hold.current=p
 }
 function moveHold(event:PointerEvent<HTMLButtonElement>){const p=hold.current;if(p&&p.pointer===event.pointerId&&Math.hypot(event.clientX-p.x,event.clientY-p.y)>9)clearHold()}
 function categoryRow(item:LibraryCategory,depth=0):ReactNode{
  const children=orderedCategories.filter(c=>c.parentId===item.id),open=expanded.includes(item.id)
  const marker=reorder.target?.id===item.id?reorder.target.after?'after':'before':null
  return <div key={item.id}>
   <div data-category-row={item.id} className={'relative flex min-w-0 items-center rounded-design-control '+(marker==='before'?'before:pointer-events-none before:absolute before:inset-x-0 before:top-0 before:z-10 before:border-t-2 before:border-primary':marker==='after'?'after:pointer-events-none after:absolute after:inset-x-0 after:bottom-0 after:z-10 after:border-b-2 after:border-primary':'')+(reorder.sourceId===item.id?' opacity-60':'')} style={{paddingInlineStart:depth*14}}>
    {!alphabetical&&<CategoryGrip item={item} disabled={!canReorder} label={t('reorderCategory',{name:item.label})} reorder={reorder}/>}
   <button id={'link-category-'+item.id} type="button" aria-haspopup="true" aria-pressed={category===item.id} aria-expanded={children.length>0?open:undefined} className={'flex w-full min-w-0 flex-1 items-center gap-2 rounded-design-control px-2 py-1.5 text-left text-sm focus-visible:outline focus-visible:outline-ring '+(category===item.id?'bg-accent text-accent-foreground':'hover:bg-muted/50')} onPointerDown={e=>beginHold(e,item)} onPointerMove={moveHold} onPointerUp={clearHold} onPointerCancel={clearHold} onPointerLeave={clearHold}
    onContextMenu={e=>{e.preventDefault();showCategoryMenu(item)}} onKeyDown={e=>{if(e.key==='ContextMenu'||(e.shiftKey&&e.key==='F10')){e.preventDefault();showCategoryMenu(item)}}}
    onClick={()=>{if(suppress.current?.id===item.id&&suppress.current.until>Date.now()){suppress.current=null;return}choose(item.id);if(children.length)expand(item.id)}}>
    <Folder size={16} className="shrink-0 text-primary-text" aria-hidden="true"/><span className="flex-1 break-words">{item.label}</span><span className="shrink-0 text-xs tabular-nums text-muted-foreground">{count(item.id)||''}</span>
    {children.length>0&&(open?<ChevronDown size={16} className="shrink-0" aria-hidden="true"/>:<ChevronRight size={16} className="shrink-0" aria-hidden="true"/>)}
   </button>
   </div>
   {open&&children.map(child=>categoryRow(child,depth+1))}
  </div>
 }
 return <div data-link-library className="flex h-full min-h-[24rem] min-w-0 flex-col gap-3 px-3 pb-5 sm:px-4">
  <PageHeading className="mx-1 shrink-0 pt-4 sm:mx-2 lg:mx-4" title={<ResourceSectionHeading active="links">{!configured&&loaded&&<GestureInfo title={t('storageSettings')}><p className="text-muted-foreground">{t('configureStorageHint')} {currentUser?.role==='admin'&&<Link href="/dashboard/settings/media-storage/" className="text-primary-text underline">{t('storageSettings')}</Link>}</p></GestureInfo>}</ResourceSectionHeading>} actions={<><PageAction id="link-import-menu" variant="outline" disabled={!loaded} aria-haspopup="true" aria-expanded={importMenu} onClick={()=>setImportMenu(v=>!v)}><Video size={16}/>{t('importMenu')}<ChevronDown size={16}/></PageAction><PageAction disabled={!loaded} onClick={()=>setDialog('link')}><Plus size={16}/>{t('newLink')}</PageAction></>}/>
  {error&&<div role="alert" className="flex items-center gap-2 text-sm text-error">{t(error)}<Button variant="outline" size="sm" onClick={()=>setReload(x=>x+1)}>{t('retry')}</Button></div>}
  <div data-link-library-panes className="grid min-h-0 min-w-0 flex-1 grid-cols-[minmax(0,1fr)_minmax(0,2fr)] gap-3">
   <WorkspacePanel className="flex min-h-0 min-w-0 flex-col overflow-hidden">
    <div className={header}><h2 className={'flex-1 '+heading}>{t('categories')}</h2><Button type="button" variant="ghost" size="sm" disabled={!currentUser||savingCategoryOrder||!!reorder.sourceId} aria-pressed={alphabetical} aria-label={t('alphabeticalCategories')} title={t('alphabeticalCategories')} className={'shrink-0 '+(alphabetical?'bg-accent text-accent-foreground':'')} onClick={toggleCategoryOrder}><span className="font-semibold">A–Z</span></Button><Button type="button" variant="ghost" size="icon" disabled={!loaded} onClick={()=>startCategory('')} aria-label={t('newRootCategory')} title={t('newRootCategory')}><Plus size={18}/></Button></div>
    <div ref={reorder.scrollRef} className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-2" aria-label={t('categories')}>
     {(['all','unsorted'] as const).map(id=>{const Icon=id==='all'?Library:Inbox;return <button key={id} type="button" aria-pressed={category===id} onClick={()=>choose(id)} className={'flex w-full min-w-0 items-center gap-2 rounded-design-control px-2 py-1.5 text-left text-sm focus-visible:outline focus-visible:outline-ring '+(category===id?'bg-accent text-accent-foreground':'hover:bg-muted/50')}>
      <Icon size={16} className="shrink-0 text-primary-text"/><span className="flex-1">{name(id)}</span><span className="text-xs tabular-nums text-muted-foreground">{count(id)}</span></button>})}
     <div className="mt-3 px-2 pb-1 text-design-10 font-black uppercase tracking-widest text-muted-foreground">{t('collections')}</div>
     {orderedCategories.filter(c=>!c.parentId).map(c=>categoryRow(c))}
    </div>
   </WorkspacePanel>
   <WorkspacePanel className="flex min-h-0 min-w-0 flex-col overflow-hidden">
    <div className={header}>
     <h2 className="min-w-0 flex-1 truncate text-sm font-bold" title={currentTitle}>{currentTitle}</h2><span className="text-xs tabular-nums text-muted-foreground">{visible.length}</span>
     <FilterGroup className="shrink-0 p-0.5">
      <Button type="button" variant="ghost" size="icon" aria-pressed={multi} aria-label={t('selectMultiple')} title={t('selectMultiple')} className={multi?'bg-accent':''} onClick={()=>{setMulti(v=>!v);setSelected([])}}><Check size={16}/></Button>
      <Button type="button" variant="ghost" size="icon" aria-pressed={!tiles} aria-label={t('listView')} title={t('listView')} className={!tiles?'bg-accent':''} onClick={()=>setTiles(false)}><List size={16}/></Button>
      <Button type="button" variant="ghost" size="icon" aria-pressed={tiles} aria-label={t('gridView')} title={t('gridView')} className={tiles?'bg-accent':''} onClick={()=>setTiles(true)}><Grid2X2 size={16}/></Button>
     </FilterGroup>
    </div>
    <div className="flex shrink-0 flex-wrap items-center gap-2 p-2">
     <div className="relative min-w-[8rem] flex-1"><Search size={16} aria-hidden="true" className="z-10 pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground"/><ClearableSearchInput type="search" className="workspace-control w-full" style={{paddingInlineStart:'2.75rem'}} placeholder={t('search')} aria-label={t('search')} value={query} onChange={e=>{setFocusedEntry(null);setQuery(e.target.value);setSelected([])}} onClear={()=>{setFocusedEntry(null);setQuery('');setSelected([])}}/></div>
     <WorkspaceSelect aria-label={t('sort')} value={sort} onChange={e=>setSort(e.target.value as LibrarySort)} className="max-w-full">
      <option value="newest">{t('newest')}</option><option value="oldest">{t('oldest')}</option><option value="title">{t('titleSort')}</option>
     </WorkspaceSelect>
    </div>
    {multi&&<div className="flex shrink-0 items-center gap-2 px-3 pb-2 text-xs text-muted-foreground"><span className="flex-1">{t('selectedCount',{count:selected.length})}</span><Button variant="ghost" size="sm" onClick={()=>setSelected(visible.map(e=>e.id))} disabled={!visible.length}>{t('selectAll')}</Button><Button variant="ghost" size="sm" onClick={()=>setSelected([])} disabled={!selected.length}>{t('clearSelection')}</Button></div>}
    <div className="min-h-0 min-w-0 flex-1 overflow-y-auto overscroll-contain px-2 pb-2">
     {visible.length?<div role="list" className={tiles?'grid grid-cols-2 gap-2 xl:grid-cols-3':'space-y-0.5'}>{visible.map(entry=><LinkRow key={entry.id} entry={entry} userId={String(currentUser?.id??'')} tiles={tiles} locale={locale} selected={selected.includes(entry.id)} play={()=>openVideo(entry)} externalYoutube={externalYoutube} openMenu={point=>{setEntryMenuPoint(point);setEntryMenu(entry)}} toggle={multi?()=>setSelected(old=>old.includes(entry.id)?old.filter(id=>id!==entry.id):[...old,entry.id]):undefined}/>)}</div>
      :<div className="flex h-full min-h-36 flex-col items-center justify-center gap-2 px-3 text-center text-muted-foreground"><Bookmark size={30} aria-hidden="true"/><p className="text-sm font-semibold">{t(!loaded&&!error?'loadingLibrary':query.trim()?'noResults':'empty')}</p><p className="text-xs">{t(query.trim()?'changeSearch':'emptyHint')}</p></div>}
    </div>
   </WorkspacePanel>
  </div>
  {importMenu&&<MaterialPopup anchorId="link-import-menu" align="right" label={t('importMenu')} close={()=>setImportMenu(false)}>
   <button type="button" disabled={!configured} className="flex min-h-11 w-full items-center gap-3 rounded-design-control px-3 text-left text-sm hover:bg-muted/50 disabled:opacity-50 focus-visible:outline focus-visible:outline-ring" onClick={()=>{setImportMenu(false);setDialog('import')}}><Video size={16}/>{t('directImport')}</button>
   <button type="button" className="flex min-h-11 w-full items-center gap-3 rounded-design-control px-3 text-left text-sm hover:bg-muted/50 focus-visible:outline focus-visible:outline-ring" onClick={()=>{setImportMenu(false);setDialog('youtube')}}><Youtube size={16}/>{t('youtubeImport')}</button>
  </MaterialPopup>}
  {dialog==='youtube'&&<YoutubePlaylistDialog categories={categories} initialCategory={initialCategory} close={()=>setDialog(null)} onSaved={rows=>setEntries(old=>[...rows,...old.filter(entry=>!rows.some(row=>row.id===entry.id))])} onCategoryCreated={categoryCreated}/>}
  {entryMenu&&<MaterialPopup anchorId={'link-entry-'+entryMenu.id} point={entryMenuPoint??undefined} align="left" label={t('entryActions')} close={()=>setEntryMenu(null)}>
   <div className="truncate px-3 py-2 text-xs font-semibold">{entryMenu.title}</div>
   {entryMenu.kind!=='video'&&youtubeVideoId(entryMenu.url)&&(externalYoutube?<button type="button" className="flex min-h-11 w-full items-center gap-3 rounded-design-control px-3 text-left text-sm hover:bg-muted/50 focus-visible:outline focus-visible:outline-ring" onClick={()=>{openVideo(entryMenu);setEntryMenu(null)}}><Video size={16}/>{t('openInternally')}</button>:<a href={'https://www.youtube.com/watch?v='+youtubeVideoId(entryMenu.url)} target="_blank" rel="noopener noreferrer" className="flex min-h-11 w-full items-center gap-3 rounded-design-control px-3 text-left text-sm hover:bg-muted/50 focus-visible:outline focus-visible:outline-ring" onClick={()=>setEntryMenu(null)}><ArrowUpRight size={16}/>{t('openOnYoutube')}</a>)}
   <button type="button" className="flex min-h-11 w-full items-center gap-3 rounded-design-control px-3 text-left text-sm hover:bg-muted/50 focus-visible:outline focus-visible:outline-ring" onClick={()=>{setEditingEntry({entry:entryMenu,moveOnly:false});setEntryMenu(null)}}><Pencil size={16}/>{t('editEntry')}</button>
   <button type="button" className="flex min-h-11 w-full items-center gap-3 rounded-design-control px-3 text-left text-sm hover:bg-muted/50 focus-visible:outline focus-visible:outline-ring" onClick={()=>{setEditingEntry({entry:entryMenu,moveOnly:true});setEntryMenu(null)}}><Folder size={16}/>{t('moveEntry')}</button>
   <button type="button" className="flex min-h-11 w-full items-center gap-3 rounded-design-control px-3 text-left text-sm text-error hover:bg-muted/50 focus-visible:outline focus-visible:outline-ring" onClick={()=>{setDeletingEntry(entryMenu);setEntryMenu(null)}}><Trash2 size={16}/>{t('deleteEntry')}</button>
  </MaterialPopup>}
  {editingEntry&&<LinkEntryDialog key={editingEntry.entry.id} categories={categories} initialCategory={editingEntry.entry.categoryId??''} editing={editingEntry.entry} moveOnly={editingEntry.moveOnly} close={()=>setEditingEntry(null)} onSaved={saved} onCategoryCreated={categoryCreated}/>}
  {deletingEntry&&<EntryDeleteDialog entry={deletingEntry} canDeleteFile={currentUser?.role==='admin'} close={()=>setDeletingEntry(null)} onDeleted={()=>{setEntries(old=>old.filter(x=>x.id!==deletingEntry.id));setSelected(old=>old.filter(id=>id!==deletingEntry.id))}}/>}
  {dialog==='link'&&<LinkEntryDialog categories={categories} initialCategory={initialCategory} close={()=>setDialog(null)} onSaved={saved} onCategoryCreated={categoryCreated}/>}
  {categoryMenu&&<MaterialPopup anchorId={'link-category-'+categoryMenu.id} align="left" label={t('categoryActions')} close={()=>setCategoryMenu(null)}>
   <div className="truncate px-3 py-2 text-xs font-semibold">{categoryMenu.label}</div>
   <button type="button" className="flex min-h-11 w-full items-center gap-3 rounded-design-control px-3 text-left text-sm hover:bg-muted/50 focus-visible:outline focus-visible:outline-ring" onClick={()=>startCategory(categoryMenu.id)}><Plus size={16}/>{t('newSubcategory')}</button>
   {categoryMenu.id.startsWith('custom:')&&<><button type="button" className="flex min-h-11 w-full items-center gap-3 rounded-design-control px-3 text-left text-sm hover:bg-muted/50 focus-visible:outline focus-visible:outline-ring" onClick={()=>{setEditingCategory(categoryMenu);setCategoryMenu(null)}}><Pencil size={16}/>{t('editCategory')}</button>
    <button type="button" className="flex min-h-11 w-full items-center gap-3 rounded-design-control px-3 text-left text-sm text-error hover:bg-muted/50 focus-visible:outline focus-visible:outline-ring" onClick={()=>{setDeletingCategory(categoryMenu);setCategoryMenu(null)}}><Trash2 size={16}/>{t('deleteCategory')}</button></>}
  </MaterialPopup>}
  {dialog==='category'&&<CategoryDialog categories={categories} initialCategory={categoryParent} close={()=>setDialog(null)} onSaved={c=>{categoryCreated(c);choose(c.id)}}/>}
  {editingCategory&&<CategoryDialog categories={categories} initialCategory={editingCategory.parentId??''} editing={editingCategory} close={()=>setEditingCategory(null)} onSaved={c=>{categoryCreated(c);choose(c.id)}}/>}
  {deletingCategory&&<CategoryDeleteDialog item={deletingCategory} close={()=>setDeletingCategory(null)} onDeleted={()=>{setCustomCategories(old=>old.filter(c=>c.id!==deletingCategory.id));setExpanded(old=>old.filter(id=>id!==deletingCategory.id));if(category===deletingCategory.id)choose(deletingCategory.parentId??'all')}}/>}
  {dialog==='import'&&<VideoImportDialog categories={categories} initialCategory={initialCategory} close={()=>setDialog(null)} onSaved={saved} onCategoryCreated={categoryCreated}/>}
  {youtubePlaying&&<YoutubePlaybackDialog key={youtubePlaying.entry.id} entry={youtubePlaying.entry} videoId={youtubePlaying.videoId} close={()=>setYoutubePlaying(null)}/>}
  {playing&&<VideoPlaybackDialog key={playing.id} entry={playing} initialUrl={initialPlaybackUrl} videoElementRef={playerElement} close={()=>setPlaying(null)}/>}

 </div>
}
