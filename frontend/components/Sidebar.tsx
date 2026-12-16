'use client'

import { useEffect, useRef } from 'react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useUser, UserRole } from '@/contexts/UserContext'
import { useFeatureFlags } from '@/hooks/useFeatureFlags'
import { FeatureFlags } from '@/types/setup'
import {
    LayoutDashboard,
    Users,
    UserCheck,
    Calendar,
    BookOpen,
    CreditCard,
    Library,
    MessageSquare,
    Bell,
    Target,
    BarChart3,
    Settings,
    Building2,
    UserCog,
    UserRound,
    Package,
    FileText,
    Music,
    PanelLeftClose,
    PanelLeftOpen,
    MapPin,
} from 'lucide-react'
import { useNotifications } from '@/hooks/useNotifications'
import { useTranslations } from 'next-intl'

// ─── Design tokens ───────────────────────────────────────────────────────────
const S = {
    bg: 'var(--dashboard-sidebar-background)',
    border: 'var(--dashboard-sidebar-border)',
    amber: 'var(--dashboard-sidebar-accent)',
    amberBg: 'var(--dashboard-sidebar-accent-soft)',
    text: 'var(--dashboard-sidebar-text)',
    muted: 'var(--dashboard-sidebar-muted)',
    hoverBg: 'var(--dashboard-sidebar-hover)',
    badgeBg: 'var(--dashboard-sidebar-badge)',
} as const

interface SidebarItem {
    name: string
    href: string
    icon: any
    badge?: string | number
    roles?: UserRole[]
    featureFlag?: keyof FeatureFlags
}

interface SidebarSection {
    title?: string
    items: SidebarItem[]
    roles?: UserRole[]
}

interface SidebarProps {
    isOpen: boolean
    onClose: () => void
    onOpen: () => void
}

