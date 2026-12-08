import type {DesignLayout} from './designTemplates'
export function resolutionProfile(input:{width:number;height:number;platform?:string;userAgent?:string;maxTouchPoints?:number}):string|null
export function designProfileKey(template:string,profile:string):string
export function resolveProfileLayout(profiles:Record<string,DesignLayout>,template:string,profile:string|null,fallback:DesignLayout):DesignLayout
export function withProfileLayout(profiles:Record<string,DesignLayout>,template:string,profile:string,layout:DesignLayout):Record<string,DesignLayout>
