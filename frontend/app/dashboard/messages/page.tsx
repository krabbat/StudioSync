'use client'

import MailWorkspace from '@/components/mail/MailWorkspace'
import StudentMailWorkspace from '@/components/mail/StudentMailWorkspace'
import {Suspense,useEffect,useState} from 'react'
import {useSearchParams} from 'next/navigation'
import {useTranslations} from 'next-intl'
import { ChatProvider } from '@/components/messaging/ChatProvider'
import { MessagingCenter } from '@/components/messaging/MessagingCenter'
import { useUser } from '@/contexts/UserContext'
import './mail.css'

// Admins preview the new mail surface. The previous chat implementation remains
// available to other roles until the mail replacement is fully functional.
export default function MessagesPage() {
    const { currentUser } = useUser()
    if (!currentUser) return null
    if (currentUser.role === 'student') return <Suspense fallback={null}><StudentMessages key={currentUser.id}/></Suspense>
    if (currentUser.role !== 'admin') {
        return (
            <ChatProvider>
                <MessagingCenter />
            </ChatProvider>
        )
    }
    return <AdminMessages/>
}

function StudentMessages(){
    const t=useTranslations('StudentMail')
    const thread=useSearchParams().get('thread')
    const [view,setView]=useState<'mail'|'chat'>(thread?'chat':'mail')
    useEffect(()=>{if(thread)setView('chat')},[thread])
    return <div className="h-full min-h-0 flex flex-col">
        <div className="mail-student-tabs workspace-filter-group shrink-0">
            {(['mail','chat'] as const).map(key=><button type="button" key={key} aria-pressed={view===key} className="workspace-filter" onClick={()=>setView(key)}>{t(key)}</button>)}
        </div>
        <div className="flex-1 min-h-0 overflow-hidden">{view==='mail'?<StudentMailWorkspace/>:<ChatProvider><MessagingCenter/></ChatProvider>}</div>
    </div>
}

function AdminMessages(){
 const t=useTranslations('StudentMail'),[internal,setInternal]=useState(false)
 return <div className="h-full min-h-0 flex flex-col"><div className="mail-student-tabs workspace-filter-group shrink-0"><button className="workspace-filter" aria-pressed={!internal} onClick={()=>setInternal(false)}>{t('mail')}</button><button className="workspace-filter" aria-pressed={internal} onClick={()=>setInternal(true)}>{t('internalMail')}</button></div><div className="flex-1 min-h-0 overflow-hidden">{internal?<StudentMailWorkspace/>:<MailWorkspace/>}</div></div>
}
