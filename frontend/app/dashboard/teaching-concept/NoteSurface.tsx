'use client'
import {memo,useEffect,useId,useLayoutEffect,useMemo,useRef,useState,type PointerEvent,type ReactNode} from 'react'
import type {Drawing,Point,Stroke,PenKind} from './concept'
import {clamp,lineCandidate,paperLines,strokePath,musicSystemStarts,twoFingerTap} from './noteGeometry.mjs'

type Tool=PenKind|'eraser'
const StrokeView=memo(function StrokeView({stroke,erase=false}:{stroke:Stroke;erase?:boolean}){
 const color=erase?'#000000':stroke.color
 const opacity=stroke.opacity??(stroke.marker ? .35 : 1)
 if(stroke.points.length===1){const p=stroke.points[0];return <circle cx={p.x} cy={p.y} r={stroke.width*(p.pressure===undefined?1:.35+.65*p.pressure)/2} fill={color} opacity={opacity}/>}
 if(stroke.points.every(p=>p.pressure===undefined))return <polyline points={stroke.points.map(p=>p.x+','+p.y).join(' ')} stroke={color} strokeWidth={stroke.width} strokeLinecap="round" strokeLinejoin="round" fill="none" opacity={opacity}/>
 return <path d={strokePath(stroke)} fill={color} opacity={opacity}/>
})
// A soft erase attenuates the already composited ink, never the paper or future strokes.
const Ink=memo(function Ink({strokes,active,height}:{strokes:Stroke[];active:Stroke|null;height:number}){
 const prefix=useId()
 const layers=useMemo(()=>{
  const masks:ReactNode[]=[]
  let before:ReactNode=null,run:ReactNode[]=[],erasures:{stroke:Stroke;index:number}[]=[]
  const applyErasures=()=>{
   if(!erasures.length)return
   // Consecutive erases share one mask. Overlapping translucent erases
   // multiply the remaining ink opacity without allocating another layer.
   const id=prefix+'-erase-'+erasures[0].index
   masks.push(<mask key={id} id={id} maskUnits="userSpaceOnUse" maskContentUnits="userSpaceOnUse" x="0" y="0" width="1000" height={height} style={{maskType:'luminance'}}><rect width="1000" height={height} fill="white"/>{erasures.map(({stroke,index})=><StrokeView key={index} stroke={stroke} erase/>)}</mask>)
   before=<g mask={'url(#'+id+')'} key={id}>{before}{run}</g>
   run=[];erasures=[]
  }
  const operations=active?[...strokes,active]:strokes
  operations.forEach((s,i)=>{
   if(s.tool==='eraser'){erasures.push({stroke:s,index:i});return}
   applyErasures()
   run.push(<StrokeView key={i} stroke={s}/>)
  })
  applyErasures()
  return <><defs>{masks}</defs>{before}{run}</>
 },[prefix,strokes,active,height])
 return <g pointerEvents="none">{layers}</g>
})
const Paper=memo(function Paper({paper,height,musicHeader,pianoLayout}:{paper:Drawing['paper'];height:number;musicHeader:boolean;pianoLayout?:Drawing['pianoLayout']}){
 return <g pointerEvents="none">{paperLines(paper,height,musicHeader,pianoLayout).map(({color,...line},i)=><line key={i} {...line} stroke={color} strokeWidth={1}/>)}{paper==='tab'&&musicSystemStarts('tab',height,musicHeader).map(start=><text key={start} x="10" y={start+14} fontSize="12" fontWeight="bold" fill="#555">{['T','A','B'].map((c,j)=><tspan key={j} x="10" dy={j?18:0}>{c}</tspan>)}</text>)}</g>
})
type Touch={x:number;y:number}
type Props={drawing:Drawing;otherDrawing?:Drawing;otherBelow?:boolean;expanded:boolean;tool:Tool;color:string;width:number;opacity:number;pencilOnly:boolean;disabled:boolean;interactionEnabled?:boolean;onActivate?:()=>void;label:string;onChange:(drawing:Drawing)=>void;onUndo:()=>void;onLimit:()=>void}
const defaults={pencil:.8,fountain:1,felt:1.6,marker:4}
const MAX_POINTS=14000
export default function NoteSurface({drawing,otherDrawing,otherBelow=false,expanded,tool,color,width,opacity,pencilOnly,disabled,interactionEnabled=true,onActivate,label,onChange,onUndo,onLimit}:Props){
 const viewport=useRef<HTMLDivElement>(null)
 const activationContact=useRef<{id:number;x:number;y:number;at:number}|null>(null),lastActivationTap=useRef<{x:number;y:number;at:number}|null>(null)
 const [size,setSize]=useState({w:0,h:0}),[zoom,setZoom]=useState(1),[active,setActive]=useState<Stroke|null>(null),[eraserCursor,setEraserCursor]=useState<Point|null>(null)
 const live=useRef<Stroke|null>(null),pointer=useRef<number|null>(null),hold=useRef<ReturnType<typeof setTimeout>|null>(null),straight=useRef(false),raw=useRef<Point|null>(null),holdAnchor=useRef<Point|null>(null)
 const touches=useRef(new Map<number,Touch>()),gesture=useRef<{distance:number;center:Touch;zoom:number;left:number;top:number}|null>(null)
 const tap=useRef<{start:number;origins:Map<number,Touch>;contacts:number;maxMovement:number;cancelled:boolean}|null>(null)
 const zoomRef=useRef(1),scrollTarget=useRef<{left:number;top:number}|null>(null),gestureBlocked=useRef(false)
 const height=Math.min(3000,Math.max(drawing.height??450,otherDrawing?.height??450,expanded&&size.w?Math.ceil(size.h*1000/size.w):450))
 useLayoutEffect(()=>{const el=viewport.current;if(!el)return;const observer=new ResizeObserver(()=>setSize({w:el.clientWidth,h:el.clientHeight}));observer.observe(el);setSize({w:el.clientWidth,h:el.clientHeight});return()=>observer.disconnect()},[expanded])
 useLayoutEffect(()=>{const el=viewport.current,target=scrollTarget.current;if(el&&target){el.scrollLeft=target.left;el.scrollTop=target.top;scrollTarget.current=null}},[zoom])
 function cancelHold(){if(hold.current!==null)clearTimeout(hold.current);hold.current=null}
 function resetInk(){cancelHold();pointer.current=null;live.current=null;raw.current=null;holdAnchor.current=null;straight.current=false;setActive(null)}
 useEffect(()=>()=>{if(hold.current!==null)clearTimeout(hold.current)},[])
 useEffect(()=>{if(!interactionEnabled){resetInk();setEraserCursor(null);touches.current.clear();tap.current=null;gesture.current=null;gestureBlocked.current=false;activationContact.current=null;lastActivationTap.current=null}},[interactionEnabled])
 function inactiveDown(e:PointerEvent<SVGSVGElement>){if(disabled||e.button!==0||e.pointerType==='mouse')return;if(!e.isPrimary){activationContact.current=null;lastActivationTap.current=null;return}activationContact.current={id:e.pointerId,x:e.clientX,y:e.clientY,at:performance.now()}}
 function inactiveUp(e:PointerEvent<SVGSVGElement>){const contact=activationContact.current;activationContact.current=null;if(disabled||!contact||contact.id!==e.pointerId)return;const now=performance.now();if(now-contact.at>350||Math.hypot(contact.x-e.clientX,contact.y-e.clientY)>12){lastActivationTap.current=null;return}const previous=lastActivationTap.current;if(previous&&now-previous.at<=350&&Math.hypot(previous.x-e.clientX,previous.y-e.clientY)<=24){lastActivationTap.current=null;onActivate?.()}else lastActivationTap.current={x:e.clientX,y:e.clientY,at:now}}
 function inactiveCancel(){activationContact.current=null;lastActivationTap.current=null}
 function point(e:PointerEvent<SVGSVGElement>,source:globalThis.PointerEvent=e.nativeEvent):Point{
  const rect=e.currentTarget.getBoundingClientRect()
  return {x:Math.round(clamp((source.clientX-rect.left)*1000/rect.width,0,1000)*10)/10,y:Math.round(clamp((source.clientY-rect.top)*height/rect.height,0,height)*10)/10,...(source.pointerType==='pen'&&tool!=='eraser'&&tool!=='marker'&&tool!=='felt'?{pressure:Math.round(clamp(source.pressure,0,1)*100)/100}:{})}
 }
 function armLine(p:Point){cancelHold();holdAnchor.current=p;if(tool==='eraser'||tool==='marker'||straight.current)return;hold.current=setTimeout(()=>{const s=live.current;if(s&&lineCandidate(s.points)){straight.current=true;const next={...s,points:[s.points[0],s.points[s.points.length-1]].map(p=>({x:p.x,y:p.y}))};live.current=next;setActive(next)}},450)}
 function touchStart(e:PointerEvent<SVGSVGElement>){
  const pos={x:e.clientX,y:e.clientY}
  if(!touches.current.size)tap.current={start:performance.now(),origins:new Map(),contacts:0,maxMovement:0,cancelled:pointer.current!==null}
  touches.current.set(e.pointerId,pos)
  const t=tap.current
  if(t){t.contacts++;t.origins.set(e.pointerId,pos);if(t.contacts>2)t.cancelled=true}
  const points=[...touches.current.values()]
  if(points.length===2){
   if(pointer.current!==null&&touches.current.has(pointer.current)){resetInk();setEraserCursor(null)}
   else if(pointer.current!==null&&t)t.cancelled=true
   gestureBlocked.current=true
   const [a,b]=points,el=viewport.current
   if(el)gesture.current={distance:Math.max(1,Math.hypot(a.x-b.x,a.y-b.y)),center:{x:(a.x+b.x)/2,y:(a.y+b.y)/2},zoom:zoomRef.current,left:el.scrollLeft,top:el.scrollTop}
  }
 }
 function touchMove(e:PointerEvent<SVGSVGElement>){
  const last=touches.current.get(e.pointerId);if(!last)return
  const t=tap.current,origin=t?.origins.get(e.pointerId)
  if(t&&origin)t.maxMovement=Math.max(t.maxMovement,Math.hypot(e.clientX-origin.x,e.clientY-origin.y))
  touches.current.set(e.pointerId,{x:e.clientX,y:e.clientY})
  const el=viewport.current,points=[...touches.current.values()],g=gesture.current
  if(!el)return
  if(points.length===2&&g&&!(pointer.current!==null&&!touches.current.has(pointer.current))){
   const [a,b]=points,c={x:(a.x+b.x)/2,y:(a.y+b.y)/2},next=clamp(g.zoom*Math.hypot(a.x-b.x,a.y-b.y)/g.distance,1,4),rect=el.getBoundingClientRect(),ratio=next/g.zoom
   if(t&&!t.cancelled&&t.maxMovement<=10)return
   if(t)t.cancelled=true
   const target={left:(g.left+g.center.x-rect.left)*ratio-(c.x-rect.left),top:(g.top+g.center.y-rect.top)*ratio-(c.y-rect.top)}
   if(Math.abs(next-zoomRef.current)>.001){scrollTarget.current=target;zoomRef.current=next;setZoom(next)}else{el.scrollLeft=target.left;el.scrollTop=target.top}
  }else if(points.length===1&&pencilOnly&&!gestureBlocked.current&&pointer.current===null){
   if(t&&!t.cancelled&&t.maxMovement<=10)return
   if(t)t.cancelled=true
   el.scrollLeft-=e.clientX-last.x;el.scrollTop-=e.clientY-last.y
  }
 }
 function down(e:PointerEvent<SVGSVGElement>){if(!interactionEnabled||disabled||e.button!==0)return;e.preventDefault();e.currentTarget.setPointerCapture(e.pointerId)
  if(e.pointerType==='touch'){touchStart(e);if(pencilOnly||gestureBlocked.current||touches.current.size>1||pointer.current!==null)return}
  if(e.pointerType!=='touch'&&tap.current)tap.current.cancelled=true
  // A real pen supersedes accidental touch input. Mouse always works on PC.
  if(pointer.current!==null){if(e.pointerType==='pen'&&touches.current.has(pointer.current))resetInk();else return}
  const p=point(e)
  if(tool==='eraser')setEraserCursor(p)
  if(drawing.strokes.length>=1000||drawing.strokes.reduce((n,s)=>n+s.points.length,0)>=MAX_POINTS){onLimit();return}
  if(tool==='eraser'&&!drawing.strokes.some(s=>s.tool!=='eraser'))return
  pointer.current=e.pointerId;raw.current=p
  if(tool==='eraser'){const stroke:Stroke={points:[p],tool:'eraser',color:'#000000',width:clamp(width,1,100),marker:false,opacity};live.current=stroke;setActive(stroke);return}
  const stroke:Stroke={points:[p],tool,color,width:clamp(width*defaults[tool],1,40),marker:tool==='marker',opacity}
  live.current=stroke;setActive(stroke);armLine(p)
 }
 function move(e:PointerEvent<SVGSVGElement>){if(!interactionEnabled)return;if(e.pointerType==='touch')touchMove(e);if(tool==='eraser'&&!disabled&&(pointer.current===e.pointerId||(pointer.current===null&&e.pointerType!=='touch')))setEraserCursor(point(e));if(pointer.current!==e.pointerId)return;e.preventDefault()
  const p=point(e)
  if(tool==='eraser'){const s=live.current;if(!s)return;const pts=s.points.slice();const samples=e.nativeEvent.getCoalescedEvents?.()??[];for(const sample of samples.length?samples:[e.nativeEvent]){const q=point(e,sample),last=pts[pts.length-1];if(Math.hypot(q.x-last.x,q.y-last.y)<.5)continue;if(pts.length<3500)pts.push(q);else pts[pts.length-1]=q}const next={...s,points:pts};live.current=next;setActive(next);return}
  const s=live.current;if(!s)return
  if(straight.current){const next={...s,points:[s.points[0],{x:p.x,y:p.y}]};live.current=next;setActive(next);return}
  const events=e.nativeEvent.getCoalescedEvents?.()??[];const samples=events.length?events:[e.nativeEvent]
  const pts=s.points.slice()
  for(const sample of samples){const q=point(e,sample),prev=pts[pts.length-1];raw.current=q
   if(Math.hypot(q.x-prev.x,q.y-prev.y)<1.1)continue
   const smooth={...q,x:Math.round((q.x*.82+prev.x*.18)*10)/10,y:Math.round((q.y*.82+prev.y*.18)*10)/10}
   if(pts.length<3500)pts.push(smooth);else pts[pts.length-1]=smooth
  }
  if(!holdAnchor.current||Math.hypot(p.x-holdAnchor.current.x,p.y-holdAnchor.current.y)>3)armLine(p)
  const next={...s,points:pts};live.current=next;setActive(next)
 }
 function end(e:PointerEvent<SVGSVGElement>,cancel=false){
  if(e.pointerType==='touch'&&touches.current.has(e.pointerId)){
   const t=tap.current,origin=t?.origins.get(e.pointerId)
   if(t){if(cancel)t.cancelled=true;if(origin)t.maxMovement=Math.max(t.maxMovement,Math.hypot(e.clientX-origin.x,e.clientY-origin.y))}
   touches.current.delete(e.pointerId)
   if(touches.current.size<2)gesture.current=null
   if(!touches.current.size){
    const undo=!!t&&gestureBlocked.current&&pointer.current===null&&!disabled&&twoFingerTap(t.start,performance.now(),t.contacts,t.maxMovement,t.cancelled)
    gestureBlocked.current=false;tap.current=null
    if(undo){onUndo();return}
   }
  }
  if(pointer.current!==e.pointerId){if(pointer.current===null&&e.pointerType!=='mouse')setEraserCursor(null);return}
  let s=live.current
  if(s?.tool==='eraser'&&!cancel){const p=point(e),last=s.points[s.points.length-1];if(Math.hypot(p.x-last.x,p.y-last.y)>=.5&&s.points.length<3500)s={...s,points:[...s.points,p]}}
  resetInk()
  if(cancel||e.pointerType!=='mouse')setEraserCursor(null)
  if(cancel)return
  if(s){if(drawing.strokes.reduce((n,v)=>n+v.points.length,0)+s.points.length>MAX_POINTS){onLimit();return}onChange({...drawing,height,strokes:[...drawing.strokes,s]})}
 }
 useEffect(()=>{const el=viewport.current;if(!el||!interactionEnabled)return;const wheel=(e:WheelEvent)=>{if(!e.ctrlKey&&!e.metaKey)return;e.preventDefault();const next=clamp(zoomRef.current*Math.exp(-e.deltaY*.008),1,4),ratio=next/zoomRef.current,rect=el.getBoundingClientRect();scrollTarget.current={left:(el.scrollLeft+e.clientX-rect.left)*ratio-(e.clientX-rect.left),top:(el.scrollTop+e.clientY-rect.top)*ratio-(e.clientY-rect.top)};zoomRef.current=next;setZoom(next)};el.addEventListener('wheel',wheel,{passive:false});return()=>el.removeEventListener('wheel',wheel)},[expanded,interactionEnabled])
 return <div ref={viewport} className={'min-w-0 bg-[#fffdf8] '+(interactionEnabled?'overflow-auto overscroll-contain':'overflow-clip overscroll-auto')+' '+(expanded?'flex-1 min-h-0':'rounded-design-control border border-border')} style={expanded?undefined:{aspectRatio:'1000 / '+Math.max(450,drawing.height??450,otherDrawing?.height??450)}}>
  <svg aria-label={label} width="1000" height={height} viewBox={'0 0 1000 '+height} className={'block max-w-none select-none '+(interactionEnabled?'touch-none':'touch-pan-y')} style={{width:zoom*100+'%',height:'auto',touchAction:interactionEnabled?'none':'pan-y',cursor:!interactionEnabled?'default':disabled?'default':tool==='eraser'?'none':'crosshair'}} onContextMenu={interactionEnabled?e=>e.preventDefault():undefined} onDoubleClick={!interactionEnabled&&!disabled?()=>onActivate?.():undefined} onPointerDown={interactionEnabled?down:inactiveDown} onPointerEnter={interactionEnabled?e=>{if(tool==='eraser'&&!disabled&&e.pointerType!=='touch')setEraserCursor(point(e))}:undefined} onPointerLeave={interactionEnabled?()=>setEraserCursor(null):undefined} onPointerMove={interactionEnabled?move:undefined} onPointerUp={interactionEnabled?e=>end(e):inactiveUp} onPointerCancel={interactionEnabled?e=>end(e,true):inactiveCancel} onLostPointerCapture={interactionEnabled?e=>end(e,true):undefined}>
   <Paper paper={drawing.paper} height={height} musicHeader={drawing.musicHeader??false} pianoLayout={drawing.pianoLayout}/>{otherDrawing&&otherBelow&&<Ink strokes={otherDrawing.strokes} active={null} height={height}/>}<Ink strokes={drawing.strokes} active={active} height={height}/>{otherDrawing&&!otherBelow&&<Ink strokes={otherDrawing.strokes} active={null} height={height}/>}{interactionEnabled&&tool==='eraser'&&!disabled&&eraserCursor&&<g pointerEvents="none"><circle cx={eraserCursor.x} cy={eraserCursor.y} r={width/2} fill="none" stroke="white" strokeWidth="3" vectorEffect="non-scaling-stroke"/><circle cx={eraserCursor.x} cy={eraserCursor.y} r={width/2} fill="none" stroke="#303030" strokeWidth="1" vectorEffect="non-scaling-stroke"/></g>}
  </svg>
 </div>
}
