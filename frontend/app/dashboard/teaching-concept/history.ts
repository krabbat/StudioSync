import type {Appointment,Entry} from './concept'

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
