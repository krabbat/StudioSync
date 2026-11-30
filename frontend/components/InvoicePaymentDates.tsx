'use client'

export type InvoicePaymentEntry = {
    id:string; amount:string; method:string; received_at:string|null; recorded_at:string;
    allocations:{student:string|null;amount:string}[]
}
export default function InvoicePaymentDates({payments,studentId}:{payments?:InvoicePaymentEntry[];studentId?:string}){
    const rows=(payments||[]).map(p=>({...p,shownAmount:studentId
        ? p.allocations.filter(a=>a.student===studentId).reduce((sum,a)=>sum+Number(a.amount),0)
        : Number(p.amount)})).filter(p=>p.shownAmount>0)
    if(!rows.length)return null
    return <div className="space-y-1 text-xs text-gray-600">
        {rows.map(p=><div key={p.id} className="whitespace-nowrap">
            {p.received_at?'Eingang: ':'Erfasst: '}{new Date(p.received_at||p.recorded_at).toLocaleDateString('de-DE',{timeZone:'Europe/Berlin',day:'2-digit',month:'2-digit',year:'numeric'})}
            {' · '}{p.shownAmount.toLocaleString('de-DE',{style:'currency',currency:'EUR'})}
            {' · '}{({paypal:'PayPal',bank_transfer:'Überweisung',cash:'Bar'} as Record<string,string>)[p.method]||p.method}
        </div>)}
    </div>
}
