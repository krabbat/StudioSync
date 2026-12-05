'use client'

import { PageHeading, PageAction } from '@/components/ui/workspace'

import { useEffect, useState, type FormEvent } from 'react'
import { useTranslations } from 'next-intl'
import { useRouter } from 'next/navigation'
import { Button } from '@/components/ui/button'
import api from '@/services/api'
import { useDashboardSubsection } from '@/contexts/DashboardLocationContext'

type Prospect = {
    id: string; status: 'inquiry' | 'trial'; first_name: string; last_name: string; email: string; phone: string;
    instrument: string; address_line1: string; postal_code: string; city: string; notes: string; trial_date: string | null;
}
const empty = (status: Prospect['status']): Prospect => ({
    id: '', status, first_name: '', last_name: '', email: '', phone: '', instrument: '',
    address_line1: '', postal_code: '', city: '', notes: '', trial_date: null,
})
const field = 'w-full rounded-design-control border border-border px-3 py-2 text-sm bg-card text-card-foreground min-h-10 min-w-0'

export default function StudentProspects({ initial }: { initial?: Prospect['status'] }) {
    const t = useTranslations('Prospects')
    const router = useRouter()
    const [rows, setRows] = useState<Prospect[]>([])
    const [draft, setDraft] = useState<Prospect | null>(() => initial ? empty(initial) : null)
    const [busy, setBusy] = useState(false)
    const [failure, setFailure] = useState('')
    useDashboardSubsection(t('title'))
    async function refresh() {
        try { const {data} = await api.get<Prospect[]>('/students/prospects/'); setRows(data); setFailure('') }
        catch { setFailure(t('failed')) }
    }
    useEffect(() => { void refresh() }, [])
    async function save(e: FormEvent) {
        e.preventDefault()
        if (!draft || busy) return
        setBusy(true); setFailure('')
        const {id, ...payload} = draft
        try {
            if (id) await api.patch('/students/prospects/' + id + '/', payload)
            else await api.post('/students/prospects/', payload)
            setDraft(null)
            await refresh()
        } catch { setFailure(t('failed')) } finally { setBusy(false) }
    }
    async function action(row: Prospect, kind: 'trial' | 'delete' | 'convert') {
        if (busy || (kind !== 'trial' && !window.confirm(t(kind === 'delete' ? 'confirmDelete' : 'confirmConvert')))) return
        setBusy(true); setFailure('')
        try {
            const url = '/students/prospects/' + row.id + '/'
            if (kind === 'trial') await api.patch(url, {status: 'trial'})
            else if (kind === 'delete') await api.delete(url)
            else {
                const {data} = await api.post(url + 'convert/')
                router.push('/dashboard/students/' + data.id + '/edit')
                return
            }
            setDraft(null); await refresh()
        } catch { setFailure(t('failed')) } finally { setBusy(false) }
    }
    const renderFields = (draft: Prospect, keys: (keyof Omit<Prospect, 'id' | 'status' | 'notes' | 'trial_date'>)[]) => keys.map(key => <label key={key} className="block min-w-0 text-sm">{t(key)}<input className={field} required={key === 'first_name' || key === 'last_name'} maxLength={key === 'phone' || key === 'postal_code' ? 20 : key === 'email' ? 254 : key === 'address_line1' ? 200 : 100} type={key === 'phone' ? 'tel' : 'text'} value={draft[key]} onChange={e => setDraft({...draft, [key]: e.target.value})}/></label>)
    return <section className={draft ? "w-full min-w-0 max-w-3xl mx-auto space-y-4" : "space-y-4"}>
        <PageHeading title={t('title')} actions={<><PageAction onClick={() => setDraft(empty('inquiry'))}>{t('newInquiry')}</PageAction><PageAction variant="secondary" onClick={() => setDraft(empty('trial'))}>{t('newTrial')}</PageAction></>} />
        {draft && <form onSubmit={save} className="w-full min-w-0 bg-card text-card-foreground rounded-design-control shadow-design border border-border p-8 space-y-8">
            <div className="rounded-design-control border border-border bg-muted p-6 space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {renderFields(draft, ['first_name','last_name'])}
                </div>

                {renderFields(draft, ['address_line1'])}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {renderFields(draft, ['postal_code','city'])}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {renderFields(draft, ['email','phone'])}
                </div>
            </div>
            <div className="rounded-design-control border border-border bg-muted p-6 space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="min-w-0 text-sm">{t('status')}<select className={field} value={draft.status} onChange={e => setDraft({...draft, status: e.target.value as Prospect['status']})}><option value="inquiry">{t('inquiry')}</option><option value="trial">{t('trial')}</option></select></label>
                    {renderFields(draft, ['instrument'])}
                {draft.status === 'trial' && <label className="min-w-0 text-sm">{t('trialDate')}<input className={field+' block max-w-[12rem] box-border'} type="date" value={draft.trial_date || ''} onChange={e => setDraft({...draft, trial_date: e.target.value || null})}/></label>}
                </div>
            <label className="block text-sm">{t('notes')}<textarea className={field} rows={3} value={draft.notes} onChange={e => setDraft({...draft, notes: e.target.value})}/></label>
            </div>
            <div className="flex justify-end gap-2"><Button type="button" variant="ghost" onClick={() => setDraft(null)}>{t('cancel')}</Button><Button type="submit" disabled={busy}>{t('save')}</Button></div>
        </form>}
        {failure && <p role="alert" className="text-error text-sm">{failure}</p>}
        <div className="bg-card rounded-design-panel border border-border overflow-hidden">
            {rows.map(row => <div key={row.id} className="flex flex-wrap items-center gap-3 p-4 border-b border-border">
                <div className="min-w-0 flex-1"><div className="font-bold">{row.first_name} {row.last_name}</div><div className="text-sm text-muted-foreground">{[row.instrument, row.email, row.phone].filter(Boolean).join(' · ')}</div></div>
                <span className="rounded-full bg-muted px-3 py-1 text-xs font-bold">{t(row.status)}</span>
                <Button size="sm" variant="secondary" disabled={busy} onClick={() => setDraft(row)}>{t('edit')}</Button>
                {row.status === 'inquiry' ? <Button size="sm" disabled={busy} onClick={() => action(row, 'trial')}>{t('toTrial')}</Button> : <Button size="sm" disabled={busy} onClick={() => action(row, 'convert')}>{t('convert')}</Button>}
                <Button size="sm" variant="ghost" disabled={busy} onClick={() => action(row, 'delete')}>{t('delete')}</Button>
            </div>)}
            {!rows.length && <p className="p-5 text-muted-foreground text-sm">{t('empty')}</p>}
        </div>
    </section>
}
