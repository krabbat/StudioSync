'use client'

import { useEffect, useRef, useState, type FormEvent } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { Copy, Pencil, Plus, RotateCcw, Trash2 } from 'lucide-react'
import { useUser, type User } from '@/contexts/UserContext'
import { Button } from '@/components/ui/button'
import { FilterGroup, PageHeading, WorkspaceInput, WorkspacePanel, WorkspaceSelect } from '@/components/ui/workspace'
import { colorSchemes, resolveColorScheme } from '@/lib/colors'
import { createPersonalDesign, maxDesigns, readDesignPreferences, type DesignPreferences, type PersonalDesign } from '@/lib/designPreferences'
import { contrastingText, designContrastIssues, designSizes, standardLayout, standardPalette, type DesignColor, type DesignLayout, type DesignMode } from '@/lib/designTemplates'
import api from '@/services/api'
import ColorWheel from './ColorWheel'
import DesignPreview from './DesignPreview'

const colorGroups = {
    general: ['page', 'text', 'secondaryText'],
    surfaces: ['surface', 'surfaceText', 'raised', 'raisedText', 'border'],
    actions: ['primary', 'primaryText', 'accent', 'selection', 'selectionText'],
    header: ['header', 'headerText', 'headerIcon'],
    navigation: ['navigation', 'navigationText', 'navigationActive', 'navigationHighlight'],
    status: ['success', 'warning', 'error', 'information'],
} as const satisfies Record<string, readonly DesignColor[]>

const layouts = Object.entries(designSizes) as Array<[keyof DesignLayout, readonly string[]]>
const quickColors = Object.entries(colorSchemes).filter(([id]) => id !== 'terracotta')
const themes = ['light', 'dark', 'auto'] as const
const fontSizes = designSizes.fontSize

function useDesignAccount() {
    const { currentUser, setCurrentUser } = useUser()
    const active = useRef(true)
    const inFlight = useRef(false)
    const [saving, setSaving] = useState(false)
    const [message, setMessage] = useState<'saved' | 'stale' | 'failed' | null>(null)

    useEffect(() => {
        active.current = true
        return () => { active.current = false }
    }, [])

    async function persist(preferences: Record<string, unknown>) {
        if (inFlight.current || !currentUser) return false
        const accountId = currentUser.id
        inFlight.current = true
        setSaving(true)
        setMessage(null)
        try {
            const { data } = await api.patch<User>('/core/users/me/', { preferences })
            if (!active.current || data.id !== accountId) return false
            setCurrentUser(data)
            setMessage('saved')
            return true
        } catch (error) {
            if (!active.current) return false
            const detail = (error as { response?: { data?: { preferences?: { studiosync_design?: string[] } } } })
                ?.response?.data?.preferences?.studiosync_design
            if (detail?.includes('stale_design')) {
                const latest = await api.get<User>('/core/users/me/').catch(() => null)
                if (active.current && latest?.data.id === accountId) setCurrentUser(latest.data)
                if (active.current) setMessage('stale')
            } else {
                setMessage('failed')
            }
            return false
        } finally {
            inFlight.current = false
            if (active.current) setSaving(false)
        }
    }

    return { currentUser, persist, saving, message }
}

