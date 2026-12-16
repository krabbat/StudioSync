'use client'
import { ClearableSearchInput } from '@/components/ui/search-input'
import {useEffect,useRef,useState,type CSSProperties} from 'react'
import {useLocale,useTranslations} from 'next-intl'
import {Mail,Paperclip,RefreshCw,Search} from 'lucide-react'
import api from '@/services/api'

type Message={id:number;subject:string;date:string;from:string;to:string;preview:string;has_attachment:boolean;body?:string;attachments?:string[]}
type Page={enabled:boolean;configured:boolean;messages:Message[];has_more:boolean;syncing:boolean;reply_to:string}

export default function StudentMailWorkspace({family=false}:{family?:boolean}){
    const t=useTranslations('StudentMail')
    const locale=useLocale()
    const endpoint=family?'/core/family-mail/':'/core/student-mail/'
    const title=t(family?'familyTitle':'title')
    const [folder,setFolder]=useState<'inbox'|'sent'>('inbox')
    const [query,setQuery]=useState('')
    const [rows,setRows]=useState<Message[]>([])
    const [detail,setDetail]=useState<Message|null>(null)
    const [page,setPage]=useState<Page|null>(null)
    const [loading,setLoading]=useState(true)
    const [reading,setReading]=useState(false)
    const [error,setError]=useState(false)
    const [readError,setReadError]=useState(false)
    const [revision,setRevision]=useState(0)
    const generation=useRef(0)
    const selectedGeneration=useRef(0)
    const [offset,setOffset]=useState(0)
    useEffect(()=>{
        const token=++generation.current
        selectedGeneration.current++
        const abort=new AbortController()
        setLoading(true);setError(false);setDetail(null);setReading(false);setReadError(false);setRows([]);setPage(null)
        const timer=window.setTimeout(async()=>{
            try{
                const {data}=await api.get<Page>(endpoint,{signal:abort.signal,params:{folder,q:query,offset}})
                if(token===generation.current&&!abort.signal.aborted){setPage(data);setRows(data.messages)}
            }catch{if(token===generation.current&&!abort.signal.aborted)setError(true)}
            finally{if(token===generation.current&&!abort.signal.aborted)setLoading(false)}
        },180)
        return()=>{abort.abort();window.clearTimeout(timer)}
    },[endpoint,folder,query,offset,revision])
    useEffect(()=>{
        if(!page?.syncing||loading||detail||reading)return
        const timer=window.setTimeout(()=>setRevision(v=>v+1),4000)
        return()=>window.clearTimeout(timer)
    },[page?.syncing,loading,detail,reading,revision])
    async function open(row:Message){
        const token=++selectedGeneration.current
        setDetail(row);setReadError(false);setReading(true)
        try{
            const {data}=await api.get<Message>(endpoint+row.id+'/',{params:{folder}})
            if(token===selectedGeneration.current)setDetail(data)
        }catch{if(token===selectedGeneration.current){setDetail(null);setReadError(true)}}
        finally{if(token===selectedGeneration.current)setReading(false)}
    }
    const date=(iso:string)=>{const d=new Date(iso);return Number.isNaN(d.getTime())?'':d.toLocaleString(locale,{day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit',timeZone:'Europe/Berlin'})}
    const mailto=page?.reply_to?'mailto:'+encodeURIComponent(page.reply_to).replace(/%40/g,'@')+(folder==='inbox'&&detail?.subject?'?subject='+encodeURIComponent('Re: '+detail.subject):''):''
    return <section className="mail-workspace mail-student-workspace" style={{'--mail-list-width':'36%'} as CSSProperties} aria-label={title}>
        <div className="mail-list-pane workspace-panel">
            <div className="mail-toolbar mail-list-toolbar">
                <div className="flex gap-1">
                    {(['inbox','sent'] as const).map(f=><button type="button" className={'mail-folder-button '+(f===folder?'font-bold bg-primary/10 underline underline-offset-8 decoration-2':'')} key={f} aria-pressed={f===folder} onClick={()=>{setFolder(f);setOffset(0)}}>{t(f)}</button>)}
                </div>
                <button type="button" className="mail-icon" aria-label={t('refresh')} onClick={()=>setRevision(v=>v+1)}><RefreshCw size={17}/></button>
            </div>
            <div className="flex gap-2 items-center px-3 py-2 border-b"><Search size={16}/><ClearableSearchInput className="w-full min-w-0 rounded-design-control border px-3 py-2 text-sm" aria-label={t('search')} placeholder={t('search')} value={query} onChange={e=>{setQuery(e.target.value);setOffset(0)}} onClear={()=>{setQuery('');setOffset(0)}} wrapperClassName="flex-1 w-auto"/></div>
            <div className="mail-list-scroll">
                {loading?<p className="p-4 text-sm">{t('loading')}</p>:error?<p role="alert" className="p-4 text-sm text-error">{t('error')}</p>:!page?.enabled?<p className="p-4 text-sm">{t(family?'familyNotGranted':'notGranted')}</p>:!page.configured?<p className="p-4 text-sm">{t('notConfigured')}</p>:rows.length===0?<p className="p-4 text-sm">{t('empty')}</p>:rows.map(row=>
                    <button className="mail-message-content mail-student-message w-full text-left" aria-pressed={detail?.id===row.id} key={row.id} type="button" onClick={()=>void open(row)}>
                        <div className="mail-message-topline"><span className="mail-message-sender">{folder==='sent'?row.to:row.from}</span><span className="mail-message-date">{date(row.date)}</span></div>
                        <div className="mail-message-subject">{row.subject}</div>
                        <div className="mail-message-preview">{row.preview}{row.has_attachment&&<Paperclip className="inline ml-1" size={14}/>}</div>
                    </button>)}
                {page?.syncing&&!loading&&<p className="p-3 text-xs">{t('syncing')}</p>}
                {(offset>0||page?.has_more)&&<div className="flex gap-2 p-3"><button className="mail-secondary-button" disabled={offset===0||loading} onClick={()=>setOffset(v=>Math.max(0,v-40))}>{t('previous')}</button><button className="mail-secondary-button" disabled={!page?.has_more||loading} onClick={()=>setOffset(v=>v+40)}>{t('next')}</button></div>}
            </div>
        </div>
        <div className="mail-reader-pane workspace-panel">
            <div className="mail-toolbar mail-reader-toolbar">
                <div className="mail-reader-title">{title}</div>
                {mailto&&<a className="mail-secondary-button" href={mailto}>{t(detail&&folder==='inbox'?'replyExternal':'writeExternal')}</a>}
            </div>
            {readError?<p role="alert" className="p-4 text-error">{t('error')}</p>:detail?<div className="mail-reader-scroll">
                <h2 className="mail-reader-subject">{detail.subject}</h2>
                <div className="mail-reader-from"><div className="mail-sender-details"><strong>{t('fromLabel')}: {detail.from}</strong><span>{t('toLabel')}: {detail.to}</span><span>{date(detail.date)}</span></div></div>
                <div className="mail-body-text whitespace-pre-wrap break-words">{reading?t('loading'):detail.body||''}</div>
                {Boolean(detail.attachments?.length)&&<div className="mail-reader-attachments"><strong>{t('attachments')}</strong>{detail.attachments?.map((a,i)=><span key={i}><Paperclip size={15}/>{a}</span>)}<p>{t('attachmentHint')}</p></div>}
            </div>:<div className="mail-reader-empty"><Mail size={36}/><strong>{t('select')}</strong><span>{t(family?'familyReadonly':'readonly')}</span></div>}
        </div>
    </section>
}
