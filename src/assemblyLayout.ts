type Point = { x:number; y:number }
type Axis = 'x'|'y'
type Gap = { lo:number; hi:number; minimum:number }
type Run = { id:string; route:Point[]; labels:string[] }

// Treat consecutive collinear segments (including automatic midpoint bends)
// as one run. Keep the drawing direction so the assembly order is stable.
function longestRun(route:Point[]){
  let best:{a:Point;b:Point;axis:Axis;length:number}|undefined
  let a=route[0], previous:Point|undefined
  for(let i=1;i<route.length;i++){
    const b=route[i], p=route[i-1], dx=b.x-p.x, dy=b.y-p.y
    if(Math.hypot(dx,dy)<.001)continue
    if(previous && (Math.abs(previous.x*dy-previous.y*dx)>.001 || previous.x*dx+previous.y*dy<=0))a=p
    previous={x:dx,y:dy}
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
  return {
    x:x.forward,y:y.forward,
    project:(p:Point)=>({x:x.forward(p.x),y:y.forward(p.y)}),
    unproject:(p:Point)=>({x:x.inverse(p.x),y:y.inverse(p.y)}),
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
