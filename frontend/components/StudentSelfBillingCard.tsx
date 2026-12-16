'use client'

import { useEffect, useState } from 'react'
import { useTranslations } from 'next-intl'
import ReferenceFormGroup from '@/components/ReferenceFormGroup'
import api from '@/services/api'

type Billing = { payment_method: string; recipient_name: string; recipient_email: string; recipient_address_line1: string; recipient_postal_code: string; recipient_city: string }
type Address = {address_line1: string; postal_code: string; city: string}

export default function StudentSelfBillingCard({studentId, address}: {studentId: string; address: Address}) {
    const t = useTranslations('StudentSelfBilling')
    const [profile, setProfile] = useState<Billing | null>(null)
    const [status, setStatus] = useState<'loading' | 'ready' | 'denied' | 'error'>('loading')
    useEffect(() => {
        let active = true
        setStatus('loading')
        setProfile(null)
        api.get('/students/' + encodeURIComponent(studentId) + '/billing-profile/').then(({data}) => {
            if (active) { setProfile(data); setStatus('ready') }
        }).catch(error => { if (active) setStatus(error?.response?.status === 403 ? 'denied' : 'error') })
        return () => {active = false}
    }, [studentId])
    const field = (label: string, value: string) => <label className="block min-w-0 space-y-1.5 text-sm font-medium text-foreground">
        {label}<input readOnly value={value || '–'} className="block w-full min-w-0 rounded-design-control border border-input bg-card px-4 py-3 text-foreground" />
    </label>
    const method = profile?.payment_method
    const payment = method === 'bank_transfer' ? t('bank') : method === 'paypal' ? 'PayPal' : method === 'cash' ? t('cash') : method || '–'
    const ownAddress = profile && !profile.recipient_address_line1 && !profile.recipient_postal_code && !profile.recipient_city
    return <section className="bg-card text-card-foreground rounded-design-control shadow-design border border-border p-3 sm:p-8 space-y-8">
        <header className="space-y-1"><h2 className="text-xl font-bold">{t('heading')}</h2><p className="text-sm text-muted-foreground">{t('description')}</p></header>
        {status === 'loading' ? <p role="status">{t('loading')}</p> : status === 'denied' ? <p className="text-muted-foreground">{t('denied')}</p> : status === 'error' || !profile ? <p role="alert" className="text-error">{t('error')}</p> : <>
            <ReferenceFormGroup enabled><h3 className="text-base font-semibold">{t('recipientGroup')}</h3>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 sm:gap-6">
                    {field(t('payment'), payment)}{field(t('recipient'), profile.recipient_name)}
                    <div className="md:col-span-2">{field(t('email'), profile.recipient_email)}</div>
                </div>
            </ReferenceFormGroup>
            <ReferenceFormGroup enabled><h3 className="text-base font-semibold">{t('address')}</h3>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 sm:gap-6">
                    <div className="sm:col-span-3">{field(t('street'), ownAddress ? address.address_line1 : profile.recipient_address_line1)}</div>
                    {field(t('postal'), ownAddress ? address.postal_code : profile.recipient_postal_code)}
                    <div className="sm:col-span-2">{field(t('city'), ownAddress ? address.city : profile.recipient_city)}</div>
                </div>
            </ReferenceFormGroup>
        </>}
    </section>
}
