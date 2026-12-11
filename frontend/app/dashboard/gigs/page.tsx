'use client'

import { ClearableSearchInput } from '@/components/ui/search-input'
import { useTranslations } from 'next-intl'
import { useStudioFormatting } from '@/lib/useStudioFormatting'
import { useState, useEffect, useCallback } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import {
    Plus, Music, Loader2, Search, Calendar, MapPin, DollarSign, X,
    Loader, ChevronLeft, ChevronRight, CheckCircle2, Clock, Users,
    Check, ThumbsUp, ThumbsDown, CreditCard, Star, AlertCircle,
    Music2,
} from 'lucide-react'
import api from '@/services/api'
import { toast } from 'react-hot-toast'
import { Button } from '@/components/ui/button'
import { useUser } from '@/contexts/UserContext'

// ─── Types ────────────────────────────────────────────────────────────────────
interface GigClaim {
    id: string
    gig: string
    band: string
    band_name: string
    status: 'pending' | 'approved' | 'declined'
    notes: string
    created_at: string
}

interface Venue {
    id: string
    name: string
    address: string
    allowed_poster_names: string[]
}

interface Gig {
    id: string
    title: string
    description: string
    venue: string
    venue_ref: string | null
    venue_name: string | null
    scheduled_start: string
    scheduled_end: string
    band: string | null
    band_name: string | null
    status: 'open' | 'pending_approval' | 'assigned' | 'completed' | 'cancelled'
    pay_rate: string
    pay_type: 'flat' | 'hourly'
    claims: GigClaim[]
}

function gigVenue(gig: Gig) {
    return gig.venue_name ?? gig.venue
}

interface Band {
    id: string
    name: string
    genre: string
}

interface BandAvailability {
    id: string
    band: string
    band_name: string
    month: string
    availability_data: { available_days: number[]; notes?: string }
    is_submitted: boolean
    submitted_at: string | null
}

// ─── Helpers ──────────────────────────────────────────────────────────────────
const STATUS_KEY = {
    open: 'statusOpen',
    pending_approval: 'statusPendingApproval',
    assigned: 'statusAssigned',
    completed: 'statusCompleted',
    cancelled: 'statusCancelled',
} as const
const STATUS_COLOR: Record<string, string> = {
    open: 'bg-success-soft text-success',
    pending_approval: 'bg-warning-soft text-warning',
    assigned: 'bg-information-soft text-information',
    completed: 'bg-muted text-muted-foreground',
    cancelled: 'bg-error-soft text-error',
}

function fmt(dt: string, locale: string) {
    return new Date(dt).toLocaleString(locale, { dateStyle: 'medium', timeStyle: 'short' })
}

function gigHours(gig: Gig) {
    const h = (new Date(gig.scheduled_end).getTime() - new Date(gig.scheduled_start).getTime()) / 36e5
    return Math.round(h * 10) / 10
}

function gigEarnings(gig: Gig) {
    const rate = parseFloat(gig.pay_rate || '0')
    return gig.pay_type === 'hourly' ? rate * gigHours(gig) : rate
}

function PayBadge({ gig }: { gig: Gig }) {
  const t = useTranslations('Gigs')
  const { money } = useStudioFormatting()
    const rate = parseFloat(gig.pay_rate || '0')
    return (
        <span className="flex items-center gap-1 font-bold text-success">
            {money(rate)}
            <span className="font-normal text-muted-foreground text-xs">
                {gig.pay_type === 'hourly' ? t('perHour') : t('flatShort')}
            </span>
        </span>
    )
}

// ─── Shared input classes ─────────────────────────────────────────────────────
const inp = 'w-full px-3.5 py-2.5 rounded-design-control border border-border bg-muted text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary/30 focus:border-primary focus:bg-card transition-all'
const lbl = 'block text-xs font-semibold text-muted-foreground uppercase tracking-wider mb-1.5'

// ─── Post Gig Modal (admin) ───────────────────────────────────────────────────
const EMPTY_GIG = { title: '', description: '', venue_ref: '', scheduled_start: '', scheduled_end: '', pay_rate: '', pay_type: 'flat' as const }

