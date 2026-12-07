import type { Drawing,Point,Stroke } from './concept'
export function clamp(n:number,min:number,max:number):number
export function paperLines(paper:Drawing['paper'],height?:number):{x1:number;y1:number;x2:number;y2:number;color:string}[]
export function lineCandidate(points:Point[]):boolean
export function hitStroke(stroke:Stroke,p:Point,radius?:number):boolean
export function pressureWidth(stroke:Stroke,p:Point):number
export function strokePath(stroke:Stroke):string
