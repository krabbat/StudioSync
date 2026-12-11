'use client'

import {useEffect,useLayoutEffect,useRef,useState,type RefObject} from 'react'
import {createPortal} from 'react-dom'
import LinkVideoPlayer from './LinkVideoPlayer'
import {useLocale,useTranslations} from 'next-intl'
import {Button} from '@/components/ui/button'
import {Plus,X} from 'lucide-react'
import {Dialog,DialogHeader,DialogContent,DialogFooter} from '@/components/ui/dialog'
import {WorkspaceInput,WorkspaceSelect} from '@/components/ui/workspace'
import api from '@/services/api'
import {categoryContains,type LibraryCategory,type LibraryLink} from './linkLibraryModel.mjs'

const endpoint='/resources/link-library/'
type Candidate={path:string;size:number;token:string}
type Metadata={duration?:number;width?:number;height?:number}
type Draft={title:string;categoryId:string;url:string;tags:string;note:string}
const emptyDraft=(categoryId=''):Draft=>({title:'',categoryId,url:'',tags:'',note:''})
const field='block min-w-0 space-y-1 text-sm font-medium text-secondary-foreground'
const formGroup='min-w-0 rounded-design-control border border-border bg-muted p-3 space-y-3 sm:p-4'
const formHeading='text-sm font-bold text-card-foreground'
export const errorCode=(error:unknown)=>{
 const code=(error as {response?:{data?:{code?:unknown}}})?.response?.data?.code
 const value=Array.isArray(code)?code[0]:code
 return typeof value==='string'&&['storage_required','storage_in_use','credentials_required','sftp_failed','invalid_root','invalid_gateway','invalid_category','category_limit','category_not_empty','expired_candidate','duplicate_entry','url_required','invalid_url','delete_file_failed','invalid_entry','youtube_invalid_playlist','youtube_key_required','youtube_key_invalid','youtube_playlist_unavailable','youtube_unavailable','youtube_quota','youtube_expired'].includes(value)?value:'requestFailed'
}
const payload=(d:Draft)=>({...d,tags:[...new Set(d.tags.split(',').map(s=>s.trim()).filter(Boolean))]})