function PostGigModal({ open, onClose, onCreated }: { open: boolean; onClose: () => void; onCreated: () => void }) {
  const t = useTranslations('Gigs')
  const { currency } = useStudioFormatting()
    const [form, setForm] = useState(EMPTY_GIG)
    const [venues, setVenues] = useState<Venue[]>([])
    const [saving, setSaving] = useState(false)

    useEffect(() => {
        if (open) {
            setForm(EMPTY_GIG)
            api.get('/gigs/venues/').then(r => setVenues(r.data?.results ?? r.data ?? [])).catch(() => {})
        }
    }, [open])

    const set = (k: keyof typeof EMPTY_GIG) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) =>
        setForm(p => ({ ...p, [k]: e.target.value }))

    const submit = async (e: React.FormEvent) => {
        e.preventDefault()
        if (!form.venue_ref) { toast.error(t('msgSelectAVenue')); return }
        if (new Date(form.scheduled_start) >= new Date(form.scheduled_end)) {
            toast.error(t('msgEndTimeMustBeAfterStartTime')); return
        }
        setSaving(true)
        try {
            await api.post('/gigs/gigs/', { ...form, pay_rate: parseFloat(form.pay_rate) || 0 })
            toast.success(t('msgGigPostedToTheMarketplace'))
            onCreated(); onClose()
        } catch (err: any) {
            toast.error(err?.response?.data?.detail || 'Failed to post gig')
        } finally { setSaving(false) }
    }

    const selectedVenue = venues.find(v => v.id === form.venue_ref)

    return (
        <AnimatePresence>
            {open && (
                <>
                    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
                        className="fixed inset-0 bg-black/40 backdrop-blur-sm z-50" onClick={onClose} />
                    <div className="fixed inset-0 z-50 overflow-y-auto">
                        <div className="min-h-full flex items-center justify-center p-4">
                            <motion.div initial={{ opacity: 0, scale: 0.96, y: 16 }} animate={{ opacity: 1, scale: 1, y: 0 }}
                                exit={{ opacity: 0, scale: 0.96, y: 16 }} transition={{ type: 'spring', duration: 0.4 }}
                                className="w-full max-w-lg bg-card rounded-design-group shadow-design-raised overflow-hidden"
                                onClick={e => e.stopPropagation()}>
                                <div className="flex items-center justify-between px-6 py-5 border-b border-border">
                                    <div className="flex items-center gap-3">
                                        <div className="w-9 h-9 rounded-design-control bg-primary/10 flex items-center justify-center">
                                            <Music className="w-4 h-4 text-primary-text" />
                                        </div>
                                        <div>
                                            <h2 className="text-base font-bold text-foreground">{t('postNewGig')}</h2>
                                            <p className="text-xs text-muted-foreground">{t('releaseAnOpenSlotToTheMarketplace')}</p>
                                        </div>
                                    </div>
                                    <button onClick={onClose} className="p-2 rounded-design-control text-muted-foreground hover:bg-accent transition-colors"><X className="w-4 h-4" /></button>
                                </div>
                                <form onSubmit={submit} className="p-6 space-y-4">
                                    <div>
                                        <label className={lbl}>{t('title')} <span className="text-error">*</span></label>
                                        <input type="text" value={form.title} onChange={set('title')} placeholder={t('eGSaturdayNightJazz')} className={inp} required />
                                    </div>
                                    <div>
                                        <label className={lbl}>{t('venue')} <span className="text-error">*</span></label>
                                        {venues.length === 0 ? (
                                            <p className="text-xs text-warning bg-warning-soft border border-warning/30 rounded-design-control px-4 py-3">
                                                {t('noVenuesConfigured')}{' '}
                                                <a href="/dashboard/settings/gig-venues/" className="underline font-bold">{t('addVenuesInSettingsGigVenues')}</a>
                                                {' '}{t('beforePostingGigs')}
                                            </p>
                                        ) : (
                                            <select value={form.venue_ref} onChange={set('venue_ref')} className={inp} required>
                                                <option value="">{t('selectAVenue')}</option>
                                                {venues.map(v => (
                                                    <option key={v.id} value={v.id}>
                                                        {v.name}{v.address ? ` — ${v.address}` : ''}
                                                    </option>
                                                ))}
                                            </select>
                                        )}
                                        {selectedVenue?.allowed_poster_names.length ? (
                                            <p className="text-design-10 text-muted-foreground mt-1.5">
                                                Authorized posters: {selectedVenue.allowed_poster_names.join(', ')}
                                            </p>
                                        ) : null}
                                    </div>
                                    <div className="grid grid-cols-1 xs:grid-cols-2 sm:grid-cols-2 gap-3">
                                        <div>
                                            <label className={lbl}>{t('start')} <span className="text-error">*</span></label>
                                            <input type="datetime-local" value={form.scheduled_start} onChange={set('scheduled_start')} className={inp} required />
                                        </div>
                                        <div>
                                            <label className={lbl}>{t('end')} <span className="text-error">*</span></label>
                                            <input type="datetime-local" value={form.scheduled_end} onChange={set('scheduled_end')} className={inp} required />
                                        </div>
                                    </div>
                                    <div className="grid grid-cols-2 gap-3">
                                        <div>
                                            <label className={lbl}>{t('payRate', {currency})}</label>
                                            <input type="number" min="0" step="0.01" value={form.pay_rate} onChange={set('pay_rate')} placeholder="0.00" className={inp} />
                                        </div>
                                        <div>
                                            <label className={lbl}>{t('payType')}</label>
                                            <select value={form.pay_type} onChange={set('pay_type')} className={inp}>
                                                <option value="flat">{t('flatRate')}</option>
                                                <option value="hourly">{t('hourlyRate')}</option>
                                            </select>
                                        </div>
                                    </div>
                                    <div>
                                        <label className={lbl}>{t('notesForBands')}</label>
                                        <textarea value={form.description} onChange={set('description')} placeholder={t('dressCodeGearRequirementsLoadInTime')} rows={2} className={`${inp} resize-none`} />
                                    </div>
                                    <div className="flex justify-end gap-3 pt-2">
                                        <button type="button" onClick={onClose} className="px-4 py-2.5 rounded-design-control text-sm font-medium text-secondary-foreground hover:bg-accent transition-colors">{t('cancel')}</button>
                                        <button type="submit" disabled={saving || venues.length === 0} className="px-5 py-2.5 rounded-design-control text-sm font-semibold bg-primary text-primary-foreground hover:bg-primary/90 transition-colors disabled:opacity-60 flex items-center gap-2">
                                            {saving && <Loader className="w-4 h-4 animate-spin" />} {t('postGigAction')}
                                        </button>
                                    </div>
                                </form>
                            </motion.div>
                        </div>
                    </div>
                </>
            )}
        </AnimatePresence>
    )
}

// ─── Claim Modal (band users) ─────────────────────────────────────────────────
function ClaimModal({ gig, bands, open, onClose, onClaimed }: {
    gig: Gig | null; bands: Band[]; open: boolean; onClose: () => void; onClaimed: () => void
}) {
  const t = useTranslations('Gigs')
  const { money, locale } = useStudioFormatting()
    const [bandId, setBandId] = useState('')
    const [notes, setNotes] = useState('')
    const [saving, setSaving] = useState(false)

    useEffect(() => { if (open) { setBandId(bands[0]?.id || ''); setNotes('') } }, [open, bands])

    if (!gig) return null

    const submit = async (e: React.FormEvent) => {
        e.preventDefault()
        if (!bandId) { toast.error(t('msgSelectABand')); return }
        setSaving(true)
        try {
            await api.post(`/gigs/gigs/${gig.id}/claim/`, { band_id: bandId, notes })
            toast.success(t('msgGigClaimedWaitingForApproval'))
            onClaimed(); onClose()
        } catch (err: any) {
            toast.error(err?.response?.data?.detail || 'Failed to claim gig')
        } finally { setSaving(false) }
    }

    return (
        <AnimatePresence>
            {open && (
                <>
                    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
                        className="fixed inset-0 bg-black/40 backdrop-blur-sm z-50" onClick={onClose} />
                    <div className="fixed inset-0 z-50 overflow-y-auto">
                        <div className="min-h-full flex items-center justify-center p-4">
                            <motion.div initial={{ opacity: 0, scale: 0.96, y: 16 }} animate={{ opacity: 1, scale: 1, y: 0 }}
                                exit={{ opacity: 0, scale: 0.96, y: 16 }} transition={{ type: 'spring', duration: 0.4 }}
                                className="w-full max-w-md bg-card rounded-design-group shadow-design-raised overflow-hidden"
                                onClick={e => e.stopPropagation()}>
                                <div className="flex items-center justify-between px-6 py-5 border-b border-border">
                                    <div>
                                        <h2 className="text-base font-bold text-foreground">{t('claimThisGig')}</h2>
                                        <p className="text-xs text-muted-foreground mt-0.5">{gig.title} · {gigVenue(gig)}</p>
                                    </div>
                                    <button onClick={onClose} className="p-2 rounded-design-control text-muted-foreground hover:bg-accent transition-colors"><X className="w-4 h-4" /></button>
                                </div>
                                <div className="px-6 py-4 bg-muted border-b border-border">
                                    <div className="flex items-center justify-between text-sm">
                                        <span className="text-muted-foreground flex items-center gap-1.5"><Calendar className="w-3.5 h-3.5" />{fmt(gig.scheduled_start, locale)}</span>
                                        <span className="font-bold text-success">
                                            {t('estimatedEarningsAmount', {amount: money(gigEarnings(gig))})}
                                        </span>
                                    </div>
                                </div>
                                <form onSubmit={submit} className="p-6 space-y-4">
                                    <div>
                                        <label className={lbl}>{t('claimingAs')} <span className="text-error">*</span></label>
                                        <select value={bandId} onChange={e => setBandId(e.target.value)} className={inp} required>
                                            <option value="">{t('selectYourBand')}</option>
                                            {bands.map(b => <option key={b.id} value={b.id}>{b.name}{b.genre ? ` (${b.genre})` : ''}</option>)}
                                        </select>
                                    </div>
                                    <div>
                                        <label className={lbl}>{t('messageToBooker')}</label>
                                        <textarea value={notes} onChange={e => setNotes(e.target.value)} placeholder={t('anyNotesQuestionsOrContextForTheBooker')} rows={3} className={`${inp} resize-none`} />
                                    </div>
                                    <div className="flex justify-end gap-3">
                                        <button type="button" onClick={onClose} className="px-4 py-2.5 rounded-design-control text-sm font-medium text-secondary-foreground hover:bg-accent transition-colors">{t('cancel')}</button>
                                        <button type="submit" disabled={saving} className="px-5 py-2.5 rounded-design-control text-sm font-semibold bg-primary text-primary-foreground hover:bg-primary/90 transition-colors disabled:opacity-60 flex items-center gap-2">
                                            {saving && <Loader className="w-4 h-4 animate-spin" />} {t('submitClaimAction')}
                                        </button>
                                    </div>
                                </form>
                            </motion.div>
                        </div>
                    </div>
                </>
            )}
        </AnimatePresence>
    )
}

