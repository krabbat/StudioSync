'use client'

import {useEffect, useState, type FormEvent} from 'react'
import {useLocale, useTranslations} from 'next-intl'
import {Eye, Edit, Music, UserRound} from 'lucide-react'
import {Button} from '@/components/ui/button'
import {BackButton} from '@/components/ui/back-navigation'
import {WorkspaceTable} from '@/components/ui/workspace'
import {useDashboardSubsection} from '@/contexts/DashboardLocationContext'
import {useUser} from '@/contexts/UserContext'
import PrivateImage from '@/components/PrivateImage'
import StudentSelfOverview, {type SelfStudent} from '@/components/StudentSelfOverview'
import StudentPersonalFields, {emptyStudentPersonal, type StudentPersonalData} from '@/components/StudentPersonalFields'
import StudentSelfContractDocuments from '@/components/StudentSelfContractDocuments'
import {toast} from 'react-hot-toast'
import api from '@/services/api'
import Link from 'next/link'

type Member = SelfStudent & StudentPersonalData & {avatar: string | null; can_edit: boolean}
type Billing = {name: string; student_id?: string; payment_method: string; recipient_name: string; recipient_email: string; recipient_address_line1: string; recipient_postal_code: string; recipient_city: string}
type Family = {id: string; name: string; communication: boolean; address: string[]; contact: {name: string; email: string; phone: string}; billing: {individual: boolean; profiles: Billing[]} | null; students: Member[]}
type Detail = Member & {
    contract: {contract_start_date: string; contract_adjustment_date: string | null; contract_year_start: string; lesson_minutes: number; monthly_amount: string; special_agreements: string} | null
    contract_end_date: string | null
    travel: {travel_enabled: boolean; travel_rate: string; travel_distance_km: string; monthly_amount: string} | null
    summary: {quota: number; credited: number; delivered: number; remaining: number} | null
    account_error: boolean
    lessons: {id: string; start: string; end: string; status: string}[]
    invoices: {id: string; number: string; month: string; amount: string; paid: string; status: string}[]
    resources: {id: string; title: string; has_file: boolean; url: string}[]
}
type Message = {id: number; subject: string; date: string; from: string; preview: string}
export type FamilyView = 'family' | 'dashboard' | 'board' | 'calendar' | 'lessons' | 'invoices' | 'materials' | 'mail'
type Tab = 'management' | 'members' | 'contract' | 'billing'
const root = (familyId: string) => '/core/family-portal/' + encodeURIComponent(familyId) + '/'
const memberRoot = (familyId: string, id: string) => root(familyId) + 'students/' + encodeURIComponent(id) + '/'
function dateOnly(value: string | null | undefined, locale: string) {
    return value ? new Date(value.length === 10 ? value + 'T12:00:00' : value).toLocaleDateString(locale, {day:'2-digit', month:'2-digit', year:'numeric'}) : '–'
}
function money(value: string | number, locale: string) {return Number(value).toLocaleString(locale, {style:'currency', currency:'EUR'})}
function readSelection(key: string) {try {return sessionStorage.getItem(key) || ''} catch {return ''}}
function storeSelection(key: string, value: string) {try {sessionStorage.setItem(key, value)} catch {}}

function DataField({label, value}: {label: string; value?: string | number | null}) {
    return <div className="min-w-0 space-y-1"><p className="text-xs font-semibold text-muted-foreground">{label}</p><p className="font-semibold break-words">{value || '–'}</p></div>
}

