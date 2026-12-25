import assert from 'node:assert/strict'
import {assemblyLayout,terminalBranchAnchors} from '../src/assemblyLayout.ts'

const measure=s=>s.length*6
const run={id:'fill',route:[{x:65,y:20},{x:52,y:20},{x:52,y:20},{x:40,y:20}],labels:['M NPT - M JIC','F JIC - M NPT']}
const original=structuredClone(run)
const parallel={...run,id:'return',route:run.route.map(p=>({...p,y:90}))}
const vertical={id:'bend',route:[{x:5,y:20},{x:10,y:20},{x:10,y:40}],labels:['Adapter','Long tube with fittings']}
const layout=assemblyLayout([run,parallel,vertical],measure)
const parts=r=>layout.placements(r.id,r.route.map(layout.project))
const [a,b]=parts(run)
assert(a.x-b.x>measure(run.labels[0]),'separate reversed pipe labels')
assert.equal(a.y,b.y)
assert.equal(a.x,parts(parallel)[0].x)
assert.equal(layout.x(100),assemblyLayout([run],measure).x(100),'share expansion across parallel runs')
assert.equal(layout.x(150)-layout.x(100),50,'do not stretch unrelated runs')
assert(parts(vertical).every(p=>p.vertical&&p.angle===90))
assert(parts(vertical)[1].lines.length>1)
for(const x of [0,40,55,65,120]){
  const p=layout.unproject(layout.project({x,y:x/2}))
  assert(Math.abs(p.x-x)<1e-8&&Math.abs(p.y-x/2)<1e-8)
}
assert.deepEqual(run,original)
assert.deepEqual(assemblyLayout([],measure).project({x:41,y:35}),{x:41,y:35})

// A saved bend past the valve can send the pipe back through the valve before
// it reaches the tap. Use the same spacing and placement as the direct run.
const valvePort={x:558,y:262}
const tap={x:518,y:262}
const overshoot={x:593,y:262}
const backtrack={
  id:'valve-to-tap',route:[valvePort,overshoot,overshoot,tap],
  labels:['NPTM-NPTM','Second adapter']
}
const verticalBacktrack={
  ...backtrack,id:'vertical-backtrack',
  route:backtrack.route.map(({x,y})=>({x:y,y:x})).reverse()
}
for(const pipe of [backtrack,verticalBacktrack]){
  const direct={...pipe,route:[pipe.route[0],pipe.route.at(-1)]}
  const foldedLayout=assemblyLayout([pipe],measure)
  const directLayout=assemblyLayout([direct],measure)
  assert.deepEqual(pipe.route.map(foldedLayout.project),pipe.route.map(directLayout.project),
    'reserve space between the actual endpoints, not through the component')
  assert.deepEqual(foldedLayout.placements(pipe.id,pipe.route.map(foldedLayout.project)),
    directLayout.placements(pipe.id,direct.route.map(directLayout.project)),
    'keep label clearance and part order when the pipe doubles back')
}

const pg={id:'PG-1',kind:'sensor',x:100,y:218}
const pgTap={id:'regulator-tap',kind:'junction',x:101,y:262}
const pt={id:'PT-1',kind:'sensor',x:320,y:219}
const ptTap={id:'tee',kind:'junction',x:320,y:262}
const gaugePipe={id:'gauge-line',from:pg.id,to:pgTap.id,assembly:[]}
const ptPipe={id:'pt-line',from:ptTap.id,to:pt.id,assembly:['a','b','c','d']}
const instruments=[pg,pgTap,pt,ptTap]
const isInstrument=n=>n.kind==='sensor'
const branches=terminalBranchAnchors(instruments,[gaugePipe,ptPipe],isInstrument)
assert.equal(branches.byNode.get(pg.id),pgTap)
assert.equal(branches.byEdge.get(gaugePipe.id),pgTap)
assert.equal(branches.byNode.has(pt.id),false,'a branch with its own parts must expand')
const withExtraConnection=terminalBranchAnchors(instruments,[gaugePipe,ptPipe,{id:'other',from:ptTap.id,to:pg.id}],isInstrument)
assert.equal(withExtraConnection.byNode.has(pg.id),false,'a shared instrument must follow the main layout')

const expanded=assemblyLayout([{id:ptPipe.id,route:[{x:pt.x,y:237},ptTap],labels:ptPipe.assembly}],measure)
const tapPosition=expanded.project(pgTap)
const gaugePosition=expanded.projectNear(pg,branches.byNode.get(pg.id))
assert.equal(gaugePosition.y-tapPosition.y,pg.y-pgTap.y)
assert.equal(gaugePosition.x-tapPosition.x,pg.x-pgTap.x)
assert(expanded.y(ptTap.y)-expanded.y(pt.y)>190,'give inline parts space on the PT branch')
assert.deepEqual(expanded.unprojectNear(gaugePosition,pgTap),{x:pg.x,y:pg.y})
const waypoint={x:101,y:245}
const projectedWaypoint=expanded.projectNear(waypoint,branches.byEdge.get(gaugePipe.id))
assert.equal(projectedWaypoint.y-tapPosition.y,waypoint.y-pgTap.y)
assert.deepEqual(expanded.unprojectNear(projectedWaypoint,pgTap),waypoint)
console.log('Assembly layout checks passed, including doubled-back bends and isolated instrument branches.')
