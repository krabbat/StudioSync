'use client'

import { useTranslations, useLocale } from 'next-intl'
import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { Bell, CheckCheck, Trash2, Filter, Loader2, ExternalLink } from 'lucide-react'
import { useNotifications, NOTIFICATION_TYPE_META, type Notification } from '@/hooks/useNotifications'
import { Button } from '@/components/ui/button'
import { toast } from 'react-hot-toast'

type FilterType = 'all' | 'unread' | string





export default function NotificationsPage() {
    const tr = useTranslations('NotificationsPage')
    const locale = useLocale()
const TYPE_LABELS: Record<string, string> = {
    welcome: tr('typeWelcome'),
    lesson_scheduled: tr('typeLessonScheduled'),
    lesson_reminder: tr('typeLessonReminder'),
    lesson_cancelled: tr('typeLessonCancelled'),
    new_student: tr('typeNewStudent'),
    new_message: tr('typeNewMessage'),
    payment_received: tr('typePayment'),
    payment_due: tr('typePaymentDue'),
    document_pending: tr('typeDocument'),
    document_signed: tr('typeDocumentSigned'),
    system_update: tr('typeSystem'),
    inventory_request: tr('typeInventory'),
    practice_room_reserved: tr('typeRoomReserved'),
    room_reserved: tr('typeRoomReserved'),
    instructor_request: tr('typeInstructorRequest'),
}

const FILTER_GROUPS: { label: string; value: FilterType }[] = [
    { label: tr('typeAll'), value: 'all' },
    { label: tr('typeUnread'), value: 'unread' },
    { label: tr('typeLessons'), value: 'lesson_scheduled' },
    { label: tr('typeMessages'), value: 'new_message' },
    { label: tr('typePayments'), value: 'payment_received' },
    { label: tr('typeSystem'), value: 'system_update' },
]

    const router = useRouter()
    const { notifications, unreadCount, loading, markRead, markAllRead, clearAll, refetch } = useNotifications()
    const [filter, setFilter] = useState<FilterType>('all')

    const filteredNotifications = notifications.filter((n) => {
        if (filter === 'all') return true
        if (filter === 'unread') return !n.read
        // Group similar types (payment_received + payment_due both under 'payment_received')
        if (filter === 'lesson_scheduled') return n.notification_type.startsWith('lesson_')
        if (filter === 'payment_received') return n.notification_type.startsWith('payment_')
        return n.notification_type === filter
    })

    const handleMarkAllRead = async () => {
        await markAllRead()
        toast.success(tr('markedAll'))
    }

    const handleClearAll = async () => {
        if (!confirm(tr('confirmClear'))) return
        await clearAll()
        toast.success(tr('cleared'))
    }

    const handleClick = async (n: Notification) => {
        if (!n.read) await markRead(n.id)
        if (n.link) router.push(n.link)
    }

    const getTypeMeta = (type: string) =>
        NOTIFICATION_TYPE_META[type] ?? NOTIFICATION_TYPE_META['system_update']

    const formatDate = (iso: string) => {
        const d = new Date(iso)
        return d.toLocaleDateString(locale, { weekday: 'short', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Europe/Berlin' })
    }

    // Group notifications by date (Today, Yesterday, Older)
    const groupByDate = (items: Notification[]) => {
        const now = new Date()
        const today = new Date(now.getFullYear(), now.getMonth(), now.getDate())
        const yesterday = new Date(today.getTime() - 86400000)

        const groups: { label: string; items: Notification[] }[] = [
            { label: tr('typeToday'), items: [] },
            { label: tr('typeYesterday'), items: [] },
            { label: tr('typeOlder'), items: [] },
        ]

        items.forEach((n) => {
            const d = new Date(n.created_at)
            const day = new Date(d.getFullYear(), d.getMonth(), d.getDate())
            if (day >= today) groups[0].items.push(n)
            else if (day >= yesterday) groups[1].items.push(n)
            else groups[2].items.push(n)
        })

        return groups.filter((g) => g.items.length > 0)
    }

    const grouped = groupByDate(filteredNotifications)

    return (
        <div className="max-w-3xl mx-auto px-4 sm:px-6 py-6 space-y-6">
            {/* Page Header */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                    <h1 className="workspace-title flex items-center gap-3">
                        <div className="w-10 h-10 bg-primary/10 rounded-design-control flex items-center justify-center">
                            <Bell className="w-5 h-5 text-primary-text" />
                        </div>
                        {tr('title')}
                        {unreadCount > 0 && (
                            <span className="bg-error text-error-foreground text-xs font-black px-2 py-0.5 rounded-full">
                                {tr('unreadCount', {count: unreadCount})}
                            </span>
                        )}
                    </h1>
                    <p className="text-sm text-muted-foreground mt-1">{tr('stayUpToDateWithYourStudioActivity')}</p>
                </div>

                {/* Actions */}
                <div className="flex gap-2">
                    {unreadCount > 0 && (
                        <Button
                            variant="outline"
                            size="sm"
                            onClick={handleMarkAllRead}
                            className="gap-2 text-xs"
                        >
                            <CheckCheck className="w-4 h-4" />
                            {tr('markAllRead')}
                        </Button>
                    )}
                    {notifications.length > 0 && (
                        <Button
                            variant="outline"
                            size="sm"
                            onClick={handleClearAll}
                            className="gap-2 text-xs text-error hover:bg-error-soft hover:border-error/30 hover:text-error"
                        >
                            <Trash2 className="w-4 h-4" />
                            {tr('clearAll')}
                        </Button>
                    )}
                </div>
            </div>

            {/* Filter Tabs */}
            <div className="flex gap-2 overflow-x-auto pb-1 scrollbar-hide">
                {FILTER_GROUPS.map((f) => (
                    <button
                        key={f.value}
                        onClick={() => setFilter(f.value)}
                        className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold whitespace-nowrap transition-colors border ${
                            filter === f.value
                                ? 'bg-primary text-primary-foreground border-primary shadow-design'
                                : 'bg-card text-secondary-foreground border-border hover:border-input hover:text-foreground'
                        }`}
                    >
                        {f.label}
                        {f.value === 'unread' && unreadCount > 0 && (
                            <span className={`text-design-10 font-black px-1 rounded ${filter === 'unread' ? 'bg-card/20' : 'bg-error-soft text-error'}`}>
                                {unreadCount}
                            </span>
                        )}
                    </button>
                ))}
            </div>

            {/* Notification List */}
            {loading ? (
                <div className="flex flex-col items-center justify-center py-20 gap-4">
                    <Loader2 className="w-8 h-8 text-primary-text animate-spin" />
                    <p className="text-sm text-muted-foreground font-medium">{tr('loadingNotifications')}</p>
                </div>
            ) : grouped.length === 0 ? (
                <div className="bg-card border border-border rounded-design-group p-16 text-center">
                    <div className="w-16 h-16 bg-muted rounded-design-group flex items-center justify-center mx-auto mb-4 text-3xl">
                        🔔
                    </div>
                    <h3 className="text-lg font-bold text-foreground mb-1">
                        {filter === 'unread' ? tr('allCaughtUp') : tr('noNotifications')}
                    </h3>
                    <p className="text-sm text-muted-foreground">
                        {filter === 'unread'
                            ? tr('noUnread')
                            : filter === 'all'
                            ? tr('emptyAll')
                            : tr('emptyCategory')}
                    </p>
                </div>
            ) : (
                <div className="space-y-6">
                    {grouped.map((group) => (
                        <div key={group.label}>
                            {/* Date header */}
                            <div className="flex items-center gap-3 mb-3">
                                <span className="text-xs font-bold text-muted-foreground uppercase tracking-widest">{group.label}</span>
                                <div className="flex-1 h-px bg-muted" />
                            </div>

                            {/* Notification cards */}
                            <div className="space-y-2">
                                {group.items.map((n) => {
                                    const meta = getTypeMeta(n.notification_type)
                                    const typeLabel = TYPE_LABELS[n.notification_type] ?? n.notification_type

                                    return (
                                        <div
                                            key={n.id}
                                            onClick={() => handleClick(n)}
                                            className={`
                                                group relative flex gap-4 p-4 rounded-design-control border transition-all cursor-pointer
                                                ${!n.read
                                                    ? 'bg-information-soft/40 border-information/30 hover:bg-information-soft/70 hover:border-information/30'
                                                    : 'bg-card border-border hover:border-border hover:bg-accent/50'
                                                }
                                            `}
                                        >
                                            {/* Unread indicator */}
                                            {!n.read && (
                                                <span className="absolute top-4 right-4 w-2 h-2 bg-information rounded-full" />
                                            )}

                                            {/* Icon */}
                                            <div className={`w-10 h-10 rounded-design-control flex items-center justify-center flex-shrink-0 text-lg ${meta.color}`}>
                                                {meta.emoji}
                                            </div>

                                            {/* Content */}
                                            <div className="flex-1 min-w-0 pr-4">
                                                <div className="flex items-start justify-between gap-2 flex-wrap">
                                                    <div className="flex items-center gap-2 flex-wrap">
                                                        <p className={`text-sm leading-snug ${!n.read ? 'font-bold text-foreground' : 'font-semibold text-foreground'}`}>
                                                            {n.title}
                                                        </p>
                                                        <span className={`text-design-9 font-black uppercase tracking-widest px-2 py-0.5 rounded-full ${meta.color}`}>
                                                            {typeLabel}
                                                        </span>
                                                    </div>
                                                </div>
                                                <p className="text-sm text-secondary-foreground mt-1 leading-relaxed">{n.message}</p>
                                                <div className="flex items-center gap-3 mt-2">
                                                    <span className="text-design-11 text-muted-foreground font-medium">{n.time_ago}</span>
                                                    <span className="text-design-11 text-muted-foreground">•</span>
                                                    <span className="text-design-11 text-muted-foreground">{formatDate(n.created_at)}</span>
                                                    {n.link && (
                                                        <span className="text-design-11 text-primary-text font-semibold flex items-center gap-0.5 group-hover:underline">
                                                            {tr('view')} <ExternalLink className="w-3 h-3" />
                                                        </span>
                                                    )}
                                                </div>
                                            </div>
                                        </div>
                                    )
                                })}
                            </div>
                        </div>
                    ))}
                </div>
            )}

            {/* Footer summary */}
            {!loading && notifications.length > 0 && (
                <p className="text-center text-xs text-muted-foreground pb-4">
                    {tr('showingCount', {count: filteredNotifications.length})}
                    {filter !== 'all' && ` · ${filter === 'unread' ? tr('unreadOnly') : FILTER_GROUPS.find(f => f.value === filter)?.label ?? filter}`}
                </p>
            )}
        </div>
    )
}
