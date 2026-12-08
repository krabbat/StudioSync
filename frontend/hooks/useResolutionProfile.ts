'use client'
import {useEffect,useState} from 'react'
import {resolutionProfile} from '@/lib/resolutionProfile.mjs'
export function useResolutionProfile(){
 const [profile,setProfile]=useState<string|null>(null)
 useEffect(()=>{
  const measure=()=>setProfile(resolutionProfile({
   width:window.screen.width,height:window.screen.height,
   platform:navigator.platform,userAgent:navigator.userAgent,maxTouchPoints:navigator.maxTouchPoints,
  }))
  measure()
  window.addEventListener('resize',measure)
  window.addEventListener('focus',measure)
  document.addEventListener('visibilitychange',measure)
  return()=>{window.removeEventListener('resize',measure);window.removeEventListener('focus',measure);document.removeEventListener('visibilitychange',measure)}
 },[])
 return profile
}
