'use client'

import {useRef,type ComponentPropsWithoutRef} from 'react'
import {useTranslations} from 'next-intl'
import {X} from 'lucide-react'
import {cn} from '@/lib/utils'

export function ClearSearchButton({onClear,disabled,className}:{onClear:()=>void;disabled?:boolean;className?:string}){
 const t=useTranslations('SearchControls')
 return <button type="button" aria-label={t('clear')} title={t('clear')} disabled={disabled}
  className={cn('inline-flex min-h-9 w-10 shrink-0 items-center justify-center rounded-design-control text-muted-foreground hover:text-card-foreground focus-visible:outline focus-visible:outline-ring disabled:opacity-50',className)}
  onClick={onClear}><X size={17} aria-hidden="true"/></button>
}

export function ClearableSearchInput({value,onClear,wrapperClassName,className,style,type='search',disabled,...props}:Omit<ComponentPropsWithoutRef<'input'>,'value'> & {value:string;onClear:()=>void;wrapperClassName?:string}){
 const input=useRef<HTMLInputElement>(null)
 return <span className={cn('relative block min-w-0 w-full',wrapperClassName)}>
  <input {...props} aria-label={props['aria-label']??props.placeholder} ref={input} type={type} value={value} disabled={disabled}
   className={cn(className,'w-full min-w-0 studio-search-input')} style={{...style,paddingInlineEnd:'2.75rem'}}/>
  {!!value&&<ClearSearchButton disabled={disabled} className="absolute inset-y-0 right-0 h-full" onClear={()=>{onClear();input.current?.focus({preventScroll:true})}}/>}
 </span>
}
