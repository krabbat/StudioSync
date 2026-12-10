'use client'

import Link from 'next/link'
import {ArrowRight} from 'lucide-react'
import {useTranslations} from 'next-intl'
import type {ReactNode} from 'react'
import {useUser} from '@/contexts/UserContext'

export default function ResourceSectionHeading({active,children}:{active:'materials'|'links';children?:ReactNode}){
 const t=useTranslations('LinkLibrary')
 const {currentUser}=useUser()
 if(currentUser?.role!=='admin'&&currentUser?.role!=='teacher')return <>{t('materials')}{children}</>
 const item=(section:'materials'|'links')=>section===active
  ?<span aria-current="page">{t(section)}</span>
  :<Link href={section==='links'?'/dashboard/resources?view=links':'/dashboard/resources'}
     className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-design-control text-base font-semibold normal-case tracking-normal text-muted-foreground transition-colors hover:text-primary-text focus-visible:outline focus-visible:outline-ring">
     {t(section)}<ArrowRight size={16} aria-hidden="true"/>
   </Link>
 return <span className="inline-flex max-w-full items-center gap-3">
  {item('materials')}<span aria-hidden="true" className="h-6 w-px shrink-0 bg-border"/>{item('links')}{children}
 </span>
}
