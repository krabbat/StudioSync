'use client'

import { useEffect, useState, type ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import { INTERNATIONAL_EMAIL_PATTERN } from '@/lib/internationalEmail'
import AdditionalGuardians, { type GuardianContact } from '@/components/AdditionalGuardians'

export type StudentPersonalData = {
    first_name: string; last_name: string; email: string; phone: string
    birth_date: string; address_line1: string; postal_code: string; city: string
    emergency_contact_name: string; emergency_contact_first_name: string; emergency_contact_last_name: string; emergency_contact_phone: string
    additional_guardians?: GuardianContact[]
}

export const emptyStudentPersonal: StudentPersonalData = {
    first_name: '', last_name: '', email: '', phone: '', birth_date: '',
    address_line1: '', postal_code: '', city: '',
    emergency_contact_name: '', emergency_contact_first_name: '', emergency_contact_last_name: '', emergency_contact_phone: ''
}

export function toGermanDate(iso: string): string {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso)
    return match ? match[3] + '.' + match[2] + '.' + match[1] : ''
}

export function fromGermanDate(value: string): string | null {
    if (!value.trim()) return ''
    const match = /^(\d{2})\.(\d{2})\.(\d{4})$/.exec(value.trim())
    if (!match) return null
    const day = Number(match[1]), month = Number(match[2]), year = Number(match[3])
    const date = new Date(Date.UTC(year, month - 1, day))
    if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null
    return match[3] + '-' + match[2] + '-' + match[1]
}

function BirthDateField({ value, onChange, referenceForm = false, readOnly = false }: { value: string; onChange: (date: string) => void; referenceForm?: boolean; readOnly?: boolean }) {
    const t = useTranslations('StudentPersonal')
    const [display, setDisplay] = useState(() => toGermanDate(value))
    useEffect(() => setDisplay(toGermanDate(value)), [value])
    return (
        <label className="block space-y-1 text-sm font-medium text-secondary-foreground">
            {t('birth_date')}
            <input type="text" inputMode="numeric" autoComplete="bday" readOnly={readOnly}
                placeholder={t('birthDateHint')} title={t('birthDateHint')}
                pattern="[0-9]{2}\.[0-9]{2}\.[0-9]{4}"
                value={display}
                onChange={event => {
                    const typed = event.target.value
                    setDisplay(typed)
                    const date = fromGermanDate(typed)
                    event.target.setCustomValidity(date === null ? t('invalidDate') : '')
                    if (date !== null) onChange(date)
                }}
                className={"block w-full rounded-design-control border border-border px-4 py-3 text-foreground"+(referenceForm?" bg-card min-w-0 max-w-[12rem] box-border":"")}
            />
        </label>
    )
}

export default function StudentPersonalFields({ value, onChange, referenceForm = false, profilePhoto, birthDateReadOnly = false }: {
    referenceForm?: boolean
    profilePhoto?: ReactNode
    birthDateReadOnly?: boolean
    value: StudentPersonalData
    onChange: (patch: Partial<StudentPersonalData>) => void
}) {
    const t = useTranslations('StudentPersonal')
    const common = useTranslations('Common')
    const contactT = useTranslations('StudentAdd')
    const isMinor = (() => {
        if (!value.birth_date) return false
        const [year, month, day] = value.birth_date.split('-').map(Number)
        const today = new Date()
        const years = today.getFullYear() - year
        const birthdayPassed = today.getMonth() + 1 > month ||
            (today.getMonth() + 1 === month && today.getDate() >= day)
        return years < 18 || (years === 18 && !birthdayPassed)
    })()
    const field = (
        key: Exclude<keyof StudentPersonalData, 'additional_guardians'>, type: 'text' | 'email' | 'tel' = 'text',
        required = false, autoComplete?: string
    ) => (
        <label key={key} className={"block space-y-1 text-sm font-medium text-secondary-foreground"+(referenceForm?" min-w-0":"")}>
            {key==='emergency_contact_first_name'?contactT('contactFirstName'):key==='emergency_contact_last_name'?contactT('contactLastName'):t(key)}
            <input type={type === 'email' ? 'text' : type} name={key} value={value[key] || ''} required={required}
                inputMode={type === 'email' ? 'email' : undefined}
                pattern={type === 'email' ? INTERNATIONAL_EMAIL_PATTERN : undefined}
                title={type === 'email' ? common('internationalEmailHint') : undefined}
                autoComplete={autoComplete}
                onChange={event => onChange({ [key]: event.target.value })}
                className={"block w-full rounded-design-control border border-border px-4 py-3 text-foreground"+(referenceForm?" bg-card min-w-0 box-border":"")}
            />
        </label>
    )
    return (
        <div className="space-y-8">
            <section className={referenceForm?"rounded-design-control border border-border bg-muted p-6 space-y-4":"space-y-4"}>
                {profilePhoto}
                <h2 className="text-lg font-bold text-foreground">{t('personal')}</h2>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    {field('first_name', 'text', true, 'given-name')}
                    {field('last_name', 'text', true, 'family-name')}
                </div>
                {field('email', 'email', false, 'email')}
                <div className="grid grid-cols-1 sm:grid-cols-[minmax(0,1fr)_12rem] gap-4">
                    {field('phone', 'tel', false, 'tel')}
                    <BirthDateField referenceForm={referenceForm} readOnly={birthDateReadOnly} value={value.birth_date} onChange={birth_date => onChange({ birth_date })} />
                </div>
            </section>
            <section className={referenceForm?"rounded-design-control border border-border bg-muted p-6 space-y-4":"space-y-4"}>
                <h2 className="text-lg font-bold text-foreground">{t('address')}</h2>
                {field('address_line1', 'text', false, 'street-address')}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    {field('postal_code', 'text', false, 'postal-code')}
                    {field('city', 'text', false, 'address-level2')}
                </div>
            </section>
            <section className={referenceForm?"rounded-design-control border border-border bg-muted p-6 space-y-4":"space-y-4"}>
                <h2 className="text-lg font-bold text-foreground">{t('emergency')}</h2>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    {field('emergency_contact_first_name', 'text', isMinor)}
                    {field('emergency_contact_last_name', 'text', isMinor)}
                    {field('emergency_contact_phone', 'tel', isMinor)}
                </div>
                {value.additional_guardians !== undefined && <AdditionalGuardians referenceForm={referenceForm} value={value.additional_guardians}
                    onChange={additional_guardians => onChange({ additional_guardians })} canAdd={isMinor} />}
            </section>
        </div>
    )
}
