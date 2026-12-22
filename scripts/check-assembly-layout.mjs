import assert from 'node:assert/strict'
import {assemblyLayout} from '../src/assemblyLayout.ts'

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
console.log('Assembly spacing, wrapping, orientation, inverse coordinates and source immutability passed.')
