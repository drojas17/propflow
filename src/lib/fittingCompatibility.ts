import type { Part } from './db'
type Port = keyof NonNullable<Part['fittings']>
type Fit = NonNullable<NonNullable<Part['fittings']>[Port]>
type Node = {id:string;tag:string;kind?:string;symbolType?:string;part?:string;pressureTap?:{regulatorId:string;side:'left'|'right'}}
type Item = {id:string;type:string;label:string;part?:string}
type Edge = {id:string;from?:string;to?:string;fromPort?:string;toPort?:string;assembly?:Item[]}
type End = {label:string;fit?:Fit}
const norm=(s:string)=>s.trim().toLowerCase().replace(/\s+/g,' ')
const standard=(s:string)=>norm(s).replace(/^yor[ -]?lok$/,'yor-lok')
const size=(s:string)=>norm(s).replace(/(\d)\s*(?:in\.?|inches|inch|"|″)$/,'$1').replace(/\s*\/\s*/g,'/')
function score(a?:Fit,b?:Fit){
 if(!a||!b)return 0
 const match=(a:string,b:string,w:number)=>!a||!b?0:a===b?w:-w
 const pair=[standard(a.standard),standard(b.standard)]
 const compression=pair.includes('tube')&&pair.includes('yor-lok')
 return (compression?8:match(pair[0],pair[1],8))+match(size(a.size),size(b.size),3)+
  (a.end==='other'||b.end==='other'?0:a.end!==b.end?1:-1)
}
function mismatch(a:End,b:End){
 const x=a.fit,y=b.fit
 if(!x||!y||![x,y].every(f=>f.standard.trim()&&f.size.trim()&&f.end!=='other')||score(x,y)===12)return
 const desc=(f:Fit)=>f.size+' '+f.end+' '+f.standard
 return a.label+' ('+desc(x)+') <-> '+b.label+' ('+desc(y)+')'
}
export function resolveFittings(nodes:Node[],edges:Edge[],parts:Part[]){
 const byNode=new Map(nodes.map(n=>[n.id,n])),catalog=new Map(parts.map(p=>[p.id,p.fittings]))
 const fittings=(id?:string)=>id?catalog.get(id):undefined
 const flipped=new Set<string>(),orientations=new Map<string,string>()
 const taps=new Map<string,Node>()
 for(const n of nodes){
  const reg=n.pressureTap&&byNode.get(n.pressureTap.regulatorId)
  if(reg?.kind==='regulator'&&edges.some(e=>e.from===n.id&&e.to===reg.id||e.to===n.id&&e.from===reg.id))taps.set(n.id,reg)
 }
 function endpoint(e:Edge,start:boolean,reverse=false):End{
  const n=byNode.get((start?e.from:e.to)??''),other=byNode.get((start?e.to:e.from)??'')
  if(!n)return {label:''}
  const reg=taps.get(n.id)
  if(reg&&n.pressureTap){
   const side=n.pressureTap.side
   if(other===reg)return {label:''}
   if(other?.kind==='sensor')return {label:reg.tag+' '+side+' pressure port',fit:fittings(reg.part)?.[side==='left'?'pressureLeft':'pressureRight']}
   return {label:reg.tag,fit:fittings(reg.part)?.[side]}
  }
  const fs=fittings(n.part)
  let port=(start?e.fromPort:e.toPort) as Port
  if(reverse)port=port==='left'?'right':port==='right'?'left':port
  const only=n.kind==='sensor'&&fs&&Object.keys(fs).length===1?Object.values(fs)[0]:undefined
  return {label:n.tag||n.symbolType||n.id,fit:fs?.[port]??only}
 }
 // Optimize both ends together, including adjacent adapters. Ties keep inventory order.
 function path(e:Edge,reverseA=false,reverseB=false){
  let states=[{score:0,end:endpoint(e,true,reverseA),steps:[] as {item:Item;left:End;right:End;flip:boolean}[]}]
  for(const item of e.assembly??[]){
   const fs=fittings(item.part)
   const choices=item.type==='adapter'&&(fs?.left||fs?.right)?[false,true]:[false]
   states=choices.map(flip=>{
    const left={label:item.label,fit:flip?fs?.right:fs?.left},right={label:item.label,fit:flip?fs?.left:fs?.right}
    return states.map(s=>({score:s.score+score(s.end.fit,left.fit),end:right,steps:[...s.steps,{item,left,right,flip}]})).sort((a,b)=>b.score-a.score)[0]
   })
  }
  const end=endpoint(e,false,reverseB)
  return states.map(s=>({...s,score:s.score+score(s.end.fit,end.fit)})).sort((a,b)=>b.score-a.score)[0]
 }
 for(const n of nodes.filter(n=>n.symbolType==='adapter')){
  const links=edges.filter(e=>e.from===n.id||e.to===n.id)
  const total=(flip:boolean)=>links.reduce((sum,e)=>sum+path(e,e.from===n.id?flip:flipped.has(e.from??''),e.to===n.id?flip:flipped.has(e.to??'')).score,0)
  if(total(true)>total(false))flipped.add(n.id)
 }
 const warnings:{id:string;message:string}[]=[]
 for(const e of edges){
  const a=flipped.has(e.from??''),b=flipped.has(e.to??'')
  let last=endpoint(e,true,a)
  const check=(next:End)=>{const message=next.label.endsWith(" pressure port")?mismatch(next,last):mismatch(last,next);if(message)warnings.push({id:e.id,message})}
  for(const {item,left,right,flip} of path(e,a,b).steps){
   check(left)
   if(flip)flipped.add(item.id)
   if(item.type==='adapter'&&(left.fit||right.fit))orientations.set(item.id,[left,right].map(x=>x.fit?.standard||'?').join(' → '))
   last=right
  }
  check(endpoint(e,false,b))
 }
 return {warnings,flipped,orientations}
}
export const fittingWarnings=(...args:Parameters<typeof resolveFittings>)=>resolveFittings(...args).warnings
