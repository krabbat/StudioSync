'use client'
import {useLayoutEffect,useRef,useState,type ReactNode} from 'react'

export function HistoryList({count,label,children,maxVisible=8}:{count:number;label:string;children:ReactNode;maxVisible?:number}){
 const ref=useRef<HTMLDivElement>(null)
 const [height,setHeight]=useState<number>()
 useLayoutEffect(()=>{
  const root=ref.current
  if(!root||count<=maxVisible){setHeight(undefined);return}
  const measure=()=>{
   const rows=Array.from(root.querySelectorAll('tbody > tr, [data-history-row]'))
   if(rows.length<=maxVisible){setHeight(undefined);return}
   if(!root.getClientRects().length)return
   const bounds=root.getBoundingClientRect()
   const lastVisible=rows[maxVisible-1].getBoundingClientRect()
   if(!lastVisible.height)return
   setHeight(Math.ceil(lastVisible.bottom-bounds.top+root.scrollTop+root.offsetHeight-root.clientHeight))
  }
  measure()
  const observer=new ResizeObserver(measure)
  observer.observe(root)
  for(const row of Array.from(root.querySelectorAll('thead, tbody > tr, [data-history-row]')).slice(0,maxVisible+1))observer.observe(row)
  return()=>observer.disconnect()
 },[count,children,maxVisible])
 return <div ref={ref} className="history-list min-w-0 max-w-full overflow-auto overscroll-y-auto" style={count>maxVisible?{maxHeight:height}:undefined} tabIndex={count>maxVisible?0:undefined} aria-label={label}>{children}</div>
}
