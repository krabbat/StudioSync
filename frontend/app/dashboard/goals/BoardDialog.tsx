'use client'

import { useEffect, useRef, type ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import { X } from 'lucide-react'

export default function BoardDialog({ title, children, close }: {
    title: string; children: ReactNode; close: () => void
}) {
    const t = useTranslations('LessonBoard')
    const ref = useRef<HTMLDialogElement>(null)

    useEffect(() => {
        const dialog = ref.current
        dialog?.showModal()
        return () => dialog?.close()
    }, [])

    return (
        <dialog ref={ref} aria-label={title} onCancel={(event) => { event.preventDefault(); close() }}
            className="m-auto max-h-[90dvh] w-[min(42rem,94vw)] overflow-y-auto rounded-design-control border border-border bg-card p-0 text-foreground shadow-design-raised backdrop:bg-black/40">
            <header className="sticky top-0 z-10 flex min-h-14 items-center justify-between gap-2 border-b bg-card px-4">
                <h2 className="font-semibold">{title}</h2>
                <button type="button" className="grid size-10 place-items-center rounded-design-control hover:bg-accent"
                    aria-label={t('close')} title={t('close')} onClick={close}><X size={20} /></button>
            </header>
            <div className="space-y-4 p-4">{children}</div>
        </dialog>
    )
}
