'use client'

import { useRef, useState } from 'react'
import { ClearableSearchInput } from '@/components/ui/search-input'
import { matchesMaterialSearch } from '@/lib/materialLibrary.mjs'
import { useTranslations } from 'next-intl'
import { Bookmark, BookmarkCheck, Headphones, Maximize, Minimize, Music2, X } from 'lucide-react'
import api from '@/services/api'
import { Button } from '@/components/ui/button'
import type { MaterialFile } from '@/lib/materialManager'
import { MaterialAudioPlayer, type MaterialAudioControls } from './MaterialAudioPlayer'
import { MaterialPdfViewer } from './MaterialPdfViewer'
import { MaterialImageScore, isImageScore } from './MaterialImageScore'
import { useMaterialSurface } from './useMaterialSurface'

export function MaterialPractice({ audio, initialPdf, scores, close, savedJump, changeJump, remembered }: {
    audio: MaterialFile
    initialPdf: MaterialFile | null
    scores: MaterialFile[]
    close: () => void
    savedJump: number
    changeJump: (value: number) => void
    remembered: boolean
}) {
    const t = useTranslations('Resources')
    const audioControls = useRef<MaterialAudioControls>(null)
    const saveScore = useRef<(() => Promise<boolean>) | null>(null)
    const closePractice = async () => { if (!saveScore.current || await saveScore.current()) close() }
    const dialog = useRef<HTMLDialogElement>(null)
    const surface = useRef<HTMLDivElement>(null)
    const immersive = useMaterialSurface(dialog, surface)
    const [pdf, setPdf] = useState(initialPdf)
    const [scoreQuery, setScoreQuery] = useState('')
    const filteredScores = scores.filter(score => matchesMaterialSearch(score, scoreQuery))
    const [compact, setCompact] = useState(Boolean(initialPdf))
    const [saved, setSaved] = useState(remembered)
    const [busy, setBusy] = useState(false)
    const [failed, setFailed] = useState(false)
    const fullscreenButton = immersive.available && <Button variant="ghost" size="icon"
        className="h-12 w-12 bg-media-control text-media-control-text hover:bg-media-hover hover:text-media-text"
        aria-label={t(immersive.fullscreen ? 'exitFullscreen' : 'enterFullscreen')}
        title={t(immersive.fullscreen ? 'exitFullscreen' : 'enterFullscreen')} onClick={immersive.toggleFullscreen}>
        {immersive.fullscreen ? <Minimize className="size-6" /> : <Maximize className="size-6" />}
    </Button>

    const toggleSave = async () => {
        if (!pdf) return
        setBusy(true)
        setFailed(false)
        try {
            const path = `/resources/library/${pdf.id}/practice-pair/`
            if (saved) {
                // Do not remove a changed association belonging to another audio file.
                const { data } = await api.get<{ audio: MaterialFile | null }>(path)
                if (data.audio?.id === audio.id) await api.delete(path)
                setSaved(false)
            } else {
                await api.put(path, { audio: audio.id })
                setSaved(true)
            }
        } catch { setFailed(true) }
        finally { setBusy(false) }
    }
    const selectPdf = async (id: string) => {
        if (busy) return
        const score = scores.find(item => item.id === id)
        if (!score) return
        if (score.id === pdf?.id) { setCompact(true); return }
        if (saveScore.current && !(await saveScore.current())) return
        setBusy(true)
        setFailed(false)
        try {
            const { data } = await api.get<{ audio: MaterialFile | null }>(`/resources/library/${score.id}/practice-pair/`)
            setSaved(data.audio?.id === audio.id)
        } catch { setSaved(false); setFailed(true) }
        finally { setBusy(false) }
        setPdf(score)
        setScoreQuery('')
        setCompact(true)
    }
    const saveButton = pdf && <Button variant="ghost" size="icon" disabled={busy}
        className="h-12 w-12 bg-media-control text-media-control-text hover:bg-media-hover hover:text-media-text"
        aria-label={t(saved ? 'forgetPracticePair' : 'rememberPracticePair')}
        aria-pressed={saved} title={t(saved ? 'forgetPracticePair' : 'rememberPracticePair')}
        onClick={() => void toggleSave()}>
        {saved ? <BookmarkCheck className="size-6 text-success" /> : <Bookmark className="size-6" />}
    </Button>
    return <dialog ref={dialog} aria-label={t(compact ? 'practiceMode' : 'audioPlayer')}
        className="fixed inset-0 m-0 h-dvh max-h-none w-full max-w-none overflow-hidden overscroll-none border-0 bg-media-stage p-0 text-media-stage-text backdrop:bg-media-stage"
        onCancel={event => { event.preventDefault(); void closePractice() }}>
        <div ref={surface} className="flex h-full min-h-0 w-full flex-col overflow-hidden overscroll-none bg-media-stage text-media-stage-text">
            {pdf && <div className={compact ? 'relative min-h-0 flex-1' : 'hidden'}>
                {isImageScore(pdf)
                    ? <MaterialImageScore key={pdf.id} file={pdf} close={() => void closePractice()} audioControls={audioControls} />
                    : <MaterialPdfViewer key={pdf.id} file={pdf} close={close} beforeCloseRef={saveScore} audioControls={audioControls} embedded />}
                {compact && <div className="absolute right-2 top-2 flex gap-2">
                    {saveButton}
                    {fullscreenButton}
                    <Button className="h-12 w-12 bg-media-control text-media-control-text hover:bg-media-hover hover:text-media-text" size="icon" variant="ghost"
                        aria-label={t('fullAudioPlayer')} title={t('fullAudioPlayer')} onClick={() => setCompact(false)}>
                        <Headphones className="size-6" />
                    </Button>
                </div>}
                {compact && failed && <p role="alert" className="absolute right-2 top-16 rounded bg-media-stage p-2 text-sm text-media-error">{t('operationFailed')}</p>}
            </div>}
            <div className={compact
                ? 'shrink-0 border-t border-media-border bg-media-panel'
                : 'flex min-h-0 w-full flex-1 flex-col bg-media-panel'}>
                {!compact && <header className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-media-border bg-media-stage px-4 py-3 pt-[max(0.75rem,env(safe-area-inset-top))] sm:px-6 [&_button]:min-h-12 [&_button]:text-base [&_button]:text-media-control-text [&_button]:bg-media-control [&_button]:border-media-border">
                    <h2 className="text-xl font-semibold">{t('audioPlayer')}</h2>
                    <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2 sm:flex-nowrap">
                        <ClearableSearchInput placeholder={t('searchResources')} value={scoreQuery}
                            onChange={event => setScoreQuery(event.target.value)} onClear={() => setScoreQuery('')}
                            disabled={busy} wrapperClassName="flex-1 min-w-[9rem]"
                            className="min-h-12 rounded-lg border border-media-border bg-media-control px-3 text-base text-media-control-text placeholder:text-media-control-text/70" />
                        <select aria-label={t('chooseScore')} value={filteredScores.some(score => score.id === pdf?.id) ? pdf!.id : ''}
                            disabled={busy || !filteredScores.length} className="min-h-12 min-w-0 max-w-full sm:max-w-[35vw] rounded-lg border border-media-border bg-media-control px-3 text-base text-media-control-text"
                            onChange={event => void selectPdf(event.target.value)}>
                            <option value="">{filteredScores.length ? t('chooseScore') : t('noResultsAllFolders')}</option>
                            {filteredScores.map(score => <option key={score.id} value={score.id}>{score.title}</option>)}
                        </select>
                    </div>
                    {pdf && <>
                        <Button variant="outline" onClick={() => setCompact(true)}><Music2 className="size-4" /> {t('practiceMode')}</Button>
                        <Button variant="outline" disabled={busy} onClick={() => void toggleSave()}>
                            {saved ? <BookmarkCheck className="mr-1 size-4 text-success" /> : <Bookmark className="mr-1 size-4" />}
                            {t(saved ? 'forgetPracticePair' : 'rememberPracticePair')}
                        </Button>
                    </>}
                    <div className="flex items-center gap-2">
                        {fullscreenButton}
                        <Button size="icon" variant="ghost" className="h-12 w-12" aria-label={t('closeWindow')} onClick={() => void closePractice()}><X className="size-6" /></Button>
                    </div>
                    {failed && <p role="alert" className="w-full text-sm text-error">{t('operationFailed')}</p>}
                </header>}
                <MaterialAudioPlayer controlsRef={audioControls} file={audio} compact={compact} savedJump={savedJump} changeJump={changeJump} />
            </div>
        </div>
    </dialog>
}