export function EntryFields({draft,change,categories,video=false,creatingCategory,setCreatingCategory,onCategoryCreated,busy,moveOnly=false,showMoveTags=false}:{draft:Draft;change:(d:Draft)=>void;categories:LibraryCategory[];video?:boolean;creatingCategory:boolean;setCreatingCategory:(v:boolean)=>void;onCategoryCreated:(entry:LibraryCategory)=>void;busy:boolean;moveOnly?:boolean;showMoveTags?:boolean}){
 const t=useTranslations('LinkLibrary')
 const [newParent,setNewParent]=useState('')
 const roots=categories.filter(c=>!c.parentId)
 const root=roots.find(c=>categoryContains(categories,c.id,draft.categoryId))?.id??''
 const sub=categories.filter(c=>c.id!==root&&root&&categoryContains(categories,root,c.id))
 const label=(c:LibraryCategory):string=>{const parent=categories.find(p=>p.id===c.parentId);return parent&&parent.id!==root?label(parent)+' / '+c.label:c.label}
 return <div className="space-y-3 min-w-0">
  {!moveOnly&&<section className={formGroup}>
   <h3 className={formHeading}>{t('entryContent')}</h3>
   <label className={field}>{t('entryTitle')}<WorkspaceInput className="block w-full" maxLength={300} value={draft.title} disabled={busy} onChange={e=>change({...draft,title:e.target.value})}/></label>
   <label className={field}>{t(video?'originalUrl':'url')}<WorkspaceInput className="block w-full" type="url" maxLength={2048} value={draft.url} disabled={busy} onChange={e=>change({...draft,url:e.target.value})}/></label>
   <label className={field}>{t('note')}<textarea className="workspace-control block w-full min-w-0 resize-y" rows={3} maxLength={16000} value={draft.note} disabled={busy} onChange={e=>change({...draft,note:e.target.value})}/></label>
  </section>}
  <section className={formGroup}>
   <h3 className={formHeading}>{t('entryOrganization')}</h3>
   <div className="grid min-w-0 grid-cols-[repeat(auto-fit,minmax(min(100%,14rem),1fr))] gap-3">
    <div className="flex min-w-0 items-end gap-2">
     <label className={field+' flex-1'}>{t('category')}<WorkspaceSelect className="block h-10 w-full" value={root} disabled={busy||creatingCategory} onChange={e=>change({...draft,categoryId:e.target.value})}><option value="">{t('unsorted')}</option>{roots.map(c=><option key={c.id} value={c.id}>{c.label}</option>)}</WorkspaceSelect></label>
     <Button type="button" variant="outline" size="icon" className="h-10 w-10 shrink-0" disabled={busy||creatingCategory} aria-label={t('newRootCategory')} title={t('newRootCategory')} onClick={()=>{setNewParent('');setCreatingCategory(true)}}><Plus size={18}/></Button>
    </div>
    <div className="flex min-w-0 items-end gap-2">
     <label className={field+' flex-1'}>{t('subcategory')}<WorkspaceSelect className="block h-10 w-full" disabled={busy||creatingCategory||!root||!sub.length} value={draft.categoryId===root?'':draft.categoryId} onChange={e=>change({...draft,categoryId:e.target.value||root})}><option value="">{t('noSubcategory')}</option>{sub.map(c=><option key={c.id} value={c.id}>{label(c)}</option>)}</WorkspaceSelect></label>
     <Button type="button" variant="outline" size="icon" className="h-10 w-10 shrink-0" disabled={busy||creatingCategory||!draft.categoryId} aria-label={t('newSubcategory')} title={t('newSubcategory')} onClick={()=>{setNewParent(draft.categoryId);setCreatingCategory(true)}}><Plus size={18}/></Button>
    </div>
   </div>
   {creatingCategory&&<InlineCategoryEditor categories={categories} initialCategory={newParent} close={()=>setCreatingCategory(false)} onSaved={onCategoryCreated}/>}
   {(!moveOnly||showMoveTags)&&<label className={field}>{t('tags')}<WorkspaceInput className="block w-full" value={draft.tags} disabled={busy} onChange={e=>change({...draft,tags:e.target.value})} placeholder={t('tagsHint')}/></label>}
  </section>
 </div>
}

function InlineCategoryEditor({categories,initialCategory,close,onSaved}:{categories:LibraryCategory[];initialCategory:string;close:()=>void;onSaved:(entry:LibraryCategory)=>void}){
 const t=useTranslations('LinkLibrary'),[label,setLabel]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState('')
 const parent=initialCategory
 const pathLabel=(c:LibraryCategory):string=>{const p=categories.find(x=>x.id===c.parentId);return p?pathLabel(p)+' / '+c.label:c.label}
 const target=categories.find(c=>c.id===parent)
 async function save(){setBusy(true);setError('');try{const {data}=await api.post<LibraryCategory>(endpoint+'categories/',{label,parentId:parent});onSaved(data);close()}catch(e){setError(errorCode(e))}finally{setBusy(false)}}
 return <div className="workspace-panel min-w-0 space-y-3 p-3" role="group" aria-label={t('newCategory')}>
  <label className={field}>{t('categoryName')}<WorkspaceInput className="w-full" maxLength={120} value={label} disabled={busy} onChange={e=>setLabel(e.target.value)}/></label>
  <p className="text-sm text-muted-foreground">{target?t('categoryLocation',{path:pathLabel(target)}):t('newRootCategory')}</p>
  {error&&<p role="alert" className="text-sm text-error">{t(error)}</p>}
  <div className="flex flex-wrap justify-end gap-2"><Button type="button" variant="outline" disabled={busy} onClick={close}>{t('cancel')}</Button><Button type="button" disabled={busy||!label.trim()} onClick={save}>{t('save')}</Button></div>
 </div>
}

