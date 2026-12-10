'use client'

import {useEffect,useId,useRef,useState,type ReactNode} from 'react'
import {createPortal} from 'react-dom'
import {Info,X} from 'lucide-react'
import {useTranslations} from 'next-intl'

type Gesture = 'openMaterial'|'materialContext'|'newAppointment'|'editAppointment'|'calendarSwipe'|'audioJump'|'audioToggle'|'audioVolume'|'scoreJump'|'scoreToggle'|'zoom'|'activateWriting'|'penChoice'|'undoDrawing'|'drawingZoom'|'straightLine'
export default function GestureInfo({gestures=[],className='',title,children}:{gestures?:readonly Gesture[];className?:string;title?:string;children?:ReactNode}){
 const t=useTranslations('GestureHelp'),id=useId()
 const heading=title??t('title')
 const [host,setHost]=useState<HTMLElement|null>(null)
 const popup=useRef<HTMLDialogElement>(null)
 const trigger=useRef<HTMLButtonElement>(null)
 useEffect(()=>{
  if(!host)return
  const el=popup.current
  if(el&&!el.open)el.showModal()
  return()=>{if(el?.open)el.close()}
 },[host])
 function close(){popup.current?.close();setHost(null)}
 return <span className={'inline-flex shrink-0 align-middle '+className}>
  <button ref={trigger} type="button" aria-label={heading} aria-haspopup="dialog" aria-expanded={!!host} title={heading}
   className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline focus-visible:outline-ring touch-manipulation"
   onClick={e=>{e.stopPropagation();setHost(e.currentTarget.closest('dialog')??(document.fullscreenElement instanceof HTMLElement?document.fullscreenElement:document.body))}}>
   <Info size={18} strokeWidth={1.8} aria-hidden="true"/>
  </button>
  {host&&createPortal(<dialog ref={popup} aria-labelledby={id} onCancel={e=>{e.preventDefault();e.stopPropagation();close()}} onClose={e=>{e.stopPropagation();setHost(null);trigger.current?.focus()}}
   onKeyDown={e=>{e.stopPropagation();if(e.key==='Escape'){e.preventDefault();close()}}}
   onClick={e=>{e.stopPropagation();if(e.target===e.currentTarget)close()}} onDoubleClick={e=>e.stopPropagation()}
   onPointerDown={e=>e.stopPropagation()} onTouchStart={e=>e.stopPropagation()} onTouchMove={e=>e.stopPropagation()} onTouchEnd={e=>e.stopPropagation()}
   style={{width:'min(25rem, calc(100% - 2rem))'}} className="fixed inset-0 m-auto w-full max-w-[25rem] max-h-[85dvh] overflow-y-auto rounded-design-panel border border-border bg-popover text-popover-foreground p-0 shadow-design-raised backdrop:bg-black/40 normal-case tracking-normal text-left font-normal text-sm">
   <div className="p-4 space-y-3">
    <div className="flex items-center justify-between gap-3"><h2 id={id} className="text-base font-semibold">{heading}</h2><button type="button" autoFocus aria-label={t('close')} className="inline-flex items-center justify-center h-8 w-8 rounded-full hover:bg-muted focus-visible:outline focus-visible:outline-ring" onClick={close}><X size={18}/></button></div>
    {gestures.length>0&&<dl className="space-y-2">{gestures.map(key=><div key={key}><dt className="font-semibold">{t(key+'.action')}</dt><dd className="text-muted-foreground">{t(key+'.detail')}</dd></div>)}</dl>}
    {children}
   </div>
  </dialog>,host)}
 </span>
}