export default function DesignEditor() {
    const t = useTranslations('DesignEditor')
    const common = useTranslations('Common')
    const legacy = useTranslations('GeneralSettings')
    const locale = useLocale()
    const { currentUser, persist, saving, message } = useDesignAccount()
    const [draft, setDraft] = useState<PersonalDesign | null>(null)
    const [selectedColor, setSelectedColor] = useState<DesignColor>('page')
    const [templateBase, setTemplateBase] = useState<DesignMode>('light')
    const preferences = readDesignPreferences(currentUser?.preferences?.studiosync_design)
    const appearance = currentUser?.preferences?.appearance
    const theme = appearance?.theme === 'dark' || appearance?.theme === 'auto' ? appearance.theme : 'light'
    const [legacyOptions, setLegacyOptions] = useState({
        color_scheme: appearance?.color_scheme && appearance.color_scheme !== 'default'
            ? resolveColorScheme(appearance.color_scheme) : 'default',
        font_size: appearance?.font_size === 'small' || appearance?.font_size === 'large'
            ? appearance.font_size as typeof fontSizes[number] : 'medium' as const,
        compact_mode: appearance?.compact_mode === true,
    })

    const issues = draft ? designContrastIssues(draft.colors, draft.base) : []
    const formatRatio = new Intl.NumberFormat(locale, { maximumFractionDigits: 2 })

    function openDesign(design: PersonalDesign) {
        setDraft(design)
        setSelectedColor('page')
    }

    function changeColor(key: DesignColor, value: string) {
        setDraft(current => current && ({ ...current, colors: { ...current.colors, [key]: value } }))
    }

    function saveDesigns(next: DesignPreferences) {
        return persist({ studiosync_design: next })
    }

    async function chooseStandard(nextTheme: typeof themes[number]) {
        await persist({
            appearance: { ...appearance, theme: nextTheme },
            ...(preferences.active_id ? { studiosync_design: { ...preferences, active_id: null } } : {}),
        })
    }

    async function saveDraft(event: FormEvent<HTMLFormElement>) {
        event.preventDefault()
        if (!draft || !draft.name.trim()) return
        const existing = preferences.templates.some(template => template.id === draft.id)
        if (!existing && preferences.templates.length >= maxDesigns) return
        const saved = { ...draft, name: draft.name.trim() }
        const templates = existing ? preferences.templates.map(template => template.id === draft.id ? saved : template)
            : [...preferences.templates, saved]
        if (await saveDesigns({ ...preferences, templates })) setDraft(null)
    }

    function deleteDesign(design: PersonalDesign) {
        if (!window.confirm(t('confirmDelete', { name: design.name }))) return
        void saveDesigns({
            ...preferences,
            active_id: preferences.active_id === design.id ? null : preferences.active_id,
            templates: preferences.templates.filter(item => item.id !== design.id),
        }).then(saved => { if (saved && draft?.id === design.id) setDraft(null) })
    }

    return (
        <div className="workspace-stack min-w-0">
            <PageHeading title={t('title')} />
            <WorkspacePanel className="workspace-inset workspace-stack">
                <FilterGroup className="w-fit flex-wrap">
                    {themes.map(option => <button key={option} type="button" className="workspace-filter"
                        disabled={saving} aria-pressed={!preferences.active_id && theme === option}
                        onClick={() => void chooseStandard(option)}>{t(`mode.${option}`)}</button>)}
                    <button type="button" className="workspace-filter" aria-pressed={Boolean(preferences.active_id)}
                        onClick={() => document.getElementById('personal-designs')?.focus()}>{t('ownDesigns')}</button>
                </FilterGroup>
                <details>
                    <summary className="w-fit cursor-pointer text-sm font-semibold text-muted-foreground">{t('standardOptions')}</summary>
                    <div className="mt-3 flex flex-wrap items-end gap-3">
                        <label className="grid gap-1 text-sm">
                            {legacy('primaryColor')}
                            <WorkspaceSelect value={legacyOptions.color_scheme} disabled={saving}
                                onChange={event => setLegacyOptions(options => ({ ...options, color_scheme: event.target.value }))}>
                                <option value="default">{t('defaultColor')}</option>
                                {Object.entries(colorSchemes).map(([id, color]) => <option key={id} value={id}>
                                    {id === 'terracotta' ? color.name : t(`preset.${id}`)}
                                </option>)}
                            </WorkspaceSelect>
                        </label>
                        <label className="grid gap-1 text-sm">
                            {legacy('fontSize')}
                            <WorkspaceSelect value={legacyOptions.font_size} disabled={saving} onChange={event =>
                                setLegacyOptions(options => ({ ...options, font_size: event.target.value as typeof fontSizes[number] }))}>
                                {fontSizes.map(value => <option key={value} value={value}>{legacy(value)}</option>)}
                            </WorkspaceSelect>
                        </label>
                        <label className="flex min-h-9 items-center gap-2 text-sm">
                            <input type="checkbox" className="size-4 accent-primary" checked={legacyOptions.compact_mode} disabled={saving}
                                onChange={event => setLegacyOptions(options => ({ ...options, compact_mode: event.target.checked }))} />
                            {legacy('compactMode')}
                        </label>
                        <Button type="button" size="sm" disabled={saving} onClick={() =>
                            void persist({ appearance: { ...appearance, ...legacyOptions, theme } })}>{legacy('saveChanges')}</Button>
                    </div>
                </details>
            </WorkspacePanel>

            <WorkspacePanel className="workspace-inset workspace-stack">
                <div className="flex flex-wrap items-center justify-between gap-3">
                    <h2 id="personal-designs" tabIndex={-1} className="text-lg font-bold">{t('ownDesigns')}</h2>
                    <div className="flex flex-wrap items-center gap-2">
                        <WorkspaceSelect value={templateBase} onChange={event => setTemplateBase(event.target.value as DesignMode)}
                            aria-label={t('base')} disabled={saving}>
                            <option value="light">{t('mode.light')}</option>
                            <option value="dark">{t('mode.dark')}</option>
                        </WorkspaceSelect>
                        <Button type="button" size="sm" disabled={saving || preferences.templates.length >= maxDesigns}
                            onClick={() => openDesign(createPersonalDesign(templateBase, t('newName')))}>
                            <Plus className="mr-1 size-4" aria-hidden="true" />{t('create')}
                        </Button>
                    </div>
                </div>
                {preferences.templates.length === 0 && !draft && <p className="text-sm text-muted-foreground">{t('empty')}</p>}
                {preferences.templates.map(design => (
                    <div key={design.id} className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-2">
                        <span className="min-w-0 break-all text-sm font-semibold">{design.name}</span>
                        <div className="flex flex-wrap gap-1">
                            <Button type="button" size="sm" variant="secondary" disabled={saving || preferences.active_id === design.id}
                                onClick={() => void saveDesigns({ ...preferences, active_id: design.id })}>
                                {t(preferences.active_id === design.id ? 'active' : 'activate')}
                            </Button>
                            <Button type="button" size="sm" variant="ghost" disabled={saving}
                                onClick={() => openDesign(design)}><Pencil className="mr-1 size-4" aria-hidden="true" />{t('edit')}</Button>
                            <Button type="button" size="sm" variant="ghost" disabled={saving || preferences.templates.length >= maxDesigns}
                                onClick={() => openDesign({ ...createPersonalDesign(design.base, t('copyName', { name: design.name }).slice(0, 64)),
                                    colors: { ...design.colors }, layout: { ...design.layout } })}>
                                <Copy className="mr-1 size-4" aria-hidden="true" />{t('duplicate')}
                            </Button>
                            <Button type="button" size="icon" variant="ghost" className="text-error" disabled={saving}
                                aria-label={t('deleteName', { name: design.name })} title={t('delete')}
                                onClick={() => deleteDesign(design)}><Trash2 className="size-4" /></Button>
                        </div>
                    </div>
                ))}
            </WorkspacePanel>

            {draft && (
                <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
                    <WorkspacePanel className="workspace-inset">
                        <form className="workspace-stack" onSubmit={saveDraft}>
                            <label className="grid gap-1 text-sm font-semibold">
                                {t('name')}
                                <WorkspaceInput value={draft.name} onChange={event => setDraft({ ...draft, name: event.target.value })}
                                    required maxLength={64} disabled={saving} />
                            </label>
                            <label className="grid gap-1 text-sm font-semibold">
                                {t('color')}
                                <WorkspaceSelect value={selectedColor} onChange={event => setSelectedColor(event.target.value as DesignColor)} disabled={saving}>
                                    {Object.entries(colorGroups).map(([group, keys]) => (
                                        <optgroup key={group} label={t(`group.${group}`)}>
                                            {keys.map(key => <option key={key} value={key}>{t(`colors.${key}`)}</option>)}
                                        </optgroup>
                                    ))}
                                </WorkspaceSelect>
                            </label>
                            <ColorWheel key={draft.id + selectedColor} color={draft.colors[selectedColor]} disabled={saving}
                                onChange={value => changeColor(selectedColor, value)}
                                onReset={() => changeColor(selectedColor, standardPalette(draft.base)[selectedColor])} />
                            {selectedColor === 'primary' && <div className="flex flex-wrap gap-2">
                                {quickColors.map(([id, scheme]) => <button key={id} type="button"
                                    className="size-9 rounded-full border border-input focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring"
                                    style={{ backgroundColor: scheme.primary }} title={t(`preset.${id}`)} aria-label={t(`preset.${id}`)}
                                    aria-pressed={draft.colors.primary.toLowerCase() === scheme.primary.toLowerCase()} disabled={saving}
                                    onClick={() => setDraft({ ...draft, colors: { ...draft.colors, primary: scheme.primary.toLowerCase(),
                                        primaryText: contrastingText(scheme.primary) } })} />)}
                            </div>}
                            <div className="grid gap-2 sm:grid-cols-2">
                                {layouts.map(([key, options]) => <label key={key} className="grid gap-1 text-sm">
                                    {t(`layout.${key}`)}
                                    <WorkspaceSelect value={draft.layout[key]} disabled={saving}
                                        onChange={event => setDraft({ ...draft, layout: { ...draft.layout, [key]: event.target.value } })}>
                                        {options.map(value => <option key={value} value={value}>{t(`value.${value}`)}</option>)}
                                    </WorkspaceSelect>
                                </label>)}
                            </div>
                            {issues.length > 0 && <details className="rounded-design-control border border-warning/40 bg-warning-soft p-2 text-sm">
                                <summary className="cursor-pointer font-semibold text-warning">{t('contrastWarnings', { count: issues.length })}</summary>
                                <ul className="mt-1 space-y-1">
                                    {issues.map(issue => <li key={issue.foreground + issue.background + issue.minimum} className="flex flex-wrap items-center justify-between gap-1">
                                        <span>{t('contrastPair', {
                                            foreground: t(`colors.${issue.foreground}`), background: t(`colors.${issue.background}`),
                                            actual: formatRatio.format(issue.ratio), target: formatRatio.format(issue.minimum),
                                        })}</span>
                                        <Button type="button" size="sm" variant="ghost" disabled={saving}
                                            onClick={() => changeColor(issue.foreground, issue.suggested)}>{t('useSuggestion')}</Button>
                                    </li>)}
                                </ul>
                            </details>}
                            <div className="flex flex-wrap items-center gap-2 border-t border-border pt-3">
                                <Button type="submit" disabled={saving || !draft.name.trim()}>{legacy('saveChanges')}</Button>
                                <Button type="button" variant="outline" disabled={saving} onClick={() => setDraft(null)}>{common('cancel')}</Button>
                                <Button type="button" variant="ghost" disabled={saving}
                                    onClick={() => setDraft({ ...draft, colors: standardPalette(draft.base), layout: { ...standardLayout } })}>
                                    <RotateCcw className="mr-1 size-4" aria-hidden="true" />{t('resetTemplate')}
                                </Button>
                            </div>
                        </form>
                    </WorkspacePanel>
                    <DesignPreview design={draft} />
                </div>
            )}
            {message && <p role="status" className={message === 'saved' ? 'text-sm text-success' : 'text-sm text-error'}>{t(message)}</p>}
        </div>
    )
}
