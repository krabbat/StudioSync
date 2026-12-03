import type { CSSProperties } from 'react'
import { Bell, CalendarDays, Gauge, Search, Users } from 'lucide-react'
import { useTranslations } from 'next-intl'
import type { PersonalDesign } from '@/lib/designPreferences'
import { designLayoutVariables, designVariables } from '@/lib/designTemplates'
import { Button } from '@/components/ui/button'
import { StatusBadge } from '@/components/ui/status-badge'
import { FilterGroup, PageHeading, StatTile, WorkspaceInput, WorkspacePanel, WorkspaceTable } from '@/components/ui/workspace'

export default function DesignPreview({ design }: { design: PersonalDesign }) {
    const t = useTranslations('DesignEditor')
    const style = {
        ...designVariables(design.colors, design.base),
        ...designLayoutVariables(design.layout, design.base),
        colorScheme: design.base,
    } as CSSProperties

    return (
        <section aria-label={t('preview')} className="workspace-panel min-w-0 overflow-hidden bg-background text-foreground" style={style}>
            <div className="flex items-center justify-between gap-2 border-b px-3 py-2" style={{
                backgroundColor: 'var(--dashboard-header-background)',
                borderColor: 'var(--dashboard-header-border)',
                color: 'var(--dashboard-header-text)',
            }}>
                <span className="font-bold">{t('preview')}</span>
                <Bell className="size-4" style={{ color: 'var(--dashboard-header-muted)' }} aria-hidden="true" />
            </div>
            <div className="flex min-w-0">
                <div className="flex shrink-0 flex-col gap-2 p-1" style={{
                    backgroundColor: 'var(--dashboard-sidebar-background)',
                    color: 'var(--dashboard-sidebar-text)',
                }} aria-hidden="true">
                    <Gauge className="m-2 size-4" />
                    <div className="rounded-design-control p-2" style={{ backgroundColor: 'var(--dashboard-sidebar-accent-soft)', color: 'var(--dashboard-sidebar-accent)' }}>
                        <CalendarDays className="size-4" />
                    </div>
                    <Users className="m-2 size-4" />
                </div>
                <div className="workspace-inset workspace-stack min-w-0 flex-1">
                    <PageHeading title={t('sampleHeading')} />
                    <div className="flex flex-wrap gap-2">
                        <Button type="button" size="sm" onClick={event => event.currentTarget.blur()}>{t('sampleAction')}</Button>
                        <Button type="button" size="sm" variant="outline" onClick={event => event.currentTarget.blur()}>{t('sampleSecondary')}</Button>
                    </div>
                    <FilterGroup className="justify-center">
                        <span className="workspace-filter inline-flex items-center bg-accent text-accent-foreground">{t('sampleAll')}</span>
                        <span className="workspace-filter inline-flex items-center">{t('samplePlanned')}</span>
                    </FilterGroup>
                    <StatTile label={t('samplePlanned')} value={3} icon={<CalendarDays className="size-4" aria-hidden="true" />} />
                    <label className="flex items-center gap-2">
                        <Search className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                        <WorkspaceInput className="w-full" aria-label={t('sampleSearch')} placeholder={t('sampleSearch')} />
                    </label>
                    <WorkspacePanel className="overflow-hidden">
                        <WorkspaceTable>
                            <thead><tr><th className="px-2 py-1">{t('sampleLesson')}</th><th className="px-2 py-1">{t('sampleStatus')}</th></tr></thead>
                            <tbody>
                                <tr><td className="p-2">{t('sampleLessonOne')}</td><td className="p-2"><StatusBadge label={t('sampleDone')} variant="success" /></td></tr>
                                <tr><td className="p-2">{t('sampleLessonTwo')}</td><td className="p-2"><StatusBadge label={t('samplePlanned')} variant="info" /></td></tr>
                            </tbody>
                        </WorkspaceTable>
                    </WorkspacePanel>
                </div>
            </div>
        </section>
    )
}
