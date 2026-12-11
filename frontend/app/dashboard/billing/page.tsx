'use client'

import { ClearableSearchInput } from '@/components/ui/search-input'
import { FilterGroup, StatTile, WorkspaceInput, WorkspaceTable, PageHeading, PageAction } from '@/components/ui/workspace'
import { useTranslations, useLocale } from 'next-intl'
import { useDashboardSubsection } from '@/contexts/DashboardLocationContext'
import { useStudioFormatting } from '@/lib/useStudioFormatting'
import { useState, useEffect } from 'react'
import { useUser } from '@/contexts/UserContext'
import { useInvoices } from '@/hooks/useDashboardData'
import api from '@/services/api'
import { toast } from 'react-hot-toast'
import {
    DollarSign,
    Plus,
    X,
    Loader2,
    AlertCircle,
    CheckCircle2,
    Clock,
    Download,
    Share2,
    Send,
    Trash2,
    FileText,
    Search,
    Filter,
    Calendar,
    Eye,
    Mail,
    Receipt,
    ChevronRight,
    ArrowUpRight,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogHeader, DialogContent, DialogFooter } from '@/components/ui/dialog'
import { shareFilesOrDownload } from '@/lib/shareFile'
import InvoicePaymentDates, {type InvoicePaymentEntry} from '@/components/InvoicePaymentDates'

type BillingTarget = {id:string;name:string;individual?:boolean;members:{id:string;name:string;monthly_amount:string;family:string}[]}

interface Invoice {
    id: string
    invoice_number: string
    test_only?: boolean
    monthly_test?: boolean
    total_amount: number | string
    balance_due: number | string
    payment_status: 'pending' | 'paid' | 'overdue' | 'cancelled' | 'credit'
    payment_remaining: number | string
    payment_received: number | string
    payment_entries?:InvoicePaymentEntry[]
    recipient?: { name: string; street: string; postal_code: string; city: string }
    due_date: string
    effective_due_date?: string
    status: 'paid' | 'pending' | 'overdue' | 'draft' | 'sent' | 'partial' | 'cancelled'
    line_items: Array<{
        id: string
        description: string
        quantity: number
        unit_price: number | string
        total_price: number | string
    }>
    student_name?: string
    lesson_subject?: string
    band_name?: string
    created_at?: string
    issue_date: string
    email_sent?: boolean
    sent_at?: string | null
    stripe_transaction_id?: string
}

function monthsInPeriod(from: string, to: string): number {
    if (!from) return 1
    const [startYear, startMonth] = from.split('-').map(Number)
    const [endYear, endMonth] = (to || from).split('-').map(Number)
    return (endYear - startYear) * 12 + endMonth - startMonth + 1
}

function periodMonthText(month: string): string {
    if (!month) return ''
    const [year, monthNumber] = month.split('-').map(Number)
    return new Intl.DateTimeFormat('de-DE', { month: 'long', year: 'numeric', timeZone: 'UTC' })
        .format(new Date(Date.UTC(year, monthNumber - 1, 1)))
}

function suggestedInvoiceDescription(from: string, to: string): string {
    if (!from) return ''
    if (!to || from === to) return 'Unterrichtsbeitrag ' + periodMonthText(from)
    return 'Unterrichtsbeiträge ' + periodMonthText(from) + ' bis ' + periodMonthText(to)
}

