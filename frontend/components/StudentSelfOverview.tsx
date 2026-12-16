'use client'
import { useState } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { Dialog, DialogPanel, DialogTitle, DialogBackdrop } from '@headlessui/react'
import { User, Mail, Phone, Music, Calendar, Edit, Clock, GraduationCap, AlertCircle, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import PrivateImage from '@/components/PrivateImage'
import { formatPhoneNumber, proxyFileUrl } from '@/lib/utils'
import Link from 'next/link'
import type { User as AccountUser } from '@/contexts/UserContext'

export type SelfStudent = {
    id: string; name?: string; email?: string; phone?: string; birth_date?: string
    instruments?: string[]; instrument?: string; is_active?: boolean; teacher?: {name: string} | null
    address_line1?: string; postal_code?: string; city?: string
    emergency_contact_name?: string; emergency_contact_phone?: string; login_email?: string
    contract_start_date?: string | null; shared_lessons_total?: number | null; next_lesson?: string | null
}
export default function StudentSelfOverview({ student, account, onEdit, onSecurity }: {
    student: SelfStudent; account: Pick<AccountUser, 'first_name' | 'last_name' | 'avatar' | 'family_access'>; onEdit?: () => void; onSecurity?: () => void
}) {
    const tr = useTranslations('StudentProfile')
    const t = useTranslations('MyAccount')
    const accessT = useTranslations('FamilyAccess')
    const locale = useLocale()
    const [photoOpen, setPhotoOpen] = useState(false)
    const firstName = account.first_name || ''
    const lastName = account.last_name || ''
    const fullName = student.name || (firstName + ' ' + lastName).trim()
    const email = student.email || tr('notProvided')
    const phone = student.phone || ''
    const instruments = student.instruments?.length ? student.instruments : student.instrument ? [student.instrument] : []
    const nextLesson = student.next_lesson ? new Date(student.next_lesson) : null
    const photoUrl = proxyFileUrl(account.avatar || null)
    return (
        <div className="min-h-full p-design-4 md:p-design-6">
            <Dialog open={photoOpen && Boolean(photoUrl)} onClose={setPhotoOpen} className="relative z-[100]">
                <DialogBackdrop transition className="fixed inset-0 bg-black/85 backdrop-blur-md duration-200 ease-out data-closed:opacity-0" />
                <div className="fixed inset-0 flex items-center justify-center p-3 sm:p-5">
                    <DialogPanel transition className="workspace-popup flex max-h-[calc(100dvh-1.5rem)] max-w-[calc(100vw-1.5rem)] flex-col overflow-hidden rounded-design-group bg-media-stage text-media-stage-text shadow-design-raised ring-1 ring-media-border/30 duration-200 ease-out data-closed:scale-95 data-closed:opacity-0 sm:max-h-[calc(100dvh-2.5rem)] sm:max-w-[calc(100vw-2.5rem)]">
                        <div className="flex shrink-0 items-center justify-between gap-4 border-b border-media-border/30 px-4 py-2">
                            <DialogTitle className="min-w-0 truncate text-sm font-semibold">{fullName}</DialogTitle>
                            <button type="button" data-autofocus onClick={() => setPhotoOpen(false)} aria-label={tr('closePhoto')} title={tr('closePhoto')}
                                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-media-control text-media-control-text hover:bg-media-hover focus-visible:outline focus-visible:outline-2 focus-visible:outline-media-control-text">
                                <X className="h-6 w-6" />
                            </button>
                        </div>
                        <div className="flex min-h-0 flex-1 items-center justify-center overflow-hidden p-2 sm:p-3">
                            {photoUrl && <PrivateImage src={photoUrl} alt={tr('studentPhoto', { name: fullName })}
                                className="block h-auto w-auto max-h-[calc(100dvh-7rem)] max-w-full object-contain" />}
                        </div>
                    </DialogPanel>
                </div>
            </Dialog>

            <div className="max-w-5xl mx-auto space-y-design-6">
                {onEdit && <div className="flex justify-end">
                    <Button variant="outline" onClick={onEdit} className="h-12 rounded-design-group gap-3 font-bold px-8 border-border hover:border-primary hover:text-primary-text transition-all shadow-design"><Edit className="w-4 h-4" />{tr('updateProfile')}</Button>
                </div>}
                {/* Profile Header Card */}
                <div className="bg-card rounded-design-panel border border-border shadow-design-raised overflow-hidden group">
                    <div className="h-44 sm:h-64 bg-muted relative overflow-hidden">

                        <div className="absolute bottom-6 left-5 sm:left-10 md:left-12 p-2 bg-card rounded-design-panel shadow-design-raised transition-transform duration-500 group-hover:scale-105">
                            <div className="w-28 h-28 sm:w-36 sm:h-36 rounded-design-panel bg-muted flex items-center justify-center border-4 border-card overflow-hidden shadow-design-inset">
                                {photoUrl ? (
                                    <button type="button" onClick={() => { if (photoUrl) setPhotoOpen(true) }} aria-haspopup="dialog" title={tr('openPhoto')} aria-label={tr('openPhoto')} className="w-full h-full cursor-zoom-in">
                                        <PrivateImage src={photoUrl || undefined} alt={tr('studentPhoto', { name: fullName })} className="w-full h-full object-cover" />
                                    </button>
                                ) : (
                                    <span className="text-4xl font-black text-muted-foreground uppercase tracking-tighter">
                                        {firstName[0]}{lastName[0]}
                                    </span>
                                )}
                            </div>
                        </div>
                    </div>

                    <div className="p-design-6 sm:p-design-8 space-y-design-6">
                        <div className="flex flex-col md:flex-row md:items-end justify-between gap-design-6">
                            <div className="space-y-4">
                                <div className="flex items-center gap-4 flex-wrap">
                                    <h1 className="workspace-title break-words min-w-0">
                                        {fullName}
                                    </h1>
                                    {student.is_active ? (
                                        <div className="flex items-center gap-1.5 px-4 py-1.5 bg-success-soft text-success text-design-10 font-black uppercase tracking-widest rounded-full border border-success/30 shadow-design ">
                                            <div className="w-1.5 h-1.5 rounded-full bg-success animate-pulse" />
                                            {tr('activeMember')}
                                        </div>
                                    ) : (
                                        <span className="px-4 py-1.5 bg-muted text-muted-foreground text-design-10 font-black uppercase tracking-widest rounded-full border border-border">
                                            {tr('currentlyAway')}
                                        </span>
                                    )}
                                </div>
                                <div className="flex flex-wrap gap-2">
                                    {instruments.length > 0 ? (
                                        instruments.map((inst: string, idx: number) => (
                                            <div key={idx} className="flex items-center gap-2 px-4 py-2 bg-information-soft text-information rounded-design-control border border-information/30 shadow-design">
                                                <Music className="w-4 h-4 text-information" />
                                                <span className="text-sm font-bold uppercase tracking-wider">{inst}</span>
                                            </div>
                                        ))
                                    ) : (
                                        <div className="flex items-center gap-2 px-4 py-2 bg-muted text-muted-foreground rounded-design-control border border-border">
                                            <Music className="w-4 h-4 text-muted-foreground" />
                                            <span className="text-sm font-bold uppercase tracking-wider">{tr('foundationScholar')}</span>
                                        </div>
                                    )}
                                </div>
                            </div>
                        </div>
                    </div>
                </div>


                <div className="grid grid-cols-1 lg:grid-cols-3 gap-design-6">
                    <div className="min-w-0 lg:col-span-2 space-y-8">
                        <section className="workspace-panel p-design-6 sm:p-design-8 space-y-design-6">
                            <h2 className="text-xs font-black text-muted-foreground uppercase tracking-[0.3em] flex items-center gap-4">
                                <span className="w-10 h-10 bg-information-soft/50 rounded-design-group flex items-center justify-center text-information shadow-design">
                                    <User className="w-5 h-5" />
                                </span>
                                {tr('theEssentials')}
                            </h2>

                            <div className="grid grid-cols-1 md:grid-cols-2 gap-x-12 gap-y-10">
                                <div className="space-y-2 group">
                                    <p className="text-design-10 font-black text-muted-foreground uppercase tracking-widest group-hover:text-primary-text transition-colors">{tr('reachOutAt')}</p>
                                    <div className="font-bold text-lg text-foreground flex items-center gap-3">
                                        <div className="w-8 h-8 shrink-0 rounded-full bg-muted flex items-center justify-center group-hover:bg-information-soft transition-colors">
                                            <Mail className="w-4 h-4 text-muted-foreground group-hover:text-information" />
                                        </div>
                                        <span className="min-w-0 break-all">{email}</span>
                                    </div>
                                </div>
                                <div className="space-y-2 group">
                                    <p className="text-design-10 font-black text-muted-foreground uppercase tracking-widest group-hover:text-primary-text transition-colors">{tr('callOrText')}</p>
                                    <div className="font-bold text-lg text-foreground flex items-center gap-3">
                                        <div className="w-8 h-8 shrink-0 rounded-full bg-muted flex items-center justify-center group-hover:bg-information-soft transition-colors">
                                            <Phone className="w-4 h-4 text-muted-foreground group-hover:text-information" />
                                        </div>
                                        {formatPhoneNumber(phone) || tr('notProvided')}
                                    </div>
                                </div>
                                <div className="space-y-2 group">
                                    <p className="text-design-10 font-black text-muted-foreground uppercase tracking-widest group-hover:text-primary-text transition-colors">{tr('celebrationDay')}</p>
                                    <div className="font-bold text-lg text-foreground flex items-center gap-3">
                                        <div className="w-8 h-8 shrink-0 rounded-full bg-muted flex items-center justify-center group-hover:bg-information-soft transition-colors">
                                            <Calendar className="w-4 h-4 text-muted-foreground group-hover:text-information" />
                                        </div>
                                        {student.birth_date ? new Date(`${student.birth_date}T00:00:00`).toLocaleDateString(locale, locale.startsWith('de') ? { day: '2-digit', month: '2-digit', year: 'numeric' } : { year: 'numeric', month: 'long', day: 'numeric' }) : tr('notProvided')}
                                    </div>
                                </div>
                                <div className="space-y-2 group">
                                    <p className="text-design-10 font-black text-muted-foreground uppercase tracking-widest">{tr('assignedTeacher')}</p>
                                    <div className="font-bold text-lg text-foreground flex items-center gap-3">
                                        <div className="w-8 h-8 shrink-0 rounded-full bg-muted flex items-center justify-center">
                                            <GraduationCap className="w-4 h-4 text-muted-foreground" />
                                        </div>
                                        {student.teacher?.name || tr('notProvided')}
                                    </div>
                                </div>
                            </div>
                        </section>


                        {/* Student address / home-lesson destination */}
                        <section className="workspace-panel p-design-6 space-y-design-4">
                            <h2 className="text-xs font-black uppercase tracking-widest text-muted-foreground">{tr('teachingAddress')}</h2>
                            <p className="text-lg font-bold text-foreground">
                                {student.address_line1 || tr('notProvided')}
                            </p>
                            <p className="text-secondary-foreground">{[student.postal_code, student.city].filter(Boolean).join(' ') || tr('notProvided')}</p>
                        </section>


                        {/* Emergency Contact */}
                        {(student.emergency_contact_name || student.emergency_contact_phone) && (
                            <section className="workspace-panel p-design-6 sm:p-design-8 space-y-design-6">
                                <div className="flex items-center justify-between">
                                    <h2 className="text-xs font-black text-warning uppercase tracking-[0.3em] flex items-center gap-4">
                                        <span className="w-10 h-10 bg-card rounded-design-group flex items-center justify-center text-warning shadow-design">
                                            <AlertCircle className="w-5 h-5" />
                                        </span>
                                        {tr('familySafety')}
                                    </h2>
                                </div>
                                <div className="grid grid-cols-1 md:grid-cols-2 gap-12">
                                    <div className="space-y-2">
                                        <p className="text-design-10 font-black text-muted-foreground uppercase tracking-widest">{tr('primaryGuardian')}</p>
                                        <p className="text-xl font-black text-foreground">{student.emergency_contact_name || tr('notProvided')}</p>
                                    </div>
                                    <div className="space-y-2">
                                        <p className="text-design-10 font-black text-muted-foreground uppercase tracking-widest">{tr('emergencyLine')}</p>
                                        <p className="text-xl font-black text-foreground">{formatPhoneNumber(student.emergency_contact_phone) || tr('notProvided')}</p>
                                    </div>
                                </div>
                            </section>
                        )}

                        {onSecurity && <section className="workspace-panel p-design-6 space-y-design-4">
                            <h2 className="text-xs font-black uppercase tracking-widest text-muted-foreground">{tr('studentLogin')}</h2>
                            <p className="text-sm text-secondary-foreground">{accessT('loginEmail')}</p>
                            <p className="break-all font-semibold">{student.login_email || tr('notProvided')}</p>
                            <Button variant="outline" onClick={onSecurity}>{t('changePassword')}</Button>
                        </section>}
                        {account.family_access && <section className="workspace-panel p-design-6 space-y-design-4">
                            <h2 className="text-xs font-black uppercase tracking-widest text-muted-foreground">{accessT('family')}</h2>
                            <Link className="inline-flex rounded-design-control border border-border px-4 py-2 font-semibold" href="/dashboard/family">{accessT('portal')}</Link>
                        </section>}
                    </div>
                    <div className="min-w-0 space-y-8">
                        <section className="workspace-panel p-design-6 sm:p-design-8 space-y-design-6 overflow-hidden relative">

                            <h2 className="text-design-10 font-black text-muted-foreground uppercase tracking-[0.3em] relative z-10">{tr('studioJourney')}</h2>
                            <div className="space-y-8 relative z-10">
                                <div className="space-y-2">
                                    <span className="text-muted-foreground text-design-10 font-black uppercase tracking-widest">{tr('partOfTheFamilySince')}</span>
                                    <p className="text-xl font-black">{student.contract_start_date
                                        ? new Date(`${student.contract_start_date}T00:00:00`).toLocaleDateString(locale, locale.startsWith('de') ? { day: '2-digit', month: '2-digit', year: 'numeric' } : { year: 'numeric', month: 'long', day: 'numeric' })
                                        : tr('notProvided')}</p>
                                </div>
                                <div className="space-y-2">
                                    <div className="flex items-center gap-3">
                                        <span className="text-muted-foreground text-design-10 font-black uppercase tracking-widest">{tr('lessonTotal')}</span>
                                    </div>
                                        <div className="flex items-baseline gap-2">
                                            <span className="text-4xl font-black text-primary-text">{student.shared_lessons_total ?? '–'}</span>
                                        </div>

                                </div>
                                <div className="pt-design-6 border-t border-border space-y-design-4">
                                    <div className="flex items-center gap-3">
                                        <div className="w-8 h-8 rounded-design-control bg-primary/20 flex items-center justify-center text-primary-text">
                                            <Clock className="w-4 h-4" />
                                        </div>
                                        <span className="text-design-10 font-black text-muted-foreground uppercase tracking-[0.2em]">{tr('upcomingLesson')}</span>
                                    </div>
                                    <div className="bg-muted p-design-4 rounded-design-group border border-border">
                                        {nextLesson ? (
                                            <>
                                                <p className="font-semibold text-sm text-muted-foreground">{nextLesson.toLocaleDateString(locale, {weekday:'long', timeZone:'Europe/Berlin'})}</p>
                                                <p className="font-black text-lg whitespace-nowrap tabular-nums">{nextLesson.toLocaleDateString(locale, {day:'2-digit', month:'2-digit', year:'numeric', timeZone:'Europe/Berlin'})}</p>
                                                <p className="text-primary-text text-sm font-bold">{tr('lessonTime', {time: nextLesson.toLocaleTimeString(locale, {hour:'2-digit', minute:'2-digit', timeZone:'Europe/Berlin'})})}</p>
                                            </>
                                        ) : <p className="font-black text-lg">{tr('noUpcomingLesson')}</p>}
                                    </div>
                                </div>
                            </div>
                        </section>

                    </div>
                </div>
            </div>
        </div>
    )
}
