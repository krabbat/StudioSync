'use client'

import { useEffect, useRef, useState, type ReactNode } from 'react'
import api from '@/services/api'
import { thumbnailCacheEpoch } from '@/lib/materialThumbnailCache'
import type { LibraryLink } from './linkLibraryModel.mjs'

const slots = Array.from({length:4},()=>Promise.resolve())
let nextSlot = 0

function schedule(work:()=>Promise<void>){
 const index=nextSlot++%slots.length
 slots[index]=slots[index].then(work).catch(()=>undefined)
}

function delay(signal:AbortSignal,ms:number){
 return new Promise<void>((resolve,reject)=>{
  if(signal.aborted){reject(signal.reason);return}
  const abort=()=>{clearTimeout(timer);reject(signal.reason)}
  const timer=setTimeout(()=>{signal.removeEventListener('abort',abort);resolve()},ms)
  signal.addEventListener('abort',abort,{once:true})
 })
}

export default function LinkVideoThumbnail({entry,userId,fallback}:{entry:LibraryLink;userId:string;fallback:ReactNode}){
 const element=useRef<HTMLSpanElement>(null)
 const [image,setImage]=useState<{key:string;url:string}|null>(null)
 const key=JSON.stringify([userId,entry.id,entry.mediaPath,entry.size])
 useEffect(()=>{
  if(!element.current||!userId)return
  const abort=new AbortController()
  const epoch=thumbnailCacheEpoch()
  const active=()=>!abort.signal.aborted&&epoch===thumbnailCacheEpoch()
  let objectUrl=''
  let started=false
  const load=()=>{
   if(started)return
   started=true
   schedule(async()=>{
    for(let attempt=0;attempt<24&&active();attempt++){
     const response=await api.get<Blob>('/resources/link-library/'+entry.id+'/thumbnail/',{
      responseType:'blob',signal:abort.signal,timeout:15000,
      validateStatus:status=>[200,202,415].includes(status),
     })
     if(!active())return
     if(response.status===415)return
     if(response.status===200){
      if(response.data.type!=='image/png'||!response.data.size)return
      objectUrl=URL.createObjectURL(response.data)
      setImage({key,url:objectUrl})
      return
     }
     await delay(abort.signal,3000+Math.random()*800)
    }
   })
  }
  const observer=typeof IntersectionObserver!=='undefined'?new IntersectionObserver(items=>{
   if(items.some(item=>item.isIntersecting)){observer?.disconnect();load()}
  },{rootMargin:'200px'}):null
  if(observer)observer.observe(element.current)
  else load()
  return()=>{abort.abort();observer?.disconnect();if(objectUrl)URL.revokeObjectURL(objectUrl)}
 },[key,userId,entry.id])
 return <span ref={element} className="flex h-full w-full min-w-0 items-center justify-center overflow-hidden">
  {image?.key===key?<img src={image.url} alt="" draggable={false} decoding="async" className="block h-full w-full object-contain" onError={()=>setImage(null)}/>:fallback}
 </span>
}