export default function BillingPage() {
  const tr = useTranslations('Billing')
  const locale = useLocale()
  const { money } = useStudioFormatting()
    const { currentUser } = useUser()
    const { invoices, loading: loadingInvoices, refetch: refetchInvoices } = useInvoices()
    // Keep API values intact; only translate visible labels.
    const statusLabels: Record<string, string> = {
        paid: tr('paid'), pending: tr('pending'), overdue: tr('overdue'),
        draft: tr('draft'), sent: tr('sent'), partial: tr('partial'),
        cancelled: tr('cancelled'), active: tr('active'),
        past_due: tr('pastDue'), trialing: tr('trialing')
    }
    const paymentStatusLabels = {
        pending: statusLabels.pending,
        paid: statusLabels.paid,
        overdue: statusLabels.overdue,
        cancelled: statusLabels.cancelled,
        credit: tr('credit'),
    }
    const [studio, setStudio] = useState<any>(null)

    useEffect(() => {
        api.get('/core/studios/current/').then(res => setStudio(res.data)).catch(() => { })
    }, [])

    useDashboardSubsection(tr('invoices'))

    const [showCreateModal, setShowCreateModal] = useState(false)
    const [viewingInvoice, setViewingInvoice] = useState<Invoice | null>(null)
    const [students, setStudents] = useState<any[]>([])
    const [invoiceKind, setInvoiceKind] = useState<'single'|'family'|'group'>('single')
    const [targetId, setTargetId] = useState('')
    const [targets, setTargets] = useState<{families: BillingTarget[];groups: BillingTarget[]}|null>(null)
    const [targetError, setTargetError] = useState(false)
    const target = (invoiceKind === 'family' ? targets?.families : targets?.groups)?.find(t => t.id === targetId)
    const [skippedInfo, setSkippedInfo] = useState('')
    const [searchQuery, setSearchQuery] = useState('')
    const [filterStatus, setFilterStatus] = useState<string>('all')
    const [creating, setCreating] = useState(false)

    const [newInvoice, setNewInvoice] = useState({
        student: '',
        dueDate: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString().split('T')[0],
        serviceMonth: '',
        serviceMonthTo: '',
        line_items: [{ description: '', quantity: 1, unit_price: '' }]
    })

    useEffect(() => {
        if (showCreateModal) {
            setTargetError(false)
            api.get('/billing/invoices/billing-targets/').then(res => setTargets(res.data)).catch(() => setTargetError(true))
            api.get('/core/students/')
                .then(res => setStudents(res.data.results || (Array.isArray(res.data) ? res.data : [])))
                .catch(err => console.error('Failed to fetch students', err))
        }
    }, [showCreateModal])

    const handleCreateInvoice = async (e: React.FormEvent) => {
        e.preventDefault()
        if (invoiceKind !== 'single') {
            if (!target || !newInvoice.serviceMonth) {
                toast.error(tr('chooseRecipientMonth'))
                return
            }
            if (monthsInPeriod(newInvoice.serviceMonth, newInvoice.serviceMonthTo) < 1) {
                toast.error(tr('invalidEndMonth'))
                return
            }
            if (!window.confirm(tr('confirmGenerateAndSend'))) return
            setCreating(true)
            setSkippedInfo('')
            try {
                const {data} = await api.post('/billing/invoices/generate-month/', {
                    [invoiceKind]: targetId, month: newInvoice.serviceMonth + '-01',
                    month_end: newInvoice.serviceMonthTo ? newInvoice.serviceMonthTo + '-01' : null,
                    due_date: newInvoice.dueDate, send_now: true
                })
                const rows: (Invoice & {email_error?:string})[] = data.invoices || []
                const sent = rows.filter(i=>i.email_sent).length
                const failed = rows.filter(i=>!i.email_sent)
                const excluded = (data.skipped || []).map((s:{student:string;code:string;month:string}) =>
                    (target.members.find(m=>m.id===s.student)?.name||s.student) + ' · ' + s.month.slice(0,7) + ': ' +
                    (s.code==='already_billed'?tr('alreadyBilled'):s.code==='partial_start'?tr('reviewContractStart'):tr('travelReview'))).join('; ')
                setSkippedInfo(excluded)
                if (failed.length) toast.error(tr('generationPartial', { sent, failed: failed.length, details: failed.map(i=>i.email_error||tr('deliveryUnconfirmed')).join('; ') }),{duration:10000})
                else if (sent) toast.success(tr('generatedAndSent', { count: sent }))
                else toast(tr('noNewInvoices'))
                refetchInvoices()
                if (!excluded && !failed.length && sent) setShowCreateModal(false)
            } catch (error:any) {
                const d=error.response?.data
                toast.error(typeof d?.detail==='string'?d.detail:tr('generationFailed'))
            } finally {setCreating(false)}
            return
        }
        if (newInvoice.serviceMonthTo && !newInvoice.serviceMonth) {
            toast.error(tr('chooseStartMonth'))
            return
        }
        if (newInvoice.serviceMonth && monthsInPeriod(newInvoice.serviceMonth, newInvoice.serviceMonthTo) < 1) {
            toast.error(tr('invalidEndMonth'))
            return
        }
        setCreating(true)

        try {
            const result = await api.post('/billing/invoices/', {
                student: newInvoice.student,
                due_date: newInvoice.dueDate,
                service_month: newInvoice.serviceMonth ? `${newInvoice.serviceMonth}-01` : null,
                service_month_end: newInvoice.serviceMonthTo ? `${newInvoice.serviceMonthTo}-01` : null,
                send_now: true,
                line_items: newInvoice.line_items.map(item => ({
                    ...item,
                    unit_price: Number(item.unit_price)
                }))
            })
            setShowCreateModal(false)
            setNewInvoice({
                student: '',
                dueDate: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString().split('T')[0],
                serviceMonth: '',
                serviceMonthTo: '',
                line_items: [{ description: '', quantity: 1, unit_price: '' }]
            })
            if (result.data.email_sent) {
                toast.success(tr('createdAndEmailed'))
            } else {
                toast.error(tr('createdDraftDeliveryFailed', { detail: result.data.email_error || tr('deliveryUnconfirmedSentence') }), { duration: 7500 })
            }
            refetchInvoices()
        } catch (error: any) {
            console.error('Create invoice failed', error)
            const data = error.response?.data
            const detail = data && typeof data === 'object'
                ? Object.values(data).flat().filter(v => typeof v === 'string').join(' ')
                : ''
            toast.error(detail || tr('messageFailedToCreateInvoice'))
        } finally {
            setCreating(false)
        }
    }

    const handleInvoicePeriodChange = (field: 'serviceMonth' | 'serviceMonthTo', value: string) => {
        setNewInvoice(previous => {
            const from = field === 'serviceMonth' ? value : previous.serviceMonth
            const to = field === 'serviceMonthTo' ? value : previous.serviceMonthTo
            const validTo = from && to && to <= from ? '' : to
            const months = Math.max(1, monthsInPeriod(from, validTo))
            const previousDescription = suggestedInvoiceDescription(
                previous.serviceMonth, previous.serviceMonthTo,
            )
            const nextDescription = suggestedInvoiceDescription(from, validTo)
            return {
                ...previous,
                serviceMonth: from,
                serviceMonthTo: validTo,
                line_items: previous.line_items.map((item, index) => index === 0 ? {
                    ...item,
                    quantity: months,
                    description: !item.description || item.description === previousDescription
                        ? nextDescription : item.description,
                } : item),
            }
        })
    }

    const handleInvoiceStudentChange = (studentId: string) => {
        setNewInvoice(previous => ({
            ...previous,
            student: studentId,
            line_items: previous.line_items.map((item, index) => index === 0
                ? { ...item, unit_price: '' } : item),
        }))
        if (!studentId) return
        // Use this student's agreed monthly amount, including individual contracts.
        // The admin can still change the amount manually.
        api.get('/students/' + encodeURIComponent(studentId) + '/contract/')
            .then(response => {
                const agreedAmount = response.data?.contract?.monthly_amount
                if (agreedAmount === null || agreedAmount === undefined) return
                setNewInvoice(previous => {
                    if (previous.student !== studentId) return previous
                    if (previous.line_items[0]?.unit_price !== '') return previous
                    return {
                        ...previous,
                        line_items: previous.line_items.map((item, index) => index === 0
                            ? { ...item, unit_price: String(agreedAmount) } : item),
                    }
                })
            })
            .catch(() => { /* Without a teaching contract, enter the price manually. */ })
    }

    const addLineItem = () => {
        if (newInvoice.line_items.length >= 10) {
            toast.error(tr('messageLimitOf10ItemsPerInvoiceReached'))
            return
        }
        setNewInvoice(prev => ({
            ...prev,
            line_items: [...prev.line_items, { description: '', quantity: 1, unit_price: '' }]
        }))
    }

    const removeLineItem = (index: number) => {
        if (newInvoice.line_items.length <= 1) return
        setNewInvoice(prev => ({
            ...prev,
            line_items: prev.line_items.filter((_, i) => i !== index)
        }))
    }

    const updateLineItem = (index: number, field: string, value: any) => {
        setNewInvoice(prev => {
            const newItems = [...prev.line_items]
            newItems[index] = { ...newItems[index], [field]: value }
            return { ...prev, line_items: newItems }
        })
    }

    const modalTotal = newInvoice.line_items.reduce((sum, item) => {
        return sum + (Number(item.quantity) * Number(item.unit_price) || 0)
    }, 0)

    const handleSendInvoice = async (invoiceId: string) => {
        try {
            const result = await api.post(`/billing/invoices/${invoiceId}/send/`)
            toast.success(result.data.detail || tr('sentSuccess'))
            setViewingInvoice(previous => previous?.id === invoiceId
                ? { ...previous, email_sent: true, status: previous.status === 'draft' ? 'sent' : previous.status }
                : previous)
            refetchInvoices()
        } catch (error: any) {
            toast.error(error.response?.data?.detail || tr('sendFailed'))
        }
    }

    const handleShareInvoice = async (invoice: Invoice) => {
        if (invoice.monthly_test) {
            toast.error(tr('testInternalOnly'))
            return
        }
        if (invoice.status === 'draft' || invoice.status === 'cancelled') {
            toast.error(tr('issueBeforeSharing'))
            return
        }
        try {
            const response = await api.get<Blob>(
                `/billing/invoices/${invoice.id}/pdf/`,
                { responseType: 'blob' },
            )
            const filename = 'MUSart-Rechnung-' + invoice.invoice_number + '.pdf'
            const file = new File([response.data], filename, { type: 'application/pdf' })
            const outcome = await shareFilesOrDownload([file],
                'MUSart – Rechnung ' + invoice.invoice_number,
                'Anbei die Rechnung ' + invoice.invoice_number + '.')
            if (outcome === 'downloaded') {
                toast(tr('shareDownloaded'))
            }
        } catch (error: any) {
            toast.error(error?.response?.data?.detail || tr('shareFailed'))
        }
    }

    const handleDeleteInvoice = async (invoiceId: string) => {
        if (!confirm(tr('messageAreYouSureYouWantToDeleteThisInvoiceThisActionCannotBeUndone'))) {
            return
        }

        try {
            await api.delete(`/billing/invoices/${invoiceId}/`)
            setViewingInvoice(previous => previous?.id === invoiceId ? null : previous)
            toast.success(tr('messageInvoiceDeletedSuccessfully'))
            refetchInvoices()
        } catch (error: any) {
            const detail = error.response?.data?.detail
            toast.error(typeof detail === 'string' ? detail : tr('messageFailedToDeleteInvoice'))
        }
    }

    const handleMarkPaid = async (invoice: Invoice) => {
        if (!confirm(tr('confirmMarkPaid', { number: invoice.invoice_number }))) return
        try {
            const response = await api.post(`/billing/invoices/${invoice.id}/mark-paid/`)
            setViewingInvoice(current => current?.id === invoice.id ? response.data : current)
            toast.success(tr('paymentRecorded'))
            refetchInvoices()
        } catch (error: any) {
            toast.error(error.response?.data?.detail || tr('paymentRecordFailed'))
        }
    }

    const handleMarkPending = async (invoice: Invoice) => {
        if (!confirm(tr('confirmReversePayment', { number: invoice.invoice_number }))) return
        try {
            const response = await api.post(`/billing/invoices/${invoice.id}/mark-pending/`)
            setViewingInvoice(current => current?.id === invoice.id ? response.data : current)
            toast.success(tr('paymentReversed'))
            refetchInvoices()
        } catch (error: any) {
            toast.error(error.response?.data?.detail || tr('paymentReverseFailed'))
        }
    }

    const handleDownloadInvoice = async (invoice: Invoice) => {
        try {
            const response = await api.get(`/billing/invoices/${invoice.id}/pdf/`, {
                responseType: 'blob',
            })
            const blobUrl = URL.createObjectURL(new Blob([response.data], { type: 'application/pdf' }))
            const link = document.createElement('a')
            link.href = blobUrl
            link.download = `MUSart-Rechnung-${invoice.invoice_number}.pdf`
            document.body.appendChild(link)
            link.click()
            link.remove()
            window.setTimeout(() => URL.revokeObjectURL(blobUrl), 2000)
        } catch {
            toast.error(tr('pdfDownloadFailed'))
        }
    }

    const getStatusColor = (status: string) => {
        const styles: Record<string, string> = {
            paid: 'bg-success-soft text-success border-success/30',
            pending: 'bg-warning-soft text-warning border-warning/30',
            overdue: 'bg-error-soft text-error border-error/30',
            draft: 'bg-muted text-muted-foreground border-border',
            sent: 'bg-information-soft text-information border-information/30',
        }
        return styles[status] || 'bg-muted text-muted-foreground border-border'
    }

    const getStatusIcon = (status: string) => {
        switch (status) {
            case 'paid': return <CheckCircle2 className="w-3 h-3" />
            case 'overdue': return <AlertCircle className="w-3 h-3" />
            case 'pending':
            case 'sent': return <Clock className="w-3 h-3" />
            default: return <FileText className="w-3 h-3" />
        }
    }

    const typedInvoices = invoices as Invoice[]

    // Calculate totals
    const paidAmount = typedInvoices
        .filter(i => (!i.test_only || i.monthly_test) && i.payment_status !== 'cancelled')
        .reduce((sum, i) => sum + Number(i.payment_received || 0), 0)

    const pendingAmount = typedInvoices
        .filter(i => (!i.test_only || i.monthly_test) && i.payment_status === 'pending')
        .reduce((sum, i) => sum + Number(i.payment_remaining || 0), 0)

    const overdueAmount = typedInvoices
        .filter(i => (!i.test_only || i.monthly_test) && i.payment_status === 'overdue')
        .reduce((sum, i) => sum + Number(i.payment_remaining || 0), 0)

    // Filter invoices
    const filteredInvoices = typedInvoices.filter(invoice => {
        const matchesSearch = invoice.invoice_number.toLowerCase().includes(searchQuery.toLowerCase()) ||
            invoice.student_name?.toLowerCase().includes(searchQuery.toLowerCase()) ||
            invoice.band_name?.toLowerCase().includes(searchQuery.toLowerCase())
        const matchesStatus = filterStatus === 'all' || invoice.payment_status === filterStatus
        return matchesSearch && matchesStatus
    })

    const statusFilters = [
        { value: 'all', label: tr('all') },
        { value: 'pending', label: 'Ausstehend' },
        { value: 'paid', label: tr('paid') },
        { value: 'overdue', label: tr('overdue') },
        { value: 'credit', label: tr('credit') }
    ]

    const isAdmin = currentUser?.role === 'admin'
    const isTeacher = currentUser?.role === 'teacher'

    if (loadingInvoices) {
        return (
            <div className="flex flex-col items-center justify-center min-h-[60vh] space-y-4 animate-in fade-in duration-500">
                <Loader2 className="w-10 h-10 text-primary-text animate-spin" />
                <p className="text-xs font-bold text-muted-foreground uppercase tracking-widest">{tr('loadingBilling')}</p>
            </div>
        )
    }

    return (
        <div className="max-w-[1600px] mx-auto px-4 sm:px-6 lg:px-8 pb-12 space-y-8 animate-in fade-in slide-in-from-bottom-4 duration-700">
            {/* Header */}
            <PageHeading title={tr('billingInvoices')} description={tr(isAdmin ? 'billingSubtitleAdmin' : isTeacher ? 'billingSubtitleTeacher' : 'billingSubtitleStudent')} actions={isAdmin && <PageAction onClick={() => {setInvoiceKind('single');setTargetId('');setSkippedInfo('');setShowCreateModal(true)}}><Plus className="w-4 h-4" />{tr('createInvoice')}</PageAction>} className="pt-4" />

            <>
                    {typedInvoices.some(i => i.monthly_test) && <p className="text-sm text-warning">{tr('testTotalsNotice')}</p>}
                    {/* Stats Overview */}
                    <div className="grid grid-cols-4 gap-2">
                        {[
                            {label: tr('paid'), value: money(paidAmount), icon: CheckCircle2, color: 'text-success'},
                            {label: tr('pending'), value: money(pendingAmount), icon: Clock, color: 'text-warning'},
                            {label: tr('overdue'), value: money(overdueAmount), icon: AlertCircle, color: 'text-error'},
                            {label: tr('totalInvoices'), value: typedInvoices.length, icon: Receipt, color: 'text-muted-foreground'},
                        ].map(stat => <StatTile key={stat.label} label={stat.label} value={stat.value} icon={<stat.icon className={'h-4 w-4 '+stat.color} aria-hidden="true" />} />)}
                     </div>

                    {/* Controls */}
                    <div className="flex flex-col md:flex-row gap-4 items-center justify-between bg-card p-4 rounded-design-panel border border-border shadow-design-raised">
                        <div className="relative w-full md:w-96">
                            <Search className="z-10 pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
                            <ClearableSearchInput
                                type="text"
                                placeholder={tr('searchClientOrInvoice')}
                                value={searchQuery}
                                onChange={(e) => setSearchQuery(e.target.value)}
                                className="workspace-control w-full pl-12 pr-4 py-2 bg-muted focus:bg-card font-bold"
                             onClear={()=>setSearchQuery('')}/>
                        </div>
                        <FilterGroup className="flex-wrap justify-center w-full md:w-auto">
                            {statusFilters.map(filter => (
                                <button
                                    key={filter.value}
                                    onClick={() => setFilterStatus(filter.value)}
                                    type="button"
                                    aria-pressed={filterStatus === filter.value}
                                    className="workspace-filter px-4 text-design-10 font-black uppercase tracking-widest"
                                >
                                    {filter.label}
                                </button>
                            ))}
                        </FilterGroup>
                    </div>

                    {/* Invoices List */}
                    <section className="bg-card rounded-design-panel border border-border shadow-design-raised overflow-hidden">
                        <h2 className="px-6 py-4 font-semibold">{tr('invoices')} ({filteredInvoices.length})</h2>
                        {/* Desktop Table View */}
                        <div className="hidden lg:block">
                             <WorkspaceTable className="w-full table-fixed border-separate border-spacing-0">
                                 <colgroup><col className="w-[18%]"/><col className="w-[14%]"/><col className="w-[11%]"/><col/><col className="w-[7rem]"/><col className="w-[13.75rem]"/></colgroup>
                                <thead>
                                    <tr className="bg-muted/50">
                                        <th className="px-2 py-3 text-left text-design-10 font-black text-muted-foreground uppercase tracking-wide">{tr('invoice')}</th>
                                        <th className="px-2 py-3 text-left text-design-10 font-black text-muted-foreground uppercase tracking-wide">{tr('client')}</th>
                                        <th className="px-2 py-3 text-left text-design-10 font-black text-muted-foreground uppercase tracking-wide">{tr('amount')}</th>
                                        <th className="px-2 py-3 text-left text-design-10 font-black text-muted-foreground uppercase tracking-wide">{tr('status')}</th>
                                        <th className="px-2 py-3 text-left text-design-10 font-black text-muted-foreground uppercase tracking-normal whitespace-nowrap">{tr('dueDateColumn')}</th>
                                        <th className="px-2 py-3 text-right text-design-10 font-black text-muted-foreground uppercase tracking-wide">{tr('actions')}</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-border">
                                    {filteredInvoices.length > 0 ? filteredInvoices.map((invoice) => (
                                        <tr key={invoice.id} className="group hover:bg-accent/50 transition-colors">
                                            <td className="px-2 py-3">
                                                <div className="flex items-center gap-3">
                                                    <span className="font-bold text-foreground text-xs tracking-tight [overflow-wrap:anywhere]">{invoice.invoice_number}</span>
                                                </div>
                                            </td>
                                            <td className="px-2 py-3 font-bold text-secondary-foreground text-sm break-words">
                                                {invoice.student_name || invoice.band_name || tr('genericClient')}
                                            </td>
                                            <td className="px-2 py-3 font-black text-foreground text-sm">
                                                <span className={invoice.payment_status === 'paid' ? 'text-success' : invoice.payment_status === 'overdue' ? 'text-error' : 'text-warning'}>
                                                    {money(invoice.total_amount)}
                                                </span>
                                                {Number(invoice.payment_remaining) > 0 && Number(invoice.payment_remaining) !== Number(invoice.total_amount) && (
                                                    <div className="text-xs text-muted-foreground mt-1">
                                                        {tr('balanceRemaining', { amount: money(invoice.payment_remaining) })}
                                                    </div>
                                                )}
                                            </td>
                                            <td className="px-2 py-3 break-words">
                                                 <span className={`inline-flex items-center gap-1 px-2 py-1 rounded-full text-design-10 font-black uppercase tracking-wide border ${getStatusColor(invoice.payment_status)}`}>
                                                    {getStatusIcon(invoice.payment_status)}
                                                    {paymentStatusLabels[invoice.payment_status] || paymentStatusLabels.cancelled}
                                                </span>
                                                <InvoicePaymentDates payments={invoice.payment_entries}/>
                                            </td>
                                            <td className="px-2 py-3 font-bold text-muted-foreground text-xs">
                                                {new Date(invoice.effective_due_date || invoice.due_date).toLocaleDateString(locale, { month: 'short', day: 'numeric', year: 'numeric' })}
                                            </td>
                                            <td className="px-2 py-3">
                                                <div className="flex items-center justify-end gap-0.5">
                                                    <Button
                                                        variant="ghost"
                                                        size="icon"
                                                        onClick={() => setViewingInvoice(invoice)}
                                                        className="!w-8 !h-9 shrink-0 hover:scale-110 active:scale-95"
                                                    >
                                                        <Eye className="w-4 h-4 text-muted-foreground" />
                                                    </Button>
                                                    {isAdmin && invoice.payment_status !== 'paid' && invoice.payment_status !== 'cancelled' && invoice.payment_status !== 'credit' && (
                                                        <Button
                                                            variant="ghost"
                                                            size="icon"
                                                            title={tr('markPaid')}
                                                            onClick={() => handleMarkPaid(invoice)}
                                                            className="!w-8 !h-9 shrink-0 hover:scale-110 active:scale-95"
                                                        >
                                                            <CheckCircle2 className="w-4 h-4 text-success" />
                                                        </Button>
                                                    )}
                                                    {isAdmin && invoice.payment_status === 'paid' && (
                                                        <Button
                                                            variant="ghost"
                                                            size="icon"
                                                            title={tr('reverseManualPayment')}
                                                            onClick={() => handleMarkPending(invoice)}
                                                            className="!w-8 !h-9 shrink-0 hover:scale-110 active:scale-95"
                                                        >
                                                            <Clock className="w-4 h-4 text-warning" />
                                                        </Button>
                                                    )}
                                                    {isAdmin && invoice.status !== 'cancelled' && (
                                                        <Button
                                                            variant="ghost"
                                                            size="icon"
                                                            onClick={() => handleSendInvoice(invoice.id)}
                                                            title={invoice.email_sent ? tr('resendByEmail') : tr('sendByEmail')}
                                                            className="!w-8 !h-9 shrink-0 hover:scale-110 active:scale-95"
                                                        >
                                                            <Mail className="w-4 h-4 text-muted-foreground" />
                                                        </Button>
                                                    )}
                                                    {isAdmin && (
                                                        <Button
                                                            variant="ghost"
                                                            size="icon"
                                                            onClick={() => handleDeleteInvoice(invoice.id)}
                                                            className="!w-8 !h-9 shrink-0 hover:scale-110 active:scale-95 text-error hover:text-error hover:bg-error-soft"
                                                        >
                                                            <Trash2 className="w-4 h-4" />
                                                        </Button>
                                                    )}
                                                    {isAdmin && invoice.status !== 'draft' && invoice.status !== 'cancelled' && (
                                                        <Button variant="outline" size="icon" className="!w-8 !h-9 shrink-0"
                                                             title={tr('shareTitle')}
                                                            aria-label={tr('shareInvoice', { number: invoice.invoice_number })}
                                                            onClick={() => void handleShareInvoice(invoice)}>
                                                            <Share2 className="w-4 h-4" />
                                                        </Button>
                                                    )}
                                                    <Button
                                                        variant="outline"
                                                        size="icon"
                                                        onClick={() => handleDownloadInvoice(invoice)}
                                                        title={tr('downloadPDF')}
                                                        className="!w-8 !h-9 shrink-0 hover:scale-110 active:scale-95"
                                                    >
                                                        <Download className="w-4 h-4 text-muted-foreground" />
                                                    </Button>
                                                </div>
                                            </td>
                                        </tr>
                                    )) : null}
                                </tbody>
                            </WorkspaceTable>
                        </div>

                        {/* Mobile Card View */}
                        <div className="lg:hidden divide-y divide-border">
                            {filteredInvoices.length > 0 ? filteredInvoices.map((invoice) => (
                                <div key={invoice.id} className="p-4 space-y-4 hover:bg-accent/50 transition-colors">
                                    <div className="flex items-start justify-between">
                                        <div className="flex items-center gap-3">
                                            <div>
                                                <div className="font-black text-foreground text-sm tracking-tight">{invoice.invoice_number}</div>
                                                <div className="text-design-10 font-bold text-muted-foreground uppercase tracking-widest leading-none mt-1">
                                                    {new Date(invoice.effective_due_date || invoice.due_date).toLocaleDateString(locale)}
                                                </div>
                                            </div>
                                        </div>
                                        <span className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-design-9 font-black uppercase tracking-widest border ${getStatusColor(invoice.payment_status)}`}>
                                            {getStatusIcon(invoice.payment_status)}
                                            {paymentStatusLabels[invoice.payment_status] || paymentStatusLabels.cancelled}
                                        </span>
                                    </div>

                                    <div className="flex items-center justify-between">
                                        <div className="text-sm font-bold text-secondary-foreground">
                                            {invoice.student_name || invoice.band_name || tr('genericClient')}
                                        </div>
                                        <div className={`text-lg font-black ${invoice.payment_status === 'paid' ? 'text-success' : invoice.payment_status === 'overdue' ? 'text-error' : 'text-warning'}`}>
                                            {money(invoice.total_amount)}
                                        </div>
                                    </div>

                                    <InvoicePaymentDates payments={invoice.payment_entries}/>
                                    <div className="flex flex-wrap items-center gap-2 pt-2">
                                        <Button
                                            variant="outline"
                                            onClick={() => handleDownloadInvoice(invoice)}
                                            className="flex-1 gap-2 py-5 rounded-design-group active:scale-95 font-black uppercase tracking-widest text-design-10"
                                        >
                                            <Download className="w-4 h-4" />
                                            PDF-Rechnung
                                        </Button>
                                        <div className="flex gap-1">
                                            <Button
                                                variant="ghost"
                                                size="icon"
                                                onClick={() => setViewingInvoice(invoice)}
                                                className="w-11 h-11 rounded-design-group bg-muted text-muted-foreground active:scale-90"
                                            >
                                                <Eye className="w-4 h-4" />
                                            </Button>
                                            {isAdmin && invoice.payment_status !== 'paid' && invoice.payment_status !== 'cancelled' && invoice.payment_status !== 'credit' && (
                                                <Button
                                                    variant="ghost"
                                                    size="icon"
                                                    title={tr('markPaid')}
                                                    onClick={() => handleMarkPaid(invoice)}
                                                    className="w-11 h-11 rounded-design-group bg-success-soft text-success active:scale-90"
                                                >
                                                    <CheckCircle2 className="w-4 h-4" />
                                                </Button>
                                            )}
                                            {isAdmin && invoice.payment_status === 'paid' && (
                                                <Button
                                                    variant="ghost"
                                                    size="icon"
                                                    title={tr('reverseManualPayment')}
                                                    onClick={() => handleMarkPending(invoice)}
                                                    className="w-11 h-11 rounded-design-group bg-warning-soft text-warning active:scale-90"
                                                >
                                                    <Clock className="w-4 h-4" />
                                                </Button>
                                            )}
                                            {isAdmin && invoice.status !== 'cancelled' && (
                                                <Button
                                                    variant="ghost"
                                                    size="icon"
                                                    onClick={() => handleSendInvoice(invoice.id)}
                                                    title={invoice.email_sent ? tr('resendByEmail') : tr('sendByEmail')}
                                                    className="w-11 h-11 rounded-design-group bg-information-soft text-information active:scale-90"
                                                >
                                                    <Mail className="w-4 h-4" />
                                                </Button>
                                            )}
                                            {isAdmin && (
                                                <Button
                                                    variant="ghost"
                                                    size="icon"
                                                    onClick={() => handleDeleteInvoice(invoice.id)}
                                                    className="w-11 h-11 rounded-design-group bg-error-soft text-error active:scale-90"
                                                >
                                                    <Trash2 className="w-4 h-4" />
                                                </Button>
                                            )}
                                        </div>
                                    </div>
                                </div>
                            )) : null}
                        </div>

                        {filteredInvoices.length === 0 && (
                            <div className="px-6 py-20 text-center">
                                <div className="flex flex-col items-center">
                                    <div className="w-20 h-20 bg-muted rounded-design-panel flex items-center justify-center mb-6">
                                        <Receipt className="w-10 h-10 text-muted-foreground" />
                                    </div>
                                    <p className="text-sm font-black text-muted-foreground uppercase tracking-widest">{tr('noInvoicesFound')}</p>
                                </div>
                            </div>
                        )}
                    </section>
            </>

            {/* Create Invoice Modal */}
            <Dialog
                open={showCreateModal}
                onOpenChange={setShowCreateModal}
                size="lg"
            >
                <DialogHeader title={tr('newInvoice')} />
                <DialogContent>
                    <form id="create-invoice-form" onSubmit={handleCreateInvoice} className="space-y-6">
                        <label className="block text-sm font-semibold">{tr('invoiceKind')}
                            <select className="block w-full min-w-0 max-w-full box-border rounded-design-control border p-3 mt-1" value={invoiceKind} onChange={e=>{setInvoiceKind(e.target.value as 'single'|'family'|'group');setTargetId('');setSkippedInfo('')}}>
                                <option value="single">{tr('singleInvoice')}</option><option value="family">{tr('familyInvoice')}</option><option value="group">{tr('groupBilling')}</option>
                            </select>
                        </label>
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                            {invoiceKind === 'single' ? <div className="min-w-0 space-y-2">
                                <label className="text-design-10 font-black text-muted-foreground uppercase tracking-widest">{tr('studentClient')}</label>
                                <select
                                    required
                                    value={newInvoice.student}
                                    onChange={(e) => handleInvoiceStudentChange(e.target.value)}
                                    className="w-full min-w-0 max-w-full box-border px-4 py-3 bg-muted border-transparent focus:bg-card border-2 focus:border-primary rounded-design-group font-bold text-sm text-secondary-foreground outline-none transition-all appearance-none"
                                >
                                    <option value="">{tr('selectStudent')}</option>
                                    {students.map(student => (
                                        <option key={student.id} value={student.id}>
                                            {student.user?.first_name} {student.user?.last_name}
                                        </option>
                                    ))}
                                </select>
                            </div> : <div className="min-w-0 space-y-2">
                                <label className="text-sm font-semibold">{invoiceKind==='family'?tr('familyTarget'):tr('groupTarget')}</label>
                                <select required className="w-full min-w-0 max-w-full box-border rounded-design-control border p-3" value={targetId} onChange={e=>{setTargetId(e.target.value);setSkippedInfo('')}}>
                                    <option value="">{tr('chooseTarget')}</option>
                                    {(invoiceKind==='family'?targets?.families:targets?.groups)?.map(t=><option key={t.id} value={t.id}>{t.name}</option>)}
                                </select>
                                {targetError&&<p className="text-sm text-error">{tr('targetsLoadFailed')}</p>}
                            </div>}
                            <div className="min-w-0 space-y-2">
                                <label className="text-design-10 font-black text-muted-foreground uppercase tracking-widest">{tr('dueDate')}</label>
                                <input
                                    type="date"
                                    style={{ WebkitAppearance: "none", appearance: "none", display: "block", width: "100%", minWidth: 0, maxWidth: "100%", boxSizing: "border-box", minHeight: "3rem" }}
                                    required
                                    value={newInvoice.dueDate}
                                    onChange={(e) => setNewInvoice({ ...newInvoice, dueDate: e.target.value })}
                                    className="w-full min-w-0 max-w-full box-border px-4 py-3 bg-muted border-transparent focus:bg-card border-2 focus:border-primary rounded-design-group font-bold text-sm text-secondary-foreground outline-none transition-all"
                                />
                            </div>
                            <div className="min-w-0 space-y-2">
                                <label htmlFor="invoice-service-from" className="text-design-10 font-black text-muted-foreground uppercase tracking-widest">{tr('serviceFrom')}</label>
                                <input
                                    id="invoice-service-from"
                                    required={invoiceKind!=='single'}
                                    type="month"
                                    style={{ WebkitAppearance: "none", appearance: "none", display: "block", width: "100%", minWidth: 0, maxWidth: "100%", boxSizing: "border-box", minHeight: "3rem" }}
                                    value={newInvoice.serviceMonth}
                                    onChange={(e) => handleInvoicePeriodChange('serviceMonth', e.target.value)}
                                    className="w-full min-w-0 max-w-full box-border px-4 py-3 bg-muted border-transparent focus:bg-card border-2 focus:border-primary rounded-design-group font-bold text-sm text-secondary-foreground outline-none transition-all"
                                />
                            </div>
                            <div className="min-w-0 space-y-2">
                                <label htmlFor="invoice-service-to" className="text-design-10 font-black text-muted-foreground uppercase tracking-widest">{tr('serviceTo')}</label>
                                <input
                                    id="invoice-service-to"
                                    type="month"
                                    style={{ WebkitAppearance: "none", appearance: "none", display: "block", width: "100%", minWidth: 0, maxWidth: "100%", boxSizing: "border-box", minHeight: "3rem" }}
                                    min={newInvoice.serviceMonth || undefined}
                                    value={newInvoice.serviceMonthTo}
                                    disabled={!newInvoice.serviceMonth}
                                    onChange={(e) => handleInvoicePeriodChange('serviceMonthTo', e.target.value)}
                                    className="w-full min-w-0 max-w-full box-border px-4 py-3 bg-muted border-transparent focus:bg-card border-2 focus:border-primary rounded-design-group font-bold text-sm text-secondary-foreground outline-none transition-all disabled:opacity-50"
                                />
                            </div>
                            {newInvoice.serviceMonth && (
                                <p className="md:col-span-2 text-xs text-muted-foreground">
                                    {newInvoice.serviceMonthTo
                                        ? tr('monthsInPeriod', { count: monthsInPeriod(newInvoice.serviceMonth, newInvoice.serviceMonthTo) })
                                        : tr('oneMonthPeriod')}
                                    {' '}{invoiceKind==='single'?tr('singleAmountEditable'):tr('recurringInvoicesEachMonth')}
                                </p>
                            )}
                        </div>

                        {invoiceKind!=='single' && <div className="space-y-3">
                            <p className="text-sm text-secondary-foreground">{invoiceKind==='group'?tr('groupBillingHint'):tr('familyBillingHint')}</p>
                            {target?.members.map(m=><div key={m.id} className="flex justify-between text-sm border-b py-2"><span>{m.name}{m.family?' · '+m.family:''}</span><span>{tr('memberMonthlyAmount', { amount: money(Number(m.monthly_amount)) })}</span></div>)}
                            <p className="text-xs text-muted-foreground">{tr('skippedMonthHint')}</p>
                            {skippedInfo&&<p role="status" className="text-sm text-warning">{skippedInfo}</p>}
                        </div>}
                        {invoiceKind==='single' && <><div className="space-y-4">
                            <div className="flex items-center justify-between">
                                <label className="text-design-10 font-black text-muted-foreground uppercase tracking-widest">{tr('lineItems')}</label>
                                <button
                                    type="button"
                                    onClick={addLineItem}
                                    className="text-design-10 font-black text-primary-text uppercase tracking-widest bg-primary/5 px-3 py-1 rounded-full hover:bg-primary/10 transition-colors"
                                >
                                    {tr('addItem')}
                                </button>
                            </div>

                            <div className="space-y-3">
                                {newInvoice.line_items.map((item, index) => (
                                    <div key={index} className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end bg-muted/50 p-4 rounded-design-group border border-border">
                                        <div className="md:col-span-6 min-w-0 space-y-1">
                                            <input
                                                type="text"
                                                required
                                                value={item.description}
                                                onChange={(e) => updateLineItem(index, 'description', e.target.value)}
                                                className="w-full min-w-0 max-w-full box-border px-4 py-3 bg-card border border-border focus:border-primary rounded-design-control font-bold text-sm text-secondary-foreground outline-none transition-all"
                                                placeholder={tr('itemDescription')}
                                            />
                                        </div>
                                        <div className="md:col-span-2 min-w-0 space-y-1">
                                            <input
                                                type="number"
                                                required
                                                min="1"
                                                value={item.quantity}
                                                onChange={(e) => updateLineItem(index, 'quantity', e.target.value)}
                                                className="w-full min-w-0 max-w-full box-border px-4 py-3 bg-card border border-border focus:border-primary rounded-design-control font-bold text-sm text-secondary-foreground outline-none transition-all"
                                                placeholder={tr('qty')}
                                            />
                                        </div>
                                        <div className="md:col-span-3 min-w-0 space-y-1">
                                            <input
                                                type="number"
                                                required
                                                step="0.01"
                                                value={item.unit_price}
                                                onChange={(e) => updateLineItem(index, 'unit_price', e.target.value)}
                                                className="w-full min-w-0 max-w-full box-border px-4 py-3 bg-card border border-border focus:border-primary rounded-design-control font-bold text-sm text-secondary-foreground outline-none transition-all"
                                                placeholder={tr('price')}
                                            />
                                        </div>
                                        <div className="md:col-span-1">
                                            <Button
                                                type="button"
                                                variant="ghost"
                                                size="icon"
                                                disabled={newInvoice.line_items.length <= 1}
                                                onClick={() => removeLineItem(index)}
                                                className="text-error hover:text-error"
                                            >
                                                <Trash2 className="w-4 h-4" />
                                            </Button>
                                        </div>
                                    </div>
                                ))}
                            </div>
                        </div>

                        <div className="pt-6 border-t border-border flex justify-between items-center">
                            <span className="text-xs font-black text-muted-foreground uppercase tracking-widest">{tr('estimatedTotal')}</span>
                            <span className="text-3xl font-black text-foreground tracking-tight">{money(modalTotal)}</span>
                        </div></>}
                    </form>
                </DialogContent>
                <DialogFooter>
                    <Button
                        variant="ghost"
                        onClick={() => setShowCreateModal(false)}
                        className="flex-1"
                    >
                        {tr('cancel')}
                    </Button>
                    <Button
                        type="submit"
                        form="create-invoice-form"
                        disabled={creating || (invoiceKind!=='single' && (!target || !target.members.length || !newInvoice.serviceMonth))}
                        className="flex-[2] gap-2 active:scale-95 transition-transform"
                    >
                        {creating ? <Loader2 className="w-4 h-4 animate-spin" /> : <ArrowUpRight className="w-4 h-4" />}
                        {creating ? tr('creating') : tr('issueInvoice')}
                    </Button>
                </DialogFooter>
            </Dialog>

            {/* View Invoice Modal */}
            <Dialog
                open={!!viewingInvoice}
                onOpenChange={(open) => !open && setViewingInvoice(null)}
                size="lg"
            >
                {viewingInvoice && (
                    <>
                        <DialogHeader title={tr('invoiceNumber', {number: viewingInvoice.invoice_number})} />
                        <DialogContent>
                            <div className="space-y-8 print:p-0">
                                {/* Invoice Header with Studio Branding */}
                                <div className="flex items-start gap-4 pb-6 border-b border-border">
                                    <div className="w-14 h-14 rounded-design-group overflow-hidden bg-muted border border-border flex items-center justify-center shrink-0">
                                        {studio?.logo ? (
                                            <img src={studio.logo} alt={tr('studioLogo')} className="w-full h-full object-cover" />
                                        ) : (
                                            <Receipt className="w-7 h-7 text-muted-foreground" />
                                        )}
                                    </div>
                                    <div className="flex-1">
                                        <p className="font-black text-foreground text-lg leading-tight">{studio?.name || tr('studioInvoice')}</p>
                                        {(studio?.address_line1 || studio?.city) && (
                                            <p className="text-xs font-medium text-muted-foreground mt-0.5">
                                                {[studio.address_line1, studio.city, studio.state].filter(Boolean).join(', ')}
                                            </p>
                                        )}
                                        {studio?.email && (
                                            <p className="text-xs font-medium text-muted-foreground">{studio.email}</p>
                                        )}
                                    </div>
                                    <div className="text-right shrink-0">
                                        <p className="text-design-10 font-black text-muted-foreground uppercase tracking-widest">{tr('invoice')}</p>
                                        <p className="font-black text-foreground text-sm tracking-tight">#{viewingInvoice.invoice_number}</p>
                                    </div>
                                </div>

                                <div className="grid grid-cols-2 gap-8">
                                    <div className="space-y-1">
                                        <p className="text-design-10 font-black text-muted-foreground uppercase tracking-widest">{tr('billedTo')}</p>
                                        <p className="text-lg font-black text-foreground leading-tight">
                                            {viewingInvoice.recipient?.name || viewingInvoice.student_name || viewingInvoice.band_name || tr('genericClient')}
                                        </p>
                                        {viewingInvoice.recipient?.street && (
                                            <p className="text-xs text-muted-foreground">{viewingInvoice.recipient.street}</p>
                                        )}
                                        {(viewingInvoice.recipient?.postal_code || viewingInvoice.recipient?.city) && (
                                            <p className="text-xs text-muted-foreground">
                                                {[viewingInvoice.recipient?.postal_code, viewingInvoice.recipient?.city].filter(Boolean).join(' ')}
                                            </p>
                                        )}
                                    </div>
                                    <div className="text-right space-y-1">
                                        <p className="text-design-10 font-black text-muted-foreground uppercase tracking-widest">{tr('dated')}</p>
                                        <p className="text-sm font-bold text-foreground">
                                            {new Date(viewingInvoice.issue_date).toLocaleDateString(locale, { month: 'long', day: 'numeric', year: 'numeric' })}
                                        </p>
                                    </div>
                                </div>

                                {viewingInvoice.student_name && (
                                    <p className="text-sm font-bold text-foreground">
                                        {tr('subjectForStudent', { subject: viewingInvoice.lesson_subject || tr('musicLessons'), name: viewingInvoice.student_name })}
                                    </p>
                                )}
                                <div className="border border-border rounded-design-panel overflow-hidden shadow-design">
                                    {/* Desktop Table */}
                                    <table className="hidden sm:table w-full text-left border-separate border-spacing-0">
                                        <thead className="bg-muted/50">
                                            <tr>
                                                <th className="px-6 py-4 text-design-10 font-black text-muted-foreground uppercase tracking-widest">{tr('description')}</th>
                                                <th className="px-6 py-4 text-design-10 font-black text-muted-foreground uppercase tracking-widest text-center">{tr('qty')}</th>
                                                <th className="px-6 py-4 text-design-10 font-black text-muted-foreground uppercase tracking-widest text-right">{tr('price')}</th>
                                                <th className="px-6 py-4 text-design-10 font-black text-muted-foreground uppercase tracking-widest text-right">{tr('total')}</th>
                                            </tr>
                                        </thead>
                                        <tbody className="divide-y divide-border">
                                            {viewingInvoice.line_items?.map((item, idx) => (
                                                <tr key={idx}>
                                                    <td className="px-6 py-4 text-sm font-bold text-secondary-foreground">{item.description}</td>
                                                    <td className="px-6 py-4 text-sm font-bold text-muted-foreground text-center">{item.quantity}</td>
                                                    <td className="px-6 py-4 text-sm font-bold text-muted-foreground text-right">{money(item.unit_price)}</td>
                                                    <td className="px-6 py-4 text-sm font-black text-foreground text-right">
                                                        {money(item.total_price || (item.quantity * Number(item.unit_price)))}
                                                    </td>
                                                </tr>
                                            ))}
                                        </tbody>
                                    </table>

                                    {/* Mobile List view */}
                                    <div className="sm:hidden divide-y divide-border">
                                        {viewingInvoice.line_items?.map((item, idx) => (
                                            <div key={idx} className="p-4 space-y-2">
                                                <div className="font-bold text-foreground text-sm leading-tight">{item.description}</div>
                                                <div className="flex items-center justify-between text-design-10 font-black uppercase tracking-widest text-muted-foreground">
                                                    <span>{item.quantity} × {money(item.unit_price)}</span>
                                                    <span className="text-foreground">{money(item.total_price || (item.quantity * Number(item.unit_price)))}</span>
                                                </div>
                                            </div>
                                        ))}
                                    </div>
                                </div>

                                <InvoicePaymentDates payments={viewingInvoice.payment_entries}/>
                                <div className="flex justify-between items-center py-6 px-4 bg-muted rounded-design-panel text-foreground shadow-design-raised border border-border">
                                    <div className="space-y-1">
                                        <p className="text-design-10 font-black text-muted-foreground uppercase tracking-widest">{tr(viewingInvoice.payment_status==='credit'?'credit':'totalBalanceDue')}</p>
                                        <div className={`inline-flex items-center gap-2 px-3 py-1 rounded-full text-design-10 font-black uppercase tracking-widest bg-card border border-border`}>
                                            <span className={viewingInvoice.payment_status === 'paid' ? 'text-success' : viewingInvoice.payment_status === 'overdue' ? 'text-error' : 'text-warning'}>
                                                {paymentStatusLabels[viewingInvoice.payment_status] || paymentStatusLabels.cancelled}
                                            </span>
                                        </div>
                                        {viewingInvoice.stripe_transaction_id && (
                                            <p className="text-design-9 font-black text-muted-foreground uppercase tracking-widest mt-1">
                                                {tr('transactionReference', { reference: viewingInvoice.stripe_transaction_id.slice(0, 16) })}
                                            </p>
                                        )}
                                    </div>
                                    <div className="text-right">
                                        <span className="text-4xl font-black tracking-tight">{money(viewingInvoice.payment_remaining)}</span>
                                        
                                    </div>
                                </div>
                            </div>
                        </DialogContent>
                        <DialogFooter className="print:hidden">
                            {isAdmin && viewingInvoice.status !== 'draft' && viewingInvoice.status !== 'cancelled' && (
                                <Button variant="outline" onClick={() => void handleShareInvoice(viewingInvoice)}
                                    title={tr('sharePdfTitle')}>
                                    <Share2 className="w-4 h-4" /> {tr('share')}
                                </Button>
                            )}
                            <Button
                                variant="outline"
                                onClick={() => handleDownloadInvoice(viewingInvoice)}
                                className="flex-1 gap-2"
                            >
                                <Download className="w-4 h-4" />
                                {tr('downloadPDF')}
                            </Button>
                            {isAdmin && viewingInvoice.payment_status !== 'paid' && viewingInvoice.payment_status !== 'cancelled' && viewingInvoice.payment_status !== 'credit' && (
                                <Button
                                    onClick={() => handleMarkPaid(viewingInvoice)}
                                    className="flex-1 gap-2"
                                >
                                    <CheckCircle2 className="w-4 h-4" />
                                    {tr('markPaid')}
                                </Button>
                            )}
                            {isAdmin && viewingInvoice.payment_status === 'paid' && (
                                <Button
                                    onClick={() => handleMarkPending(viewingInvoice)}
                                    variant="outline"
                                    className="flex-1 gap-2"
                                >
                                    <Clock className="w-4 h-4" />
                                    {tr('reversePayment')}
                                </Button>
                            )}
                            {isAdmin && viewingInvoice.status !== 'cancelled' && (
                                <Button
                                    onClick={() => handleSendInvoice(viewingInvoice.id)}
                                    className="flex-1 gap-2"
                                >
                                    <Mail className="w-4 h-4" />
                                    {viewingInvoice.email_sent ? tr('resend') : tr('send')}
                                </Button>
                            )}
                        </DialogFooter>
                    </>
                )}
            </Dialog>
        </div >
    )
}
