'use client'

import {useParams} from 'next/navigation'
import FamilyPortalWorkspace, {type FamilyView} from '@/components/FamilyPortalWorkspace'
import TeachingBoardOverview from '@/app/dashboard/goals/TeachingBoardOverview'
import ScheduleWorkspace from '@/components/ScheduleWorkspace'
import LessonsWorkspace from '@/components/LessonsWorkspace'
import {useUser} from '@/contexts/UserContext'

const views = ['board','calendar','lessons','invoices','materials','mail'] as const
export default function FamilySectionPage() {
    const params = useParams<{section:string}>()
    const {currentUser} = useUser()
    const section = views.find(view => view===params.section)
    if(section==='board' && (currentUser?.role==='parent'||(currentUser?.role==='student'&&currentUser.family_access))) return <TeachingBoardOverview readOnly family/>
    if(section==='calendar' && (currentUser?.role==='parent'||(currentUser?.role==='student'&&currentUser.family_access))) return <ScheduleWorkspace family/>
    if(section==='lessons' && (currentUser?.role==='parent'||(currentUser?.role==='student'&&currentUser.family_access))) return <LessonsWorkspace family/>
    return <FamilyPortalWorkspace view={(section || 'family') as FamilyView}/>
}
