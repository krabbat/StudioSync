// Integer cents and hundredths of a kilometre: no floating-point cent ties.
export function parseTravelNumber(input){
 const value=input.trim().replace(',','.')
 if(!/^\d{1,5}(?:\.\d{1,2})?$/.test(value))return null
 const [whole,fraction='']=value.split('.')
 return Number(whole)*100+Number(fraction.padEnd(2,'0'))
}
export function travelPreview(enabled,rate,distance){
 if(!enabled)return {trip:0,annual:0,monthly:0}
 const r=parseTravelNumber(rate),d=parseTravelNumber(distance)
 if(r===null||d===null)return null
 const trip=Math.floor((2*r*d+50)/100)
 const annual=trip*44
 return {trip,annual,monthly:Math.floor((annual+6)/12)}
}
