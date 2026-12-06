import type {PartStatus} from './concept'

// One repertoire scale for playing, sections, lists and history.
// Existing template status colors remain in use; violet is reserved for performances.
export const playRatingColors=['bg-muted-foreground/40','bg-error','bg-warning','bg-information','bg-success','bg-[#8252c7] dark:bg-[#c4a0f4]'] as const
export const playRatingText=['text-muted-foreground','text-error','text-warning','text-information','text-success','text-[#7040af] dark:text-[#d1b3fa]'] as const
export const playRatingClasses=['','bg-error-soft text-error','bg-warning-soft text-warning','bg-information-soft text-information','bg-success-soft text-success','bg-[#8252c7]/15 text-[#7040af] dark:bg-[#c4a0f4]/15 dark:text-[#d1b3fa]'] as const
export const playRatingLabel=(rating:number)=>rating===5?'repReady':'repRating'+rating
export const partStatusOrder:PartStatus[]=['open','difficulty','assisted','independent','secure']
export const partStatusRating:Record<PartStatus,number>={open:0,difficulty:1,assisted:2,independent:3,secure:4,working:0,introduced:0}
export const partStatusLabel=(status:PartStatus)=>status==='open'?'repPartOpen':status==='working'?'repPartWorking':status==='introduced'?'repPartIntroduced':playRatingLabel(partStatusRating[status])
export const partStatusColor=(status:PartStatus)=>playRatingColors[partStatusRating[status]]
export const partStatusText=(status:PartStatus)=>playRatingText[partStatusRating[status]]
export const partStatusClass=(status:PartStatus)=>partStatusRating[status]===0?'bg-muted text-muted-foreground':playRatingClasses[partStatusRating[status]]
