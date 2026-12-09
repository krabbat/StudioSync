'use client'

import GestureInfo from '@/components/ui/gesture-info'

import { useEffect, useImperativeHandle, useRef, useState, type Ref, type TouchEvent } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { Bookmark, Headphones, Pause, Play, Repeat2, SkipBack, SkipForward, Trash, Volume2 } from 'lucide-react'
import api from '@/services/api'
import { Button } from '@/components/ui/button'
import type { MaterialFile } from '@/lib/materialManager'
import { fetchMaterialBlob } from './materialMedia'

const JUMPS = [2, 5, 10, 15, 30]
const SPEEDS = [1, 0.8, 0.75, 0.5]
const COLORS = ['#b91c1c', '#047857', '#1d4ed8', '#7e22ce', '#a16207']
type Marker = { id: number; time: number; color: string }

function timeLabel(seconds: number) {
    const whole = Math.max(0, Math.floor(seconds))
    return Math.floor(whole / 60) + ':' + String(whole % 60).padStart(2, '0')
}

export type MaterialAudioControls = { jump: (direction: number) => void; toggle: () => void }

export function MaterialAudioPlayer({ file, compact, savedJump, changeJump, controlsRef }: {
    file: MaterialFile
    compact: boolean
    savedJump: number
    changeJump: (value: number) => void
    controlsRef?: Ref<MaterialAudioControls>
}) {
    const t = useTranslations('Resources')
    const locale = useLocale()
    const audio = useRef<HTMLAudioElement>(null)
    const webAudio = useRef<{ context: AudioContext; gain: GainNode } | null>(null)
    const webAudioFailed = useRef(false)
    const [url, setUrl] = useState('')
    const [error, setError] = useState(false)
    const [duration, setDuration] = useState(0)
    const [position, setPosition] = useState(0)
    const [playing, setPlaying] = useState(false)
    const [volume, setVolume] = useState(1)
    const [speed, setSpeed] = useState(1)
    const [a, setA] = useState<number | null>(null)
    const [b, setB] = useState<number | null>(null)
    const [loop, setLoop] = useState(false)
    const [markers, setMarkers] = useState<Marker[]>([])
    const initialPosition = useRef(0)
    const positionReady = useRef(false)
    const lastSaved = useRef<number | null>(null)
    const saving = useRef(Promise.resolve())
    const serial = useRef(0)
    const lastTouch = useRef(-1000)
    const tap = useRef<{ side: number; time: number } | null>(null)
    const gesture = useRef<{ count: number; x: number; y: number; volume: number; moved: boolean } | null>(null)
    const playbackUrl = `/resources/library/${file.id}/playback/`
    const validLoop = a !== null && b !== null && b > a

    function savePosition(value: number) {
        if (!positionReady.current || !Number.isFinite(value) || value === lastSaved.current) return
        lastSaved.current = value
        saving.current = saving.current.then(async () => {
            try { await api.put(playbackUrl, { position: value }) }
            catch { if (lastSaved.current === value) lastSaved.current = null }
        })
    }

    useEffect(() => {
        const element = audio.current!
        const abort = new AbortController()
        let objectUrl = ''
        void Promise.all([
            fetchMaterialBlob(file, abort.signal),
            api.get<{ position: number }>(playbackUrl, { signal: abort.signal }),
        ]).then(([blob, { data }]) => {
            if (abort.signal.aborted) return
            initialPosition.current = data.position
            objectUrl = URL.createObjectURL(blob)
            setUrl(objectUrl)
        }).catch(() => { if (!abort.signal.aborted) setError(true) })
        const timer = setInterval(() => { if (!element.paused) savePosition(element.currentTime) }, 8000)
        return () => {
            abort.abort()
            clearInterval(timer)
            element.pause()
            savePosition(element.currentTime)
            if (objectUrl) URL.revokeObjectURL(objectUrl)
            void webAudio.current?.context.close().catch(() => undefined)
            webAudio.current = null
        }
        // The parent keys the audio session by file identity.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [playbackUrl])

    useEffect(() => {
        const element = audio.current!
        element.preservesPitch = true
        element.playbackRate = speed
    }, [speed, url])

    useEffect(() => {
        const element = audio.current!
        if (webAudio.current) webAudio.current.gain.gain.value = volume
        else element.volume = volume
    }, [volume])

    useEffect(() => {
        if (!playing || !loop || a === null || b === null || b <= a) return
        const timer = setInterval(() => {
            const element = audio.current
            if (element && !element.paused && (element.currentTime >= b || element.currentTime < a)) element.currentTime = a
        }, 35)
        return () => clearInterval(timer)
    }, [playing, loop, a, b])

    const seek = (value: number) => {
        if (!audio.current || !duration) return
        audio.current.currentTime = Math.max(0, Math.min(duration, value))
        setPosition(audio.current.currentTime)
        if (audio.current.paused) savePosition(audio.current.currentTime)
    }
    const jump = (direction: number) => seek((audio.current?.currentTime ?? 0) + direction * savedJump)
    const toggle = () => {
        const element = audio.current
        if (!element || !url || error) return
        if (!element.paused) { element.pause(); return }
        if (!webAudio.current && !webAudioFailed.current) {
            let context: AudioContext | undefined
            try {
                context = new AudioContext()
                const gain = context.createGain()
                gain.gain.value = volume
                context.createMediaElementSource(element).connect(gain)
                gain.connect(context.destination)
                element.volume = 1
                webAudio.current = { context, gain }
            } catch {
                webAudioFailed.current = true
                void context?.close().catch(() => undefined)
            }
        }
        void webAudio.current?.context.resume().catch(() => undefined)
        if (loop && a !== null && b !== null && (element.currentTime < a || element.currentTime >= b)) element.currentTime = a
        void element.play().catch(() => setError(true))
    }
    useImperativeHandle(controlsRef, () => ({ jump, toggle }))
    const center = (list: TouchEvent['touches']) => {
        const first = list[0]
        const second = list[1]
        return second
            ? { x: (first.clientX + second.clientX) / 2, y: (first.clientY + second.clientY) / 2 }
            : { x: first.clientX, y: first.clientY }
    }
    const move = (event: TouchEvent) => {
        const start = gesture.current
        if (!start || event.touches.length !== start.count) return
        const point = center(event.touches)
        const dy = start.y - point.y
        if (Math.hypot(point.x - start.x, dy) > 10) start.moved = true
        if (start.count === 2 && start.moved) setVolume(Math.max(0, Math.min(1, start.volume + dy / 125)))
    }
    const touchEnd = (event: TouchEvent<HTMLElement>) => {
        if (event.touches.length) return
        lastTouch.current = performance.now()
        const start = gesture.current
        gesture.current = null
        if (!start || start.moved) return
        if (start.count === 2) { tap.current = null; toggle(); return }
        const rect = event.currentTarget.getBoundingClientRect()
        const side = start.x < rect.left + rect.width / 2 ? -1 : 1
        const now = performance.now()
        if (tap.current?.side === side && now - tap.current.time < 380) { jump(side); tap.current = null }
        else tap.current = { side, time: now }
    }

    return <section aria-label={t('audioPlayer')} className={`flex min-h-0 flex-col overflow-y-auto overscroll-contain bg-media-panel text-media-text [&_button]:bg-media-control [&_button]:border-media-border [&_button]:text-media-control-text [&_button]:hover:bg-media-hover [&_button]:hover:text-media-control-text [&_input[type=range]]:accent-primary ${compact ? 'gap-1 px-3 pt-2 pb-[max(1.75rem,env(safe-area-inset-bottom))] sm:px-6' : 'flex-1 gap-4 px-4 pt-4 pb-[max(2rem,env(safe-area-inset-bottom))] sm:px-10 sm:pt-8'}`}
            onDoubleClick={event => {
                if (performance.now() - lastTouch.current < 500 || (event.target instanceof Element && event.target.closest('button,input,select,textarea,a,label'))) return
                const rect = event.currentTarget.getBoundingClientRect()
                jump(event.clientX < rect.left + rect.width / 2 ? -1 : 1)
            }}
            onTouchStart={event => {
                if (event.touches.length > 2 || (event.target instanceof Element && event.target.closest('button,input,select,textarea,a,label'))) { gesture.current = null; tap.current = null; return }
                gesture.current = { ...center(event.touches), count: event.touches.length, moved: false, volume }
            }}
            onTouchMove={move} onTouchCancel={() => { gesture.current = null }} onTouchEnd={touchEnd}>
        <audio ref={audio} src={url || undefined} preload="metadata"
            onError={() => { if (url) setError(true) }}
            onLoadedMetadata={() => {
                const element = audio.current!
                if (!Number.isFinite(element.duration)) return
                setDuration(element.duration)
                element.currentTime = Math.min(element.duration, initialPosition.current)
                setPosition(element.currentTime)
                lastSaved.current = element.currentTime
                positionReady.current = true
            }}
            onTimeUpdate={() => setPosition(audio.current!.currentTime)}
            onPlay={() => setPlaying(true)}
            onPause={() => { setPlaying(false); savePosition(audio.current!.currentTime) }}
            onEnded={() => {
                if (loop && a !== null && b !== null) {
                    seek(a)
                    void audio.current?.play().catch(() => setError(true))
                } else setPlaying(false)
            }} />
        <div className={`flex shrink-0 touch-none select-none items-center justify-center gap-2 rounded-design-control bg-media-control/70 px-3 text-center ${compact ? 'min-h-10 text-base' : 'min-h-32 flex-1 text-2xl sm:text-3xl'}`}
>
            <Headphones className={compact ? 'size-5 shrink-0' : 'size-9 shrink-0'} />
            <strong className="min-w-0 break-words">{file.title}</strong>
            <GestureInfo gestures={['audioJump','audioToggle','audioVolume']}/>
        </div>
        {error && <p role="alert" className="text-sm text-error">{t('audioOpenError')}</p>}
        <div className={`mx-auto flex w-full items-center gap-3 tabular-nums ${compact ? '' : 'max-w-5xl'}`}>
            <span className={compact ? 'shrink-0 text-sm' : 'shrink-0 text-lg'}>{timeLabel(position)}</span>
            <input aria-label={t('playbackPosition')} className="h-8 min-w-0 flex-1" type="range" min={0} max={duration || 0}
                step={0.05} value={position} disabled={!duration} onChange={event => seek(Number(event.target.value))} />
            <span className={compact ? 'shrink-0 text-sm' : 'shrink-0 text-lg'}>{timeLabel(duration)}</span>
        </div>
        <div className={`flex flex-wrap items-center justify-center ${compact ? 'gap-2 [&_button]:min-h-12 [&_button]:min-w-12 [&_button]:text-base' : 'gap-4 [&_button]:min-h-16 [&_button]:min-w-16 [&_button]:text-xl'}`}>
            <Button size="icon" variant="ghost" aria-label={t('seekBackward', { count: savedJump })} disabled={!duration} onClick={() => jump(-1)}><SkipBack className={compact ? 'size-6' : 'size-9'} /></Button>
            <Button size="icon" className={compact ? '!bg-primary !text-primary-foreground h-12 w-14' : '!bg-primary !text-primary-foreground h-20 w-24'} aria-label={t(playing ? 'pauseAudio' : 'playAudio')} disabled={!duration || error} onClick={toggle}>
                {playing ? <Pause className={compact ? 'size-7' : 'size-10'} /> : <Play className={compact ? 'size-7' : 'size-10'} />}
            </Button>
            <Button size="icon" variant="ghost" aria-label={t('seekForward', { count: savedJump })} disabled={!duration} onClick={() => jump(1)}><SkipForward className={compact ? 'size-6' : 'size-9'} /></Button>
            <Button size="sm" className={loop ? '!bg-primary !text-primary-foreground ring-2 ring-border' : ''} variant={loop ? 'default' : 'outline'} aria-pressed={loop} disabled={!validLoop}
                onClick={() => { if (!loop && a !== null && b !== null && (position < a || position >= b)) seek(a); setLoop(!loop) }}>
                <Repeat2 className={compact ? 'size-5' : 'size-7'} /> <span>A–B</span>
            </Button>
            <label className="flex items-center gap-1 px-2">
                <Volume2 className={compact ? 'size-5' : 'size-7'} /><input className={compact ? 'h-10 w-24 sm:w-32' : 'h-12 w-32 sm:w-48'} aria-label={t('playerVolume')}
                    type="range" min={0} max={1} step={0.01} value={volume} onChange={event => setVolume(Number(event.target.value))} />
            </label>
        </div>
        {!compact && <div className="flex flex-wrap items-center justify-center gap-3 pb-2 [&_button]:min-h-12 [&_button]:text-base [&_select]:min-h-12 [&_select]:rounded-lg [&_select]:border-media-border [&_select]:bg-media-control [&_select]:px-3 [&_select]:text-lg [&_select]:text-media-text">
            <label className="flex items-center gap-2 text-base">{t('skipLength')}
                <select className="rounded border p-1" value={savedJump} onChange={event => changeJump(Number(event.target.value))}>
                    {JUMPS.map(value => <option key={value} value={value}>{value} s</option>)}
                </select>
            </label>
            <label className="flex items-center gap-2 text-base">{t('playbackSpeed')}
                <select className="rounded border p-1" value={speed} onChange={event => setSpeed(Number(event.target.value))}>
                    {SPEEDS.map(value => <option key={value} value={value}>{value.toLocaleString(locale, { minimumFractionDigits: 1 })}×</option>)}
                </select>
            </label>
            <Button size="sm" variant="outline" disabled={!duration} onClick={() => { setA(position); if (b !== null && position >= b) { setB(null); setLoop(false) } }}>
                {t('setLoopStart')} {a === null ? '' : timeLabel(a)}
            </Button>
            <Button size="sm" variant="outline" disabled={a === null || position <= a} onClick={() => setB(position)}>
                {t('setLoopEnd')} {b === null ? '' : timeLabel(b)}
            </Button>
            <Button size="sm" variant="outline" disabled={!duration} onClick={() => setMarkers([...markers, { id: ++serial.current, time: position, color: COLORS[markers.length % COLORS.length] }])}>
                <Bookmark className="size-4" /> {t('addAudioMarker')}
            </Button>
        </div>}
        {!!markers.length && <div className={`flex items-center gap-1 ${compact ? 'overflow-x-auto shrink-0' : 'flex-wrap justify-center'}`}>
            {markers.map(marker => <div key={marker.id} className="flex shrink-0 items-center gap-1 rounded border p-0.5" style={{ borderColor: marker.color }}>
                <Button size="sm" variant="ghost" onClick={() => seek(marker.time)}>{timeLabel(marker.time)}</Button>
                {!compact && <>
                    <Button size="sm" variant="ghost" onClick={() => setMarkers(markers.map(item => item.id === marker.id ? { ...item, time: position } : item))}>{t('moveAudioMarker')}</Button>
                    <input type="color" aria-label={t('markerColor')} value={marker.color} onChange={event => setMarkers(markers.map(item => item.id === marker.id ? { ...item, color: event.target.value } : item))} />
                    <Button size="icon" variant="ghost" aria-label={t('delete')} onClick={() => setMarkers(markers.filter(item => item.id !== marker.id))}><Trash className="size-4" /></Button>
                </>}
            </div>)}
        </div>}
    </section>
}
