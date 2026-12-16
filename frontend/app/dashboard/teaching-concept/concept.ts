export const domains = ['repertoire','reading','rhythm','harmony','technique','ear','improvisation','composition','projects'] as const
export type Domain = typeof domains[number]
export const views = ['overview','chronology',...domains,'planning','blocks'] as const
export type View = typeof views[number]
export const statuses = ['open','introduced','working','secure','difficulty'] as const
export type Status = typeof statuses[number]
export type PartStatus = Status | 'assisted' | 'independent'
export const statusClass: Record<Status,string> = {open:'bg-muted-foreground/40',introduced:'bg-information',working:'bg-warning',secure:'bg-success',difficulty:'bg-error'}
export const itemStatuses = ['planned','working','paused','done','abandoned'] as const
export type ItemStatus = typeof itemStatuses[number] | 'begun'
export const repertoireStatuses = ['planned','begun','working','done','paused','abandoned'] as const
export type PiecePart={id:string;templateId?:string;parentId?:string;title:string;kind:'section'|'movement';bars:string;status:PartStatus;note:string}

export type Topic = {id:string; domain:Domain; labelKey?:string; title?:string; instrument?:string}
export const topicKeys: Record<Domain,string[]> = {
 repertoire:['pieces','review','performance'],reading:['clefTreble','clefBass','ledger','accidentals','sight','rhythmNotation'],
 rhythm:['pulse','rhythmSense','values','metres','dotted','syncopation','triplets','rhythmIndependence'],
 harmony:['majorMinor','intervals','scales','fifths','triads','inversions','cadences','harmonicUse'],
 technique:['posture','coordination','articulation','sound','fingering','expression'],
 ear:['rhythmicEar','melodicEar','intervalEar','harmonicEar','memory','selective'],
 improvisation:['free','motifs','rhythmicImpro','melodicImpro','harmonicImpro'],
 composition:['ideas','writeMelody','form','notation','record'],
 projects:['projectInterest','projectDevelopIdea','projectInitiative','projectFindWish','projectPossibilities','projectSpecify','projectDecide','projectMotivation']
}
export const legacyProjectTopics:Topic[]=['projectPiece','projectRecording','projectEnsemble','projectTheme'].map(key=>({id:'projects:'+key,domain:'projects' as const,labelKey:key}))
export const isLegacyProjectTopic=(topic:Topic)=>legacyProjectTopics.some(row=>row.id===topic.id)
export const starterTopics: Topic[] = domains.flatMap(domain=>topicKeys[domain].map(key=>({id:domain+':'+key,domain,labelKey:key})))
export const techniqueExtras: Record<string,string[]> = {"piano":["fingerIndependence","handIndependence","thumbUnder","pedal"],"guitar":["fretting","picking","barre","stringCrossing"],"accordion":["bellows","bassButtons","handIndependence","bellowsChanges"],"recorder":["breath","tongue","fingerHoles","register"],"flute":["embouchure","breath","tongue","register"],"saxophone":["embouchure","breath","tongue","register"],"violin":["bowing","intonation","shifting","stringCrossing"],"percussion":["handAlternation","strokeTechnique","rhythmIndependenceTech"]}
const allExtraKeys = [...new Set(Object.values(techniqueExtras).flat())]
export const catalogTopics: Topic[] = [...starterTopics,...allExtraKeys.map(key=>({id:'technique:'+key,domain:'technique' as const,labelKey:key}))]
export function instrumentKind(instrument:string){
 const key=instrument.toLowerCase()
 if(/klavier|piano|keyboard|flügel/.test(key))return 'piano'
 if(/gitarre|guitar|ukulele/.test(key))return 'guitar'
 if(/akkordeon|accordion/.test(key))return 'accordion'
 if(/blockflöte|recorder/.test(key))return 'recorder'
 if(/querflöte|flute|flöte/.test(key))return 'flute'
 if(/saxophon|saxophone/.test(key))return 'saxophone'
 if(/geige|violine|violin/.test(key))return 'violin'
 if(/bongo|cajon|cajón|schlagzeug|percussion|drum/.test(key))return 'percussion'
 return ''
}
export type BlockReference = {id:string;title:string;kind?:string}
export type BlockExternalLink = {title:string;url:string}
export type Block = {id:string; title?:string; labelKey?:string; instructions?:string; instructionsKey?:string; minutes:number; topics:string[]; materials?:BlockReference[]; template?:boolean; instruments?:string[]; learning_goal?:string; external_links?:BlockExternalLink[]; library_links?:BlockReference[]}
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
 {id:'project',labelKey:'projectBlock',instructionsKey:'projectText',minutes:5,topics:['projects:projectSpecify']}
]
export type Entry = {id:string;date:string;recordedAt?:string;kind:'attempt'|'status'|'item'|'play'|'part';topics:string[];domains:Domain[];blockId?:string;title?:string;rating?:number;status?:PartStatus;itemStatus?:ItemStatus;note?:string;itemId?:string;lessonId?:string;partIds?:string[]}
export type Item = {id:string;domain:Domain;title:string;status:ItemStatus;note:string;instrument?:string;composer?:string;startDate?:string;completionDate?:string;legacyId?:string;workId?:string;isExercise?:boolean;performanceReady?:boolean;parts?:PiecePart[];sectionTemplateSeen?:string[];materialIds?:string[];projectCategory?:string;projectCreated?:string}
export type PlanItem = {id:string;title:string;topics:string[];blockId?:string;done:boolean;lessonId?:string;pieceId?:string}
export type PenKind='pencil'|'fountain'|'felt'|'marker'
export type Point={x:number;y:number;pressure?:number}
export type Stroke={points:Point[];color:string;width:number;marker:boolean;opacity?:number;tool?:PenKind|'eraser'}
export type Drawing={paper:'blank'|'grid'|'lined'|'staff'|'piano'|'tab';strokes:Stroke[];height?:number;musicHeader?:boolean;pianoLayout?:2}
export type ConceptState={topics:Topic[];blocks:Block[];statuses:Record<string,Status>;events:Entry[];items:Item[];plan:PlanItem[];drawings:Record<string,Drawing>;excludedLegacyIds?:string[];projectCategories?:string[]}
export const emptyState=():ConceptState=>({topics:[],blocks:[],statuses:{},events:[],items:[],plan:[],drawings:{}})
export function resolveView(value:string):View {return (views as readonly string[]).includes(value)?value as View:'overview'}
export function domainForTopics(ids:string[],topics:Topic[]):Domain[]{return [...new Set(topics.filter(t=>ids.includes(t.id)).map(t=>t.domain))]}

