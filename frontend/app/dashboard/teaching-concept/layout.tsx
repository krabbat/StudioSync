'use client'
import type {ReactNode} from 'react'
import {useTranslations} from 'next-intl'
import {useUser} from '@/contexts/UserContext'
import ConceptWorkspace from './ConceptWorkspace'
export default function ConceptLayout({children}:{children:ReactNode}){
 const {currentUser,isLoading}=useUser()
 const t=useTranslations('TeachingConcept')
 if(isLoading)return <p className="p-4" role="status">{t('loading')}</p>
 if(currentUser?.role!=='admin')return <p className="p-4" role="alert">{t('accessDenied')}</p>
 return <ConceptWorkspace key={currentUser.id}>{children}</ConceptWorkspace>
}
