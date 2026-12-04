'use client'

import { useTranslations } from 'next-intl'
import Link from 'next/link'
import { Building2, Grid3X3, Package, Calendar, Zap, Clock, ArrowRight, Layers } from 'lucide-react'
import { Button } from '@/components/ui/button'

const PLANNED_FEATURES = [
    {
        icon: Grid3X3,
        color: 'bg-information-soft text-information',
        title: 'Drag & Drop Canvas',
        description: 'Visually arrange rooms on an interactive grid. Position studios, waiting areas, and practice halls with precision.',
    },
    {
        icon: Building2,
        color: 'bg-category-violet-soft text-category-violet',
        title: 'Room Configuration',
        description: 'Define room capacity, hourly rates, and equipment. Create "Lesson Room A", "Performance Hall", and more.',
    },
    {
        icon: Package,
        color: 'bg-warning-soft text-warning',
        title: 'Inventory Integration',
        description: 'Link instruments and equipment to specific rooms. Know exactly where every piano and drum kit lives.',
    },
    {
        icon: Calendar,
        color: 'bg-success-soft text-success',
        title: 'Live Occupancy View',
        description: 'See which rooms are in use in real-time. Color-coded status overlays show bookings as they happen.',
    },
    {
        icon: Zap,
        color: 'bg-information-soft text-information',
        title: 'Smart Scheduling',
        description: 'Students and teachers can book specific rooms during lesson scheduling — no more double bookings.',
    },
    {
        icon: Layers,
        color: 'bg-category-pink-soft text-category-pink',
        title: 'Multi-Studio Support',
        description: 'Manage layouts for multiple studio locations from a single central dashboard.',
    },
]

export default function StudioBuilderPage() {
  const t = useTranslations('StudioBuilder')
    return (
        <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-12 space-y-14">

            {/* Hero */}
            <div className="relative overflow-hidden bg-primary rounded-design-panel p-12 md:p-16 text-primary-foreground shadow-design-raised">
                {/* Decorative circles */}
                <div className="absolute -top-16 -right-16 w-64 h-64 bg-card/5 rounded-full" />
                <div className="absolute -bottom-20 -left-20 w-80 h-80 bg-card/5 rounded-full" />

                <div className="relative z-10 flex flex-col items-start gap-8">
                    <div className="flex items-center gap-4">
                        <div className="w-16 h-16 bg-card/20 backdrop-blur-sm rounded-design-group flex items-center justify-center border border-primary-foreground/20">
                            <Building2 className="w-8 h-8 text-primary-foreground" />
                        </div>
                        <div>
                            <div className="flex items-center gap-3 mb-1">
                                <h1 className="workspace-title !text-primary-foreground">{t('studioBuilder')}</h1>
                                <span className="px-3 py-1 bg-card/20 text-primary-foreground text-design-10 font-black uppercase tracking-widest rounded-full border border-primary-foreground/30">
                                    {t('comingSoon')}
                                </span>
                            </div>
                            <p className="text-primary-foreground/90 font-medium text-lg">{t('visualStudioLayoutDesigner')}</p>
                        </div>
                    </div>

                    <p className="text-primary-foreground/90 text-lg font-medium max-w-xl leading-relaxed">
                        Design your physical studio space visually — drag and drop rooms, link equipment, 
                        and see live occupancy in real-time. The Studio Builder is currently in development.
                    </p>

                    <div className="flex items-center gap-3 bg-card/10 border border-primary-foreground/20 rounded-design-group px-5 py-3.5">
                        <Clock className="w-5 h-5 text-primary-foreground/90 flex-shrink-0" />
                        <p className="text-sm font-semibold text-primary-foreground">
                            {t('roomsAreCurrentlyManagedFromThe')} <strong>{t('studios')}</strong> page. 
                            The visual builder is coming in a future update.
                        </p>
                    </div>

                    <div className="flex flex-wrap gap-3">
                        <Link href="/dashboard/studios">
                            <Button className="bg-card text-information hover:bg-accent/90 font-black gap-2 px-6 py-5 rounded-design-control shadow-design-raised">
                                {t('manageStudiosNow')}
                                <ArrowRight className="w-4 h-4" />
                            </Button>
                        </Link>
                        <Link href="/dashboard/inventory">
                            <Button variant="outline" className="border-primary-foreground/40 text-primary-foreground hover:bg-accent/10 font-semibold gap-2 px-6 py-5 rounded-design-control bg-card/5">
                                {t('viewInventory')}
                            </Button>
                        </Link>
                    </div>
                </div>
            </div>

            {/* Feature Preview */}
            <div className="space-y-6">
                <div className="flex items-center gap-4">
                    <h2 className="text-2xl font-black text-foreground uppercase tracking-tight">{t('whatSBeingBuilt')}</h2>
                    <div className="flex-1 h-px bg-muted" />
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                    {PLANNED_FEATURES.map((feature, i) => (
                        <div
                            key={i}
                            className="bg-card rounded-design-panel border border-border p-7 shadow-design hover:shadow-design-raised hover:-translate-y-1 transition-all group"
                        >
                            <div className={`w-12 h-12 rounded-design-group flex items-center justify-center mb-5 ${feature.color} group-hover:scale-110 transition-transform`}>
                                <feature.icon className="w-6 h-6" />
                            </div>
                            <h3 className="text-base font-black text-foreground uppercase tracking-tight mb-2">{feature.title}</h3>
                            <p className="text-sm text-muted-foreground font-medium leading-relaxed">{feature.description}</p>
                        </div>
                    ))}
                </div>
            </div>

            {/* Current Alternative */}
            <div className="bg-warning-soft border border-warning/30 rounded-design-panel p-8 flex flex-col sm:flex-row gap-6 items-start">
                <div className="w-12 h-12 bg-warning-soft rounded-design-group flex items-center justify-center flex-shrink-0">
                    <Building2 className="w-6 h-6 text-warning" />
                </div>
                <div className="flex-1 space-y-3">
                    <h3 className="text-base font-black text-warning uppercase tracking-tight">
                        {t('useStudiosInTheMeantime')}
                    </h3>
                    <p className="text-sm text-warning font-medium leading-relaxed max-w-xl">
                        {t('youCanCreateAndManageStudioRoomsTodayFromThe')} <strong>{t('studios')}</strong> page. 
                        Rooms can be assigned to bookings in the schedule, and inventory items can be linked to them.
                        The Studio Builder will add a visual drag-and-drop layer on top of this foundation.
                    </p>
                    <div className="pt-1">
                        <Link href="/dashboard/studios">
                            <Button className="bg-primary hover:bg-primary-hover text-primary-foreground font-black gap-2 rounded-design-control px-5 py-4 text-xs uppercase tracking-widest shadow-design ">
                                {t('goToStudios')}
                                <ArrowRight className="w-3.5 h-3.5" />
                            </Button>
                        </Link>
                    </div>
                </div>
            </div>
        </div>
    )
}
