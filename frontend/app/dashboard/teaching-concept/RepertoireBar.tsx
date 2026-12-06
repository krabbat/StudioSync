'use client'
import {useLocale,useTranslations} from 'next-intl'
import {ChevronRight} from 'lucide-react'
import type {ConceptState,ExistingBoardEntry} from './concept'
import {repertoireSegments,type RepertoireSort} from './repertoire'

import {playRatingColors,playRatingLabel} from './playRatings'

const ratings={difficulty:1,refresh:2,safe:3,secure:4,ready:5,unrated:0} as const
const label=(color:keyof typeof ratings)=>color==='unrated'?'repNotRated':playRatingLabel(ratings[color])

export default function RepertoireBar({state,board,sort,onOpen,onList}:{state:ConceptState;board:ExistingBoardEntry[];sort:RepertoireSort;onOpen:(id:string)=>void;onList:()=>void}){
 const t=useTranslations('TeachingConcept'),locale=useLocale()
 const segments=repertoireSegments(state,board,sort,locale)
 const ready=segments.filter(s=>s.color==='ready').length
 const capacity=24
 return <div className="min-w-0 space-y-2 pb-2" data-repertoire-bar="variant-b">
  <div className="flex items-center justify-between gap-2">
   <button type="button" className="flex items-center gap-1 text-sm font-medium" onClick={onList}>{t('repertoire')}<ChevronRight size={14}/></button>
   <span className="text-sm tabular-nums whitespace-nowrap">{t('repBarCount',{count:segments.length,ready})}</span>
  </div>
  <div className="rounded-design-control bg-muted p-1 overflow-x-auto overscroll-x-contain" aria-label={t('repertoire')}>
   <div className="grid gap-1 min-w-full" style={{gridTemplateColumns:'repeat('+Math.max(capacity,segments.length)+', minmax(0, 1fr))',width:Math.max(100,segments.length/capacity*100)+'%'}}>
    {segments.map(({piece,color})=><button type="button" key={piece.id} className={'h-6 sm:h-7 rounded-design-control focus-visible:ring-2 focus-visible:ring-ring '+playRatingColors[ratings[color]]} aria-label={piece.title+' · '+t(label(color))} title={piece.title+' · '+t(label(color))} onClick={()=>onOpen(piece.id)}/>)}
    {!segments.length&&<div className="h-6 sm:h-7" aria-hidden/>}
   </div>
  </div>
  <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
   {(['difficulty','refresh','safe','secure','ready',...(segments.some(s=>s.color==='unrated')?['unrated' as const]:[])] as const).map(color=><span key={color} className="flex items-center gap-1.5 text-xs text-muted-foreground"><span className={'inline-block w-2.5 h-2.5 rounded-full '+playRatingColors[ratings[color]]}/>{t(label(color))}</span>)}
  </div>
 </div>
}
