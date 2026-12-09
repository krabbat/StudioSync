import {statuses,type Appointment,type Entry,type Status} from './concept'

const dayKey=(date:Date)=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Berlin',year:'numeric',month:'2-digit',day:'2-digit'}).format(date)
export function eligibleAppointment(lesson:Appointment,now=new Date()){
 return lesson.status==='completed'||lesson.status==='in_progress'||(lesson.status==='scheduled'&&dayKey(new Date(lesson.date))===dayKey(now))
}
export function todayAppointment(lessons:Appointment[],now=new Date()){
 const today=dayKey(now)
 const options=lessons.filter(l=>eligibleAppointment(l,now)&&dayKey(new Date(l.date))===today)
 return [...options].sort((a,b)=>{
  const rank=(l:Appointment)=>l.status==='in_progress'?0:Date.parse(l.date)<=now.getTime()?1:2
  return rank(a)-rank(b)||Math.abs(Date.parse(a.date)-now.getTime())-Math.abs(Date.parse(b.date)-now.getTime())
 })[0]
}
// Prefer today's real lesson to the next booked appointment.
export function planningAppointment(lessons:Appointment[],next:Appointment|null,selectedId:string,now=new Date()){
 const options=[...new Map([...lessons,...(next&&!lessons.some(l=>l.id===next.id)?[next]:[])].map(l=>[l.id,l])).values()]
 const valid=(l:Appointment)=>!['cancelled','no_show','student_cancelled','teacher_cancelled'].includes(l.appointment_status??l.status)&&['scheduled','in_progress','completed'].includes(l.status)
 const today=options.filter(l=>valid(l)&&dayKey(new Date(l.date))===dayKey(now))
 const time=now.getTime()
 const running=today.filter(l=>l.status==='in_progress'||(l.status==='scheduled'&&Date.parse(l.date)<=time&&Boolean(l.end)&&Date.parse(l.end!)>time))
 const active=running.find(l=>l.id===selectedId)??running.sort((a,b)=>Number(b.status==='in_progress')-Number(a.status==='in_progress')||Date.parse(b.date)-Date.parse(a.date))[0]
 if(active)return active
 const selected=today.find(l=>l.id===selectedId)
 if(selected)return selected
 const current=todayAppointment(today,now)
 if(current)return current
 const upcoming=next&&options.find(l=>l.id===next.id)
 return upcoming&&valid(upcoming)&&upcoming.status==='scheduled'&&Date.parse(upcoming.date)>=time?upcoming:undefined
}
export function compareHistory(a:Entry,b:Entry){
 const byDate=b.date.localeCompare(a.date)
 if(byDate)return byDate
 // Old records have no timestamp; retain their original ordering.
 if(!a.recordedAt||!b.recordedAt)return Number(Boolean(b.recordedAt))-Number(Boolean(a.recordedAt))
 return Date.parse(b.recordedAt)-Date.parse(a.recordedAt)
}
export function historyDateLabel(entry:Entry,locale:string){
 const date=new Intl.DateTimeFormat(locale,{day:'2-digit',month:'2-digit',year:'numeric',timeZone:'Europe/Berlin'}).format(new Date(entry.date+'T12:00:00Z'))
 if(!entry.recordedAt||!Number.isFinite(Date.parse(entry.recordedAt)))return date
 const timestamp=new Date(entry.recordedAt)
 const time=new Intl.DateTimeFormat(locale,{hour:'2-digit',minute:'2-digit',hourCycle:'h23',timeZone:'Europe/Berlin'}).format(timestamp)
 if(dayKey(timestamp)===entry.date)return date+' · '+time
 const recordedDate=new Intl.DateTimeFormat(locale,{day:'2-digit',month:'2-digit',year:'numeric',timeZone:'Europe/Berlin'}).format(timestamp)
 return date+' ('+recordedDate+' · '+time+')'
}

// recordedAt is when the assessment was made, even when assigned to an older lesson.
export function lastTopicRating(history:Entry[],topic:string):Status|undefined{
 const candidates=history.filter(e=>e.kind==='status'&&e.topics.includes(topic)&&statuses.includes(e.status as Status))
 const time=(e:Entry)=>Date.parse(e.recordedAt??e.date+'T00:00:00Z')||0
 return [...candidates].sort((a,b)=>time(b)-time(a))[0]?.status as Status|undefined
}
