'use client'

import { useEffect, useRef, useState, type TouchEvent, type RefObject, type ReactNode } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { Bookmark, Maximize, Minimize, Pause, Play, Repeat2, SkipBack, SkipForward, Trash, Volume2, VolumeX, Settings, X } from 'lucide-react'
import GestureInfo from '@/components/ui/gesture-info'

const JUMPS = [2, 5, 10, 15, 30]
const SPEEDS = [1, 0.8, 0.75, 0.5]
const COLORS = ['#b91c1c', '#047857', '#1d4ed8', '#7e22ce', '#a16207']
type Marker = { id: number; time: number; color: string }
export type VideoMetadata = { duration?: number; width?: number; height?: number }

function timeLabel(seconds: number) {
    const whole = Math.max(0, Math.floor(seconds))
    return Math.floor(whole / 60) + ':' + String(whole % 60).padStart(2, '0')
}

function Control({label, children, onClick, disabled, pressed, expanded}: {label:string;children:ReactNode;onClick:()=>void;disabled?:boolean;pressed?:boolean;expanded?:boolean}) {
    return <button type="button" className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-white/90 hover:text-white hover:bg-white/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-white disabled:opacity-40 touch-manipulation" aria-label={label} title={label} aria-pressed={pressed} aria-expanded={expanded} disabled={disabled} onClick={onClick}>{children}</button>
}

