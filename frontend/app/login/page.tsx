'use client'

import { useEffect, useState } from 'react'
import { useUser } from '@/contexts/UserContext'
import { Mail, Lock, Loader2, AlertCircle, ArrowRight, BookOpen, Headphones, NotebookPen, CalendarDays } from 'lucide-react'
import Link from 'next/link'
import {useRouter} from 'next/navigation'
import {useTranslations} from 'next-intl'
import { INTERNATIONAL_EMAIL_PATTERN } from '@/lib/internationalEmail'

const A = {
    bg: '#f1f3f6',
    card: '#ffffff',
    panel: '#222c3b',
    border: '#cdd5df',
    accent: '#a62c35',
    accentDark: '#89232b',
    accentLight: 'rgba(166,44,53,0.12)',
    text: '#202a38',
    muted: '#4b596a',
    faint: '#627184',
    panelText: '#f4f6fa',
    panelMuted: '#cbd3df',
} as const

const inp = 'block w-full py-3 rounded-xl border text-sm transition-all outline-none'
const features = [
    { icon: BookOpen, title: 'materialsTitle', description: 'materialsDescription' },
    { icon: Headphones, title: 'audioTitle', description: 'audioDescription' },
    { icon: NotebookPen, title: 'boardTitle', description: 'boardDescription' },
    { icon: CalendarDays, title: 'organizationTitle', description: 'organizationDescription' },
] as const