export type ExistingMaterial={id:string;title:string;resource_type?:string;file_extension?:string}
export type ExistingBoardEntry={id:string;title:string;category:string;category_name:string;status:string;archived:boolean;created:string;updated:string;work_id:string|null;work_title:string|null;composer?:string;achieved_date?:string|null;materials:ExistingMaterial[]}
export type Appointment={id:string;date:string;status:string;summary?:string;end?:string;appointment_status?:string}
export type Pupil={id:string;name:string;active:boolean}
export type PupilProfile={id:string;family_id?:string|null;name:string;avatar:string|null;instruments:string[];enrollment_date:string;teacher:string;next_lesson:string|null;next_appointment:Appointment|null;material_folder:string|null;lessons:Appointment[];materials:ExistingMaterial[];board:ExistingBoardEntry[];studio_blocks:Block[];templates:Block[]}
export type Snapshot={state:ConceptState;revision:number}
export type PupilSnapshot=Snapshot&{profile:PupilProfile}
export function scopedTechniqueId(id:string,instrument:string){return instrument&&id.startsWith('technique:')&&!id.includes('@')?id+'@'+encodeURIComponent(instrument):id}
export function pupilTopics(profile:PupilProfile,state:ConceptState):Topic[]{
 const instruments=new Set(profile.instruments)
 const used=new Set([...Object.keys(state.statuses),...Object.keys(state.drawings),...state.events.flatMap(e=>e.topics),...state.plan.flatMap(p=>p.topics)])
 for(const id of used){
  if(id.startsWith('technique:')&&id.includes('@')){try{instruments.add(decodeURIComponent(id.split('@')[1]))}catch{}}
 }
 const general=starterTopics.filter(topic=>topic.domain!=='technique'||!instruments.size||used.has(topic.id))
 const technique=[...instruments].flatMap(instrument=>catalogTopics.filter(topic=>topic.domain==='technique'&&(topicKeys.technique.includes(topic.labelKey!)||(techniqueExtras[instrumentKind(instrument)]??[]).includes(topic.labelKey!)||used.has(scopedTechniqueId(topic.id,instrument)))).map(topic=>({...topic,id:scopedTechniqueId(topic.id,instrument),instrument})))
 return [...general,...technique,...legacyProjectTopics,...state.topics]
}
