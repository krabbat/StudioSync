'use client'

import { useEffect, useRef, useState, type TouchEvent } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { Bookmark, Maximize, Minimize, Pause, Play, Repeat2, SkipBack, SkipForward, Trash, Volume2, VolumeX } from 'lucide-react'
import { Button } from '@/components/ui/button'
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

export default function LinkVideoPlayer({ url, fullscreen = false, toggleFullscreen, preview = false, onError, onMetadata }: {
    url: string; fullscreen?: boolean; toggleFullscreen?: () => void; preview?: boolean
    onError: () => void; onMetadata?: (metadata: VideoMetadata) => void
}) {
    const t = useTranslations('Resources')
    const v = useTranslations('LinkLibrary')
    const locale = useLocale()
    const video = useRef<HTMLVideoElement>(null)
    const [duration, setDuration] = useState(0)
    const [position, setPosition] = useState(0)
    const [playing, setPlaying] = useState(false)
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
        if (!(error instanceof DOMException && error.name === "AbortError")) onError()
    }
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
        if (start.count === 2) { tap.current = null; toggle(); return }
        const rect = event.currentTarget.getBoundingClientRect()
        const side = start.x < rect.left + rect.width / 2 ? -1 : 1
        const now = performance.now()
        if (tap.current?.side === side && now - tap.current.time < 380) { jump(side); tap.current = null }
        else tap.current = { side, time: now }
    }

    const controlStyle = 'min-h-11 min-w-11 bg-media-control text-media-control-text hover:bg-media-hover hover:text-media-control-text border-media-border'
    return <section aria-label={v('videoPlayer')} className={'flex min-h-0 min-w-0 flex-col overflow-hidden bg-media-panel text-media-text '+(fullscreen?'flex-1':'rounded-design-control')}>
        <div className={'relative flex min-h-0 min-w-0 items-center justify-center overflow-hidden bg-black touch-none select-none '+(fullscreen?'flex-1':preview?'h-[min(34dvh,22rem)]':'h-[min(53dvh,36rem)]')}
            onTouchStart={touchStart} onTouchMove={touchMove} onTouchEnd={touchEnd} onTouchCancel={()=>{gesture.current=null;tap.current=null}}
            onDoubleClick={event => {
                if (performance.now() - lastTouch.current < 500) return
                const rect=event.currentTarget.getBoundingClientRect()
                jump(event.clientX < rect.left + rect.width/2 ? -1 : 1)
            }}>
            <video ref={video} src={url} playsInline disablePictureInPicture disableRemotePlayback preload="metadata"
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
        <div className={'shrink-0 flex flex-col gap-1 px-3 py-2 '+(fullscreen?'pb-[max(1rem,env(safe-area-inset-bottom))]':'')}>
            <div className="flex items-center gap-2 tabular-nums text-sm">
                <span>{timeLabel(position)}</span><input aria-label={t('playbackPosition')} className="h-8 min-w-0 flex-1 accent-primary" type="range" min={0} max={duration} step={0.05} value={Math.min(position,duration)} disabled={!duration} onChange={e=>seek(Number(e.target.value))}/><span>{timeLabel(duration)}</span>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-2">
                {!preview&&<Button size="icon" variant="ghost" className={controlStyle} aria-label={t('seekBackward',{count:jumpLength})} disabled={!duration} onClick={()=>jump(-1)}><SkipBack size={22}/></Button>}
                <Button size="icon" className="min-h-11 min-w-14 !bg-primary !text-primary-foreground" aria-label={t(playing?'pauseAudio':'playAudio')} onClick={toggle}>{playing?<Pause size={25}/>:<Play size={25}/>}</Button>
                {!preview&&<Button size="icon" variant="ghost" className={controlStyle} aria-label={t('seekForward',{count:jumpLength})} disabled={!duration} onClick={()=>jump(1)}><SkipForward size={22}/></Button>}
                {!preview&&<Button size="sm" variant="outline" className={controlStyle+(loop?' !bg-primary !text-primary-foreground':'')} aria-pressed={loop} disabled={!validLoop} onClick={()=>{if(!loop&&a!==null&&b!==null&&(position<a||position>=b))seek(a);setLoop(!loop)}}><Repeat2 size={18}/> A–B</Button>}
                <Button size="icon" variant="ghost" className={controlStyle} aria-label={v(muted?'unmuteVideo':'muteVideo')} aria-pressed={muted} onClick={()=>setMuted(!muted)}>{muted?<VolumeX size={20}/>:<Volume2 size={20}/>}</Button>
                {volumeAvailable&&!preview&&<input className="h-10 w-24 accent-primary" aria-label={t('playerVolume')} type="range" min={0} max={1} step={0.01} value={volume} onChange={e=>setVolume(Number(e.target.value))}/>}
                {toggleFullscreen&&<Button size="icon" variant="ghost" className={controlStyle} aria-label={t(fullscreen?'exitFullscreen':'enterFullscreen')} title={t(fullscreen?'exitFullscreen':'enterFullscreen')} onClick={toggleFullscreen}>{fullscreen?<Minimize size={22}/>:<Maximize size={22}/>}</Button>}
                {!preview&&<GestureInfo gestures={volumeAvailable?['audioJump','audioToggle','audioVolume']:['audioJump','audioToggle']}>{!volumeAvailable&&<p className="text-sm">{v('deviceVolume')}</p>}</GestureInfo>}
            </div>
            {!preview&&<div className="flex flex-wrap items-center justify-center gap-2 text-sm">
                <label className="flex items-center gap-1">{t('skipLength')}<select className="min-h-10 rounded border border-media-border bg-media-control px-2 text-media-control-text" value={jumpLength} onChange={e=>setJumpLength(Number(e.target.value))}>{JUMPS.map(value=><option key={value} value={value}>{value} s</option>)}</select></label>
                <label className="flex items-center gap-1">{t('playbackSpeed')}<select className="min-h-10 rounded border border-media-border bg-media-control px-2 text-media-control-text" value={speed} onChange={e=>setSpeed(Number(e.target.value))}>{SPEEDS.map(value=><option key={value} value={value}>{value.toLocaleString(locale,{minimumFractionDigits:1})}×</option>)}</select></label>
                <Button size="sm" variant="outline" className={controlStyle} disabled={!duration} onClick={()=>{setA(position);if(b!==null&&position>=b){setB(null);setLoop(false)}}}>{t('setLoopStart')} {a===null?'':timeLabel(a)}</Button>
                <Button size="sm" variant="outline" className={controlStyle} disabled={a===null||position<=a} onClick={()=>setB(position)}>{t('setLoopEnd')} {b===null?'':timeLabel(b)}</Button>
                <Button size="sm" variant="outline" className={controlStyle} disabled={!duration} onClick={()=>setMarkers(old=>[...old,{id:++serial.current,time:position,color:COLORS[old.length%COLORS.length]}])}><Bookmark size={16}/> {t('addAudioMarker')}</Button>
            </div>}
            {!!markers.length&&<div className="flex min-w-0 items-center gap-1 overflow-x-auto">
                {markers.map(marker=><div key={marker.id} className="flex shrink-0 items-center gap-1 rounded border p-0.5" style={{borderColor:marker.color}}>
                    <Button size="sm" variant="ghost" onClick={()=>seek(marker.time)}>{timeLabel(marker.time)}</Button>
                    <Button size="sm" variant="ghost" onClick={()=>setMarkers(old=>old.map(item=>item.id===marker.id?{...item,time:position}:item))}>{t('moveAudioMarker')}</Button>
                    <input type="color" aria-label={t('markerColor')} value={marker.color} onChange={e=>setMarkers(old=>old.map(item=>item.id===marker.id?{...item,color:e.target.value}:item))}/>
                    <Button size="icon" variant="ghost" aria-label={t('delete')} onClick={()=>setMarkers(old=>old.filter(item=>item.id!==marker.id))}><Trash size={16}/></Button>
                </div>)}
            </div>}
        </div>
    </section>
}
