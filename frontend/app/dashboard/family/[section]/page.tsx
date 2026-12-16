'use client'

import {useParams} from 'next/navigation'
import FamilyPortalWorkspace, {type FamilyView} from '@/components/FamilyPortalWorkspace'

const views = ['board','calendar','lessons','invoices','materials','mail'] as const
export default function FamilySectionPage() {
    const params = useParams<{section:string}>()
    const section = views.find(view => view===params.section)
    return <FamilyPortalWorkspace view={(section || 'family') as FamilyView}/>
}