export default function LinkVideoPlayer({ url, fullscreen = false, toggleFullscreen, preview = false, onError, onMetadata, title, note, close, videoElementRef, autoStart = false }: {
    url: string; fullscreen?: boolean; toggleFullscreen?: () => void; preview?: boolean
    onError: () => void; onMetadata?: (metadata: VideoMetadata) => void
    title?:string;note?:string;close?:()=>void;videoElementRef?:RefObject<HTMLVideoElement|null>;autoStart?:boolean
}) {
    const t = useTranslations('Resources')
    const v = useTranslations('LinkLibrary')
    const locale = useLocale()
    const localVideo = useRef<HTMLVideoElement>(null)
    const video = videoElementRef ?? localVideo
    const [duration, setDuration] = useState(0)
    const [position, setPosition] = useState(0)
    const [playing, setPlaying] = useState(false)
    const [overlay, setOverlay] = useState(true)
    const [menu, setMenu] = useState(false)
    const [scrubbing, setScrubbing] = useState(false)
    const hideTimer = useRef<ReturnType<typeof setTimeout>|null>(null)
    const menuButton = useRef<HTMLDivElement>(null)
    const [volume, setVolume] = useState(1)
    const [muted, setMuted] = useState(false)
    const [volumeAvailable, setVolumeAvailable] = useState(false)
    const [speed, setSpeed] = useState(1)
    const [jumpLength, setJumpLength] = useState(5)
    const [a, setA] = useState<number | null>(null)
    const [b, setB] = useState<number | null>(null)
    const [loop, setLoop] = useState(false)
    const [markers, setMarkers] = useState<Marker[]>([])
    const serial = useRef(0)
    const tap = useRef<{ side: number; time: number } | null>(null)
    const lastTouch = useRef(-1000)
    const gesture = useRef<{ count: number; x: number; y: number; volume: number; moved: boolean } | null>(null)
    const validLoop = a !== null && b !== null && b > a

    useEffect(() => {
        const element = video.current!
        // iPadOS does not implement software volume for this cross-origin
        // stream. Muting still works; never offer an inert volume slider.
        const initial = element.volume
        try {
            element.volume = 0.5
            setVolumeAvailable(Math.abs(element.volume - 0.5) < 0.01)
            element.volume = initial
        } catch { setVolumeAvailable(false) }
        return () => { element.pause() }
    }, [])

    useEffect(() => {
        const element = video.current!
        element.preservesPitch = true
        element.playbackRate = speed
    }, [speed, url])
    useEffect(() => {
        const element = video.current!
        if (volumeAvailable) element.volume = volume
        element.muted = muted
    }, [volume, muted, volumeAvailable])

    const seek = (value: number) => {
        const element = video.current
        if (!element || !duration) return
        element.currentTime = Math.max(0, Math.min(duration, value))
        setPosition(element.currentTime)
    }
    const jump = (direction: number) => seek((video.current?.currentTime ?? 0) + direction * jumpLength)
    const reportPlaybackError = (error: unknown) => {
        if (error instanceof DOMException && (error.name === 'AbortError' || error.name === 'NotAllowedError')) { setOverlay(true); return }
        onError()
    }
    useEffect(() => {
        if (autoStart) void video.current?.play().catch(reportPlaybackError)
        // Only attempt autoplay once per resolved source; never restart on render.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [url, autoStart])
    const clearHide = () => { if(hideTimer.current!==null){ clearTimeout(hideTimer.current); hideTimer.current=null } }
    const reveal = () => {
        setOverlay(true)
        clearHide()
        if(playing&&!menu&&!scrubbing) hideTimer.current=setTimeout(()=>setOverlay(false),2800)
    }
    useEffect(()=>{
        reveal()
        return clearHide
        // eslint-disable-next-line react-hooks/exhaustive-deps
    },[playing,menu,scrubbing,fullscreen])
    const visible = overlay || !playing || menu || scrubbing
    const toggle = () => {
        const element = video.current
        if (!element) return
        if (!element.paused) { element.pause(); return }
        if (loop && a !== null && b !== null && (element.currentTime < a || element.currentTime >= b)) element.currentTime = a
        void element.play().catch(reportPlaybackError)
    }

    useEffect(() => {
        if (!playing || !loop || a === null || b === null || b <= a) return
        const timer = setInterval(() => {
            const element = video.current
            if (element && !element.paused && (element.currentTime >= b || element.currentTime < a)) element.currentTime = a
        }, 35)
        return () => clearInterval(timer)
    }, [playing, loop, a, b])

    const center = (list: TouchEvent['touches']) => list.length === 2
        ? { x: (list[0].clientX + list[1].clientX) / 2, y: (list[0].clientY + list[1].clientY) / 2 }
        : { x: list[0].clientX, y: list[0].clientY }
    const touchStart = (event: TouchEvent) => {
        if (!event.touches.length || event.touches.length > 2) { gesture.current = null; tap.current = null; return }
        gesture.current = { ...center(event.touches), count: event.touches.length, moved: false, volume }
    }
    const touchMove = (event: TouchEvent) => {
        const start = gesture.current
        if (!start || event.touches.length !== start.count) return
        const point = center(event.touches)
        const dy = start.y - point.y
        if (Math.hypot(point.x - start.x, dy) > 10) start.moved = true
        if (volumeAvailable && start.count === 2 && start.moved) setVolume(Math.max(0, Math.min(1, start.volume + dy / 125)))
    }
    const touchEnd = (event: TouchEvent<HTMLElement>) => {
        if (event.touches.length) return
        lastTouch.current = performance.now()
        const start = gesture.current
        gesture.current = null
        if (!start || start.moved) { tap.current = null; return }
        if (start.count === 2) { tap.current = null; toggle(); reveal(); return }
        const rect = event.currentTarget.getBoundingClientRect()
        const side = start.x < rect.left + rect.width / 2 ? -1 : 1
        const now = performance.now()
        if (tap.current?.side === side && now - tap.current.time < 380) { jump(side); tap.current = null; reveal() }
        else { tap.current = { side, time: now }; if(menu){setMenu(false);reveal()}else if(visible&&playing){clearHide();setOverlay(false)}else reveal() }
    }

    const menuRow = 'flex min-h-9 w-full items-center justify-between gap-3 rounded px-2 py-1 text-left text-sm text-white/90 hover:bg-white/10 disabled:opacity-40'
    const menuSelect = 'max-w-[8rem] rounded bg-white/10 px-2 py-1.5 text-sm text-white [&_option]:bg-neutral-900'
    const overlayStyle = visible?'opacity-100':'pointer-events-none opacity-0'
    return <section aria-label={v('videoPlayer')} tabIndex={0} className={'relative isolate min-h-0 min-w-0 overflow-hidden bg-black text-white outline-none '+(preview?'aspect-video max-h-[34dvh] w-full rounded-design-control':'h-full w-full')}
        onPointerMove={event=>{if(event.pointerType==='mouse')reveal()}}
        onFocusCapture={event=>{if(event.target===event.currentTarget||event.target.matches(':focus-visible'))reveal()}}
        onKeyDown={event=>{
            reveal()
            if(event.key==='Escape'&&menu){event.preventDefault();event.stopPropagation();setMenu(false);menuButton.current?.querySelector('button')?.focus();return}
            if(event.target!==event.currentTarget)return
            if(event.key===' '||event.key==='k'){event.preventDefault();toggle()}
            if(event.key==='ArrowLeft'||event.key==='ArrowRight'){event.preventDefault();jump(event.key==='ArrowLeft'?-1:1)}
            if(event.key==='f'&&toggleFullscreen){event.preventDefault();toggleFullscreen()}
        }}>
        <div className={'absolute inset-0 flex items-center justify-center bg-black touch-none select-none '+(!visible&&playing?'cursor-none':'')}
            onTouchStart={touchStart} onTouchMove={touchMove} onTouchEnd={touchEnd} onTouchCancel={()=>{gesture.current=null;tap.current=null}}
            onClick={()=>{if(performance.now()-lastTouch.current<500)return;if(menu){setMenu(false);reveal()}else{toggle();reveal()}}}
            onDoubleClick={event => {
                if (performance.now() - lastTouch.current < 500) return
                const rect=event.currentTarget.getBoundingClientRect()
                jump(event.clientX < rect.left + rect.width/2 ? -1 : 1)
                reveal()
            }}>
            <video ref={video} src={url} playsInline disablePictureInPicture disableRemotePlayback preload={preview?'metadata':'auto'}
                className="pointer-events-none h-full w-full object-contain bg-black"
                onError={onError}
                onLoadedMetadata={()=>{
                    const element=video.current!
                    const value=Number.isFinite(element.duration)&&element.duration>0?element.duration:0
                    setDuration(value)
                    onMetadata?.({duration:value&&value<=86400?Math.round(value*100)/100:undefined,width:element.videoWidth||undefined,height:element.videoHeight||undefined})
                }}
                onTimeUpdate={()=>setPosition(video.current!.currentTime)}
                onPlay={()=>setPlaying(true)} onPause={()=>setPlaying(false)}
                onEnded={()=>{if(loop&&a!==null&&b!==null){seek(a);void video.current?.play().catch(reportPlaybackError)}else setPlaying(false)}}/>
        </div>
        {!preview&&<div inert={!visible} className={'absolute inset-x-0 top-0 flex items-center justify-between gap-2 bg-gradient-to-b from-black/75 to-transparent px-3 pt-[max(0.25rem,env(safe-area-inset-top))] pb-5 transition-opacity duration-200 '+overlayStyle}>
            {close&&<Control label={v('cancel')} onClick={close}><X size={21}/></Control>}
            <span className="ml-auto min-w-0 truncate pr-2 text-right text-sm font-medium text-white/95 drop-shadow-sm">{title}</span>
        </div>}
        {!playing&&<div className="pointer-events-none absolute inset-0 grid place-items-center">
            <button type="button" className="pointer-events-auto flex h-12 w-12 items-center justify-center rounded-full bg-black/35 text-white hover:bg-black/60 focus-visible:outline focus-visible:outline-2 focus-visible:outline-white" aria-label={t('playAudio')} onClick={()=>{toggle();reveal()}}><Play size={26} fill="currentColor" className="ml-0.5"/></button>
        </div>}
        <div inert={!visible} className={'absolute inset-x-0 bottom-0 flex flex-col gap-0 bg-gradient-to-t from-black/90 via-black/55 to-transparent px-3 pt-8 pb-[max(0.25rem,env(safe-area-inset-bottom))] transition-opacity duration-200 '+overlayStyle} onPointerDown={reveal}>
            <input aria-label={t('playbackPosition')} className="h-5 w-full cursor-pointer appearance-none bg-transparent accent-white [&::-webkit-slider-runnable-track]:h-[3px] [&::-webkit-slider-runnable-track]:rounded-full [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:h-3 [&::-webkit-slider-thumb]:w-3 [&::-webkit-slider-thumb]:-mt-[4.5px] [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:bg-white [&::-moz-range-track]:h-[3px] [&::-moz-range-thumb]:h-3 [&::-moz-range-thumb]:w-3 [&::-moz-range-thumb]:rounded-full [&::-moz-range-thumb]:border-0 [&::-moz-range-thumb]:bg-white"
                style={{background:'linear-gradient(to right, #fff '+(duration?position/duration*100:0)+'%, rgba(255,255,255,.32) '+(duration?position/duration*100:0)+'%) center / 100% 3px no-repeat'}}
                type="range" min={0} max={duration} step={0.05} value={Math.min(position,duration)} disabled={!duration}
                onPointerDown={()=>setScrubbing(true)} onPointerUp={()=>setScrubbing(false)} onPointerCancel={()=>setScrubbing(false)} onBlur={()=>setScrubbing(false)} onChange={e=>{seek(Number(e.target.value));reveal()}}/>
            <div className="flex min-w-0 items-center gap-0">
                <Control label={t(playing?'pauseAudio':'playAudio')} onClick={toggle}>{playing?<Pause size={20} fill="currentColor"/>:<Play size={20} fill="currentColor"/>}</Control>
                {!preview&&<Control label={t('seekBackward',{count:jumpLength})} disabled={!duration} onClick={()=>jump(-1)}><SkipBack size={18}/></Control>}
                {!preview&&<Control label={t('seekForward',{count:jumpLength})} disabled={!duration} onClick={()=>jump(1)}><SkipForward size={18}/></Control>}
                <Control label={v(muted?'unmuteVideo':'muteVideo')} pressed={muted} onClick={()=>setMuted(!muted)}>{muted?<VolumeX size={19}/>:<Volume2 size={19}/>}</Control>
                <span className="min-w-0 truncate pl-1 text-xs tabular-nums text-white/90">{timeLabel(position)} / {timeLabel(duration)}</span>
                <div className="flex-1"/>
                {!preview&&<div ref={menuButton}><Control label={v('videoSettings')} expanded={menu} onClick={()=>setMenu(!menu)}><Settings size={19}/></Control></div>}
                {toggleFullscreen&&<Control label={t(fullscreen?'exitFullscreen':'enterFullscreen')} onClick={toggleFullscreen}>{fullscreen?<Minimize size={20}/>:<Maximize size={20}/>}</Control>}
            </div>
        </div>
        {menu&&<div className="absolute bottom-16 right-3 z-10 w-[min(20rem,calc(100%_-_1.5rem))] max-h-[calc(100%_-_6rem)] overflow-y-auto overscroll-contain rounded-xl bg-neutral-900/95 p-2 text-white shadow-xl" role="group" aria-label={v('videoSettings')}>
            <div className="flex items-center justify-between px-2 text-sm font-medium">{v('videoSettings')}<Control label={v('cancel')} onClick={()=>setMenu(false)}><X size={17}/></Control></div>
            <label className={menuRow}>{t('playbackSpeed')}<select className={menuSelect} value={speed} onChange={e=>setSpeed(Number(e.target.value))}>{SPEEDS.map(value=><option key={value} value={value}>{value.toLocaleString(locale,{minimumFractionDigits:1})}×</option>)}</select></label>
            <label className={menuRow}>{t('skipLength')}<select className={menuSelect} value={jumpLength} onChange={e=>setJumpLength(Number(e.target.value))}>{JUMPS.map(value=><option key={value} value={value}>{value} s</option>)}</select></label>
            {volumeAvailable?<label className={menuRow}>{t('playerVolume')}<input className="w-24 accent-white" type="range" min={0} max={1} step={0.01} value={volume} onChange={e=>setVolume(Number(e.target.value))}/></label>:null}
            <div className="my-1 border-t border-white/10"/>
            <button type="button" className={menuRow} disabled={!duration} onClick={()=>{setA(position);if(b!==null&&position>=b){setB(null);setLoop(false)}}}>{t('setLoopStart')}<span>{a===null?'—':timeLabel(a)}</span></button>
            <button type="button" className={menuRow} disabled={a===null||position<=a} onClick={()=>setB(position)}>{t('setLoopEnd')}<span>{b===null?'—':timeLabel(b)}</span></button>
            <button type="button" className={menuRow} aria-pressed={loop} disabled={!validLoop} onClick={()=>{if(!loop&&a!==null&&b!==null&&(position<a||position>=b))seek(a);setLoop(!loop)}}><span className="flex items-center gap-2"><Repeat2 size={16}/> A–B</span><span>{v(loop?'loopOn':'loopOff')}</span></button>
            <button type="button" className={menuRow} disabled={!duration} onClick={()=>setMarkers(old=>[...old,{id:++serial.current,time:position,color:COLORS[old.length%COLORS.length]}])}><span className="flex items-center gap-2"><Bookmark size={16}/>{t('addAudioMarker')}</span></button>
            {markers.map(marker=><div key={marker.id} className="flex items-center justify-between gap-1 px-2 py-1">
                <button type="button" className="rounded px-2 py-1 text-sm hover:bg-white/10" style={{borderLeft:'2px solid '+marker.color}} onClick={()=>seek(marker.time)}>{timeLabel(marker.time)}</button>
                <button type="button" className="rounded px-1 py-1 text-xs hover:bg-white/10" onClick={()=>setMarkers(old=>old.map(item=>item.id===marker.id?{...item,time:position}:item))}>{t('moveAudioMarker')}</button>
                <input type="color" className="h-6 w-6" aria-label={t('markerColor')} value={marker.color} onChange={e=>setMarkers(old=>old.map(item=>item.id===marker.id?{...item,color:e.target.value}:item))}/>
                <Control label={t('delete')} onClick={()=>setMarkers(old=>old.filter(item=>item.id!==marker.id))}><Trash size={15}/></Control>
            </div>)}
            <div className="flex items-center justify-between gap-2 border-t border-white/10 px-2 pt-1 text-sm">
                <span>{v('videoGestures')}</span><GestureInfo className="[&_button]:!text-white/90" gestures={volumeAvailable?['audioJump','audioToggle','audioVolume']:['audioJump','audioToggle']}>{!volumeAvailable&&<p className="text-sm">{v('deviceVolume')}</p>}</GestureInfo>
            </div>
            {note&&<div className="border-t border-white/10 px-2 py-2 text-sm"><p className="mb-1 font-medium">{v('note')}</p><p className="whitespace-pre-wrap break-words text-white/75">{note}</p></div>}
        </div>}
    </section>
}
