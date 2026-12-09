'use client'

import { BackLink } from '@/components/ui/back-navigation'
import { useTranslations } from 'next-intl'
import { XCircle } from 'lucide-react'

export default function PaymentCancelPage() {
    const t = useTranslations('PaymentCancel')
    return (
        <div className="min-h-screen bg-gray-50 flex flex-col items-center justify-center p-4">
            <div className="bg-white p-8 rounded-2xl shadow-xl max-w-md w-full text-center space-y-6">
                <div className="flex justify-center">
                    <div className="w-20 h-20 bg-red-100 rounded-full flex items-center justify-center">
                        <XCircle className="w-10 h-10 text-red-500" />
                    </div>
                </div>

                <h1 className="text-2xl font-bold text-gray-900">{t('paymentCancelled')}</h1>

                <p className="text-gray-600">
                    {t('yourPaymentWasCancelledAndYouHaveNotBeenCharged')}
                </p>

                <div className="pt-4">
                    <BackLink href="/dashboard/billing" className="w-full justify-center">{t('returnToBilling')}</BackLink>
                </div>
            </div>
        </div>
    )
}
