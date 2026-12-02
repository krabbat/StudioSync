'use client';

import { useState, useTransition } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { setLocale } from '@/i18n/actions';
import Link from 'next/link';
import { useUser } from '@/contexts/UserContext';
import api from '@/services/api';
import { useFeatureFlags } from '@/hooks/useFeatureFlags';
import {
    User,
    Building2,
    Palette,
    Mail,
    Server,
    Database,
    Key,
    ChevronRight,
    Layers,
    ShieldAlert,
    MapPin,
} from 'lucide-react';



export default function SettingsHubPage() {
    const tr = useTranslations('SettingsHub')
    const locale = useLocale();
    const [isSavingLanguage, startSavingLanguage] = useTransition();
    const [languageSaveFailed, setLanguageSaveFailed] = useState(false);

    function changeLanguage(language: string) {
        setLanguageSaveFailed(false);
        startSavingLanguage(async () => {
            try {
                await setLocale(language);
                if (currentUser) {
                    const { data } = await api.patch('/core/users/me/', { preferences: { language } });
                    if (data.id === currentUser.id) setCurrentUser(data);
                }
            } catch {
                setLanguageSaveFailed(true);
            }
        });
    }

const SECTIONS = [
    {
        title: tr('sectionAccount'),
        description: tr('sectionAccountDescription'),
        icon: User,
        href: '/dashboard/settings/general/?tab=profile',
        roles: ['admin', 'teacher', 'parent'],
    },
    {
        title: tr('sectionSecurity'),
        description: tr('sectionSecurityDescription'),
        icon: ShieldAlert,
        href: '/dashboard/settings/general/?tab=security',
        roles: ['admin', 'teacher', 'parent'],
    },
    {
        title: tr('sectionStudio'),
        description: tr('sectionStudioDescription'),
        icon: Building2,
        href: '/dashboard/settings/general/?tab=studio',
        roles: ['admin'],
    },
    {
        title: tr('sectionAppearance'),
        description: tr('sectionAppearanceDescription'),
        icon: Palette,
        href: '/dashboard/settings/general/?tab=appearance',
        roles: ['admin', 'teacher', 'student', 'parent'],
    },
    {
        title: tr('sectionCommunication'),
        description: tr('sectionCommunicationDescription'),
        icon: Mail,
        href: '/dashboard/settings/general/?tab=communication',
        roles: ['admin', 'teacher', 'student', 'parent'],
    },
    {
        title: tr('sectionFeatures'),
        description: tr('sectionFeaturesDescription'),
        icon: Layers,
        href: '/dashboard/features/',
        roles: ['admin'],
    },
    {
        title: tr('sectionApiKeys'),
        description: tr('sectionApiKeysDescription'),
        icon: Key,
        href: '/dashboard/settings/api-keys/',
        roles: ['admin'],
    },
    {
        title: tr('sectionGigVenues'),
        description: tr('sectionGigVenuesDescription'),
        icon: MapPin,
        href: '/dashboard/settings/gig-venues/',
        roles: ['admin'],
    },
    {
        title: tr('sectionTechnical'),
        description: tr('sectionTechnicalDescription'),
        icon: Server,
        href: '/dashboard/settings/general/?tab=technical',
        roles: ['admin'],
    },
    {
        title: tr('sectionMaintenance'),
        description: tr('sectionMaintenanceDescription'),
        icon: Database,
        href: '/dashboard/settings/general/?tab=maintenance',
        roles: ['admin'],
    },
];

    const { currentUser, setCurrentUser } = useUser();
    const { flags } = useFeatureFlags();

    const visible = SECTIONS.filter(
        s => (!s.roles || (currentUser && s.roles.includes(currentUser.role as string)))
            && (s.href !== '/dashboard/settings/gig-venues/' || flags.gigs_enabled)
    );

    return (
        <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 pb-12 animate-in fade-in slide-in-from-bottom-4 duration-700">
            <header className="pt-8 pb-8">
                <h1 className="text-3xl font-black text-gray-900 tracking-tight">{tr('settings')}</h1>
                <p className="text-gray-500 mt-1 font-medium">{currentUser?.role === 'student' ? tr('systemSettingsDescription') : tr('manageYourAccountStudioAndIntegrations')}</p>
                <div className="mt-4">
                    <label className="flex flex-wrap items-center gap-2 text-sm font-medium text-gray-700">
                        {tr('language')}
                        <select
                            className="min-h-11 rounded-lg border border-gray-200 bg-white px-3 text-gray-900"
                            value={locale}
                            disabled={isSavingLanguage}
                            onChange={event => changeLanguage(event.target.value)}
                        >
                            <option value="de" lang="de">Deutsch</option>
                            <option value="en" lang="en">English</option>
                        </select>
                    </label>
                    {languageSaveFailed && (
                        <p role="alert" className="mt-1 text-sm text-red-600">{tr('languageSaveFailed')}</p>
                    )}
                </div>
            </header>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                {visible.map(section => {
                    const Icon = section.icon;
                    return (
                        <Link
                            key={section.href}
                            href={section.href}
                            className="group flex items-start gap-4 p-5 bg-white border border-gray-100 rounded-2xl shadow-sm hover:shadow-md hover:border-primary/20 transition-all duration-150"
                        >
                            <div className="p-2.5 bg-primary/10 rounded-xl shrink-0 group-hover:bg-primary/15 transition-colors">
                                <Icon className="w-5 h-5 text-primary" />
                            </div>
                            <div className="flex-1 min-w-0">
                                <p className="font-bold text-gray-900 text-sm">{section.title}</p>
                                <p className="text-xs text-gray-500 mt-0.5 leading-snug">{section.description}</p>
                            </div>
                            <ChevronRight className="w-4 h-4 text-gray-300 group-hover:text-primary transition-colors mt-0.5 shrink-0" />
                        </Link>
                    );
                })}
            </div>
        </div>
    );
}
