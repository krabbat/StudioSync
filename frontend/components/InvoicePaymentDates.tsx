'use client'

import { useLocale, useTranslations } from 'next-intl'

export type InvoicePaymentEntry = {
    id:string; amount:string; method:string; received_at:string|null; recorded_at:string;
    allocations:{student:string|null;amount:string}[]
}
export default function InvoicePaymentDates({payments,studentId}:{payments?:InvoicePaymentEntry[];studentId?:string}){
    const t = useTranslations('InvoicePayments')
    const locale = useLocale()
    const dateLocale = locale === 'en' ? 'en-GB' : 'de-DE'
    const methods: Record<string, string> = { paypal: 'PayPal', bank_transfer: t('bankTransfer'), cash: t('cash') }
    const rows=(payments||[]).map(p=>({...p,shownAmount:studentId
        ? p.allocations.filter(a=>a.student===studentId).reduce((sum,a)=>sum+Number(a.amount),0)
        : Number(p.amount)})).filter(p=>p.shownAmount>0)
    if(!rows.length)return null
    return <div className="space-y-1 text-xs text-secondary-foreground">
        {rows.map(p=><div key={p.id} className="whitespace-nowrap">
            {t(p.received_at ? 'receivedOn' : 'recordedOn', { date: new Date(p.received_at || p.recorded_at).toLocaleDateString(dateLocale, { timeZone: 'Europe/Berlin', day: '2-digit', month: '2-digit', year: 'numeric' }) })}
            {' · '}{p.shownAmount.toLocaleString(locale,{style:'currency',currency:'EUR'})}
            {' · '}{methods[p.method] || p.method}
        </div>)}
    </div>
}