export function LinkEntryDialog({categories,initialCategory,close,onSaved,onCategoryCreated,editing,moveOnly=false}:{categories:LibraryCategory[];initialCategory:string;close:()=>void;onSaved:(entry:LibraryLink)=>void;onCategoryCreated:(entry:LibraryCategory)=>void;editing?:LibraryLink;moveOnly?:boolean}){
 const t=useTranslations('LinkLibrary'),video=editing?.kind==='video'
 const [draft,setDraft]=useState<Draft>(()=>editing?{title:editing.title,categoryId:editing.categoryId??'',url:editing.url??'',tags:editing.tags.join(', '),note:editing.note??''}:emptyDraft(initialCategory)),[busy,setBusy]=useState(false),[error,setError]=useState(''),[creatingCategory,setCreatingCategory]=useState(false)
 const categoryCreated=(item:LibraryCategory)=>{onCategoryCreated(item);setDraft(old=>({...old,categoryId:item.id}))}
 async function save(){setBusy(true);setError('');try{const {data}=editing?await api.patch<LibraryLink>(endpoint+editing.id+'/',moveOnly?{categoryId:draft.categoryId}:{...payload(draft),...(draft.title===editing.title?{title:undefined}:{})}):await api.post<LibraryLink>(endpoint,payload(draft));onSaved(data);close()}catch(e){setError(errorCode(e))}finally{setBusy(false)}}
 return <Dialog open size="lg" closeOnBackdrop={false} closeOnEsc={!busy&&!creatingCategory} onOpenChange={v=>{if(!v&&!busy&&!creatingCategory)close()}}>
  <DialogHeader title={t(moveOnly?'moveEntry':editing?'editEntry':'newLink')}/>
  <DialogContent className="space-y-3">
   {moveOnly&&<p className="truncate text-sm font-semibold">{editing?.title}</p>}
   <EntryFields draft={draft} change={setDraft} categories={categories} video={video} moveOnly={moveOnly} creatingCategory={creatingCategory} setCreatingCategory={setCreatingCategory} onCategoryCreated={categoryCreated} busy={busy}/>
   {error&&<p role="alert" className="text-sm text-error">{t(error)}</p>}
  </DialogContent>
  <DialogFooter><Button variant="outline" disabled={busy||creatingCategory} onClick={close}>{t('cancel')}</Button><Button disabled={busy||creatingCategory||!draft.title.trim()||(!video&&!draft.url.trim())} onClick={save}>{t(moveOnly?'moveEntry':'save')}</Button></DialogFooter>
 </Dialog>
}