export default function Sidebar({ isOpen, onClose, onOpen }: SidebarProps) {
    const t = useTranslations('Sidebar')
    const familyT = useTranslations('FamilyAccess')
    const pathname = usePathname()
    const { currentUser } = useUser()
    const { flags } = useFeatureFlags()
    const { unreadCount } = useNotifications(60000)
    const sidebarRef = useRef<HTMLElement>(null)
    const sidebarHeaderRef = useRef<HTMLDivElement>(null)

    // Match only the sidebar's internal header to the existing main header.
    // Do not change the main header, app shell, scroll containers or viewport.
    useEffect(() => {
        const mainHeader = document.querySelector<HTMLElement>('.dashboard-content-column > header')
        const railHeader = sidebarHeaderRef.current
        if (!mainHeader || !railHeader) return

        const align = () => {
            const height = mainHeader.getBoundingClientRect().height
            if (height <= 0) return
            const size = height + 'px'
            railHeader.style.height = size
            railHeader.style.flexBasis = size
        }
        align()
        if (typeof ResizeObserver === 'undefined') {
            window.addEventListener('resize', align)
            return () => window.removeEventListener('resize', align)
        }
        const observer = new ResizeObserver(align)
        observer.observe(mainHeader)
        return () => observer.disconnect()
    }, [pathname])

    useEffect(() => {
        onClose()
    }, [pathname, onClose])

    // The rail always remains mounted; avoid scroll locking, backdrops, and
    // mounting animations that formerly caused the content pane to flicker.
    useEffect(() => {
        if (!isOpen) return
        const closeOutside = (event: PointerEvent) => {
            if (event.target instanceof Node && !sidebarRef.current?.contains(event.target)) onClose()
        }
        document.addEventListener('pointerdown', closeOutside)
        return () => document.removeEventListener('pointerdown', closeOutside)
    }, [isOpen, onClose])

    useEffect(() => {
        const handleEscape = (e: KeyboardEvent) => {
            if (e.key === 'Escape' && isOpen) onClose()
        }
        window.addEventListener('keydown', handleEscape)
        return () => window.removeEventListener('keydown', handleEscape)
    }, [isOpen, onClose])

    // The student menu follows the learning workflow independently of the staff menu.
    const studentSections: SidebarSection[] = [
        {
            title: t('overview'),
            items: [
                { name: t('studio'), href: '/dashboard/studios', icon: Building2 },
                { name: t('dashboard'), href: '/dashboard/overview', icon: LayoutDashboard },
            ],
        },
        {
            title: t('management'),
            items: [
                { name: t('studentProfile'), href: '/dashboard/my-account', icon: UserRound },
                ...(currentUser?.family_access ? [{ name: familyT('family'), href: '/dashboard/family', icon: Users }] : []),
                { name: t('lessonBoard'), href: '/dashboard/goals', icon: Target, featureFlag: 'goals_enabled' },
                { name: t('studentCalendar'), href: '/dashboard/schedule', icon: Calendar },
                { name: t('studentLessonOverview'), href: '/dashboard/lessons', icon: BookOpen },
                { name: t('studentInvoices'), href: '/dashboard/billing', icon: CreditCard, featureFlag: 'billing_enabled' },
            ],
        },
        {
            title: t('tools'),
            items: [
                { name: t('resources'), href: '/dashboard/resources', icon: Library, featureFlag: 'resources_enabled' },
                { name: t('studentMailClient'), href: '/dashboard/messages', icon: MessageSquare, featureFlag: 'messaging_enabled' },
                { name: t('notifications'), href: '/dashboard/notifications', icon: Bell, badge: unreadCount > 0 ? unreadCount : undefined },
            ],
        },
    ]

    const familySections: SidebarSection[] = [
        {
            title: t('overview'),
            items: [
                { name: t('studio'), href: '/dashboard/studios', icon: Building2 },
                { name: t('dashboard'), href: '/dashboard/overview', icon: LayoutDashboard },
            ],
        },
        {
            title: t('management'),
            items: [
                { name: familyT('family'), href: '/dashboard/family', icon: Users },
                { name: t('lessonBoard'), href: '/dashboard/family/board', icon: Target, featureFlag: 'goals_enabled' },
                { name: t('studentCalendar'), href: '/dashboard/family/calendar', icon: Calendar },
                { name: t('studentLessonOverview'), href: '/dashboard/family/lessons', icon: BookOpen },
                { name: t('studentInvoices'), href: '/dashboard/family/invoices', icon: CreditCard, featureFlag: 'billing_enabled' },
            ],
        },
        {
            title: t('tools'),
            items: [
                { name: t('resources'), href: '/dashboard/family/materials', icon: Library, featureFlag: 'resources_enabled' },
                { name: t('studentMailClient'), href: '/dashboard/family/mail', icon: MessageSquare, featureFlag: 'messaging_enabled' },
                { name: t('notifications'), href: '/dashboard/notifications', icon: Bell, badge: unreadCount > 0 ? unreadCount : undefined },
            ],
        },
    ]
    const sections: SidebarSection[] = currentUser?.role === 'parent' ? familySections : currentUser?.role === 'student' ? studentSections : [
        {
            title: t('overview'),
            items: [
                { name: t('studio'), href: '/dashboard/studios', icon: Building2, roles: ['admin', 'teacher', 'student'] },
                { name: t('dashboard'), href: '/dashboard/overview', icon: LayoutDashboard, roles: ['admin', 'teacher', 'student'] },
                { name: t('myAccount'), href: '/dashboard/my-account', icon: UserRound, roles: ['student'] },
                ...(currentUser?.family_access || currentUser?.role==='parent' ? [{name:familyT('portal'),href:'/dashboard/family',icon:Users,roles:['student','parent'] as UserRole[]}] : []),
            ],
        },
        {
            title: t('management'),
            items: [
                { name: t('students'), href: '/dashboard/students', icon: Users, roles: ['admin', 'teacher'] },
                { name: t(currentUser?.role === 'student' ? 'lessonNotebook' : 'lessonBoard'), href: '/dashboard/goals', icon: Target, roles: ['admin', 'teacher', 'student'], ...(currentUser?.role === 'admin' ? {} : {featureFlag: 'goals_enabled' as const}) },
                { name: t('bands'), href: '/dashboard/bands', icon: Music, roles: ['admin', 'teacher', 'student'], featureFlag: 'bands_enabled' },
                { name: t('gigs'), href: '/dashboard/gigs', icon: MapPin, roles: ['admin', 'teacher', 'student'], featureFlag: 'gigs_enabled' },
                { name: t('instructors'), href: '/dashboard/teachers', icon: UserCheck, roles: ['admin'], featureFlag: 'teachers_enabled' },
                { name: t('schedule'), href: '/dashboard/schedule', icon: Calendar, roles: ['admin', 'teacher', 'student'] },
                { name: t('lessons'), href: '/dashboard/lessons', icon: BookOpen, roles: ['admin', 'teacher', 'student'] },
                { name: t('billing'), href: '/dashboard/billing', icon: CreditCard, roles: ['admin', 'teacher', 'student'], featureFlag: 'billing_enabled' },
            ],
        },
        {
            title: t('tools'),
            items: [
                { name: t('resources'), href: '/dashboard/resources', icon: Library, roles: ['admin', 'teacher', 'student'], featureFlag: 'resources_enabled' },
                { name: t('messages'), href: '/dashboard/messages', icon: MessageSquare, roles: ['admin', 'teacher', 'student'], featureFlag: 'messaging_enabled' },
                { name: t('notifications'), href: '/dashboard/notifications', icon: Bell, badge: unreadCount > 0 ? unreadCount : undefined, roles: ['admin', 'teacher', 'student'] },
                { name: t('inventory'), href: '/dashboard/inventory', icon: Package, roles: ['admin', 'teacher'], featureFlag: 'inventory_enabled' },
                { name: t('reports'), href: '/dashboard/reports', icon: BarChart3, roles: ['admin'], featureFlag: 'analytics_enabled' },
            ],
        },
        {
            title: t('admin'),
            roles: ['admin'],
            items: [
                { name: t('users'), href: '/dashboard/users', icon: UserCog, roles: ['admin'] },
                { name: t('settings'), href: '/dashboard/settings', icon: Settings, roles: ['admin'] },
            ],
        },
        {
            title: t('help'),
            items: [
                { name: t('documentation'), href: '/docs', icon: FileText, roles: ['admin', 'teacher', 'student'], featureFlag: 'documentation_enabled' },
            ],
        },
    ]

    const isActive = (href: string) => {
        if (href === '/dashboard' || href === '/dashboard/family') return pathname === href
        if ((href === '/dashboard/goals' || href === '/dashboard/family/board') && pathname?.startsWith('/dashboard/teaching-concept')) return true
        return pathname === href || (pathname?.startsWith(href + '/') ?? false)
    }


    const toggleNavigation = () => {
        if (isOpen) onClose()
        else onOpen()
    }

    return (
        <aside
            ref={sidebarRef}
            className={`studiosync-sidebar ${isOpen ? 'is-expanded' : 'is-collapsed'}`}
            aria-label={t('mainNavigation')}
            style={{ backgroundColor: S.bg }}
        >
            <div ref={sidebarHeaderRef} className="studiosync-sidebar-header">
                <button
                    type="button"
                    className="studiosync-sidebar-toggle"
                    onClick={toggleNavigation}
                    title={isOpen ? t('collapseMenu') : t('expandMenu')}
                    aria-label={isOpen ? t('collapseStudioSyncMenu') : t('expandStudioSyncMenu')}
                    aria-expanded={isOpen}
                >
                    {isOpen ? <PanelLeftClose size={21} /> : <PanelLeftOpen size={21} />}
                </button>
                <span className="studiosync-sidebar-label studiosync-sidebar-brand">StudioSync</span>
            </div>

            <nav className="studiosync-sidebar-nav" aria-label={t('mainMenu')}>
                {sections.map((section, sectionIdx) => {
                    if (section.roles && (!currentUser || !section.roles.includes(currentUser.role))) return null
                    const items = section.items.filter((item) => {
                        if (item.roles && (!currentUser || !item.roles.includes(currentUser.role))) return false
                        return !item.featureFlag || flags[item.featureFlag]
                    })
                    if (items.length === 0) return null

                    return (
                        <div className="studiosync-sidebar-section" key={sectionIdx}>
                            {section.title && (
                                <div className="studiosync-sidebar-section-title studiosync-sidebar-label">
                                    {section.title}
                                </div>
                            )}
                            {items.map((item) => {
                                const active = isActive(item.href)
                                const Icon = item.icon
                                const content = (
                                    <>
                                        <span className="studiosync-sidebar-icon">
                                            <Icon size={19} style={{ color: active ? S.amber : S.muted }} />
                                        </span>
                                        <span className="studiosync-sidebar-label studiosync-sidebar-item-name">{item.name}</span>
                                        {item.badge !== undefined && (
                                            <span className="studiosync-sidebar-label studiosync-sidebar-badge">{item.badge}</span>
                                        )}
                                    </>
                                )
                                return item.href.startsWith('http') ? (
                                    <a key={item.href} href={item.href} target="_blank" rel="noopener noreferrer"
                                        title={!isOpen ? item.name : undefined}
                                        className={`studiosync-sidebar-item ${active ? 'is-active' : ''}`}>
                                        {content}
                                    </a>
                                ) : (
                                    <Link key={item.href} href={item.href}
                                        onClick={onClose}
                                        title={!isOpen ? item.name : undefined}
                                        aria-current={active ? 'page' : undefined}
                                        className={`studiosync-sidebar-item ${active ? 'is-active' : ''}`}>
                                        {content}
                                    </Link>
                                )
                            })}
                        </div>
                    )
                })}
            </nav>
        </aside>
    )
}
