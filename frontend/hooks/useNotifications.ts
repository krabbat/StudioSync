// This hook is a thin wrapper around NotificationsContext.
// The actual WebSocket + polling logic lives in NotificationsProvider
// (contexts/NotificationsContext.tsx) to ensure a single connection.
import { useNotificationsContext, type Notification } from '@/contexts/NotificationsContext'
import { useLocale } from 'next-intl'
import { useMemo } from 'react'

export type { Notification }

export function useNotifications(_pollInterval?: number) {
    const context = useNotificationsContext()
    const locale = useLocale() === 'en' ? 'en' : 'de'
    const notifications = useMemo(() => context.notifications.map(notification => {
        const localized = notification.localized?.[locale]
        return localized ? { ...notification, ...localized } : notification
    }), [context.notifications, locale])
    return { ...context, notifications }
}

// Map notification_type to a human-readable icon label used by consumers
export const NOTIFICATION_TYPE_META: Record<string, { emoji: string; color: string }> = {
    welcome: { emoji: '👋', color: 'bg-category-violet-soft text-category-violet' },
    lesson_scheduled: { emoji: '📅', color: 'bg-information-soft text-information' },
    lesson_reminder: { emoji: '⏰', color: 'bg-warning-soft text-warning' },
    lesson_cancelled: { emoji: '❌', color: 'bg-error-soft text-error' },
    new_student: { emoji: '🎓', color: 'bg-success-soft text-success' },
    new_message: { emoji: '💬', color: 'bg-information-soft text-information' },
    payment_received: { emoji: '💰', color: 'bg-success-soft text-success' },
    payment_due: { emoji: '🧾', color: 'bg-warning-soft text-warning' },
    document_pending: { emoji: '📋', color: 'bg-warning-soft text-warning' },
    document_signed: { emoji: '✅', color: 'bg-category-teal-soft text-category-teal' },
    system_update: { emoji: '🔔', color: 'bg-muted text-muted-foreground' },
    inventory_request: { emoji: '📦', color: 'bg-category-cyan-soft text-category-cyan' },
    practice_room_reserved: { emoji: '🎸', color: 'bg-category-pink-soft text-category-pink' },
    room_reserved: { emoji: '🎸', color: 'bg-category-pink-soft text-category-pink' },
    instructor_request: { emoji: '🎓', color: 'bg-success-soft text-success' },
}