// ─── Approve Claim Modal (admin) ──────────────────────────────────────────────
function ApproveClaimModal({ gig, open, onClose, onApproved }: {
    gig: Gig | null; open: boolean; onClose: () => void; onApproved: () => void
}) {
  const t = useTranslations('Gigs')
  const { locale } = useStudioFormatting()
    const [saving, setSaving] = useState<string | null>(null)

    if (!gig) return null

    const approve = async (claimId: string) => {
        setSaving(claimId)
        try {
            await api.post(`/gigs/gigs/${gig.id}/approve_claim/`, { claim_id: claimId })
            toast.success(t('msgClaimApprovedGigAssigned'))
            onApproved(); onClose()
        } catch (err: any) {
            toast.error(err?.response?.data?.detail || 'Failed to approve claim')
        } finally { setSaving(null) }
    }

    return (
        <AnimatePresence>
            {open && (
                <>
                    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
                        className="fixed inset-0 bg-black/40 backdrop-blur-sm z-50" onClick={onClose} />
                    <div className="fixed inset-0 z-50 overflow-y-auto">
                        <div className="min-h-full flex items-center justify-center p-4">
                            <motion.div initial={{ opacity: 0, scale: 0.96, y: 16 }} animate={{ opacity: 1, scale: 1, y: 0 }}
                                exit={{ opacity: 0, scale: 0.96, y: 16 }} transition={{ type: 'spring', duration: 0.4 }}
                                className="w-full max-w-lg bg-card rounded-design-group shadow-design-raised overflow-hidden"
                                onClick={e => e.stopPropagation()}>
                                <div className="flex items-center justify-between px-6 py-5 border-b border-border">
                                    <div>
                                        <h2 className="text-base font-bold text-foreground">{t('reviewClaims')}</h2>
                                        <p className="text-xs text-muted-foreground mt-0.5">{gig.title} · {gigVenue(gig)} · {fmt(gig.scheduled_start, locale)}</p>
                                    </div>
                                    <button onClick={onClose} className="p-2 rounded-design-control text-muted-foreground hover:bg-accent transition-colors"><X className="w-4 h-4" /></button>
                                </div>
                                <div className="p-6 space-y-3">
                                    {gig.claims.filter(c => c.status === 'pending').length === 0 ? (
                                        <p className="text-sm text-center text-muted-foreground py-8">{t('noPendingClaimsForThisGig')}</p>
                                    ) : (
                                        gig.claims.filter(c => c.status === 'pending').map(claim => (
                                            <div key={claim.id} className="flex items-start justify-between p-4 bg-muted rounded-design-control border border-border">
                                                <div>
                                                    <p className="font-semibold text-sm text-foreground">{claim.band_name}</p>
                                                    {claim.notes && <p className="text-xs text-muted-foreground mt-1 max-w-xs">{claim.notes}</p>}
                                                    <p className="text-design-10 text-muted-foreground mt-1">{t('submittedOn', {date: new Date(claim.created_at).toLocaleDateString(locale)})}</p>
                                                </div>
                                                <button
                                                    onClick={() => approve(claim.id)}
                                                    disabled={saving === claim.id}
                                                    className="flex items-center gap-1.5 px-4 py-2 rounded-design-control text-xs font-bold bg-primary/10 text-primary-text hover:bg-primary hover:text-primary-foreground transition-all disabled:opacity-50"
                                                >
                                                    {saving === claim.id ? <Loader className="w-3 h-3 animate-spin" /> : <ThumbsUp className="w-3 h-3" />}
                                                    {t('approve')}
                                                </button>
                                            </div>
                                        ))
                                    )}
                                </div>
                            </motion.div>
                        </div>
                    </div>
                </>
            )}
        </AnimatePresence>
    )
}