function MemberTable({family, open}: {family: Family; open: (id: string, edit: boolean) => void}) {
    const t = useTranslations('FamilyWorkspace')
    const s = useTranslations('Students')
    const locale = useLocale()
    return <div className="workspace-panel overflow-hidden">
        <div className="overflow-x-auto">
            <WorkspaceTable className="w-full border-separate border-spacing-0 whitespace-nowrap">
                <thead className="bg-muted"><tr>{[t('members'), s('statusColumn'), s('focusColumn'), s('teacherColumn'), s('nextColumn'), s('actionsColumn')].map((label,i) => <th key={i} className={'px-5 py-5 text-design-10 font-black uppercase tracking-widest text-muted-foreground ' + (i > 3 ? 'text-right' : 'text-left')}>{label}</th>)}</tr></thead>
                <tbody className="divide-y divide-border">
                    {family.students.map(member => <tr key={member.id} className="group hover:bg-accent/30 transition-all">
                        <td className="px-5 py-6"><button type="button" className="flex items-center gap-4 text-left" onClick={() => open(member.id,false)}>
                            <div className="w-12 h-12 shrink-0 rounded-design-group bg-muted flex items-center justify-center border-2 border-card shadow-design overflow-hidden">
                                {member.avatar ? <PrivateImage src={member.avatar} alt={s('studentPhoto',{name: member.name || ''})} className="w-full h-full object-cover" /> : <UserRound className="w-5 h-5 text-muted-foreground" />}
                            </div>
                            <div className="flex flex-col"><span className="font-black text-foreground tracking-tighter">{member.name}</span><span className="text-design-10 font-bold text-muted-foreground tracking-widest">{member.email}</span></div>
                        </button></td>
                        <td className="px-5 py-6"><span className={'inline-flex items-center gap-1.5 px-3 py-1 rounded-full border text-design-10 font-black uppercase tracking-widest ' + (member.is_active ? 'bg-success-soft text-success border-success/30' : 'bg-muted text-muted-foreground border-border')}><span className="w-1.5 h-1.5 rounded-full bg-current" />{s(member.is_active ? 'active' : 'inactive')}</span></td>
                        <td className="px-5 py-6"><div className="flex gap-2">{(member.instruments?.length ? member.instruments : [member.instrument || s('foundation')]).map(inst => <span key={inst} className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-design-control bg-information-soft text-information border border-information/30 text-design-9 font-black uppercase tracking-wider"><Music className="w-3 h-3" />{inst}</span>)}</div></td>
                        <td className="px-5 py-6 text-sm font-bold">{member.teacher?.name || s('unassigned')}</td>
                        <td className="px-5 py-6 text-right text-design-10 font-black uppercase tracking-widest text-primary-text">{member.next_lesson ? dateOnly(member.next_lesson,locale) : s('datePending')}</td>
                        <td className="px-5 py-6"><div className="flex justify-end gap-2">
                            <Button variant="ghost" size="icon" title={s('viewProfile')} aria-label={s('viewProfile')} onClick={() => open(member.id,false)}><Eye className="w-5 h-5" /></Button>
                            {member.can_edit && <Button variant="ghost" size="icon" title={t('editMember')} aria-label={t('editMember')} onClick={() => open(member.id,true)}><Edit className="w-4 h-4" /></Button>}
                        </div></td>
                    </tr>)}
                    {!family.students.length && <tr><td colSpan={6} className="p-8 text-center text-muted-foreground">{t('noMembers')}</td></tr>}
                </tbody>
            </WorkspaceTable>
        </div>
    </div>
}

function MemberEditor({family, member, onSaved, onBack}: {family: Family; member: Member; onSaved: (member: Member) => void; onBack: () => void}) {
    const t = useTranslations('MyAccount')
    const [value,setValue] = useState<StudentPersonalData>({...emptyStudentPersonal, first_name:member.first_name || '', last_name:member.last_name || '', email:member.email || '', phone:member.phone || '', birth_date:member.birth_date || '', address_line1:member.address_line1 || '', postal_code:member.postal_code || '', city:member.city || '', emergency_contact_name:member.emergency_contact_name || '', emergency_contact_first_name:member.emergency_contact_first_name || '', emergency_contact_last_name:member.emergency_contact_last_name || '', emergency_contact_phone:member.emergency_contact_phone || ''})
    const [busy,setBusy] = useState(false)
    async function save(event: FormEvent<HTMLFormElement>) {
        event.preventDefault()
        if (busy) return
        setBusy(true)
        try {
            const {first_name,last_name,email,phone,address_line1,postal_code,city,emergency_contact_first_name,emergency_contact_last_name,emergency_contact_phone} = value
            const {data} = await api.patch(memberRoot(family.id,member.id), {first_name,last_name,email,phone,address_line1,postal_code,city,emergency_contact_first_name,emergency_contact_last_name,emergency_contact_phone})
            toast.success(t('saved')); onSaved(data)
        } catch {toast.error(t('saveFailed'))} finally {setBusy(false)}
    }
    return <div className="max-w-6xl mx-auto space-y-6 p-3 sm:p-6">
        <BackButton onClick={onBack} disabled={busy}/>
        <h1 className="workspace-title">{t('editTitle')} · {member.name}</h1>
        <form onSubmit={save} className="bg-card rounded-design-control border border-border p-3 sm:p-8 space-y-6">
            <StudentPersonalFields referenceForm birthDateReadOnly value={value} onChange={patch => setValue(old => ({...old,...patch}))} profilePhoto={member.avatar ? <PrivateImage src={member.avatar} alt={t('photo')} className="w-20 h-20 rounded-design-group object-cover" /> : undefined}/>
            <Button type="submit" disabled={busy}>{t(busy ? 'saving' : 'save')}</Button>
        </form>
    </div>
}

function ContractView({family, details}: {family: Family; details: Detail[]}) {
    const t = useTranslations('FamilyWorkspace')
    const a = useTranslations('FamilyAccess')
    const locale = useLocale()
    return <div className="space-y-6">{details.map(d => <div key={d.id} className="space-y-3">
        <section className="workspace-panel p-6 space-y-4">
            <h2 className="text-xl font-bold">{d.name}</h2>
            {d.contract ? <div className="rounded-design-control border border-border bg-muted p-6 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
                <DataField label={t('contractStart')} value={dateOnly(d.contract.contract_start_date,locale)}/>
                <DataField label={t('contractEnd')} value={dateOnly(d.contract_end_date,locale)}/>
                <DataField label={t('duration')} value={d.contract.lesson_minutes + ' ' + a('minutes')}/>
                <DataField label={t('monthly')} value={money(d.contract.monthly_amount,locale)}/>
                {d.travel?.travel_enabled && <><DataField label={t('travel')} value={money(d.travel.monthly_amount,locale)}/><DataField label={t('distance')} value={d.travel.travel_distance_km + ' km'}/></>}
                <div className="sm:col-span-2"><DataField label={t('agreements')} value={d.contract.special_agreements}/></div>
            </div> : <p>{a('noContract')}</p>}
        </section>
        <StudentSelfContractDocuments studentId={d.id} referenceForm apiRoot={memberRoot(family.id,d.id)}/>
    </div>)}</div>
}

function BillingView({family}: {family: Family}) {
    const t = useTranslations('FamilyWorkspace')
    const b = useTranslations('StudentSelfBilling')
    if (!family.billing) return <p className="workspace-panel p-6 text-muted-foreground">{t('billingRestricted')}</p>
    return <section className="workspace-panel p-6 space-y-6"><h2 className="text-xl font-bold">{t(family.billing.individual ? 'individualBilling' : 'collectiveBilling')}</h2>
        {!family.billing.profiles.length && <p className="text-muted-foreground">{t('noBilling')}</p>}
        {family.billing.profiles.map(row => <div key={row.student_id || family.id} className="rounded-design-control border border-border bg-muted p-6 space-y-4">
            {family.billing?.individual && <h3 className="font-bold">{row.name}</h3>}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <DataField label={b('payment')} value={row.payment_method === 'bank_transfer' ? b('bank') : row.payment_method === 'cash' ? b('cash') : row.payment_method === 'paypal' ? 'PayPal' : row.payment_method}/>
                <DataField label={b('recipient')} value={row.recipient_name}/>
                <DataField label={b('email')} value={row.recipient_email}/>
                <DataField label={b('address')} value={[row.recipient_address_line1,[row.recipient_postal_code,row.recipient_city].filter(Boolean).join(' ')].filter(Boolean).join(', ')}/>
            </div>
        </div>)}
    </section>
}

async function downloadFile(url: string, name: string) {
    const {data} = await api.get(url,{responseType:'blob'})
    const src = URL.createObjectURL(data)
    const link = document.createElement('a'); link.href=src; link.download=name
    document.body.appendChild(link); link.click(); link.remove()
    window.setTimeout(() => URL.revokeObjectURL(src),60000)
}

function FamilyMail({family}: {family: Family}) {
    const t = useTranslations('FamilyAccess')
    const w = useTranslations('FamilyWorkspace')
    const locale = useLocale()
    const [messages,setMessages] = useState<Message[]>([])
    const [message,setMessage] = useState<{subject:string;body:string}|null>(null)
    const [hasMore,setHasMore] = useState(false)
    const [loading,setLoading] = useState(true)
    const [error,setError] = useState(false)
    const base = root(family.id) + 'mail/'
    useEffect(() => {
        if (!family.communication) {setLoading(false); return}
        let active = true
        api.get(base).then(({data}) => {if (active) {setMessages(data.messages);setHasMore(data.has_more)}})
            .catch(() => {if (active) setError(true)}).finally(() => {if (active) setLoading(false)})
        return () => {active=false}
    },[base,family.communication])
    async function more() {try {const {data}=await api.get(base,{params:{offset:messages.length}});setMessages(old=>[...old,...data.messages]);setHasMore(data.has_more)}catch{setError(true)}}
    async function read(id: number) {try {const {data}=await api.get(base+id+'/');setMessage(data)}catch{setError(true)}}
    if (!family.communication) return <p className="workspace-panel p-6">{w('mailRestricted')}</p>
    return <section className="workspace-panel p-6 space-y-3">
        {loading && <p>{t('loading')}</p>}{error && <p role="alert" className="text-error">{t('actionError')}</p>}
        {message && <div className="rounded-design-control border border-border p-4"><Button variant="outline" onClick={()=>setMessage(null)}>{t('close')}</Button><h2 className="font-bold py-2">{message.subject}</h2><p className="whitespace-pre-wrap break-words">{message.body}</p></div>}
        {messages.map(m=><button key={m.id} type="button" className="block w-full text-left border border-border rounded-design-control p-3" onClick={()=>void read(m.id)}><strong>{m.subject}</strong><p className="text-sm text-muted-foreground">{m.from} · {new Date(m.date).toLocaleString(locale)}</p><p className="text-sm">{m.preview}</p></button>)}
        {!loading && !messages.length && !error && <p>{w('empty')}</p>}
        {hasMore && <Button variant="outline" onClick={()=>void more()}>{t('more')}</Button>}
    </section>
}

function FamilyData({view,family,details}: {view: FamilyView; family: Family; details: Detail[]}) {
    const t = useTranslations('FamilyWorkspace')
    const a = useTranslations('FamilyAccess')
    const locale = useLocale()
    const fetchFile = (url:string,name:string) => void downloadFile(url,name).catch(()=>toast.error(a('actionError')))
    if (view === 'calendar') {
        const rows = details.flatMap(d => d.lessons.map(l => ({...l,member:d.name,memberId:d.id}))).sort((a,b)=>a.start.localeCompare(b.start))
        return <section className="workspace-panel p-6 space-y-3">{!rows.length && <p>{t('empty')}</p>}{rows.map(l=><div key={l.memberId+':'+l.id} className="flex flex-wrap justify-between gap-2 border-b border-border py-3"><span>{new Date(l.start).toLocaleString(locale)} · {l.member}</span><span>{a('lessonStatus.'+(['scheduled','in_progress','completed','cancelled','no_show'].includes(l.status)?l.status:'scheduled'))}</span></div>)}</section>
    }
    if (view === 'invoices') {
        const invoices = new Map<string,{id:string;number:string;amount:number;paid:number;memberId:string}>()
        for (const d of details) for (const i of d.invoices) {
            const old = invoices.get(i.id)
            if (old) {old.amount += Number(i.amount);old.paid += Number(i.paid)}
            else invoices.set(i.id,{id:i.id,number:i.number,amount:Number(i.amount),paid:Number(i.paid),memberId:d.id})
        }
        return <section className="workspace-panel p-6 space-y-3">{!invoices.size && <p>{t('empty')}</p>}{Array.from(invoices.values()).map(i=><div key={i.id} className="flex flex-wrap justify-between items-center gap-3 border-b border-border py-3"><strong>{i.number}</strong><span>{money(i.amount,locale)} · {a('paidAmount')}: {money(i.paid,locale)}</span><Button variant="outline" onClick={()=>fetchFile(memberRoot(family.id,i.memberId)+'invoices/'+i.id+'/',i.number+'.pdf')} aria-label={a('downloadInvoicePdf',{number:i.number})}>PDF</Button></div>)}</section>
    }
    return <div className="space-y-4">{details.map(d=><section key={d.id} className="workspace-panel p-6 space-y-4"><h2 className="text-lg font-bold">{d.name}</h2>
        {view === 'lessons' ? <>
            {d.account_error ? <p className="text-error">{t('accountError')}</p> : d.summary ? <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">{(['quota','credited','delivered','remaining'] as const).map(key=><div key={key} className="rounded-design-control border border-border bg-muted p-4"><DataField label={t(key)} value={String(d.summary?.[key] ?? 0)}/></div>)}</div> : <p>{a('noContract')}</p>}
            {d.lessons.map(l=><div key={l.id} className="flex justify-between gap-2 border-b border-border py-2"><span>{new Date(l.start).toLocaleString(locale)}</span><span>{a('lessonStatus.'+(['scheduled','in_progress','completed','cancelled','no_show'].includes(l.status)?l.status:'scheduled'))}</span></div>)}
        </> : view === 'materials' ? <>{!d.resources.length && <p>{t('empty')}</p>}{d.resources.map(r=><div key={r.id} className="flex justify-between gap-2 border-b border-border py-2"><span>{r.title}</span>{r.has_file ? <Button variant="outline" onClick={()=>fetchFile(memberRoot(family.id,d.id)+'resources/'+r.id+'/',r.title)}>{a('download')}</Button> : r.url && /^https?:\/\//i.test(r.url) ? <a href={r.url} target="_blank" rel="noopener noreferrer">{a('open')}</a> : null}</div>)}</> : null}
    </section>)}</div>
}

export default function FamilyPortalWorkspace({view = 'family'}: {view?: FamilyView}) {
    const t = useTranslations('FamilyWorkspace')
    const a = useTranslations('FamilyAccess')
    const sidebar = useTranslations('Sidebar')
    const {currentUser} = useUser()
    const [families,setFamilies] = useState<Family[]>([])
    const [familyId,setFamilyId] = useState('')
    const [studentId,setStudentId] = useState('')
    const [tab,setTab] = useState<Tab>('members')
    const [profile,setProfile] = useState<'view'|'edit'|null>(null)
    const [details,setDetails] = useState<Detail[]>([])
    const [loading,setLoading] = useState(true)
    const [detailLoading,setDetailLoading] = useState(false)
    const [error,setError] = useState(false)
    const [detailError,setDetailError] = useState(false)
    const storage = 'studiosync-family:' + (currentUser?.id || '')
    const family = families.find(f=>f.id===familyId)
    const member = family?.students.find(s=>s.id===studentId)
    useDashboardSubsection(view === 'family' ? t(profile ? 'memberProfile' : tab) : '')
    useEffect(() => {
        if (!currentUser?.id) return
        let active=true
        setLoading(true);setError(false);setFamilies([]);setFamilyId('');setStudentId('')
        api.get('/core/family-portal/').then(({data}: {data:Family[]})=>{
            if(!active)return
            const selected=data.find(f=>f.id===readSelection(storage)) || data[0]
            setFamilies(data);setFamilyId(selected?.id || '')
            const previous=readSelection(storage+':member')
            setStudentId(selected?.students.find(s=>s.id===previous)?.id || selected?.students[0]?.id || '')
        }).catch(()=>{if(active)setError(true)}).finally(()=>{if(active)setLoading(false)})
        return()=>{active=false}
    },[currentUser?.id,storage])
    const needsDetails = view === 'family' ? tab === 'contract' : ['calendar','lessons','invoices','materials'].includes(view)
    const all = view === 'family' || view === 'calendar' || view === 'invoices' || view === 'lessons'
    useEffect(()=>{
        setDetails([]);setDetailError(false)
        if (!family || !needsDetails) {setDetailLoading(false);return}
        let active=true
        const members = all || !studentId ? family.students : family.students.filter(s=>s.id===studentId)
        setDetailLoading(true)
        Promise.all(members.map(s=>api.get(memberRoot(family.id,s.id)).then(({data})=>data as Detail)))
            .then(rows=>{if(active)setDetails(rows)})
            .catch(()=>{if(active)setDetailError(true)})
            .finally(()=>{if(active)setDetailLoading(false)})
        return()=>{active=false}
    },[family,studentId,needsDetails,all])
    function chooseMember(id:string) {setStudentId(id);storeSelection(storage+':member',id)}
    function chooseFamily(id:string) {setFamilyId(id);storeSelection(storage,id);chooseMember(families.find(f=>f.id===id)?.students[0]?.id || '');setProfile(null)}
    function open(id:string,edit:boolean) {chooseMember(id);setProfile(edit?'edit':'view')}
    function saved(updated:Member) {setFamilies(old=>old.map(f=>f.id===familyId?{...f,students:f.students.map(s=>s.id===updated.id?{...s,...updated}:s)}:f));setProfile('view')}
    const heading = view === 'family' ? a('family') : view === 'dashboard' ? sidebar('dashboard') : view === 'board' ? sidebar('lessonBoard') : view === 'calendar' ? sidebar('studentCalendar') : view === 'lessons' ? sidebar('studentLessonOverview') : view === 'invoices' ? sidebar('studentInvoices') : view === 'materials' ? sidebar('resources') : sidebar('studentMailClient')
    if (family && member && view==='family' && profile==='edit' && member.can_edit) return <MemberEditor key={member.id} family={family} member={member} onSaved={saved} onBack={()=>setProfile('view')}/>
    if (family && member && view==='family' && profile) return <div className="space-y-2 p-3 sm:p-6"><BackButton onClick={()=>setProfile(null)}/><StudentSelfOverview student={member} account={{first_name:member.first_name,last_name:member.last_name,avatar:member.avatar}} onEdit={member.can_edit?()=>setProfile('edit'):undefined}/></div>
    return <div className="w-full px-4 sm:px-6 lg:px-8 pb-12 space-y-6 pt-4">
        {view==='family' && <nav aria-label={a('family')} className="flex overflow-x-auto gap-3 border-b border-border">
            {(['management','members','contract','billing'] as const).map(key=><button key={key} type="button" aria-pressed={tab===key} onClick={()=>{setTab(key);setProfile(null)}} className={'shrink-0 whitespace-nowrap px-4 py-4 font-medium border-b-2 '+(tab===key?'border-primary text-primary-text':'border-transparent text-muted-foreground')}>{t(key)}</button>)}
        </nav>}
        <header className="flex items-center flex-wrap justify-between gap-3"><h1 className="workspace-title">{heading}</h1>{families.length>1&&<label className="text-sm font-medium">{a('family')}<select className="ml-2 workspace-control" value={familyId} onChange={e=>chooseFamily(e.target.value)}>{families.map(f=><option key={f.id} value={f.id}>{f.name}</option>)}</select></label>}</header>
        {loading?<p role="status">{a('loading')}</p>:error?<p role="alert" className="text-error">{a('loadError')}</p>:!family?<p>{a('noAccess')}</p>:<>
            {view==='family' && tab==='management' && <section className="workspace-panel p-6 space-y-6"><h2 className="text-xl font-bold">{family.name}</h2><div className="rounded-design-control border border-border bg-muted p-6 grid grid-cols-1 sm:grid-cols-2 gap-5"><DataField label={t('familyAddress')} value={family.address?.filter(Boolean).join(', ')}/><DataField label={t('accountContact')} value={family.contact?.name}/><DataField label={t('email')} value={family.contact?.email}/><DataField label={t('phone')} value={family.contact?.phone}/></div></section>}
            {view==='family' && tab==='members' && <>
                {currentUser?.role==='student'&&currentUser.family_access&&<div className="flex justify-end"><Link className="inline-flex rounded-design-control border border-border px-4 py-2 font-semibold" href="/dashboard/family/board">{sidebar('lessonBoard')}</Link><Link className="inline-flex rounded-design-control border border-border px-4 py-2 font-semibold ml-2" href="/dashboard/family/calendar">{sidebar('studentCalendar')}</Link><Link className="inline-flex rounded-design-control border border-border px-4 py-2 font-semibold ml-2" href="/dashboard/family/lessons">{sidebar('studentLessonOverview')}</Link><Link className="inline-flex rounded-design-control border border-border px-4 py-2 font-semibold ml-2" href="/dashboard/family/materials">{sidebar('resources')}</Link><Link className="inline-flex rounded-design-control border border-border px-4 py-2 font-semibold ml-2" href="/dashboard/family/mail">{sidebar('studentMailClient')}</Link></div>}
                <MemberTable family={family} open={open}/>
            </>}
            {view==='family' && tab==='billing' && <BillingView family={family}/>}
            {view==='dashboard' && <section className="workspace-panel p-6 space-y-4"><h2 className="text-xl font-bold">{family.name}</h2><p>{t('dashboardDeferred')}</p><Link className="inline-flex rounded-design-control border border-border px-4 py-2 font-semibold" href="/dashboard/family">{t('members')}</Link></section>}
            {view==='board' && <p className="workspace-panel p-6 text-muted-foreground">{t('boardDeferred')}</p>}
            {view==='mail' && <FamilyMail key={family.id} family={family}/>}
            {(view==='materials'||view==='board') && <label className="flex flex-wrap items-center gap-3 text-sm font-medium">{t('members')}<select className="workspace-control" value={studentId} onChange={e=>chooseMember(e.target.value)}>{family.students.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select></label>}
            {needsDetails && (detailLoading ? <p role="status">{a('loading')}</p> : detailError ? <p role="alert" className="text-error">{a('loadError')}</p> : view==='family' ? <ContractView family={family} details={details}/> : <FamilyData view={view} family={family} details={details}/>)}
        </>}
    </div>
}
