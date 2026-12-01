'use client'

import { useEffect, useRef, useState } from 'react'
import { useTranslations } from 'next-intl'
import { Headphones, Music2, X } from 'lucide-react'
import api from '@/services/api'
import { Button } from '@/components/ui/button'
import type { MaterialFile } from '@/lib/materialManager'
import { MaterialAudioPlayer } from './MaterialAudioPlayer'
import { MaterialPdfViewer } from './MaterialPdfViewer'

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
    const saveScore = useRef<(() => Promise<boolean>) | null>(null)
    const closePractice = async () => { if (!saveScore.current || await saveScore.current()) close() }
    const dialog = useRef<HTMLDialogElement>(null)
    const [pdf, setPdf] = useState(initialPdf)
    const [compact, setCompact] = useState(Boolean(initialPdf))
    const [saved, setSaved] = useState(remembered)
    const [busy, setBusy] = useState(false)
    const [failed, setFailed] = useState(false)
    useEffect(() => {
        const element = dialog.current!
        element.showModal()
        return () => { element.close() }
    }, [])

    const toggleSave = async () => {
        if (!pdf) return
        setBusy(true)
        setFailed(false)
        try {
            const path = `/resources/library/${pdf.id}/practice-pair/`
            if (saved) await api.delete(path)
            else await api.put(path, { audio: audio.id })
            setSaved(!saved)
        } catch { setFailed(true) }
        finally { setBusy(false) }
    }
    const selectPdf = (id: string) => {
        const score = scores.find(item => item.id === id)
        if (!score) return
        setSaved(false)
        setFailed(false)
        setPdf(score)
        setCompact(true)
    }
    return <dialog ref={dialog} aria-label={t(compact ? 'practiceMode' : 'audioPlayer')}
        className="fixed inset-0 m-0 h-dvh max-h-none w-screen max-w-none overflow-hidden bg-neutral-900 p-0"
        onCancel={event => { event.preventDefault(); void closePractice() }}>
        <div className="flex h-full flex-col">
            {pdf && <div className={compact ? 'relative min-h-0 flex-1' : 'hidden'}>
                <MaterialPdfViewer key={pdf.id} file={pdf} close={close} beforeCloseRef={saveScore} embedded />
                {compact && <Button className="absolute left-2 top-2 bg-white" size="icon" variant="outline"
                    aria-label={t('fullAudioPlayer')} title={t('fullAudioPlayer')} onClick={() => setCompact(false)}>
                    <Headphones className="size-4" />
                </Button>}
            </div>}
            <div className={compact
                ? 'h-[23dvh] min-h-28 shrink-0 border-t [@media(orientation:landscape)]:h-[18dvh]'
                : 'm-auto flex w-full max-w-3xl flex-col gap-3 bg-white p-3'}>
                {!compact && <header className="flex flex-wrap items-center justify-between gap-2">
                    <h2 className="font-semibold">{t('audioPlayer')}</h2>
                    {pdf ? <>
                        <Button variant="outline" onClick={() => setCompact(true)}><Music2 className="size-4" /> {t('practiceMode')}</Button>
                        <Button variant="outline" disabled={busy} onClick={() => void toggleSave()}>{t(saved ? 'forgetPracticePair' : 'rememberPracticePair')}</Button>
                    </> : <select aria-label={t('chooseScore')} value="" className="max-w-[50vw] rounded border p-2"
                        onChange={event => selectPdf(event.target.value)}>
                        <option value="">{t('chooseScore')}</option>
                        {scores.map(score => <option key={score.id} value={score.id}>{score.title}</option>)}
                    </select>}
                    <Button size="icon" variant="ghost" aria-label={t('closeWindow')} onClick={() => void closePractice()}><X className="size-5" /></Button>
                    {failed && <p role="alert" className="w-full text-sm text-red-600">{t('operationFailed')}</p>}
                </header>}
                <MaterialAudioPlayer file={audio} compact={compact} savedJump={savedJump} changeJump={changeJump} />
            </div>
        </div>
    </dialog>
}
