'use client'

import {useParams} from 'next/navigation'
import FamilyPortalWorkspace, {type FamilyView} from '@/components/FamilyPortalWorkspace'
import TeachingBoardOverview from '@/app/dashboard/goals/TeachingBoardOverview'
import ScheduleWorkspace from '@/components/ScheduleWorkspace'
import LessonsWorkspace from '@/components/LessonsWorkspace'
import ResourcesWorkspace from '@/app/dashboard/resources/ResourcesWorkspace'
import StudentMailWorkspace from '@/components/mail/StudentMailWorkspace'
import '@/app/dashboard/messages/mail.css'
import {useUser} from '@/contexts/UserContext'

const views = ['board','calendar','lessons','invoices','materials','mail'] as const
export default function FamilySectionPage() {
    const params = useParams<{section:string}>()
    const {currentUser} = useUser()
    const section = views.find(view => view===params.section)
    if(section==='board' && (currentUser?.role==='parent'||(currentUser?.role==='student'&&currentUser.family_access))) return <TeachingBoardOverview readOnly family/>
    if(section==='calendar' && (currentUser?.role==='parent'||(currentUser?.role==='student'&&currentUser.family_access))) return <ScheduleWorkspace family/>
    if(section==='lessons' && (currentUser?.role==='parent'||(currentUser?.role==='student'&&currentUser.family_access))) return <LessonsWorkspace family/>
    if(section==='materials' && (currentUser?.role==='parent'||(currentUser?.role==='student'&&currentUser.family_access))) return <ResourcesWorkspace family/>
    if(section==='mail' && (currentUser?.role==='parent'||(currentUser?.role==='student'&&currentUser.family_access))) return <div className="h-full min-h-0 flex flex-col"><div className="flex-1 min-h-0 overflow-hidden"><StudentMailWorkspace key={currentUser.id} family/></div></div>
    return <FamilyPortalWorkspace view={(section || 'family') as FamilyView}/>
}
