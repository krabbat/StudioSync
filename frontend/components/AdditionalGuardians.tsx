'use client'

import { Plus, X } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { INTERNATIONAL_EMAIL_PATTERN } from '@/lib/internationalEmail'

export type GuardianContact = { first_name: string; last_name: string; phone: string; email: string }

export default function AdditionalGuardians({ value, onChange, canAdd, referenceForm = false }: {
    value: GuardianContact[]
    onChange: (value: GuardianContact[]) => void
    canAdd: boolean
    referenceForm?: boolean
}) {
    const tr = useTranslations('StudentAdd')
    const common = useTranslations('Common')
    const fields = [
        ['first_name', tr('contactFirstName'), 'text'],
        ['last_name', tr('contactLastName'), 'text'],
        ['phone', tr('contactPhone'), 'tel'],
        ['email', tr('optionalContactEmail'), 'email'],
    ] as const
    return (
        <div className="space-y-4">
            {value.map((guardian, i) => (
                <div key={i} className="rounded-design-control border border-border p-4 space-y-3">
                    <div className="flex items-center justify-between">
                        <span className="font-medium text-sm">{tr('contactNumber', { number: i + 2 })}</span>
                        <button type="button" aria-label={tr('removeContactNumber', { number: i + 2 })} onClick={() => onChange(value.filter((_, j) => i !== j))} className="p-2 rounded-design-control border border-border text-secondary-foreground"><X className="w-4 h-4" /></button>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        {fields.map(([key, label, type]) => (
                            <label key={key} className="block space-y-1 text-sm font-medium text-secondary-foreground">
                                {label}
                                <input type={type === 'email' ? 'text' : type}
                                    inputMode={type === 'email' ? 'email' : undefined}
                                    pattern={type === 'email' ? INTERNATIONAL_EMAIL_PATTERN : undefined}
                                    title={type === 'email' ? common('internationalEmailHint') : undefined}
                                    maxLength={type === 'tel' ? 20 : type === 'email' ? 254 : 100}
                                    required={key !== 'email'} value={guardian[key] || ''}
                                    onChange={e => onChange(value.map((g, j) => i === j ? { ...g, [key]: e.target.value } : g))}
                                    className={"block w-full rounded-design-control border border-border px-4 py-3 text-foreground"+(referenceForm?" bg-card min-w-0 box-border":"")} />
                            </label>
                        ))}
                    </div>
                </div>
            ))}
            {canAdd && <button type="button" aria-label={tr('addContact')} title={tr('addContact')}
                onClick={() => onChange([...value, { first_name: '', last_name: '', phone: '', email: '' }])}
                className="inline-flex items-center justify-center rounded-design-control border border-input bg-card p-2 text-secondary-foreground"><Plus className="w-5 h-5" /></button>}
        </div>
    )
}
