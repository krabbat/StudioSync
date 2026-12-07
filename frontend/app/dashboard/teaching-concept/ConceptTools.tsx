'use client'
import {useEffect,useRef,useState} from 'react'
import {useTranslations} from 'next-intl'
import {Button} from '@/components/ui/button'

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