export function EntryDeleteDialog({entry,canDeleteFile,close,onDeleted}:{entry:LibraryLink;canDeleteFile:boolean;close:()=>void;onDeleted:()=>void}){
 const t=useTranslations('LinkLibrary'),[busy,setBusy]=useState(false),[error,setError]=useState(''),[deleteFile,setDeleteFile]=useState(false),[confirmed,setConfirmed]=useState(false)
 const video=entry.kind==='video'
 async function remove(){if(deleteFile&&!confirmed)return;setBusy(true);setError('');try{await api.delete(endpoint+entry.id+'/',{data:deleteFile?{deleteFile:true,confirmId:entry.id}:{deleteFile:false}});onDeleted();close()}catch(e){setError(errorCode(e))}finally{setBusy(false)}}
 return <Dialog open size="md" closeOnBackdrop={false} closeOnEsc={!busy} onOpenChange={v=>{if(!v&&!busy)close()}}>
  <DialogHeader title={t('deleteEntry')}/><DialogContent className="space-y-3">
   <p className="break-words text-sm">{t('confirmDeleteEntry',{name:entry.title})}</p>
   {video&&<section className={formGroup}>
    <label className="flex items-start gap-2 text-sm"><input type="radio" name="deleteMode" checked={!deleteFile} disabled={busy} onChange={()=>{setDeleteFile(false);setConfirmed(false)}} className="mt-1 accent-primary"/><span>{t('deleteEntryOnly')}<span className="block text-xs text-muted-foreground">{t('deleteEntryOnlyHint')}</span></span></label>
    {canDeleteFile&&<><label className="flex items-start gap-2 text-sm"><input type="radio" name="deleteMode" checked={deleteFile} disabled={busy} onChange={()=>{setDeleteFile(true);setConfirmed(false)}} className="mt-1 accent-primary"/><span>{t('deleteEntryAndFile')}<span className="block text-xs text-muted-foreground">{entry.mediaPath}</span></span></label>
    {deleteFile&&<label className="flex items-start gap-2 text-sm text-error"><input type="checkbox" checked={confirmed} disabled={busy} onChange={e=>setConfirmed(e.target.checked)} className="mt-1 accent-primary"/>{t('confirmFileDeletion')}</label>}</>}
   </section>}
   {error&&<p role="alert" className="text-sm text-error">{t(error)}</p>}
  </DialogContent><DialogFooter><Button variant="outline" disabled={busy} onClick={close}>{t('cancel')}</Button><Button variant="outline" className="text-error" disabled={busy||(deleteFile&&!confirmed)} onClick={remove}>{t('deleteEntry')}</Button></DialogFooter>
 </Dialog>
}

export function CategoryDialog({categories,initialCategory,editing,close,onSaved}:{categories:LibraryCategory[];initialCategory:string;editing?:LibraryCategory;close:()=>void;onSaved:(entry:LibraryCategory)=>void}){
 const t=useTranslations('LinkLibrary'),[label,setLabel]=useState(editing?.label??''),[parent,setParent]=useState(initialCategory),[busy,setBusy]=useState(false),[error,setError]=useState('')
 const pathLabel=(c:LibraryCategory):string=>{const p=categories.find(x=>x.id===c.parentId);return p?pathLabel(p)+' / '+c.label:c.label}
 const target=categories.find(c=>c.id===parent)
 const allowed=editing?categories.filter(c=>!categoryContains(categories,editing.id,c.id)):[]
 async function save(){setBusy(true);setError('');try{const body={label,parentId:parent};const {data}=editing?await api.patch<LibraryCategory>(endpoint+'categories/'+editing.id.slice(7)+'/',body):await api.post<LibraryCategory>(endpoint+'categories/',body);onSaved(data);close()}catch(e){setError(errorCode(e))}finally{setBusy(false)}}
 return <Dialog open size="md" closeOnBackdrop={false} closeOnEsc={!busy} onOpenChange={v=>{if(!v&&!busy)close()}}><DialogHeader title={t(editing?'editCategory':parent?'newSubcategory':'newRootCategory')}/><DialogContent className="space-y-3">
  {editing?<label className={field}>{t('parentCategory')}<WorkspaceSelect className="w-full" disabled={busy} value={parent} onChange={e=>setParent(e.target.value)}><option value="">{t('rootCategory')}</option>{allowed.map(c=><option key={c.id} value={c.id}>{pathLabel(c)}</option>)}</WorkspaceSelect></label>:<p className="text-sm text-muted-foreground">{target?t('categoryLocation',{path:pathLabel(target)}):t('newRootCategory')}</p>}
  <label className={field}>{t('categoryName')}<WorkspaceInput className="w-full" disabled={busy} maxLength={120} value={label} onChange={e=>setLabel(e.target.value)}/></label>
  {error&&<p role="alert" className="text-sm text-error">{t(error)}</p>}</DialogContent><DialogFooter><Button variant="outline" disabled={busy} onClick={close}>{t('cancel')}</Button><Button disabled={busy||!label.trim()} onClick={save}>{t('save')}</Button></DialogFooter></Dialog>
}