// ─── Payout Modal (admin) ─────────────────────────────────────────────────────
function PayoutModal({ gig, open, onClose, onPaid }: {
    gig: Gig | null; open: boolean; onClose: () => void; onPaid: () => void
}) {
  const t = useTranslations('Gigs')
  const { money, currency, locale } = useStudioFormatting()
    const [amount, setAmount] = useState('')
    const [method, setMethod] = useState('bank_transfer')
    const [saving, setSaving] = useState(false)

    useEffect(() => {
        if (open && gig) setAmount(gigEarnings(gig).toFixed(2))
    }, [open, gig])

    if (!gig) return null

    const submit = async (e: React.FormEvent) => {
        e.preventDefault()
        setSaving(true)
        try {
            await api.post(`/gigs/gigs/${gig.id}/payout/`, { amount: parseFloat(amount), payment_method: method })
            toast.success(t('payoutProcessed', {amount: money(amount), band: gig.band_name || ''}))
            onPaid(); onClose()
        } catch (err: any) {
            toast.error(err?.response?.data?.detail || 'Payout failed')
        } finally { setSaving(false) }
    }

    return (
        <AnimatePresence>
            {open && (
                <>
                    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
                        className="fixed inset-0 bg-black/40 backdrop-blur-sm z-50" onClick={onClose} />
                    <div className="fixed inset-0 z-50 overflow-y-auto">
                        <div className="min-h-full flex items-center justify-center p-4">
                            <motion.div initial={{ opacity: 0, scale: 0.96, y: 16 }} animate={{ opacity: 1, scale: 1, y: 0 }}
                                exit={{ opacity: 0, scale: 0.96, y: 16 }} transition={{ type: 'spring', duration: 0.4 }}
                                className="w-full max-w-md bg-card rounded-design-group shadow-design-raised overflow-hidden"
                                onClick={e => e.stopPropagation()}>
                                <div className="flex items-center justify-between px-6 py-5 border-b border-border">
                                    <div className="flex items-center gap-3">
                                        <div className="w-9 h-9 rounded-design-control bg-success-soft flex items-center justify-center">
                                            <CreditCard className="w-4 h-4 text-success" />
                                        </div>
                                        <div>
                                            <h2 className="text-base font-bold text-foreground">{t('processPayout')}</h2>
                                            <p className="text-xs text-muted-foreground">{t('forBand', {band: gig.band_name || ''})}</p>
                                        </div>
                                    </div>
                                    <button onClick={onClose} className="p-2 rounded-design-control text-muted-foreground hover:bg-accent transition-colors"><X className="w-4 h-4" /></button>
                                </div>
                                <form onSubmit={submit} className="p-6 space-y-4">
                                    <div className="p-4 bg-muted rounded-design-control border border-border text-sm space-y-1">
                                        <div className="flex justify-between"><span className="text-muted-foreground">{t('gig')}</span><span className="font-semibold text-foreground">{gig.title}</span></div>
                                        <div className="flex justify-between"><span className="text-muted-foreground">{t('venue')}</span><span className="font-semibold text-foreground">{gigVenue(gig)}</span></div>
                                        <div className="flex justify-between"><span className="text-muted-foreground">{t('date')}</span><span className="font-semibold text-foreground">{fmt(gig.scheduled_start, locale)}</span></div>
                                        <div className="flex justify-between"><span className="text-muted-foreground">{t('duration')}</span><span className="font-semibold text-foreground">{t('hoursCount', {count: gigHours(gig)})}</span></div>
                                        <div className="flex justify-between"><span className="text-muted-foreground">{t('baseRate')}</span><span className="font-semibold text-foreground"><PayBadge gig={gig} /></span></div>
                                    </div>
                                    <div>
                                        <label className={lbl}>{t('finalPayoutAmount', {currency})}</label>
                                        <input type="number" min="0" step="0.01" value={amount} onChange={e => setAmount(e.target.value)} className={inp} required />
                                    </div>
                                    <div>
                                        <label className={lbl}>{t('paymentMethod')}</label>
                                        <select value={method} onChange={e => setMethod(e.target.value)} className={inp}>
                                            <option value="bank_transfer">{t('bankTransfer')}</option>
                                            <option value="check">{t('check')}</option>
                                            <option value="cash">{t('cash')}</option>
                                            <option value="venmo">{t('venmo')}</option>
                                            <option value="zelle">{t('zelle')}</option>
                                        </select>
                                    </div>
                                    <p className="text-xs text-muted-foreground">{t('thisWillCreateAnInvoiceAndPaymentRecordInBillingAndMarkTheGigAsCompleted')}</p>
                                    <div className="flex justify-end gap-3">
                                        <button type="button" onClick={onClose} className="px-4 py-2.5 rounded-design-control text-sm font-medium text-secondary-foreground hover:bg-accent transition-colors">{t('cancel')}</button>
                                        <button type="submit" disabled={saving} className="px-5 py-2.5 rounded-design-control text-sm font-semibold bg-primary text-primary-foreground hover:bg-primary-hover transition-colors disabled:opacity-60 flex items-center gap-2">
                                            {saving && <Loader className="w-4 h-4 animate-spin" />} {t('payAmount', {amount: money(amount)})}
                                        </button>
                                    </div>
                                </form>
                            </motion.div>
                        </div>
                    </div>
                </>
            )}
        </AnimatePresence>
    )
}

// ─── Marketplace Tab ──────────────────────────────────────────────────────────
function MarketplaceTab({ gigs, bands, isAdmin, onClaim, onRefresh }: {
    gigs: Gig[]; bands: Band[]; isAdmin: boolean; onClaim: (g: Gig) => void; onRefresh: () => void
}) {
  const t = useTranslations('Gigs')
  const { money, locale } = useStudioFormatting()
    const [search, setSearch] = useState('')
    const open = gigs.filter(g => g.status === 'open' &&
        (g.title.toLowerCase().includes(search.toLowerCase()) || gigVenue(g).toLowerCase().includes(search.toLowerCase()))
    )

    return (
        <div className="space-y-6">
            <div className="relative max-w-md">
                <Search className="z-10 pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
                <ClearableSearchInput type="text" placeholder={t('searchByTitleOrVenue')} value={search} onChange={e => setSearch(e.target.value)}
                    className="w-full pl-10 pr-4 py-2.5 bg-card border border-border rounded-design-control text-sm focus:outline-none focus:border-primary transition-colors"  onClear={()=>setSearch('')}/>
            </div>

            {open.length === 0 ? (
                <div className="flex flex-col items-center justify-center py-20 text-center">
                    <Music2 className="w-10 h-10 text-muted-foreground mb-4" />
                    <p className="text-sm font-bold text-muted-foreground uppercase tracking-widest">{t('noOpenGigsRightNow')}</p>
                    {isAdmin && <p className="text-xs text-muted-foreground mt-2">{t('postAGigAboveToGetStarted')}</p>}
                </div>
            ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                    {open.map(gig => (
                        <div key={gig.id} className="bg-card rounded-design-group border border-border shadow-design hover:shadow-design transition-all overflow-hidden">
                            <div className="p-5">
                                <div className="flex items-start justify-between gap-2 mb-3">
                                    <h3 className="font-bold text-foreground leading-tight">{gig.title}</h3>
                                    <span className={`px-2.5 py-1 rounded-full text-design-10 font-black uppercase tracking-widest flex-shrink-0 ${STATUS_COLOR[gig.status]}`}>
                                        {t(STATUS_KEY[gig.status])}
                                    </span>
                                </div>

                                <div className="space-y-1.5 mb-4 text-sm text-muted-foreground">
                                    <div className="flex items-center gap-2">
                                        <MapPin className="w-3.5 h-3.5 text-muted-foreground flex-shrink-0" />
                                        {gigVenue(gig)}
                                    </div>
                                    <div className="flex items-center gap-2">
                                        <Calendar className="w-3.5 h-3.5 text-muted-foreground flex-shrink-0" />
                                        {fmt(gig.scheduled_start, locale)}
                                    </div>
                                    <div className="flex items-center gap-2">
                                        <Clock className="w-3.5 h-3.5 text-muted-foreground flex-shrink-0" />
                                        {t('hoursCount', {count: gigHours(gig)})}
                                    </div>
                                </div>

                                {gig.description && (
                                    <p className="text-xs text-muted-foreground mb-4 line-clamp-2">{gig.description}</p>
                                )}

                                <div className="flex items-center justify-between pt-4 border-t border-border">
                                    <div>
                                        <p className="text-xs text-muted-foreground mb-0.5">{t('estEarnings')}</p>
                                        <p className="text-lg font-black text-foreground">
                                            {money(gigEarnings(gig))}
                                            <span className="text-xs font-normal text-muted-foreground ml-1">
                                                ({gig.pay_type === 'hourly' ? `${money(gig.pay_rate)}${t('perHour')}` : t('flatShort')})
                                            </span>
                                        </p>
                                    </div>
                                    {!isAdmin && bands.length > 0 && (
                                        <button onClick={() => onClaim(gig)}
                                            className="px-4 py-2 rounded-design-control text-sm font-bold bg-primary/10 text-primary-text hover:bg-primary hover:text-primary-foreground transition-all">
                                            {t('claim')}
                                        </button>
                                    )}
                                </div>
                            </div>
                        </div>
                    ))}
                </div>
            )}
        </div>
    )
}

