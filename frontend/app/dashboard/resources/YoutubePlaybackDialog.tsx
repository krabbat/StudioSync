'use client'

import {useLayoutEffect,useRef} from 'react'
import {createPortal} from 'react-dom'
import {useTranslations} from 'next-intl'
import {ArrowUpRight,X} from 'lucide-react'
import type {LibraryLink} from './linkLibraryModel.mjs'

// YouTube owns the entire playback surface. No custom controls or overlays
// obstruct the iframe, its advertising, or its native fullscreen button.
export default function YoutubePlaybackDialog({entry,videoId,close}:{entry:LibraryLink;videoId:string;close:()=>void}){
 const t=useTranslations('LinkLibrary')
 const dialog=useRef<HTMLDialogElement>(null)
 useLayoutEffect(()=>{
  const element=dialog.current
  if(!element)return
  const previous=document.activeElement instanceof HTMLElement?document.activeElement:null
  const roots=[document.documentElement,document.body]
  const saved=roots.map(root=>({overflow:root.style.overflow,overscroll:root.style.overscrollBehavior}))
  roots.forEach(root=>{root.style.overflow='hidden';root.style.overscrollBehavior='none'})
  element.showModal()
  return()=>{
   if(element.open)element.close()
   roots.forEach((root,index)=>{root.style.overflow=saved[index].overflow;root.style.overscrollBehavior=saved[index].overscroll})
   previous?.focus({preventScroll:true})
  }
 },[])
 const source='https://www.youtube-nocookie.com/embed/'+encodeURIComponent(videoId)+'?autoplay=1&playsinline=1&controls=1&fs=1'
 const original='https://www.youtube.com/watch?v='+encodeURIComponent(videoId)
 return createPortal(<dialog ref={dialog} aria-label={entry.title} onCancel={e=>{e.preventDefault();e.stopPropagation();close()}}
  className="m-auto w-[min(94vw,72rem)] max-w-none max-h-[94dvh] overflow-auto rounded-xl border-0 bg-black p-0 text-white shadow-2xl backdrop:bg-black/65">
  <div className="flex min-w-0 items-center gap-2 px-3 py-2">
   <h2 className="min-w-0 flex-1 truncate text-sm font-medium">{entry.youtubeTitle??entry.title}</h2>
   <button type="button" className="flex size-10 shrink-0 items-center justify-center rounded-full hover:bg-white/10 focus-visible:outline focus-visible:outline-white" aria-label={t('cancel')} onClick={close}><X size={21}/></button>
  </div>
  <iframe className="block h-[min(78dvh,52.875vw,40.5rem)] min-h-[200px] w-full border-0 bg-black" src={source} title={entry.youtubeTitle??entry.title}
   allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share; fullscreen"
   allowFullScreen referrerPolicy="strict-origin-when-cross-origin"/>
  <div className="flex justify-end px-3 py-2">
   <a href={original} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-9 items-center gap-1 text-xs text-white/80 hover:text-white focus-visible:outline focus-visible:outline-white">{t('openOnYoutube')}<ArrowUpRight size={14}/></a>
  </div>
 </dialog>,document.body)
}
