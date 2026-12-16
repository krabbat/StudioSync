'use client'

import { useEffect, useState, useCallback } from 'react'
import { useTranslations } from 'next-intl'
import { ClearSearchButton } from '@/components/ui/search-input'
import { useFeatureFlags } from '@/hooks/useFeatureFlags'
import { useUser } from '@/contexts/UserContext'
import { useRouter } from 'next/navigation'
import { Command } from 'cmdk'
import { motion, AnimatePresence } from 'framer-motion'
import {
  Search,
  Home,
  Users,
  Calendar,
  DollarSign,
  Library,
  MessageCircle,
  Settings,
  LogOut,
  GraduationCap,
  FileText,
  BarChart,
  Music
} from 'lucide-react'

interface CommandItem {
  id: string
  title: string
  subtitle?: string
  icon: any
  action: () => void
  keywords?: string[]
}

export function CommandPalette() {
  const tr = useTranslations('CommandPalette')
  const router = useRouter()
  const { flags } = useFeatureFlags()
  const { currentUser } = useUser()
  const familyT = useTranslations('FamilyAccess')
  const [open, setOpen] = useState(false)
  const [search, setSearch] = useState('')

  // Toggle command palette with Cmd+K / Ctrl+K
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (e.key === 'k' && (e.metaKey || e.ctrlKey)) {
        e.preventDefault()
        setOpen((open) => !open)
      }
    }

    document.addEventListener('keydown', down)
    return () => document.removeEventListener('keydown', down)
  }, [])

  const navigate = useCallback((path: string) => {
    setOpen(false)
    router.push(path)
    setSearch('')
  }, [router])

  const commands: CommandItem[] = [
    // Dashboard
    {
      id: 'dashboard',
      title: tr('item0Title'),
      subtitle: tr('item0Subtitle'),
      icon: Home,
      action: () => navigate('/dashboard/overview'),
      keywords: ['home', 'overview']
    },

    // Students
    {
      id: 'students',
      title: tr('item1Title'),
      subtitle: tr('item1Subtitle'),
      icon: GraduationCap,
      action: () => navigate('/dashboard/students'),
      keywords: ['pupils', 'learners']
    },
    {
      id: 'add-student',
      title: tr('item2Title'),
      subtitle: tr('item2Subtitle'),
      icon: Users,
      action: () => navigate('/dashboard/students?action=new'),
      keywords: ['create', 'new', 'register']
    },

    // Teachers
    {
      id: 'teachers',
      title: tr('item3Title'),
      subtitle: tr('item3Subtitle'),
      icon: Users,
      action: () => navigate('/dashboard/teachers'),
      keywords: ['instructors', 'staff']
    },

    // Schedule
    {
      id: 'schedule',
      title: tr('item4Title'),
      subtitle: tr('item4Subtitle'),
      icon: Calendar,
      action: () => navigate('/dashboard/schedule'),
      keywords: ['calendar', 'timetable', 'appointments']
    },
    {
      id: 'lessons',
      title: tr('item5Title'),
      subtitle: tr('item5Subtitle'),
      icon: Music,
      action: () => navigate('/dashboard/lessons'),
      keywords: ['classes', 'sessions']
    },

    // Billing
    {
      id: 'billing',
      title: tr('item6Title'),
      subtitle: tr('item6Subtitle'),
      icon: DollarSign,
      action: () => navigate('/dashboard/billing'),
      keywords: ['invoices', 'payments', 'money', 'finance']
    },

    // Resources
    {
      id: 'resources',
      title: tr('item7Title'),
      subtitle: tr('item7Subtitle'),
      icon: Library,
      action: () => navigate('/dashboard/resources'),
      keywords: ['files', 'documents', 'materials', 'library']
    },

    // Inventory
    {
      id: 'inventory',
      title: tr('item8Title'),
      subtitle: tr('item8Subtitle'),
      icon: FileText,
      action: () => navigate('/dashboard/inventory'),
      keywords: ['equipment', 'instruments', 'items']
    },

    // Messages
    {
      id: 'messages',
      title: tr('item9Title'),
      subtitle: tr('item9Subtitle'),
      icon: MessageCircle,
      action: () => navigate('/dashboard/messages'),
      keywords: ['chat', 'communications', 'inbox']
    },

    // Reports
    {
      id: 'reports',
      title: tr('item10Title'),
      subtitle: tr('item10Subtitle'),
      icon: BarChart,
      action: () => navigate('/dashboard/reports'),
      keywords: ['analytics', 'stats', 'insights', 'data']
    },

    // Settings
    {
      id: 'settings',
      title: tr('item11Title'),
      subtitle: tr('item11Subtitle'),
      icon: Settings,
      action: () => navigate('/dashboard/settings'),
      keywords: ['preferences', 'config', 'configuration']
    },

    // Logout
    {
      id: 'logout',
      title: tr('item12Title'),
      subtitle: tr('item12Subtitle'),
      icon: LogOut,
      action: () => {
        localStorage.removeItem('accessToken')
        localStorage.removeItem('refreshToken')
        navigate('/login')
      },
      keywords: ['sign out', 'exit']
    }
  ]

  const scopedCommands = currentUser?.role === 'parent' ? commands.filter(c =>
    ['dashboard', 'students', 'schedule', 'lessons', 'billing', 'resources', 'messages', 'logout'].includes(c.id)
  ).map(c => {
    const routes: Record<string, string> = {students:'/dashboard/family', schedule:'/dashboard/family/calendar', lessons:'/dashboard/family/lessons', billing:'/dashboard/family/invoices', resources:'/dashboard/family/materials', messages:'/dashboard/family/mail'}
    return routes[c.id] ? {...c, ...(c.id === 'students' ? {title: familyT('family'), subtitle: undefined} : {}), action: () => navigate(routes[c.id])} : c
  }) : commands
  const visibleCommands = scopedCommands.filter(command => {
    const featureByCommand: Record<string, boolean> = {
      billing: flags.billing_enabled,
      resources: flags.resources_enabled,
      inventory: flags.inventory_enabled,
      messages: flags.messaging_enabled,
      reports: flags.analytics_enabled,
      teachers: flags.teachers_enabled,
    }
    return featureByCommand[command.id] !== false
  })

  return (
    <AnimatePresence>
      {open && (
        <>
          {/* Backdrop */}
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => setOpen(false)}
            className="fixed inset-0 bg-black/50 backdrop-blur-sm z-50"
          />

          {/* Command Palette */}
          <div className="fixed inset-0 z-50 flex items-start justify-center pt-[15vh] px-4">
            <motion.div
              initial={{ opacity: 0, scale: 0.95, y: -20 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: -20 }}
              transition={{ duration: 0.2 }}
              className="w-full max-w-2xl"
            >
              <Command
                className="rounded-design-group border border-border bg-card shadow-design-raised overflow-hidden"
                shouldFilter={true}
              >
                {/* Search Input */}
                <div className="flex items-center border-b border-border px-4">
                  <Search className="w-5 h-5 text-muted-foreground mr-3" />
                  <Command.Input
                    value={search}
                    onValueChange={setSearch}
                    placeholder={tr('search')}
                    className="flex-1 bg-transparent border-none outline-none py-4 text-foreground placeholder:text-muted-foreground text-sm"
                    autoFocus
                  />
                  {!!search && <ClearSearchButton onClear={()=>setSearch('')}/>}
                  <kbd className="hidden sm:inline-block px-2 py-1 text-xs font-semibold text-muted-foreground bg-muted rounded">
                    ESC
                  </kbd>
                </div>

                <Command.List className="max-h-96 overflow-y-auto p-2">
                  <Command.Empty className="py-12 text-center text-sm text-muted-foreground">
                    {tr('noResults')}
                  </Command.Empty>

                  {/* Navigation Section */}
                  <Command.Group heading={tr('navigation')} className="text-xs font-semibold text-muted-foreground px-2 py-2">
                    {visibleCommands.filter(cmd => ['dashboard', 'students', 'teachers', 'schedule', 'lessons'].includes(cmd.id)).map((item) => (
                      <Command.Item
                        key={item.id}
                        value={`${item.title} ${item.subtitle} ${item.keywords?.join(' ')}`}
                        onSelect={() => item.action()}
                        className="flex items-center gap-3 px-3 py-3 rounded-design-control cursor-pointer text-secondary-foreground hover:bg-accent hover:text-accent-foreground aria-selected:bg-accent aria-selected:text-accent-foreground transition-colors mb-1"
                      >
                        <div className="w-8 h-8 rounded-design-control bg-muted flex items-center justify-center flex-shrink-0">
                          <item.icon className="w-4 h-4" />
                        </div>
                        <div className="flex-1 min-w-0">
                          <div className="text-sm font-medium truncate">{item.title}</div>
                          {item.subtitle && (
                            <div className="text-xs text-muted-foreground truncate">{item.subtitle}</div>
                          )}
                        </div>
                      </Command.Item>
                    ))}
                  </Command.Group>

                  {/* Management Section */}
                  <Command.Group heading={tr('management')} className="text-xs font-semibold text-muted-foreground px-2 py-2 mt-2">
                    {visibleCommands.filter(cmd => ['billing', 'resources', 'inventory', 'messages'].includes(cmd.id)).map((item) => (
                      <Command.Item
                        key={item.id}
                        value={`${item.title} ${item.subtitle} ${item.keywords?.join(' ')}`}
                        onSelect={() => item.action()}
                        className="flex items-center gap-3 px-3 py-3 rounded-design-control cursor-pointer text-secondary-foreground hover:bg-accent hover:text-accent-foreground aria-selected:bg-accent aria-selected:text-accent-foreground transition-colors mb-1"
                      >
                        <div className="w-8 h-8 rounded-design-control bg-muted flex items-center justify-center flex-shrink-0">
                          <item.icon className="w-4 h-4" />
                        </div>
                        <div className="flex-1 min-w-0">
                          <div className="text-sm font-medium truncate">{item.title}</div>
                          {item.subtitle && (
                            <div className="text-xs text-muted-foreground truncate">{item.subtitle}</div>
                          )}
                        </div>
                      </Command.Item>
                    ))}
                  </Command.Group>

                  {/* Actions Section */}
                  <Command.Group heading={tr('actions')} className="text-xs font-semibold text-muted-foreground px-2 py-2 mt-2">
                    {visibleCommands.filter(cmd => ['add-student', 'reports', 'settings', 'logout'].includes(cmd.id)).map((item) => (
                      <Command.Item
                        key={item.id}
                        value={`${item.title} ${item.subtitle} ${item.keywords?.join(' ')}`}
                        onSelect={() => item.action()}
                        className="flex items-center gap-3 px-3 py-3 rounded-design-control cursor-pointer text-secondary-foreground hover:bg-accent hover:text-accent-foreground aria-selected:bg-accent aria-selected:text-accent-foreground transition-colors mb-1"
                      >
                        <div className="w-8 h-8 rounded-design-control bg-muted flex items-center justify-center flex-shrink-0">
                          <item.icon className="w-4 h-4" />
                        </div>
                        <div className="flex-1 min-w-0">
                          <div className="text-sm font-medium truncate">{item.title}</div>
                          {item.subtitle && (
                            <div className="text-xs text-muted-foreground truncate">{item.subtitle}</div>
                          )}
                        </div>
                      </Command.Item>
                    ))}
                  </Command.Group>
                </Command.List>

                {/* Footer */}
                <div className="border-t border-border px-4 py-3 bg-muted">
                  <div className="flex items-center justify-between text-xs text-muted-foreground">
                    <div className="flex items-center gap-4">
                      <div className="flex items-center gap-1">
                        <kbd className="px-1.5 py-0.5 bg-card border border-input rounded text-xs font-mono">↑↓</kbd>
                        <span>{tr('navigate')}</span>
                      </div>
                      <div className="flex items-center gap-1">
                        <kbd className="px-1.5 py-0.5 bg-card border border-input rounded text-xs font-mono">↵</kbd>
                        <span>{tr('select')}</span>
                      </div>
                      <div className="flex items-center gap-1">
                        <kbd className="px-1.5 py-0.5 bg-card border border-input rounded text-xs font-mono">ESC</kbd>
                        <span>{tr('close')}</span>
                      </div>
                    </div>
                    <div className="hidden sm:block">{tr('press')} <kbd className="px-1.5 py-0.5 bg-card border border-input rounded text-xs font-mono">⌘K</kbd> {tr('toToggle')}</div>
                  </div>
                </div>
              </Command>
            </motion.div>
          </div>
        </>
      )}
    </AnimatePresence>
  )
}