// ─── Manage Tab (admin) ───────────────────────────────────────────────────────
function ManageTab({ gigs, onApprove, onPayout, onRefresh }: {
    gigs: Gig[]; onApprove: (g: Gig) => void; onPayout: (g: Gig) => void; onRefresh: () => void
}) {
  const t = useTranslations('Gigs')
  const { locale } = useStudioFormatting()
    const [filter, setFilter] = useState<string>('all')

    const filtered = filter === 'all' ? gigs : gigs.filter(g => g.status === filter)
    const pendingCount = gigs.filter(g => g.status === 'pending_approval').length

    return (
        <div className="space-y-4">
            <div className="flex gap-2 flex-wrap">
                {[['all', t('filterAll')], ['open', t('statusOpen')], ['pending_approval', t('filterPending')], ['assigned', t('statusAssigned')], ['completed', t('statusCompleted')]].map(([v, l]) => (
                    <button key={v} onClick={() => setFilter(v)}
                        className={`px-3.5 py-1.5 rounded-full text-xs font-bold transition-colors ${filter === v ? 'bg-primary text-primary-foreground' : 'bg-muted text-secondary-foreground hover:bg-accent'}`}>
                        {l}
                        {v === 'pending_approval' && pendingCount > 0 && (
                            <span className="ml-1.5 bg-warning text-warning-foreground text-design-10 rounded-full px-1.5 py-0.5">{pendingCount}</span>
                        )}
                    </button>
                ))}
            </div>

            <div className="bg-card rounded-design-group border border-border shadow-design overflow-hidden">
                <div className="overflow-x-auto">
                    <table className="w-full">
                        <thead>
                            <tr className="bg-muted border-b border-border">
                                {[t('gig'), t('venue'), t('date'), t('payColumn'), t('band'), t('statusColumn'), t('actionsColumn')].map(h => (
                                    <th key={h} className="px-5 py-4 text-left text-design-10 font-black text-muted-foreground uppercase tracking-widest">{h}</th>
                                ))}
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-border">
                            {filtered.length === 0 ? (
                                <tr><td colSpan={7} className="px-5 py-16 text-center text-xs text-muted-foreground">{t('noGigsInThisCategory')}</td></tr>
                            ) : filtered.map(gig => (
                                <tr key={gig.id} className="hover:bg-accent/50 transition-colors">
                                    <td className="px-5 py-4 font-semibold text-sm text-foreground max-w-[160px]">
                                        <p className="truncate">{gig.title}</p>
                                    </td>
                                    <td className="px-5 py-4 text-xs text-muted-foreground">{gigVenue(gig)}</td>
                                    <td className="px-5 py-4 text-xs text-muted-foreground whitespace-nowrap">{fmt(gig.scheduled_start, locale)}</td>
                                    <td className="px-5 py-4"><PayBadge gig={gig} /></td>
                                    <td className="px-5 py-4 text-xs font-semibold text-secondary-foreground">{gig.band_name || <span className="text-muted-foreground">—</span>}</td>
                                    <td className="px-5 py-4">
                                        <span className={`px-2.5 py-1 rounded-full text-design-10 font-black uppercase tracking-widest ${STATUS_COLOR[gig.status]}`}>
                                            {t(STATUS_KEY[gig.status])}
                                        </span>
                                    </td>
                                    <td className="px-5 py-4">
                                        <div className="flex items-center gap-2">
                                            {gig.status === 'pending_approval' && (
                                                <button onClick={() => onApprove(gig)}
                                                    className="flex items-center gap-1 px-3 py-1.5 rounded-design-control text-xs font-bold bg-warning-soft text-warning hover:bg-warning-soft transition-colors">
                                                    <Users className="w-3 h-3" /> {t('reviewClaims')}
                                                </button>
                                            )}
                                            {gig.status === 'assigned' && (
                                                <button onClick={() => onPayout(gig)}
                                                    className="flex items-center gap-1 px-3 py-1.5 rounded-design-control text-xs font-bold bg-success-soft text-success hover:bg-success-soft transition-colors">
                                                    <CreditCard className="w-3 h-3" /> {t('payOut')}
                                                </button>
                                            )}
                                            {gig.status === 'completed' && (
                                                <span className="flex items-center gap-1 text-xs text-muted-foreground"><CheckCircle2 className="w-3.5 h-3.5 text-success" /> {t('paid')}</span>
                                            )}
                                        </div>
                                    </td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            </div>
        </div>
    )
}

// ─── My Gigs Tab (band/student) ────────────────────────────────────────────────
function MyGigsTab({ gigs, onRefresh }: { gigs: Gig[]; onRefresh: () => void }) {
  const t = useTranslations('Gigs')
  const { money, locale } = useStudioFormatting()
    const [releasing, setReleasing] = useState<string | null>(null)

    const release = async (gig: Gig) => {
        setReleasing(gig.id)
        try {
            await api.post(`/gigs/gigs/${gig.id}/release/`)
            toast.success(t('msgGigReleasedBackToTheMarketplace'))
            onRefresh()
        } catch (err: any) {
            toast.error(err?.response?.data?.detail || 'Failed to release gig')
        } finally { setReleasing(null) }
    }

    const mine = gigs.filter(g => g.status !== 'open')

    if (mine.length === 0) {
        return (
            <div className="flex flex-col items-center justify-center py-20 text-center">
                <Music2 className="w-10 h-10 text-muted-foreground mb-4" />
                <p className="text-sm font-bold text-muted-foreground uppercase tracking-widest">{t('noGigsYet')}</p>
                <p className="text-xs text-muted-foreground mt-2">{t('headToMarketplaceToClaimOpenGigs')}</p>
            </div>
        )
    }

    return (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            {mine.map(gig => (
                <div key={gig.id} className="bg-card rounded-design-group border border-border shadow-design overflow-hidden">
                    <div className={`h-1.5 ${gig.status === 'assigned' ? 'bg-information' : gig.status === 'completed' ? 'bg-success' : 'bg-warning'}`} />
                    <div className="p-5">
                        <div className="flex items-start justify-between gap-2 mb-3">
                            <h3 className="font-bold text-foreground">{gig.title}</h3>
                            <span className={`px-2.5 py-1 rounded-full text-design-10 font-black uppercase tracking-widest flex-shrink-0 ${STATUS_COLOR[gig.status]}`}>
                                {t(STATUS_KEY[gig.status])}
                            </span>
                        </div>
                        <div className="space-y-1.5 text-sm text-muted-foreground mb-4">
                            <div className="flex items-center gap-2"><MapPin className="w-3.5 h-3.5 text-muted-foreground" />{gigVenue(gig)}</div>
                            <div className="flex items-center gap-2"><Calendar className="w-3.5 h-3.5 text-muted-foreground" />{fmt(gig.scheduled_start, locale)}</div>
                        </div>
                        <div className="flex items-center justify-between pt-4 border-t border-border">
                            <div>
                                <p className="text-xs text-muted-foreground mb-0.5">{t('yourEarnings')}</p>
                                <p className="text-base font-black text-foreground">{money(gigEarnings(gig))}</p>
                            </div>
                            {gig.status === 'assigned' && (
                                <button onClick={() => release(gig)} disabled={releasing === gig.id}
                                    className="px-3 py-1.5 rounded-design-control text-xs font-bold text-error hover:bg-error-soft transition-colors disabled:opacity-50 flex items-center gap-1">
                                    {releasing === gig.id ? <Loader className="w-3 h-3 animate-spin" /> : <X className="w-3 h-3" />} {t('release')}
                                </button>
                            )}
                            {gig.status === 'completed' && (
                                <span className="flex items-center gap-1 text-xs text-success font-semibold">
                                    <CheckCircle2 className="w-4 h-4" /> {t('paidOut')}
                                </span>
                            )}
                        </div>
                    </div>
                </div>
            ))}
        </div>
    )
}

// ─── Availability Tab ─────────────────────────────────────────────────────────
function AvailabilityTab({ bands, isAdmin }: { bands: Band[]; isAdmin: boolean }) {
  const t = useTranslations('Gigs')
  const { locale } = useStudioFormatting()
    const today = new Date()
    const [year, setYear] = useState(today.getFullYear())
    const [month, setMonth] = useState(today.getMonth()) // 0-indexed
    const [selectedBand, setSelectedBand] = useState<string>(bands[0]?.id || '')
    const [avail, setAvail] = useState<BandAvailability | null>(null)
    const [availMap, setAvailMap] = useState<Record<string, BandAvailability>>({}) // bandId → avail (admin)
    const [activeDays, setActiveDays] = useState<Set<number>>(new Set())
    const [notes, setNotes] = useState('')
    const [saving, setSaving] = useState(false)
    const [submitting, setSubmitting] = useState(false)
    const [loading, setLoading] = useState(false)

    const monthKey = `${year}-${String(month + 1).padStart(2, '0')}-01`
    const monthName = new Intl.DateTimeFormat(locale, { month: 'long', year: 'numeric' }).format(new Date(year, month, 1))
    const weekdays = Array.from({ length: 7 }, (_, index) => {
        const day = new Date(Date.UTC(2024, 0, 7 + index)) // Sunday first
        return {
            short: new Intl.DateTimeFormat(locale, { weekday: 'short', timeZone: 'UTC' }).format(day),
            long: new Intl.DateTimeFormat(locale, { weekday: 'long', timeZone: 'UTC' }).format(day)
        }
    })

    const prevMonth = () => { if (month === 0) { setYear(y => y - 1); setMonth(11) } else setMonth(m => m - 1) }
    const nextMonth = () => { if (month === 11) { setYear(y => y + 1); setMonth(0) } else setMonth(m => m + 1) }

    // Fetch availability for the current month/band
    const fetchAvail = useCallback(async () => {
        if (!selectedBand && !isAdmin) return
        setLoading(true)
        try {
            const res = await api.get('/gigs/availabilities/')
            const all: BandAvailability[] = res.data.results || res.data

            if (isAdmin) {
                // Build map for all bands for this month
                const map: Record<string, BandAvailability> = {}
                all.filter(a => a.month === monthKey).forEach(a => { map[a.band] = a })
                setAvailMap(map)
            } else {
                const found = all.find(a => a.band === selectedBand && a.month === monthKey) || null
                setAvail(found)
                setActiveDays(new Set(found?.availability_data?.available_days || []))
                setNotes(found?.availability_data?.notes || '')
            }
        } catch { } finally { setLoading(false) }
    }, [selectedBand, monthKey, isAdmin])

    useEffect(() => { fetchAvail() }, [fetchAvail])

    const toggleDay = (day: number) => {
        if (avail?.is_submitted) return
        setActiveDays(prev => {
            const n = new Set(prev)
            n.has(day) ? n.delete(day) : n.add(day)
            return n
        })
    }

    const save = async (submit = false) => {
        if (!selectedBand) return
        const fn = submit ? setSubmitting : setSaving
        fn(true)
        try {
            const payload = {
                band: selectedBand,
                month: monthKey,
                availability_data: { available_days: Array.from(activeDays).sort((a, b) => a - b), notes },
                is_submitted: submit,
            }
            if (avail?.id) {
                await api.patch(`/gigs/availabilities/${avail.id}/`, payload)
                if (submit) await api.post(`/gigs/availabilities/${avail.id}/submit/`)
            } else {
                await api.post('/gigs/availabilities/', payload)
            }
            toast.success(submit ? t('availabilitySubmitted') : t('draftSaved'))
            fetchAvail()
        } catch (err: any) {
            toast.error(err?.response?.data?.detail || t('saveFailed'))
        } finally { fn(false) }
    }

    // Calendar grid
    const daysInMonth = new Date(year, month + 1, 0).getDate()
    const firstDow = new Date(year, month, 1).getDay() // 0=Sun
    const calDays: (number | null)[] = [...Array(firstDow).fill(null), ...Array.from({ length: daysInMonth }, (_, i) => i + 1)]
    while (calDays.length % 7 !== 0) calDays.push(null)

    if (isAdmin) {
        return (
            <div className="space-y-6">
                <div className="flex items-center gap-4">
                    <button onClick={prevMonth} className="p-2 rounded-design-control hover:bg-accent transition-colors"><ChevronLeft className="w-4 h-4 text-muted-foreground" /></button>
                    <span className="text-base font-bold text-foreground min-w-[160px] text-center">{monthName}</span>
                    <button onClick={nextMonth} className="p-2 rounded-design-control hover:bg-accent transition-colors"><ChevronRight className="w-4 h-4 text-muted-foreground" /></button>
                </div>

                {loading ? <div className="flex justify-center py-10"><Loader2 className="w-6 h-6 animate-spin text-muted-foreground" /></div> : (
                    <div className="space-y-4">
                        {bands.length === 0 && <p className="text-sm text-muted-foreground text-center py-8">{t('noBandsFoundInThisStudio')}</p>}
                        {bands.map(band => {
                            const ba = availMap[band.id]
                            const days = new Set<number>(ba?.availability_data?.available_days || [])
                            return (
                                <div key={band.id} className="bg-card rounded-design-group border border-border p-5">
                                    <div className="flex items-center justify-between mb-4">
                                        <div>
                                            <p className="font-bold text-foreground">{band.name}</p>
                                            {band.genre && <p className="text-xs text-muted-foreground">{band.genre}</p>}
                                        </div>
                                        {ba ? (
                                            <span className={`px-2.5 py-1 rounded-full text-design-10 font-black uppercase tracking-widest ${ba.is_submitted ? 'bg-success-soft text-success' : 'bg-muted text-muted-foreground'}`}>
                                                {ba.is_submitted ? t('submitted') : t('draft')}
                                            </span>
                                        ) : (
                                            <span className="px-2.5 py-1 rounded-full text-design-10 font-black uppercase tracking-widest bg-muted text-muted-foreground">{t('notSubmitted')}</span>
                                        )}
                                    </div>
                                    {ba ? (
                                        <div className="grid grid-cols-7 gap-1">
                                            {weekdays.map((d, i) => (
                                                <div key={i} className="text-center text-design-10 font-black text-muted-foreground uppercase pb-1">{d.short}</div>
                                            ))}
                                            {calDays.map((day, i) => (
                                                <div key={i} className={`aspect-square flex items-center justify-center rounded-design-control text-xs font-bold
                                                    ${day === null ? '' : days.has(day) ? 'bg-success-soft text-success' : 'bg-muted text-muted-foreground'}`}>
                                                    {day}
                                                </div>
                                            ))}
                                        </div>
                                    ) : (
                                        <p className="text-xs text-muted-foreground text-center py-4">{t('noAvailabilitySubmittedForThisMonth')}</p>
                                    )}
                                </div>
                            )
                        })}
                    </div>
                )}
            </div>
        )
    }

    // Band / student view
    return (
        <div className="space-y-6 max-w-xl">
            <div className="flex items-center justify-between">
                <div className="flex items-center gap-3">
                    <button onClick={prevMonth} className="p-2 rounded-design-control hover:bg-accent transition-colors"><ChevronLeft className="w-4 h-4 text-muted-foreground" /></button>
                    <span className="text-base font-bold text-foreground min-w-[160px] text-center">{monthName}</span>
                    <button onClick={nextMonth} className="p-2 rounded-design-control hover:bg-accent transition-colors"><ChevronRight className="w-4 h-4 text-muted-foreground" /></button>
                </div>
                {avail?.is_submitted && (
                    <span className="flex items-center gap-1.5 text-xs font-bold text-success">
                        <CheckCircle2 className="w-4 h-4" /> {t('submitted')}
                    </span>
                )}
            </div>

            {bands.length > 1 && (
                <div>
                    <label className={lbl}>{t('band')}</label>
                    <select value={selectedBand} onChange={e => setSelectedBand(e.target.value)} className={inp}>
                        {bands.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}
                    </select>
                </div>
            )}

            {avail?.is_submitted && (
                <div className="flex items-start gap-3 p-4 bg-warning-soft rounded-design-control border border-warning/30 text-sm text-warning">
                    <AlertCircle className="w-4 h-4 flex-shrink-0 mt-0.5" />
                    {t('availabilityHasBeenSubmittedAndIsLockedContactYourStudioIfChangesAreNeeded')}
                </div>
            )}

            {loading ? <div className="flex justify-center py-10"><Loader2 className="w-6 h-6 animate-spin text-muted-foreground" /></div> : (
                <div className="bg-card rounded-design-group border border-border p-5">
                    <div className="grid grid-cols-7 gap-1 mb-1">
                        {weekdays.map((day, i) => (
                            <div key={i} className="text-center text-design-10 font-black text-muted-foreground uppercase pb-2">
                                <span className="sm:hidden">{day.short}</span>
                                <span className="hidden sm:inline">{day.long}</span>
                            </div>
                        ))}
                    </div>
                    <div className="grid grid-cols-7 gap-1">
                        {calDays.map((day, i) => (
                            <button key={i} disabled={!day || avail?.is_submitted}
                                onClick={() => day && toggleDay(day)}
                                className={`aspect-square flex items-center justify-center rounded-design-control text-sm font-bold transition-all
                                    ${!day ? 'cursor-default' :
                                        avail?.is_submitted ? 'cursor-default' :
                                            'cursor-pointer hover:scale-105'}
                                    ${day && activeDays.has(day) ? 'bg-success text-success-foreground shadow-design ' :
                                        day ? 'bg-muted text-muted-foreground hover:bg-accent' : ''}`}>
                                {day}
                            </button>
                        ))}
                    </div>
                    <div className="flex items-center gap-3 mt-4 pt-3 border-t border-border text-xs text-muted-foreground">
                        <span className="flex items-center gap-1.5"><span className="w-3 h-3 rounded bg-success inline-block" /> {t('available')}</span>
                        <span className="flex items-center gap-1.5"><span className="w-3 h-3 rounded bg-muted inline-block" /> {t('unavailable')}</span>
                        <span className="ml-auto font-semibold text-secondary-foreground">{t('daysSelected', {count: activeDays.size})}</span>
                    </div>
                </div>
            )}

            {!avail?.is_submitted && (
                <>
                    <div>
                        <label className={lbl}>{t('notesOptional')}</label>
                        <textarea value={notes} onChange={e => setNotes(e.target.value)} rows={2}
                            placeholder={t('eGAvailableEveningsOnlyOnWeekdaysNoSundaysInJuly')}
                            className={`${inp} resize-none`} />
                    </div>
                    <div className="flex gap-3">
                        <button onClick={() => save(false)} disabled={saving}
                            className="flex-1 py-2.5 rounded-design-control text-sm font-semibold border border-border text-secondary-foreground hover:bg-accent transition-colors disabled:opacity-50 flex items-center justify-center gap-2">
                            {saving && <Loader className="w-4 h-4 animate-spin" />} {t('saveDraft')}
                        </button>
                        <button onClick={() => save(true)} disabled={submitting || activeDays.size === 0}
                            className="flex-1 py-2.5 rounded-design-control text-sm font-semibold bg-primary text-primary-foreground hover:bg-primary/90 transition-colors disabled:opacity-50 flex items-center justify-center gap-2">
                            {submitting && <Loader className="w-4 h-4 animate-spin" />} {t('submitAvailability')}
                        </button>
                    </div>
                    {activeDays.size === 0 && <p className="text-xs text-center text-muted-foreground">{t('selectAtLeastOneAvailableDayBeforeSubmitting')}</p>}
                </>
            )}
        </div>
    )
}

// ─── Page ─────────────────────────────────────────────────────────────────────
export default function GigsPage() {
  const t = useTranslations('Gigs')
    const { currentUser } = useUser()
    const isAdmin = currentUser?.role === 'admin'

    const [gigs, setGigs] = useState<Gig[]>([])
    const [bands, setBands] = useState<Band[]>([])
    const [loading, setLoading] = useState(true)
    const [tab, setTab] = useState('marketplace')

    const [postOpen, setPostOpen] = useState(false)
    const [claimGig, setClaimGig] = useState<Gig | null>(null)
    const [approveGig, setApproveGig] = useState<Gig | null>(null)
    const [payoutGig, setPayoutGig] = useState<Gig | null>(null)

    const fetchAll = useCallback(async () => {
        try {
            const [gigsRes, bandsRes] = await Promise.all([
                api.get('/gigs/gigs/'),
                api.get('/core/bands/'),
            ])
            setGigs(Array.isArray(gigsRes.data) ? gigsRes.data : gigsRes.data.results || [])
            setBands(Array.isArray(bandsRes.data) ? bandsRes.data : bandsRes.data.results || [])
        } catch { toast.error(t('msgFailedToLoadGigData')) }
        finally { setLoading(false) }
    }, [])

    useEffect(() => { fetchAll() }, [fetchAll])

    const openGigs = gigs.filter(g => g.status === 'open')
    const pendingCount = gigs.filter(g => g.status === 'pending_approval').length

    const tabs = [
        { id: 'marketplace', label: t('tabMarketplace'), count: openGigs.length },
        ...(isAdmin
            ? [{ id: 'manage', label: t('tabManage'), count: pendingCount > 0 ? pendingCount : undefined }]
            : [{ id: 'mygigs', label: t('tabMyGigs') }]
        ),
        { id: 'availability', label: t('tabAvailability') },
    ]

    if (loading) return (
        <div className="flex flex-col items-center justify-center min-h-[60vh] gap-4">
            <Loader2 className="w-10 h-10 text-primary-text animate-spin" />
            <p className="text-xs font-black text-muted-foreground uppercase tracking-widest">{t('loadingMarketplace')}</p>
        </div>
    )

    return (
        <>
            <PostGigModal open={postOpen} onClose={() => setPostOpen(false)} onCreated={fetchAll} />
            <ClaimModal gig={claimGig} bands={bands} open={!!claimGig} onClose={() => setClaimGig(null)} onClaimed={fetchAll} />
            <ApproveClaimModal gig={approveGig} open={!!approveGig} onClose={() => setApproveGig(null)} onApproved={fetchAll} />
            <PayoutModal gig={payoutGig} open={!!payoutGig} onClose={() => setPayoutGig(null)} onPaid={fetchAll} />

            <div className="max-w-[1400px] mx-auto px-4 sm:px-6 lg:px-8 pb-12 space-y-6 animate-in fade-in slide-in-from-bottom-4 duration-500">
                {/* Header */}
                <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pt-4">
                    <div>
                        <h1 className="workspace-title">{t('gigMarketplace')}</h1>
                        <p className="text-muted-foreground text-sm mt-1">{t('bandsPickUpGigsSetTheirSchedulesAndGetPaidNoMiddleman')}</p>
                    </div>
                    {isAdmin && (
                        <Button onClick={() => setPostOpen(true)}
                            className="gap-2 shadow-design-raised font-bold">
                            <Plus className="w-4 h-4" /> {t('postNewGig')}
                        </Button>
                    )}
                </div>

                {/* Stats row */}
                <div className="grid grid-cols-3 gap-3">
                    {[
                        { label: t('statusOpen'), value: gigs.filter(g => g.status === 'open').length, color: 'text-success' },
                        { label: t('filterPending'), value: pendingCount, color: 'text-warning' },
                        { label: t('statusAssigned'), value: gigs.filter(g => g.status === 'assigned').length, color: 'text-information' },
                    ].map(({ label, value, color }) => (
                        <div key={label} className="bg-card rounded-design-control border border-border p-4 text-center">
                            <p className={`text-2xl font-black ${color}`}>{value}</p>
                            <p className="text-xs text-muted-foreground font-semibold mt-0.5">{label}</p>
                        </div>
                    ))}
                </div>

                {/* Tabs */}
                <div className="flex gap-1 bg-muted rounded-design-control p-1 overflow-x-auto">
                    {tabs.map(t => (
                        <button key={t.id} onClick={() => setTab(t.id)}
                            className={`flex-shrink-0 flex items-center gap-2 px-4 py-2 rounded-design-control text-sm font-semibold transition-all ${tab === t.id ? 'bg-card text-foreground shadow-design' : 'text-muted-foreground hover:text-secondary-foreground'}`}>
                            {t.label}
                            {t.count !== undefined && t.count > 0 && (
                                <span className={`text-design-10 font-black px-1.5 py-0.5 rounded-full ${tab === t.id ? 'bg-primary/10 text-primary-text' : 'bg-accent text-muted-foreground'}`}>
                                    {t.count}
                                </span>
                            )}
                        </button>
                    ))}
                </div>

                {/* Tab content */}
                {tab === 'marketplace' && <MarketplaceTab gigs={gigs} bands={bands} isAdmin={isAdmin} onClaim={setClaimGig} onRefresh={fetchAll} />}
                {tab === 'manage' && isAdmin && <ManageTab gigs={gigs} onApprove={setApproveGig} onPayout={setPayoutGig} onRefresh={fetchAll} />}
                {tab === 'mygigs' && !isAdmin && <MyGigsTab gigs={gigs} onRefresh={fetchAll} />}
                {tab === 'availability' && <AvailabilityTab bands={bands} isAdmin={isAdmin} />}
            </div>
        </>
    )
}
