'use client'
import {useState} from 'react'
import {useLocale,useTranslations} from 'next-intl'
import {differenceInCalendarDays,isValid,parseISO,subMonths} from 'date-fns'
import {ChevronRight} from 'lucide-react'
import {FilterGroup,WorkspacePanel} from '@/components/ui/workspace'
import {Button} from '@/components/ui/button'
import type {ConceptState,ExistingBoardEntry} from './concept'

export type OverviewPiece={id:string;title:string;start:string|null;legacy:boolean}

// Entry creation/update dates are not evidence of when a piece was first played.
export function currentOverviewPieces(state:ConceptState,board:ExistingBoardEntry[],today:string):OverviewPiece[]{
 const local=state.items.filter(i=>i.domain==='repertoire'&&i.status==='working').map(i=>{
  const starts=state.events.filter(e=>e.kind==='item'&&e.itemId===i.id&&e.itemStatus==='working'&&isValid(parseISO(e.date))&&e.date<=today).map(e=>e.date).sort()
  return {id:i.id,title:i.title,start:starts[0]??null,legacy:false}
 })
 const existing=board.filter(b=>!b.archived&&(b.category==='currentPieces'||(Boolean(b.work_id)&&b.status==='active'&&b.category!=='plannedPieces'&&b.category!=='wishes'))&&!['planned','achieved','abandoned','paused'].includes(b.status)).map(b=>({id:b.id,title:b.title,start:null,legacy:true}))
 return [...local,...existing]
}

export function OverviewPieces({pieces,onOpen,onRepertoire}:{pieces:OverviewPiece[];onOpen:(piece:OverviewPiece)=>void;onRepertoire:()=>void}){
 const t=useTranslations('TeachingConcept'),locale=useLocale()
 const [months,setMonths]=useState(6)
 const now=new Date(),start=subMonths(now,months),span=Math.max(1,differenceInCalendarDays(now,start))
 const dateFmt=new Intl.DateTimeFormat(locale,{day:'2-digit',month:'2-digit',year:'numeric'})
 const monthFmt=new Intl.DateTimeFormat(locale,{month:'short',year:'2-digit'})
 const ticks=[0,Math.floor(months/2),months].map(n=>subMonths(now,months-n))
 return <WorkspacePanel className="min-w-0 overflow-hidden">
  <div className="flex flex-wrap items-center gap-2 bg-muted/50 border-b border-border px-3 py-2 min-h-11"><h2 className="text-design-10 font-black uppercase tracking-widest text-muted-foreground flex-1">{t('currentPieces')} <span className="tabular-nums">({pieces.length})</span></h2>
   <FilterGroup className="shrink-0" role="group" aria-label={t('duration')}>{[3,6,12].map(n=><button key={n} type="button" className="workspace-filter px-2 text-design-10 font-black uppercase tracking-wide" aria-pressed={months===n} onClick={()=>setMonths(n)}>{t('piecePeriod',{count:n})}</button>)}</FilterGroup>
   <Button type="button" size="sm" variant="ghost" onClick={onRepertoire}>{t('repertoire')}<ChevronRight size={14}/></Button>
  </div>
  <div className="p-3 space-y-2">{pieces.length?<><div className="grid grid-cols-[minmax(8rem,1fr)_minmax(0,2fr)] gap-x-3 items-center bg-muted/50 border-b border-border px-2 py-1.5 text-design-10 font-black uppercase tracking-wide text-muted-foreground"><span>{t('workTitle')}</span><div className="flex justify-between gap-1 min-w-0">{ticks.map((d,i)=><span key={i} className="whitespace-nowrap">{i===2?t('today'):monthFmt.format(d)}</span>)}</div></div>
  <div className="max-h-40 overflow-y-auto overscroll-contain divide-y divide-border">{pieces.map(piece=>{
    const date=piece.start?parseISO(piece.start):null
    const days=date?Math.max(0,differenceInCalendarDays(now,date)):null
    const left=days===null?100:Math.max(0,100-days/span*100)
    return <button type="button" key={(piece.legacy?'legacy:':'local:')+piece.id} className="w-full grid grid-cols-[minmax(8rem,1fr)_minmax(0,2fr)] items-center gap-x-3 px-2 py-1.5 text-left min-h-11" onClick={()=>onOpen(piece)} aria-label={piece.title+(date?' · '+t('pieceSince',{date:dateFmt.format(date)}):' · '+t('pieceStartUnknown'))}>
      <span className="min-w-0 flex items-center gap-1"><span className="text-sm font-medium break-words flex-1">{piece.title}</span><ChevronRight size={14} className="shrink-0 text-muted-foreground"/></span>
      <span className="min-w-0 space-y-1">{date&&days!==null?<><span className="block h-2.5 rounded-full bg-muted relative overflow-hidden"><span className="absolute inset-y-0 right-0 bg-information rounded-full" style={{left:Math.min(99.5,left)+'%'}}/></span><span className="flex flex-wrap justify-between gap-x-2 text-xs text-muted-foreground"><span>{days>span?<span aria-label={t('pieceEarlier')}>← </span>:null}{t('pieceSince',{date:dateFmt.format(date)})}</span><span className="font-medium tabular-nums">{days<14?t('pieceDays',{count:days}):t('pieceWeeks',{count:Math.floor(days/7)})}</span></span></>:<span className="block text-xs text-muted-foreground">{t('pieceStartUnknown')}</span>}</span>
    </button>
  })}</div><p className="text-xs text-muted-foreground">{t('pieceDurationHint')}</p></>:<p className="text-sm text-muted-foreground">{t('empty')}</p>}</div>
 </WorkspacePanel>
}
