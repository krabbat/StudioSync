export const domains = ['repertoire','reading','rhythm','harmony','technique','ear','improvisation','composition','projects'] as const
export type Domain = typeof domains[number]
export const views = ['overview','chronology',...domains,'planning','blocks'] as const
export type View = typeof views[number]
export const statuses = ['open','introduced','working','secure','difficulty'] as const
export type Status = typeof statuses[number]
export const statusClass: Record<Status,string> = {open:'bg-muted-foreground/40',introduced:'bg-information',working:'bg-warning',secure:'bg-success',difficulty:'bg-error'}
export const itemStatuses = ['planned','working','paused','done','abandoned'] as const
export type ItemStatus = typeof itemStatuses[number]
export type Topic = {id:string; domain:Domain; labelKey?:string; title?:string}
export const topicKeys: Record<Domain,string[]> = {
 repertoire:['pieces','review','performance'],reading:['clefTreble','clefBass','ledger','accidentals','sight','rhythmNotation'],
 rhythm:['pulse','rhythmSense','values','metres','dotted','syncopation','triplets','rhythmIndependence'],
 harmony:['majorMinor','intervals','scales','fifths','triads','inversions','cadences','harmonicUse'],
 technique:['posture','coordination','articulation','sound','fingering','expression'],
 ear:['rhythmicEar','melodicEar','intervalEar','harmonicEar','memory','selective'],
 improvisation:['free','motifs','rhythmicImpro','melodicImpro','harmonicImpro'],
 composition:['ideas','writeMelody','form','notation','record'],
 projects:['projectPiece','projectRecording','projectEnsemble','projectTheme']
}
export const starterTopics: Topic[] = domains.flatMap(domain=>topicKeys[domain].map(key=>({id:domain+':'+key,domain,labelKey:key})))
export type Block = {id:string; title?:string; labelKey?:string; instructions?:string; instructionsKey?:string; minutes:number; topics:string[]; materials?:{id:string;title:string}[]; template?:boolean}
export const starterBlocks:Block[] = [
 {id:'rhythmEcho',labelKey:'rhythmEcho',instructionsKey:'rhythmEchoText',minutes:5,topics:['ear:rhythmicEar','rhythm:rhythmSense']},
 {id:'melodyEcho',labelKey:'melodyEcho',instructionsKey:'melodyEchoText',minutes:5,topics:['ear:melodicEar','ear:memory']},
 {id:'intervalTraining',labelKey:'intervalTraining',instructionsKey:'intervalTrainingText',minutes:5,topics:['ear:intervalEar','harmony:intervals']},
 {id:'majorMinor',labelKey:'majorMinorBlock',instructionsKey:'majorMinorText',minutes:5,topics:['ear:harmonicEar','harmony:majorMinor']},
 {id:'bass',labelKey:'bassBlock',instructionsKey:'bassText',minutes:5,topics:['reading:clefBass']},
 {id:'pulse',labelKey:'pulseBlock',instructionsKey:'pulseText',minutes:5,topics:['rhythm:pulse']},
 {id:'triads',labelKey:'triadBlock',instructionsKey:'triadText',minutes:5,topics:['harmony:triads']},
 {id:'coordination',labelKey:'coordinationBlock',instructionsKey:'coordinationText',minutes:5,topics:['technique:coordination']},
 {id:'impro',labelKey:'improBlock',instructionsKey:'improText',minutes:5,topics:['improvisation:motifs']},
 {id:'compose',labelKey:'composeBlock',instructionsKey:'composeText',minutes:10,topics:['composition:ideas','composition:writeMelody']},
 {id:'piece',labelKey:'pieceBlock',instructionsKey:'pieceText',minutes:10,topics:['repertoire:pieces']},
 {id:'project',labelKey:'projectBlock',instructionsKey:'projectText',minutes:5,topics:['projects:projectTheme']}
]
export type Entry = {id:string;date:string;kind:'attempt'|'status'|'item';topics:string[];domains:Domain[];blockId?:string;title?:string;rating?:number;status?:Status;itemStatus?:ItemStatus;note?:string}
export type Item = {id:string;domain:Domain;title:string;status:ItemStatus;note:string}
export type PlanItem = {id:string;title:string;topics:string[];blockId?:string;done:boolean}
export type Point={x:number;y:number}
export type Stroke={points:Point[];color:string;width:number;marker:boolean}
export type Drawing={paper:'blank'|'grid'|'lined'|'staff';strokes:Stroke[]}
export type ConceptState={topics:Topic[];blocks:Block[];statuses:Record<string,Status>;events:Entry[];items:Item[];plan:PlanItem[];drawings:Record<string,Drawing>}
export const emptyState=():ConceptState=>({topics:[],blocks:[],statuses:{},events:[],items:[],plan:[],drawings:{}})
export function resolveView(value:string):View {return (views as readonly string[]).includes(value)?value as View:'overview'}
export function domainForTopics(ids:string[],topics:Topic[]):Domain[]{return [...new Set(topics.filter(t=>ids.includes(t.id)).map(t=>t.domain))]}
