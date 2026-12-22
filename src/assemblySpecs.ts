import type {Part} from './lib/db'
import {roughnessMm,type LineSpec,type Material} from './pressureModel'

export type EdgePart={id:string;type:'adapter'|'tube'|'flex-hose';label:string;part?:string;line?:LineSpec}

function dimension(value:string|undefined,unit:'in'|'mm'|'m'){
 const match=value?.trim().match(/^(\d*\.?\d+)(?:\s*\/\s*(\d+))?\s*(mm|cm|m|in\.?|inches|inch|"|″|ft|feet|')?$/i)
 if(!match)return
 const units:Record<string,number>={mm:.001,cm:.01,m:1,ft:.3048,feet:.3048,"'":.3048}
 const n=Number(match[1])/Number(match[2]??1)*(units[match[3]?.toLowerCase()??unit]??.0254)/(units[unit]??.0254)
 return Number.isFinite(n)?Number(n.toPrecision(10)):undefined
}
export function segment(item:EdgePart,inventory:Part[]){
 const part=inventory.find(p=>p.id===item.part)
 const specs=Object.entries(part?.specs??{})
 const read=(...keys:string[])=>specs.find(([k])=>keys.includes(k.trim().toLowerCase()))?.[1]
 const od=dimension(read('od','outer diameter','outside diameter'),'in')
 const wall=dimension(read('wall','wall thickness'),'in')
 const id=dimension(read('id','inner diameter','inside diameter'),'in')??(od&&wall&&od>2*wall?od-2*wall:undefined)
 const stock=read('material')??''
 const defaultMaterial:Material|undefined=/stainless|\bss\b|304|316/i.test(stock)?'stainless':/copper/i.test(stock)?'copper':undefined
 const material=item.line?.material??defaultMaterial
 const rough=dimension(read('absolute roughness','roughness','absolute roughness (mm)'),'mm')
 const length=dimension(read('length','length (m)'),'m')
 return {label:item.label,adapter:item.type==='adapter',stock,defaultMaterial,id,length,rough,
  lengthM:item.line?.lengthM??length,idIn:id??item.line?.idIn,material,
  roughnessMm:item.line?.roughnessMm??(item.line?.material?undefined:rough)??(material?roughnessMm[material]:undefined)}
}
export function downstreamOrder<T>(items:T[],reverse:boolean){
 return reverse?[...items].reverse():items
}
