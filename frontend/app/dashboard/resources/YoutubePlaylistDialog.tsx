'use client'

import {useEffect,useRef,useState} from 'react'
import {useTranslations} from 'next-intl'
import {Youtube} from 'lucide-react'
import {Button} from '@/components/ui/button'
import {Dialog,DialogHeader,DialogContent,DialogFooter} from '@/components/ui/dialog'
import {WorkspaceInput} from '@/components/ui/workspace'
import api from '@/services/api'
import {EntryFields,errorCode} from './LinkLibraryDialogs'
import {type LibraryCategory,type LibraryLink} from './linkLibraryModel.mjs'

type Item={id:string;title:string;url:string;thumbnail:string;token:string;imported:boolean}
type Preview={items:Item[];cursor:string;unavailable:number}
const endpoint='/resources/link-library/youtube/'
const group='min-w-0 rounded-design-control border border-border bg-muted p-3 space-y-3 sm:p-4'

export default function YoutubePlaylistDialog({categories,initialCategory,close,onSaved,onCategoryCreated}:{categories:LibraryCategory[];initialCategory:string;close:()=>void;onSaved:(entries:LibraryLink[])=>void;onCategoryCreated:(entry:LibraryCategory)=>void}){
 const t=useTranslations('LinkLibrary')
 const [playlist,setPlaylist]=useState('')
 const [loadedPlaylist,setLoadedPlaylist]=useState('')
 const [items,setItems]=useState<Item[]>([])
 const [selected,setSelected]=useState<string[]>([])
 const [cursor,setCursor]=useState('')
 const [unavailable,setUnavailable]=useState(0)
 const [loaded,setLoaded]=useState(false)
 const [busy,setBusy]=useState(false)
 const [error,setError]=useState('')
 const [result,setResult]=useState<{count:number;skipped:number}|null>(null)
 const [creatingCategory,setCreatingCategory]=useState(false)
 const [draft,setDraft]=useState({title:'',categoryId:initialCategory,url:'',tags:'',note:''})
 const controller=useRef<AbortController|null>(null)
 useEffect(()=>()=>controller.current?.abort(),[])
 const selectable=items.filter(item=>!item.imported)
 const selectedItems=selectable.filter(item=>selected.includes(item.id))
 const categoryCreated=(item:LibraryCategory)=>{onCategoryCreated(item);setDraft(old=>({...old,categoryId:item.id}))}
 async function load(more=false){
  if(busy||!playlist.trim())return
  const input=more?loadedPlaylist:playlist.trim()
  const abort=new AbortController();controller.current=abort
  let next=more?cursor:'',found:Item[]=[],missing=0
  setBusy(true);setError('');setResult(null);setLoaded(false);setItems([]);setSelected([]);setUnavailable(0);setCursor('');setLoadedPlaylist(input)
  try{
   // Load up to 500 items per batch, continuing via the signed server cursor.
   for(let page=0;page<10;page++){
    const response=await api.post<Preview>(endpoint+'preview/',{playlist:input,cursor:next},{signal:abort.signal,timeout:22000})
    if(abort.signal.aborted)return
    const data=response.data
    const seen=new Set(found.map(item=>item.id))
    found=[...found,...data.items.filter(item=>!seen.has(item.id))]
    missing+=data.unavailable
    next=data.cursor
    setItems(found);setSelected(found.filter(item=>!item.imported).map(item=>item.id));setUnavailable(missing);setCursor(next)
    if(!next)break
   }
   setLoaded(true)
  }catch(e){if(!abort.signal.aborted){setError(errorCode(e));setLoaded(found.length>0);setCursor(next)}}finally{if(!abort.signal.aborted)setBusy(false)}
 }
 async function save(){
  if(!selectedItems.length||busy)return
  setBusy(true);setError('');setResult(null)
  try{
   const tags=[...new Set(draft.tags.split(',').map(tag=>tag.trim()).filter(Boolean))]
   const {data}=await api.post<{entries:LibraryLink[];skipped:number}>(endpoint+'import/',{tokens:selectedItems.map(item=>item.token),categoryId:draft.categoryId,tags})
   onSaved(data.entries)
   const done=new Set(selectedItems.map(item=>item.id))
   setItems(old=>old.map(item=>done.has(item.id)?{...item,imported:true}:item))
   setSelected([])
   setResult({count:data.entries.length,skipped:data.skipped})
  }catch(e){setError(errorCode(e))}finally{setBusy(false)}
 }
 return <Dialog open size="xl" closeOnBackdrop={false} closeOnEsc={!busy&&!creatingCategory} onOpenChange={v=>{if(!v&&!busy&&!creatingCategory)close()}}>
  <DialogHeader title={t('youtubeImport')}/>
  <DialogContent className="space-y-3">
   <section className={group}>
    <h3 className="flex items-center gap-2 text-sm font-bold"><Youtube size={20}/> YouTube</h3>
    <div className="flex min-w-0 flex-wrap items-end gap-2">
     <label className="block min-w-[12rem] flex-1 space-y-1 text-sm font-medium text-secondary-foreground">{t('youtubePlaylistUrl')}<WorkspaceInput className="w-full" value={playlist} maxLength={2048} disabled={busy} placeholder="https://www.youtube.com/playlist?list=..." onChange={e=>{setPlaylist(e.target.value);setLoaded(false);setItems([]);setSelected([]);setCursor('');setError('');setResult(null)}}/></label>
     <Button variant="outline" disabled={busy||!playlist.trim()} onClick={()=>void load()}>{t('youtubeLoad')}</Button>
    </div>
    <p className="text-xs text-muted-foreground">{t('youtubeHint')}</p>
    <p className="text-xs text-muted-foreground"><a href="https://www.youtube.com/t/terms" target="_blank" rel="noopener noreferrer" className="underline">{t('youtubeTerms')}</a> · <a href="https://policies.google.com/privacy" target="_blank" rel="noopener noreferrer" className="underline">{t('youtubePrivacy')}</a> · <a href="/privacy/" target="_blank" rel="noopener noreferrer" className="underline">{t('youtubeAppPrivacy')}</a></p>
   </section>
   {busy&&<p role="status" className="text-sm text-muted-foreground">{t('youtubeWorking')}</p>}
   {error&&<p role="alert" className="text-sm text-error">{t(error)}</p>}
   {result&&<p role="status" className="text-sm text-success">{t('youtubeResult',result)}</p>}
   {(loaded||items.length>0)&&<>
    <div className="grid min-w-0 grid-cols-1 items-start gap-3 md:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
     <section className={group}>
      <div className="flex flex-wrap items-center justify-between gap-2">
       <h3 className="text-sm font-bold">{t('youtubeSelection',{selected:selectedItems.length,total:selectable.length})}</h3>
       <div className="flex gap-1"><Button variant="ghost" size="sm" disabled={busy} onClick={()=>setSelected(selectable.map(item=>item.id))}>{t('selectAll')}</Button><Button variant="ghost" size="sm" disabled={busy} onClick={()=>setSelected([])}>{t('clearSelection')}</Button></div>
      </div>
      {!items.length&&<p className="text-sm text-muted-foreground">{t('youtubeNoVideos')}</p>}
      <div className="max-h-[36dvh] space-y-1 overflow-y-auto overscroll-contain">
       {items.map(item=><label key={item.id} className={'flex min-w-0 items-center gap-2 rounded-design-control p-2 '+(item.imported?'opacity-60':'bg-card')}>
        <input type="checkbox" className="size-4 shrink-0 accent-primary" checked={item.imported||selected.includes(item.id)} disabled={busy||item.imported} onChange={e=>setSelected(old=>e.target.checked?[...old,item.id]:old.filter(id=>id!==item.id))}/>
        {item.thumbnail?<img src={item.thumbnail} referrerPolicy="no-referrer" alt="" className="aspect-video w-20 shrink-0 rounded-design-control object-contain" loading="lazy"/>:<Youtube size={24} className="shrink-0"/>}
        <span className="min-w-0 flex-1"><span className="block break-words text-sm">{item.title}</span>{item.imported&&<span className="block text-xs text-muted-foreground">{t('youtubeAlreadyImported')}</span>}</span>
       </label>)}
      </div>
      {!!unavailable&&<p className="text-xs text-muted-foreground">{t('youtubeUnavailableCount',{count:unavailable})}</p>}
      {cursor&&<p className="text-xs text-muted-foreground">{t('youtubeMoreHint')}</p>}
     </section>
     <EntryFields draft={draft} change={setDraft} categories={categories} moveOnly showMoveTags creatingCategory={creatingCategory} setCreatingCategory={setCreatingCategory} onCategoryCreated={categoryCreated} busy={busy}/>
    </div>
   </>}
  </DialogContent>
  <DialogFooter><Button variant="outline" disabled={busy||creatingCategory} onClick={close}>{t('cancel')}</Button>{cursor&&loaded&&<Button variant="outline" disabled={busy||creatingCategory||selectedItems.length>0} onClick={()=>void load(true)}>{t('youtubeLoadMore')}</Button>}<Button disabled={busy||creatingCategory||!loaded||!selectedItems.length} onClick={()=>void save()}>{t('youtubeImportSelected',{count:selectedItems.length})}</Button></DialogFooter>
 </Dialog>
}
