'use client'
import {useEffect,useRef,useState,type PointerEvent} from 'react'
import {useTranslations} from 'next-intl'
import {Button} from '@/components/ui/button'
import {Dialog,DialogHeader,DialogContent} from '@/components/ui/dialog'
import {Maximize2,Pen,Highlighter,Eraser,Undo2,Redo2} from 'lucide-react'
import type {Drawing,Stroke,Point} from './concept'

export function Metronome({visible,onClose}:{visible:boolean;onClose:()=>void}){
 const t=useTranslations('TeachingConcept')
 const [bpm,setBpm]=useState(80),[beats,setBeats]=useState(4),[accent,setAccent]=useState(true),[running,setRunning]=useState(false),[beat,setBeat]=useState(-1),[error,setError]=useState(false)
 const ctx=useRef<AudioContext|null>(null),timer=useRef<number|null>(null),nodes=useRef<Set<OscillatorNode>>(new Set()),settings=useRef({bpm,beats,accent}),taps=useRef<number[]>([]),started=useRef(false),visualTimers=useRef<Set<number>>(new Set())
 settings.current={bpm,beats,accent}
 function stop(){
  started.current=false
  if(timer.current!==null)window.clearInterval(timer.current)
  timer.current=null
  for(const node of nodes.current){try{node.stop()}catch{}}
  nodes.current.clear()
  for(const id of visualTimers.current)window.clearTimeout(id)
  visualTimers.current.clear()
  setRunning(false);setBeat(-1)
 }
 useEffect(()=>()=>{started.current=false;if(timer.current!==null)window.clearInterval(timer.current);for(const id of visualTimers.current)window.clearTimeout(id);for(const node of nodes.current){try{node.stop()}catch{}};void ctx.current?.close()},[])
 async function start(){
  if(started.current)return
  started.current=true;setError(false)
  try{
   const audio=ctx.current??new AudioContext();ctx.current=audio;await audio.resume()
   if(!started.current)return
   let next=audio.currentTime+.05, index=0
   function schedule(){
    if(!started.current)return
    if(next<audio.currentTime)next=audio.currentTime+.02
    while(next<audio.currentTime+.12){
     const s=settings.current,i=index%s.beats,osc=audio.createOscillator(),gain=audio.createGain()
     osc.frequency.value=i===0&&s.accent?1320:880;gain.gain.setValueAtTime(.14,next);gain.gain.exponentialRampToValueAtTime(.001,next+.035)
     osc.connect(gain);gain.connect(audio.destination);nodes.current.add(osc);osc.onended=()=>{nodes.current.delete(osc);osc.disconnect();gain.disconnect()}
     osc.start(next);osc.stop(next+.04)
     const timeout=window.setTimeout(()=>{visualTimers.current.delete(timeout);if(started.current)setBeat(i)},Math.max(0,(next-audio.currentTime)*1000));visualTimers.current.add(timeout)
     next+=60/s.bpm;index++
    }
   }
   schedule();timer.current=window.setInterval(schedule,25);setRunning(true)
  }catch{stop();setError(true)}
 }
 function tap(){const now=performance.now(),last=taps.current.at(-1);taps.current=last!==undefined&&now-last<2000?[...taps.current,now].slice(-5):[now];if(taps.current.length>1){const avg=(now-taps.current[0])/(taps.current.length-1);setBpm(Math.min(240,Math.max(30,Math.round(60000/avg))))}}
 if(!visible&&!running)return null
 return <aside aria-label={t('metronome')} className="fixed bottom-4 right-4 z-40 w-[min(22rem,calc(100vw-2rem))] workspace-panel shadow-design-raised p-3 space-y-3"><div className="flex items-center justify-between gap-2"><strong>{t('metronome')}</strong>{visible&&<Button size="sm" variant="outline" onClick={onClose}>{t('close')}</Button>}</div>{visible?<div className="space-y-3">
  <div className="flex items-center justify-center gap-3">{Array.from({length:beats},(_,i)=><span key={i} className={'h-4 w-4 rounded-full border border-border '+(beat===i?'bg-primary':'bg-muted')}/>)}</div>
  <div className="text-center text-3xl font-bold tabular-nums">{bpm} BPM</div>
  <label className="block text-sm">{t('tempo')}<input aria-label={t('tempo')} className="block w-full accent-primary" type="range" min={30} max={240} value={bpm} onChange={e=>setBpm(Number(e.target.value))}/></label>
  <div className="flex flex-wrap gap-2"><Button variant="outline" onClick={()=>setBpm(v=>Math.max(30,v-1))}>−</Button><Button variant="outline" onClick={()=>setBpm(v=>Math.min(240,v+1))}>+</Button><Button variant="outline" onClick={tap}>{t('tap')}</Button></div>
  <label className="block text-sm">{t('beats')}<select className="workspace-control block w-full" value={beats} onChange={e=>setBeats(Number(e.target.value))}>{[2,3,4,5,6,7,8,9,12].map(n=><option key={n}>{n}</option>)}</select></label>
  <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={accent} onChange={e=>setAccent(e.target.checked)}/>{t('accent')}</label>
  {error&&<p role="alert" className="text-error text-sm">{t('audioError')}</p>}
  <Button className="w-full" onClick={running?stop:()=>void start()}>{t(running?'stop':'start')}</Button>
 </div>:<div className="flex items-center gap-2"><span className="flex-1 tabular-nums">{bpm} BPM · {beat+1}/{beats}</span><Button size="sm" onClick={stop}>{t('stop')}</Button></div>}</aside>
}
const emptyDrawing:Drawing={paper:'blank',strokes:[]}
export function DrawingPad({value,onChange}:{value?:Drawing;onChange:(drawing:Drawing)=>void}){
 const t=useTranslations('TeachingConcept'),drawing=value??emptyDrawing
 const [tool,setTool]=useState<'pen'|'marker'|'eraser'>('pen'),[color,setColor]=useState('#333333'),[width,setWidth]=useState(2),[active,setActive]=useState<Stroke|null>(null),[expanded,setExpanded]=useState(false),[undo,setUndo]=useState<Drawing[]>([]),[redo,setRedo]=useState<Drawing[]>([])
 const live=useRef<Stroke|null>(null),pointer=useRef<number|null>(null)
 function change(next:Drawing){setUndo(a=>[...a,drawing].slice(-50));setRedo([]);onChange(next)}
 function point(e:PointerEvent<SVGSVGElement>):Point{const r=e.currentTarget.getBoundingClientRect();return {x:Math.min(1000,Math.max(0,(e.clientX-r.left)*1000/r.width)),y:Math.min(450,Math.max(0,(e.clientY-r.top)*450/r.height))}}
 function down(e:PointerEvent<SVGSVGElement>){if(pointer.current!==null||e.button!==0)return;e.preventDefault();const p=point(e);if(tool==='eraser'){const hit=drawing.strokes.map(s=>s.points.some(q=>Math.hypot(q.x-p.x,q.y-p.y)<18)).lastIndexOf(true);if(hit>=0)change({...drawing,strokes:drawing.strokes.filter((_,i)=>i!==hit)});return}pointer.current=e.pointerId;e.currentTarget.setPointerCapture(e.pointerId);const s={points:[p],color,width:tool==='marker'?width*5:width,marker:tool==='marker'};live.current=s;setActive(s)}
 function move(e:PointerEvent<SVGSVGElement>){if(pointer.current!==e.pointerId||!live.current)return;e.preventDefault();const s={...live.current,points:[...live.current.points,point(e)]};live.current=s;setActive(s)}
 function finish(e:PointerEvent<SVGSVGElement>){if(pointer.current!==e.pointerId)return;const s=live.current;pointer.current=null;live.current=null;setActive(null);if(s)change({...drawing,strokes:[...drawing.strokes,s.points.length===1?{...s,points:[s.points[0],{x:s.points[0].x+.1,y:s.points[0].y+.1}]}:s]})}
 const surface=<div className="space-y-2"><div className="flex flex-wrap items-center gap-2">
  {([{id:'pen',Icon:Pen},{id:'marker',Icon:Highlighter},{id:'eraser',Icon:Eraser}] as const).map(({id,Icon})=><Button key={id} size="sm" variant={tool===id?'default':'outline'} onClick={()=>setTool(id)} aria-pressed={tool===id}><Icon size={16}/>{t(id)}</Button>)}
  <label className="flex gap-1 items-center text-xs">{t('color')}<input type="color" value={color} onChange={e=>setColor(e.target.value)} className="h-8 w-9"/></label>
  <label className="flex gap-1 items-center text-xs">{t('width')}<input type="range" className="w-16 accent-primary" min={1} max={8} value={width} onChange={e=>setWidth(Number(e.target.value))}/></label>
  <Button size="sm" variant="outline" disabled={!undo.length} aria-label={t('undo')} onClick={()=>{const prev=undo.at(-1);if(prev){setUndo(a=>a.slice(0,-1));setRedo(a=>[...a,drawing]);onChange(prev)}}}><Undo2 size={16}/></Button>
  <Button size="sm" variant="outline" disabled={!redo.length} aria-label={t('redo')} onClick={()=>{const next=redo.at(-1);if(next){setRedo(a=>a.slice(0,-1));setUndo(a=>[...a,drawing]);onChange(next)}}}><Redo2 size={16}/></Button>
  <select aria-label={t('handwriting')} className="workspace-control max-w-full" value={drawing.paper} onChange={e=>change({...drawing,paper:e.target.value as Drawing['paper']})}>{(['blank','grid','lined','staff'] as const).map(p=><option key={p} value={p}>{t(p)}</option>)}</select>
  {!expanded&&<Button size="sm" variant="outline" onClick={()=>setExpanded(true)}><Maximize2 size={16}/>{t('expand')}</Button>}
 </div><svg aria-label={t('handwriting')} viewBox="0 0 1000 450" className="block w-full touch-none select-none rounded-design-control border border-border bg-background text-foreground" style={{touchAction:'none',backgroundColor:'#fffdf8'}} onPointerDown={down} onPointerMove={move} onPointerUp={finish} onPointerCancel={finish} onLostPointerCapture={finish}>
  {drawing.paper==='grid'&&Array.from({length:51},(_,i)=><line key={'v'+i} x1={i*20} x2={i*20} y1={0} y2={450} stroke="#b7c1cc" strokeOpacity=".5"/>)}
  {(drawing.paper==='grid'||drawing.paper==='lined')&&Array.from({length:23},(_,i)=><line key={i} x1={0} x2={1000} y1={i*20} y2={i*20} stroke="#b7c1cc" strokeOpacity=".5"/>)}
  {drawing.paper==='staff'&&Array.from({length:4},(_,i)=>Array.from({length:5},(_,j)=><line key={i+'-'+j} x1={20} x2={980} y1={30+i*108+j*12} y2={30+i*108+j*12} stroke="#555" strokeWidth="1"/>))}
  {[...drawing.strokes,...(active?[active]:[])].map((s,i)=><polyline key={i} points={s.points.map(p=>p.x+','+p.y).join(' ')} fill="none" stroke={s.color} strokeWidth={s.width} strokeLinecap="round" strokeLinejoin="round" opacity={s.marker ? .35 : 1}/>)}
 </svg><p className="text-xs text-muted-foreground">{t('handwritingHint')}</p></div>
 return expanded?<Dialog open onOpenChange={setExpanded} size="full"><DialogHeader title={t('handwriting')}/><DialogContent>{surface}</DialogContent></Dialog>:surface
}