export default function LoginPage() {
    const t = useTranslations('Login')
    const common = useTranslations('Common')
    const { login, currentUser } = useUser()
    const router = useRouter()
    useEffect(()=>{if(currentUser)router.replace('/dashboard')},[currentUser,router])
    const [email, setEmail] = useState('')
    const [password, setPassword] = useState('')
    const [otp,setOtp] = useState('')
    const [otpRequired,setOtpRequired] = useState(false)
    const [isLoading, setIsLoading] = useState(false)
    const [error, setError] = useState('')
    // Keep server-rendered login form inert until React can safely POST credentials.
    const [isHydrated, setIsHydrated] = useState(false)

    useEffect(() => {
        // Older unhydrated versions could submit credentials as URL parameters.
        // Remove them from the current browser history entry before enabling login.
        const url = new URL(window.location.href)
        if (['email', 'password', 'confirmPassword'].some(key => url.searchParams.has(key))) {
            window.history.replaceState(window.history.state, '', url.pathname + url.hash)
        }
        setIsHydrated(true)
    }, [])

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault()
        setError('')
        setIsLoading(true)
        try {
            await login(email, password, otp)
        } catch (err: any) {
            if (err.code==='otp_required'||err.code==='otp_invalid') {
                setOtpRequired(true)
                setError(err.code==='otp_invalid'?err.message:'')
            } else if (err.message === 'Failed to fetch' || err.message?.includes('NetworkError')) {
                setError(t('serverUnavailable'))
            } else {
                setError(err.message || t('invalidLogin'))
            }
            setIsLoading(false)
        }
    }

    return (
        <div className="min-h-screen flex flex-col lg:flex-row" style={{ backgroundColor: A.bg }}>
            <section
                className="hidden lg:flex lg:w-[46%] flex-col justify-between gap-10 px-10 py-10 xl:px-14 xl:py-12"
                style={{ backgroundColor: A.panel, backgroundImage: 'linear-gradient(145deg, #303c4e 0%, #222c3b 52%, #1b2533 100%)' }}
            >
                <a href="https://musart.de/" className="self-start block">
                    <img src="/branding/musart-logo-dark.svg" alt="MUSart – Musikunterricht Sartori" className="w-full max-w-[340px] h-auto" width={2500} height={742} />
                </a>
                <div className="space-y-5">
                    <p className="text-sm font-semibold tracking-wide" style={{ color: A.panelMuted }}>{t('portalTitle')}</p>
                    <h1 className="text-3xl xl:text-4xl font-extrabold leading-tight" style={{ color: A.panelText, fontFamily: 'Outfit, sans-serif', letterSpacing: '-0.025em' }}>
                        {t('welcomeBack')}
                    </h1>
                    <p className="text-base leading-relaxed" style={{ color: A.panelMuted }}>{t('tagline')}</p>
                    <div className="space-y-4 pt-3">
                        {features.map(({ icon: Icon, title, description }) => (
                            <div key={title} className="flex items-start gap-3">
                                <div className="w-10 h-10 shrink-0 rounded-xl flex items-center justify-center" style={{ backgroundColor: 'rgba(255,255,255,0.07)', color: A.panelText }}>
                                    <Icon className="w-5 h-5" aria-hidden="true" />
                                </div>
                                <div>
                                    <p className="text-sm font-semibold" style={{ color: A.panelText }}>{t(title)}</p>
                                    <p className="text-sm leading-relaxed mt-0.5" style={{ color: A.panelMuted }}>{t(description)}</p>
                                </div>
                            </div>
                        ))}
                    </div>
                </div>
                <p className="text-xs" style={{ color: A.panelMuted }}>{t('poweredBy')}</p>
            </section>

            <div className="flex-1 flex items-center justify-center p-5 sm:p-8 lg:p-10" style={{ backgroundColor: A.bg }}>
                <div className="w-full max-w-md">
                    <div className="lg:hidden text-center mb-8">
                        <a href="https://musart.de/" className="inline-block">
                            <img src="/branding/musart-logo.svg" alt="MUSart – Musikunterricht Sartori" className="w-full max-w-[280px] h-auto" width={2500} height={742} />
                        </a>
                        <h1 className="mt-4 text-xl font-bold" style={{ color: A.text, fontFamily: 'Outfit, sans-serif' }}>{t('portalTitle')}</h1>
                    </div>

                    <div
                        className="rounded-2xl p-8 shadow-sm"
                        style={{ backgroundColor: A.card, border: `1px solid ${A.border}`, boxShadow: '0 4px 32px rgba(32,42,56,0.08)' }}
                    >
                        <div className="mb-6">
                            <h2 className="text-2xl font-bold mb-1" style={{ color: A.text, fontFamily: 'Outfit, sans-serif' }}>
                                {t('signIn')}
                            </h2>
                            <p className="text-sm" style={{ color: A.muted }}>
                                {t('accountProvidedByTeacher')}
                            </p>
                        </div>

                        <form method="post" className="space-y-4" onSubmit={handleSubmit}>
                            {error && (
                                <div className="flex items-start gap-2.5 p-3.5 rounded-xl text-sm" style={{ backgroundColor: 'rgba(181,64,64,0.06)', border: '1px solid rgba(181,64,64,0.2)', color: '#b54040' }}>
                                    <AlertCircle className="w-4 h-4 flex-shrink-0 mt-0.5" />
                                    <p>{error}</p>
                                </div>
                            )}

                            <div>
                                <label htmlFor="email" className="block text-xs font-semibold uppercase tracking-wider mb-1.5" style={{ color: A.muted }}>
                                    {t('emailAddress')}
                                </label>
                                <div className="relative">
                                    <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none">
                                        <Mail className="h-4 w-4" style={{ color: A.faint }} />
                                    </div>
                                    <input
                                        id="email" name="email" type="text" inputMode="email" pattern={INTERNATIONAL_EMAIL_PATTERN} title={common('internationalEmailHint')} autoComplete="email" required
                                        value={email} onChange={e => setEmail(e.target.value)}
                                        className={inp}
                                        style={{ paddingLeft: '2.375rem', paddingRight: '0.875rem', backgroundColor: A.bg, borderColor: A.border, color: A.text }}
                                        onFocus={e => { e.currentTarget.style.borderColor = A.accent; e.currentTarget.style.backgroundColor = '#fff'; e.currentTarget.style.boxShadow = `0 0 0 3px ${A.accentLight}` }}
                                        onBlur={e => { e.currentTarget.style.borderColor = A.border; e.currentTarget.style.backgroundColor = A.bg; e.currentTarget.style.boxShadow = 'none' }}
                                        placeholder="you@example.com"
                                    />
                                </div>
                            </div>

                            <div>
                                <label htmlFor="password" className="block text-xs font-semibold uppercase tracking-wider mb-1.5" style={{ color: A.muted }}>
                                    {t('password')}
                                </label>
                                <div className="relative">
                                    <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none">
                                        <Lock className="h-4 w-4" style={{ color: A.faint }} />
                                    </div>
                                    <input
                                        id="password" name="password" type="password" autoComplete="current-password" required
                                        value={password} onChange={e => setPassword(e.target.value)}
                                        className={inp}
                                        style={{ paddingLeft: '2.375rem', paddingRight: '0.875rem', backgroundColor: A.bg, borderColor: A.border, color: A.text }}
                                        onFocus={e => { e.currentTarget.style.borderColor = A.accent; e.currentTarget.style.backgroundColor = '#fff'; e.currentTarget.style.boxShadow = `0 0 0 3px ${A.accentLight}` }}
                                        onBlur={e => { e.currentTarget.style.borderColor = A.border; e.currentTarget.style.backgroundColor = A.bg; e.currentTarget.style.boxShadow = 'none' }}
                                        placeholder="••••••••"
                                    />
                                </div>
                            </div>

                            {otpRequired&&<label className="block text-sm">{t('securityCode')}
                                <input autoFocus required autoComplete="one-time-code" className="block w-full border rounded-xl p-3 mt-1" value={otp} onChange={e=>setOtp(e.target.value)} />
                            </label>}
                            <div className="flex items-center justify-between">
                                <span className="text-sm" style={{ color: A.muted }}>{t('rememberMe')}</span>
                                <Link
                                    href="/forgot-password"
                                    className="text-sm font-semibold transition-colors"
                                    style={{ color: A.accent }}
                                    onMouseEnter={e => (e.currentTarget.style.color = A.accentDark)}
                                    onMouseLeave={e => (e.currentTarget.style.color = A.accent)}
                                >
                                    {t('forgotPassword')}
                                </Link>
                            </div>

                            <button
                                type="submit" disabled={!isHydrated || isLoading}
                                className="w-full flex items-center justify-center gap-2 py-3 px-4 rounded-xl font-semibold text-sm transition-all disabled:opacity-50 disabled:cursor-not-allowed"
                                style={{ backgroundColor: A.accent, color: '#fff' }}
                                onMouseEnter={e => { if (!isLoading) e.currentTarget.style.backgroundColor = A.accentDark }}
                                onMouseLeave={e => { e.currentTarget.style.backgroundColor = A.accent }}
                            >
                                {isLoading ? <><Loader2 className="w-4 h-4 animate-spin" /> {t('signingIn')}</> : <>{t('signIn')} <ArrowRight className="w-4 h-4" /></>}
                            </button>
                        </form>

                        <p className="mt-5 text-center text-xs" style={{ color: A.faint }}>
                            {t('consentPrefix')}{' '}
                            <Link href="/terms" style={{ color: A.muted }} className="hover:underline">{t('terms')}</Link>
                            {' '}{t('and')}{' '}
                            <Link href="/privacy" style={{ color: A.muted }} className="hover:underline">{t('privacyPolicy')}</Link>
                        </p>
                    </div>

                    <div className="mt-6 text-center">
                        <a
                            href="https://musart.de/"
                            className="text-sm transition-colors inline-flex items-center gap-1"
                            style={{ color: A.faint }}
                            onMouseEnter={e => (e.currentTarget.style.color = A.muted)}
                            onMouseLeave={e => (e.currentTarget.style.color = A.faint)}
                        >
                            ← {t('backHome')}
                        </a>
                    </div>
                    <p className="lg:hidden text-center text-xs mt-6" style={{ color: A.faint }}>{t('poweredBy')}</p>
                </div>
            </div>
        </div>
    )
}