export function CategoryDeleteDialog({item,close,onDeleted}:{item:LibraryCategory;close:()=>void;onDeleted:()=>void}){
 const t=useTranslations('LinkLibrary'),[busy,setBusy]=useState(false),[error,setError]=useState('')
 async function remove(){setBusy(true);setError('');try{await api.delete(endpoint+'categories/'+item.id.slice(7)+'/');onDeleted();close()}catch(e){setError(errorCode(e))}finally{setBusy(false)}}
 return <Dialog open size="sm" closeOnBackdrop={false} closeOnEsc={!busy} onOpenChange={v=>{if(!v&&!busy)close()}}><DialogHeader title={t('deleteCategory')}/><DialogContent><p className="text-sm">{t('confirmDeleteCategory',{name:item.label})}</p>{error&&<p role="alert" className="mt-2 text-sm text-error">{t(error)}</p>}</DialogContent><DialogFooter><Button variant="outline" disabled={busy} onClick={close}>{t('cancel')}</Button><Button variant="outline" className="text-error" disabled={busy} onClick={remove}>{t('deleteCategory')}</Button></DialogFooter></Dialog>
}

export function VideoImportDialog({categories,initialCategory,close,onSaved,onCategoryCreated}:{categories:LibraryCategory[];initialCategory:string;close:()=>void;onSaved:(entry:LibraryLink)=>void;onCategoryCreated:(entry:LibraryCategory)=>void}){
 const t=useTranslations('LinkLibrary'),locale=useLocale()
 const [files,setFiles]=useState<Candidate[]>([]),[index,setIndex]=useState(0),[loading,setLoading]=useState(true),[busy,setBusy]=useState(false),[error,setError]=useState(''),[limited,setLimited]=useState(false),[scanKey,setScanKey]=useState(0)
 const [draft,setDraft]=useState(()=>emptyDraft(initialCategory)),[metadata,setMetadata]=useState<Metadata>({}),[playback,setPlayback]=useState(''),[previewError,setPreviewError]=useState(false),[previewKey,setPreviewKey]=useState(0)
 const [creatingCategory,setCreatingCategory]=useState(false)
 const categoryCreated=(item:LibraryCategory)=>{onCategoryCreated(item);setDraft(old=>({...old,categoryId:item.id}))}
 const file=files[index]
 const mb=(bytes:number)=>new Intl.NumberFormat(locale,{maximumFractionDigits:1}).format(bytes/1000000)+' MB'
 useEffect(()=>{const abort=new AbortController();setLoading(true);setError('');setFiles([]);setIndex(0)
  api.post<{files:Candidate[];limited:boolean}>(endpoint+'scan/',{}, {signal:abort.signal}).then(({data})=>{if(!abort.signal.aborted){setFiles(data.files);setLimited(data.limited)}}).catch(e=>{if(!abort.signal.aborted)setError(errorCode(e))}).finally(()=>{if(!abort.signal.aborted)setLoading(false)})
  return()=>abort.abort()
 },[scanKey])
 useEffect(()=>{setPlayback('');setPreviewError(false);setMetadata({});if(!file)return
  const abort=new AbortController()
  api.post<{url:string}>(endpoint+'playback/',{token:file.token},{signal:abort.signal}).then(({data})=>{if(!abort.signal.aborted)setPlayback(data.url)}).catch(()=>{if(!abort.signal.aborted)setPreviewError(true)})
  return()=>abort.abort()
 },[file,previewKey])
 function next(){setDraft(old=>emptyDraft(old.categoryId));setMetadata({});setPlayback('');setIndex(i=>i+1)}
 async function save(){if(!file)return;setBusy(true);setError('');try{const {data}=await api.post<LibraryLink>(endpoint,{...payload(draft),token:file.token,...metadata});onSaved(data);next()}catch(e){setError(errorCode(e))}finally{setBusy(false)}}
 return <Dialog open size="xl" closeOnBackdrop={false} closeOnEsc={!busy&&!creatingCategory} onOpenChange={v=>{if(!v&&!busy&&!creatingCategory)close()}}><DialogHeader title={t('importVideo')}/>
  <DialogContent className="space-y-3">
   {loading?<p role="status" className="text-sm text-muted-foreground">{t('scanning')}</p>:file?<><p className="text-sm font-semibold">{t('fileProgress',{current:index+1,total:files.length})}</p><div className="grid grid-cols-1 items-start gap-3 min-w-0 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
    <div className={formGroup}>
     <h3 className={formHeading}>{t('videoPreview')}</h3>
     {playback&&!previewError?<LinkVideoPlayer key={playback} url={playback} preview onError={()=>setPreviewError(true)} onMetadata={setMetadata}/>:<div className="flex min-h-36 items-center justify-center p-2 text-sm text-muted-foreground">{t(previewError?'previewFailed':'loadingPreview')}</div>}
     {previewError&&<Button variant="outline" onClick={()=>setPreviewKey(k=>k+1)}>{t('retry')}</Button>}
     <p className="break-all text-xs text-secondary-foreground">{file.path}</p><p className="text-xs text-muted-foreground">{[mb(file.size),metadata.duration!==undefined?Math.floor(metadata.duration/60)+':'+String(Math.floor(metadata.duration%60)).padStart(2,'0'):'',metadata.width&&metadata.height?metadata.width+' × '+metadata.height:''].filter(Boolean).join(' · ')}</p>
    </div><EntryFields draft={draft} change={setDraft} categories={categories} video creatingCategory={creatingCategory} setCreatingCategory={setCreatingCategory} onCategoryCreated={categoryCreated} busy={busy}/>
   </div></>:<p className="text-sm text-muted-foreground">{t('noUnimported')}</p>}
   {limited&&<p className="text-xs text-warning">{t('scanLimited')}</p>}{error&&<p role="alert" className="text-sm text-error">{t(error)}</p>}
  </DialogContent><DialogFooter><Button variant="outline" disabled={busy||creatingCategory} onClick={close}>{t('cancel')}</Button>{file?<><Button variant="outline" disabled={busy||creatingCategory} onClick={()=>{setError('');next()}}>{t('skip')}</Button><Button disabled={busy||creatingCategory||!draft.title.trim()} onClick={save}>{t('saveNext')}</Button></>:<Button disabled={loading||busy} onClick={()=>setScanKey(k=>k+1)}>{t('scanAgain')}</Button>}</DialogFooter>
 </Dialog>
}

