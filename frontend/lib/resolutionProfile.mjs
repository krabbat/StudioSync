// The physical display's CSS resolution is stable when resizing a window.
// Normalize orientation; iPadOS desktop Safari may identify as MacIntel.
export function resolutionProfile({width,height,platform='',userAgent='',maxTouchPoints=0}){
 const w=Math.round(Math.max(width,height)),h=Math.round(Math.min(width,height))
 if(!Number.isFinite(w)||!Number.isFinite(h)||h<1||w>99999)return null
 const ipad=/iPad/i.test(userAgent)||(platform==='MacIntel'&&maxTouchPoints>1)
 return (ipad?'ipad':'desktop')+'-'+w+'x'+h
}
export function designProfileKey(template,profile){return template+':'+profile}
export function resolveProfileLayout(profiles,template,profile,fallback){
 return profile?profiles[designProfileKey(template,profile)]??fallback:fallback
}
export function withProfileLayout(profiles,template,profile,layout){
 return {...profiles,[designProfileKey(template,profile)]:{...layout}}
}
