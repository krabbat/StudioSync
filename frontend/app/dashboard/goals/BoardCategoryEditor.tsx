'use client'

import { useState, type FormEvent } from 'react'
import { useTranslations } from 'next-intl'
import { toast } from 'react-hot-toast'
import api from '@/services/api'
import BoardDialog from './BoardDialog'
import { CATEGORIES, COLORS, ICONS, button, categoryLabel, control, primary, type Category } from './board'

export default function BoardCategoryEditor({ student, category, saved, close }: {
    student: string; category?: Category; saved: () => void; close: () => void
}) {
    const t = useTranslations('LessonBoard')
    const [name, setName] = useState(category ? categoryLabel(t, category) : '')
    const [icon, setIcon] = useState(category?.icon ?? 'folder')
    const [color, setColor] = useState(category?.color ?? 'blue')
    const [privateCategory, setPrivateCategory] = useState(category?.is_private ?? false)
    const [confirm, setConfirm] = useState(false)
    const [busy, setBusy] = useState(false)
    const [error, setError] = useState('')

    async function submit(event: FormEvent<HTMLFormElement>) {
        event.preventDefault()
        if (busy || !name.trim()) return
        setBusy(true)
        setError('')
        try {
            const data = { icon, color, name: category?.key && !category.name && name === categoryLabel(t, category) ? undefined : name }
            if (category) await api.patch(`${CATEGORIES}${category.id}/`, data)
            else await api.post(CATEGORIES, { ...data, student, is_private: privateCategory })
            toast.success(t('saved'))
            saved()
        } catch {
            setError(t('saveFailed'))
        } finally {
            setBusy(false)
        }
    }

    async function remove() {
        if (!category || busy) return
        setBusy(true)
        setError('')
        try {
            const response = await api.delete(`${CATEGORIES}${category.id}/`, {
                data: { confirm }, validateStatus: (status) => status === 204 || status === 409,
            })
            if (response.status === 409) {
                setConfirm(true)
                return
            }
            toast.success(t('deleted'))
            saved()
        } catch {
            setError(t('deleteFailed'))
        } finally {
            setBusy(false)
        }
    }

    return <BoardDialog title={t(category ? 'editCategory' : 'addCategory')} close={close}>
        <form className="space-y-3" onSubmit={submit}>
            <label className="grid gap-1 text-sm font-medium">
                {t('categoryName')}
                <input className={control} required maxLength={100} value={name} onChange={(event) => setName(event.target.value)} />
            </label>
            <div className="grid grid-cols-2 gap-3">
                <label className="grid gap-1 text-sm font-medium">
                    {t('icon')}
                    <select className={control} value={icon} onChange={(event) => setIcon(event.target.value as typeof icon)}>
                        {ICONS.map((item) => <option value={item} key={item}>{t(`icons.${item}`)}</option>)}
                    </select>
                </label>
                <label className="grid gap-1 text-sm font-medium">
                    {t('color')}
                    <select className={control} value={color} onChange={(event) => setColor(event.target.value as typeof color)}>
                        {COLORS.map((item) => <option value={item} key={item}>{t(`colors.${item}`)}</option>)}
                    </select>
                </label>
            </div>
            <label className="grid gap-1 text-sm font-medium">
                {t('audience')}
                <select className={control} disabled={Boolean(category)} value={privateCategory ? 'staff' : 'shared'} onChange={(event) => setPrivateCategory(event.target.value === 'staff')}>
                    <option value="shared">{t('sharedCategory')}</option><option value="staff">{t('privateCategory')}</option>
                </select>
            </label>
            {error && <p role="alert" className="text-sm text-error">{error}</p>}
            {confirm && <p role="alert" className="rounded-design-control bg-warning-soft p-2 text-sm text-warning">{t('confirmDeleteCategory')}</p>}
            <div className="flex flex-wrap justify-end gap-2">
                {category && !category.key && <button type="button" className={`${button} mr-auto`} disabled={busy}
                    onClick={remove}>{t(confirm ? 'archiveAndDeleteCategory' : 'deleteCategory')}</button>}
                <button type="button" className={button} onClick={close}>{t('cancel')}</button>
                <button type="submit" className={primary} disabled={busy}>{t('save')}</button>
            </div>
        </form>
    </BoardDialog>
}
