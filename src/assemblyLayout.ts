type Point = { x:number; y:number }
type Axis = 'x'|'y'
type Gap = { lo:number; hi:number; minimum:number }
type Run = { id:string; route:Point[]; labels:string[] }

export function terminalBranchAnchors<T extends Point & {id:string;kind:string}>(
  nodes:T[],
  edges:{id:string;from?:string;to?:string;assembly?:readonly unknown[]}[],
  isInstrument:(node:T)=>boolean
){
  const byId=new Map(nodes.map(node=>[node.id,node]))
  const degree=new Map<string,number>()
  for(const {from,to} of edges){
    if(!from||!to)continue
    degree.set(from,(degree.get(from)??0)+1)
    degree.set(to,(degree.get(to)??0)+1)
  }
  const byNode=new Map<string,T>(),byEdge=new Map<string,T>()
  for(const edge of edges){
    if(edge.assembly?.length||!edge.from||!edge.to)continue
    const a=byId.get(edge.from),b=byId.get(edge.to)
    if(!a||!b)continue
    const [junction,instrument]=a.kind==='junction'?[a,b]:[b,a]
    if(junction.kind!=='junction'||degree.get(instrument.id)!==1||!isInstrument(instrument))continue
    byNode.set(instrument.id,junction)
    byEdge.set(edge.id,junction)
  }
  return {byNode,byEdge}
}

// For spacing and placement, collapse each collinear stretch to its endpoints.
// A bend that doubles back can otherwise extend the run through a component.
function longestRun(route:Point[]){
  const points:Point[]=[]
  for(const point of route){
    while(points.length>=2){
      const a=points[points.length-2],b=points[points.length-1]
      const cross=(b.x-a.x)*(point.y-b.y)-(b.y-a.y)*(point.x-b.x)
      if(Math.abs(cross)>.001)break
      points.pop()
    }
    const last=points.at(-1)
    if(!last||Math.hypot(point.x-last.x,point.y-last.y)>=.001)points.push(point)
  }

  let best:{a:Point;b:Point;axis:Axis;length:number}|undefined
  for(let i=1;i<points.length;i++){
    const a=points[i-1],b=points[i],dx=b.x-a.x,dy=b.y-a.y
    const axis=Math.abs(dx)>=Math.abs(dy)?'x':'y'
    const length=Math.abs(b[axis]-a[axis])
    if(!best||length>best.length)best={a,b,axis,length}
  }
  return best
}

// Add only missing space. Parallel runs share the same expansion, and
// everything beyond a gap translates together, including unrelated branches.
function axisMap(gaps:Gap[]){
  const stretches:{lo:number;hi:number;extra:number}[]=[]
  const forward=(value:number)=>stretches.reduce((v,{lo,hi,extra})=>
    v+extra*Math.max(0,Math.min(1,(value-lo)/(hi-lo))),value)
  for(const {lo,hi,minimum} of gaps.sort((a,b)=>a.hi-a.lo-(b.hi-b.lo))){
    const extra=minimum-(forward(hi)-forward(lo))
    if(extra>0)stretches.push({lo,hi,extra})
  }
  const stops=[...new Set(stretches.flatMap(s=>[s.lo,s.hi]))].sort((a,b)=>a-b)
  const mapped=stops.map(forward)
  function inverse(v:number){
    if(!mapped.length||v<=mapped[0])return v
    const i=mapped.findIndex(x=>x>=v)
    if(i<0)return v-mapped.at(-1)!+stops.at(-1)!
    return stops[i-1]+(v-mapped[i-1])*(stops[i]-stops[i-1])/(mapped[i]-mapped[i-1])
  }
  return {forward,inverse}
}

function wrap(label:string,measure:(s:string)=>number){
  const lines:string[]=[]
  let line=''
  for(const word of label.trim().split(/\s+/)){
    const next=line?line+' '+word:word
    if(line&&measure(next)>86){lines.push(line);line=word}
    else line=next
  }
  return [...lines,line]
}

export function assemblyLayout(runs:Run[],measure:(s:string)=>number){
  const gaps:{x:Gap[];y:Gap[]}={x:[],y:[]}
  const layouts=new Map<string,{lines:string[][];widths:number[]}>()
  for(const {id,route,labels} of runs){
    const run=longestRun(route)
    if(!run||!labels.length)continue
    const {a,b,axis}=run
    const lines=labels.map(label=>wrap(label,measure))
    const widths=lines.map(rows=>axis==='x'?Math.max(38,...rows.map(measure))+16:Math.max(44,rows.length*12+16))
    layouts.set(id,{lines,widths})
    gaps[axis].push({lo:Math.min(a[axis],b[axis]),hi:Math.max(a[axis],b[axis]),minimum:24+widths.reduce((a,b)=>a+b,0)})
  }
  const x=axisMap(gaps.x),y=axisMap(gaps.y)
  const project=(p:Point)=>({x:x.forward(p.x),y:y.forward(p.y)})
  const unproject=(p:Point)=>({x:x.inverse(p.x),y:y.inverse(p.y)})
  return {
    x:x.forward,y:y.forward,
    project,unproject,
    // A terminal instrument branch without inline parts follows its junction
    // as a unit. Expansion on a different pipe does not resize the branch.
    projectNear(p:Point,anchor?:Point){
      if(!anchor)return project(p)
      const q=project(anchor)
      return {x:q.x+(p.x-anchor.x),y:q.y+(p.y-anchor.y)}
    },
    unprojectNear(p:Point,anchor?:Point){
      if(!anchor)return unproject(p)
      const q=project(anchor)
      return {x:anchor.x+(p.x-q.x),y:anchor.y+(p.y-q.y)}
    },
    placements(id:string,route:Point[]){
      const layout=layouts.get(id),run=longestRun(route)
      if(!layout||!run)return []
      const {a,b,axis}=run,{lines,widths}=layout
      const total=widths.reduce((a,b)=>a+b,0)
      const gap=Math.max(0,run.length-total)/(widths.length+1)
      let offset=gap
      return widths.map((width,i)=>{
        const t=(offset+width/2)/Math.max(total,run.length)
        offset+=width+gap
        return {x:a.x+(b.x-a.x)*t,y:a.y+(b.y-a.y)*t,vertical:axis==='y',lines:lines[i],
          angle:Math.atan2(b.y-a.y,b.x-a.x)*180/Math.PI}
      })
    },
  }
}
