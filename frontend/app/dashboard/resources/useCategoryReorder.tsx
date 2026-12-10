'use client'

import {useEffect,useRef,useState,type PointerEvent} from 'react'
import {GripVertical} from 'lucide-react'
import {reorderCategories,type LibraryCategory} from './linkLibraryModel.mjs'

type Target={id:string;after:boolean}
type Drag={source:string;parent:string;pointer:number;handle:HTMLButtonElement;x:number;y:number;startX:number;startY:number;active:boolean;frame:number;target:Target|null}
export function useCategoryReorder(categories:LibraryCategory[],enabled:boolean,save:(ids:string[])=>void){
 const scrollRef=useRef<HTMLDivElement>(null)
 const current=useRef<Drag|null>(null)
 const latest=useRef({categories,enabled,save})
 latest.current={categories,enabled,save}
 const [sourceId,setSourceId]=useState<string|null>(null)
 const [target,setTarget]=useState<Target|null>(null)
 function locate(drag:Drag):Target|null{
  const box=scrollRef.current
  if(!box)return null
  const bounds=box.getBoundingClientRect()
  if(drag.x<bounds.left||drag.x>bounds.right||drag.y<bounds.top||drag.y>bounds.bottom)return null
  const row=document.elementFromPoint(drag.x,drag.y)?.closest<HTMLElement>('[data-category-row]')
  const id=row?.dataset.categoryRow
  const item=latest.current.categories.find(c=>c.id===id)
  if(!row||!item||item.id===drag.source||(item.parentId||'')!==drag.parent)return null
  const rect=row.getBoundingClientRect()
  return {id:item.id,after:drag.y>=rect.top+rect.height/2}
 }
 function paint(drag:Drag){
  if(current.current!==drag||!drag.active)return
  const box=scrollRef.current
  if(box){
   const bounds=box.getBoundingClientRect()
   if(drag.x>=bounds.left&&drag.x<=bounds.right&&drag.y>=bounds.top&&drag.y<=bounds.bottom){
    if(drag.y-bounds.top<36)box.scrollTop-=8
    else if(bounds.bottom-drag.y<36)box.scrollTop+=8
   }
  }
  drag.target=locate(drag)
  setTarget(old=>old?.id===drag.target?.id&&old?.after===drag.target?.after?old:drag.target)
  drag.frame=requestAnimationFrame(()=>paint(drag))
 }
 function begin(e:PointerEvent<HTMLButtonElement>,item:LibraryCategory){
  if(!latest.current.enabled||!e.isPrimary||e.button!==0||current.current)return
  e.preventDefault()
  const handle=e.currentTarget
  handle.focus({preventScroll:true})
  handle.setPointerCapture(e.pointerId)
  current.current={source:item.id,parent:item.parentId||'',pointer:e.pointerId,handle,x:e.clientX,y:e.clientY,startX:e.clientX,startY:e.clientY,active:false,frame:0,target:null}
 }
 function move(e:PointerEvent<HTMLButtonElement>){
  const drag=current.current
  if(!drag||drag.pointer!==e.pointerId)return
  drag.x=e.clientX;drag.y=e.clientY
  if(!drag.active&&Math.hypot(drag.x-drag.startX,drag.y-drag.startY)>=5){
   drag.active=true;setSourceId(drag.source);paint(drag)
  }
 }
 function finish(pointer:number,commit=false){
  const drag=current.current
  if(!drag||drag.pointer!==pointer)return
  const drop=commit&&drag.active?locate(drag):null
  current.current=null
  cancelAnimationFrame(drag.frame)
  if(drag.handle.hasPointerCapture(pointer))drag.handle.releasePointerCapture(pointer)
  setSourceId(null);setTarget(null)
  if(drop&&latest.current.enabled){
   const ids=reorderCategories(latest.current.categories,drag.source,drop.id,drop.after)
   if(ids)latest.current.save(ids)
  }
 }
 function keyboard(item:LibraryCategory,direction:-1|1){
  if(!latest.current.enabled||current.current)return
  const siblings=latest.current.categories.filter(c=>(c.parentId||'')===(item.parentId||''))
  const next=siblings[siblings.findIndex(c=>c.id===item.id)+direction]
  if(!next)return
  const ids=reorderCategories(latest.current.categories,item.id,next.id,direction===1)
  if(ids)latest.current.save(ids)
 }
 useEffect(()=>{
  if(!enabled&&current.current)finish(current.current.pointer)
 },[enabled])
 useEffect(()=>()=>{const drag=current.current;if(drag){current.current=null;cancelAnimationFrame(drag.frame);if(drag.handle.hasPointerCapture(drag.pointer))drag.handle.releasePointerCapture(drag.pointer)}},[])
 return {scrollRef,sourceId,target,begin,move,finish,keyboard}
}

export function CategoryGrip({item,label,disabled,reorder}:{item:LibraryCategory;label:string;disabled:boolean;reorder:ReturnType<typeof useCategoryReorder>}){
 return <button type="button" aria-label={label} title={label} disabled={disabled}
  className="flex min-h-8 w-7 shrink-0 touch-none select-none items-center justify-center rounded-design-control text-muted-foreground cursor-grab active:cursor-grabbing focus-visible:outline focus-visible:outline-ring disabled:opacity-40"
  onPointerDown={e=>reorder.begin(e,item)} onPointerMove={reorder.move}
  onPointerUp={e=>reorder.finish(e.pointerId,true)} onPointerCancel={e=>reorder.finish(e.pointerId)} onLostPointerCapture={e=>reorder.finish(e.pointerId)}
  onContextMenu={e=>e.preventDefault()} onClick={e=>e.stopPropagation()}
  onKeyDown={e=>{if(e.key==='ArrowUp'||e.key==='ArrowDown'){e.preventDefault();reorder.keyboard(item,e.key==='ArrowUp'?-1:1)}else if(e.key==='Escape'&&reorder.sourceId){e.preventDefault()}}}>
  <GripVertical size={17} aria-hidden="true"/>
 </button>
}
