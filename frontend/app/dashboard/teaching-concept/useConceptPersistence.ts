'use client'

import {useCallback,useEffect,useRef,useState} from 'react'
import api from '@/services/api'
import type {ConceptState,Snapshot} from './concept'

export const endpoint='/lessons/teaching-concept/students/'

/** One in-flight write per pupil. Never apply an older response to newer edits. */
export function useConceptPersistence(studentId:string,initial:Snapshot,onPending:(value:boolean)=>void,leaveWarning:string,readOnly=false){
 const [state,renderState]=useState(initial.state)
 const [saveStatus,setSaveStatus]=useState<'saved'|'saving'|'error'|'conflict'>('saved')
 const latest=useRef(initial.state),saved=useRef(initial.state),revision=useRef(initial.revision)
 const inFlight=useRef(false),failed=useRef(false),active=useRef(true)
 const pump=useCallback(async()=>{
  if(readOnly||inFlight.current||failed.current||latest.current===saved.current||!active.current)return
  inFlight.current=true
  setSaveStatus('saving')
  try{
   while(active.current&&latest.current!==saved.current){
    const value=latest.current
    const previous=saved.current
    const nextEvents=new Map(value.events.map(e=>[e.id,e]))
    const deletedEventIds=previous.events.filter(e=>!nextEvents.has(e.id)).map(e=>e.id)
    const clearedNoteIds=previous.events.filter(e=>e.note&&nextEvents.has(e.id)&&!nextEvents.get(e.id)?.note).map(e=>e.id)
    const response=await api.put<Snapshot>(endpoint+studentId+'/',{revision:revision.current,state:value,deletedEventIds,clearedNoteIds})
    revision.current=response.data.revision
    saved.current=value
   }
   if(active.current){setSaveStatus('saved');onPending(false)}
  }catch(error){
   failed.current=true
   if(active.current){
    const status=(error as {response?:{status?:number}})?.response?.status
    setSaveStatus(status===409?'conflict':'error')
    onPending(true)
   }
  }finally{inFlight.current=false}
 },[studentId,onPending,readOnly])
 const setState=useCallback((update:ConceptState|((old:ConceptState)=>ConceptState))=>{
  if(readOnly)return
  const value=typeof update==='function'?update(latest.current):update
  if(value===latest.current)return
  latest.current=value
  renderState(value)
  onPending(true)
  void pump()
 },[onPending,pump,readOnly])
 const retry=useCallback(()=>{failed.current=false;void pump()},[pump])
 // Browser refresh and external navigation must not silently discard unsaved work.
 useEffect(()=>{
  active.current=true
  const warn=(event:BeforeUnloadEvent)=>{if(latest.current!==saved.current){event.preventDefault();event.returnValue=''}}
  const guard=(event:MouseEvent)=>{
   if(latest.current===saved.current||event.defaultPrevented||event.ctrlKey||event.metaKey||event.shiftKey||event.altKey)return
   const target=event.target instanceof Element?event.target.closest('a[href]'):null
   if(!target||target.getAttribute('target')==='_blank')return
   const href=new URL((target as HTMLAnchorElement).href,window.location.href)
   if(href.pathname.startsWith('/dashboard/teaching-concept'))return
   if(!window.confirm(leaveWarning)){event.preventDefault();event.stopPropagation()}
  }
  window.addEventListener('beforeunload',warn);document.addEventListener('click',guard,true)
  return()=>{active.current=false;window.removeEventListener('beforeunload',warn);document.removeEventListener('click',guard,true)}
 },[leaveWarning])
 return {state,setState,saveStatus,retry}
}
