import type { Drawing,Point,Stroke } from './concept'
export function clamp(n:number,min:number,max:number):number
export function paperLines(paper:Drawing['paper'],height?:number,musicHeader?:boolean,pianoLayout?:Drawing['pianoLayout']):{x1:number;y1:number;x2:number;y2:number;color:string}[]
export function lineCandidate(points:Point[]):boolean
export function hitStroke(stroke:Stroke,p:Point,radius?:number):boolean
export function pressureWidth(stroke:Stroke,p:Point):number
export function strokePath(stroke:Stroke):string

export function musicSystemStarts(paper:Drawing['paper'],height?:number,musicHeader?:boolean,pianoLayout?:Drawing['pianoLayout']):number[]
export function twoFingerTap(start:number,end:number,contacts:number,maxMovement:number,cancelled:boolean):boolean
