'use client'
import {useLayoutEffect,useRef,useState,type ReactNode} from 'react'

export function HistoryList({count,label,children}:{count:number;label:string;children:ReactNode}){
 const ref=useRef<HTMLDivElement>(null)
 const [height,setHeight]=useState<number>()
 useLayoutEffect(()=>{
  const root=ref.current
  if(!root||count<=8){setHeight(undefined);return}
  const measure=()=>{
   const rows=Array.from(root.querySelectorAll('tbody > tr, [data-history-row]'))
   if(rows.length<=8){setHeight(undefined);return}
   if(!root.getClientRects().length)return
   const bounds=root.getBoundingClientRect()
   const eighth=rows[7].getBoundingClientRect()
   if(!eighth.height)return
   setHeight(Math.ceil(eighth.bottom-bounds.top+root.scrollTop+root.offsetHeight-root.clientHeight))
  }
  measure()
  const observer=new ResizeObserver(measure)
  observer.observe(root)
  for(const row of Array.from(root.querySelectorAll('thead, tbody > tr, [data-history-row]')).slice(0,9))observer.observe(row)
  return()=>observer.disconnect()
 },[count,children])
 return <div ref={ref} className="history-list min-w-0 max-w-full overflow-auto overscroll-y-auto" style={count>8?{maxHeight:height}:undefined} tabIndex={count>8?0:undefined} aria-label={label}>{children}</div>
}