// iPads can identify as desktop Safari, including in an installed web app.
// Keep our existing in-app surface on Apple mobile devices.
function supportsNativeVideoSurface(element:HTMLElement) {
 const appleMobile=/iPad|iPhone|iPod/i.test(navigator.userAgent) ||
  (/Mac/i.test(navigator.platform) && navigator.maxTouchPoints>1)
 return !appleMobile && document.fullscreenEnabled && typeof element.requestFullscreen==='function'
}

export function VideoPlaybackDialog({entry,close,initialUrl,videoElementRef}:{entry:LibraryLink;close:()=>void;initialUrl:string;videoElementRef:RefObject<HTMLVideoElement|null>}){
 const t=useTranslations('LinkLibrary'),[url,setUrl]=useState(initialUrl),[error,setError]=useState(false),[retry,setRetry]=useState(0)
 const [fullscreen,setFullscreen]=useState(false)
 const dialog=useRef<HTMLDialogElement>(null)
 const surface=useRef<HTMLDivElement>(null)
 const nativeActive=useRef(false)
 const nativeExitedAt=useRef(-Infinity)
 useLayoutEffect(()=>{
  const element=dialog.current,target=surface.current
  if(!element||!target)return
  const roots=[document.documentElement,document.body]
  const saved=roots.map(root=>({overflow:root.style.overflow,overscroll:root.style.overscrollBehavior}))
  roots.forEach(root=>{root.style.overflow='hidden';root.style.overscrollBehavior='none'})
  element.showModal()
  const syncFullscreen=()=>{
   if(document.fullscreenElement===target){nativeActive.current=true;setFullscreen(true)}
   else if(nativeActive.current){nativeActive.current=false;nativeExitedAt.current=performance.now();setFullscreen(false)}
  }
  document.addEventListener('fullscreenchange',syncFullscreen)
  return()=>{
   document.removeEventListener('fullscreenchange',syncFullscreen)
   if(document.fullscreenElement===target)void document.exitFullscreen().catch(()=>undefined)
   if(element.open)element.close()
   roots.forEach((root,index)=>{root.style.overflow=saved[index].overflow;root.style.overscrollBehavior=saved[index].overscroll})
  }
 },[])
 function leaveFullscreen(){
  if(surface.current&&document.fullscreenElement===surface.current){
   void document.exitFullscreen().catch(()=>undefined)
  }else setFullscreen(false)
 }
 function toggleFullscreen(){
  if(fullscreen){leaveFullscreen();return}
  const target=surface.current
  setFullscreen(true)
  // Request the whole custom player, not the video or the dialog. Must be
  // invoked in the original click, not in an effect after user activation.
  // If the request is unsupported or rejected, retain in-app fullscreen.
  if(target&&supportsNativeVideoSurface(target)){
   void target.requestFullscreen().catch(()=>undefined)
  }
 }
 useEffect(()=>{
  if(initialUrl&&!retry)return
  const abort=new AbortController();setError(false);setUrl('')
  api.post<{url:string}>(endpoint+'playback/',{id:entry.id},{signal:abort.signal}).then(({data})=>{if(!abort.signal.aborted)setUrl(data.url)}).catch(()=>{if(!abort.signal.aborted)setError(true)})
  return()=>abort.abort()
 },[entry.id,initialUrl,retry])
 return createPortal(<dialog ref={dialog} aria-label={entry.title} onCancel={e=>{e.preventDefault();e.stopPropagation();if(performance.now()-nativeExitedAt.current<250)return;if(fullscreen)leaveFullscreen();else close()}}
  onClick={e=>{if(!fullscreen&&e.target===e.currentTarget){const r=e.currentTarget.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)close()}}}
  className={fullscreen?'fixed inset-0 m-0 h-dvh w-full max-h-none max-w-none overflow-hidden border-0 bg-black text-white p-0 overscroll-none backdrop:bg-black':'m-auto h-[min(85dvh,52.875vw,40.5rem)] w-[min(94vw,72rem)] max-h-none max-w-none overflow-hidden rounded-xl border-0 bg-black p-0 text-white shadow-2xl backdrop:bg-black/65'}>
  <div ref={surface} className="relative h-full w-full bg-black fullscreen:h-full fullscreen:w-full">
   {url&&!error?<LinkVideoPlayer key={url} url={url} fullscreen={fullscreen} title={entry.title} note={entry.note} close={close} videoElementRef={videoElementRef} autoStart={!initialUrl||retry>0} toggleFullscreen={toggleFullscreen} onError={()=>setError(true)}/>:<div className="relative grid h-full w-full place-items-center bg-black p-5 text-center text-sm text-white/80" role="status"><button type="button" className="absolute right-3 top-3 flex size-10 items-center justify-center rounded-full text-white hover:bg-white/10" aria-label={t('cancel')} onClick={close}><X size={21}/></button><div>{t(error?'previewFailed':'loadingPreview')}{error&&<button type="button" className="ml-2 underline" onClick={()=>setRetry(i=>i+1)}>{t('retry')}</button>}</div></div>}
  </div>
 </dialog>,document.body)
}
