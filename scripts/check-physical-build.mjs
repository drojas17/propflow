import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {stripTypeScriptTypes} from 'node:module'
const load=async(name,transform=s=>s)=>import('data:text/javascript;base64,'+Buffer.from(transform(stripTypeScriptTypes(readFileSync('src/'+name+'.ts','utf8')))).toString('base64'))
const pressure=await load('pressureModel',s=>s.replace(/import nitrogen from '.\/nitrogenProperties.json';?/,'const nitrogen='+readFileSync('src/nitrogenProperties.json','utf8')+';'))
const {segment,downstreamOrder}=await load('assemblySpecs',s=>s.replace(/import .* from '.\/pressureModel';?/,'const roughnessMm='+JSON.stringify(pressure.roughnessMm)+';'))
const {resolveFittings}=await load('lib/fittingCompatibility')
const fit=(standard,end,size='1/4 in')=>({standard,end,size})
const male=fit('NPT','male'),female=fit('NPT','female','1/4')
const parts=[{id:'reg',fittings:{left:female,pressureRight:female}},{id:'pg',fittings:{bottom:male}},
 {id:'tube',specs:{OD:'1/4 in','Wall thickness':'0.035 in',Material:'304 SS'},fittings:{left:fit('Tube','other')}},
 {id:'adapt',fittings:{left:fit('Yor-Lok','female'),right:male}}]
const nodes=[{id:'r',kind:'regulator',tag:'NPR',part:'reg'},{id:'j',kind:'junction',pressureTap:{side:'right',regulatorId:'r'}},{id:'g',kind:'sensor',part:'pg',tag:'PG'}]
for(const port of ['top','bottom']){
 const edges=[{id:'a',from:'r',to:'j'},{id:'b',from:'g',fromPort:port,to:'j'}]
 assert.equal(resolveFittings(nodes,edges,parts).warnings.length,0)
 const bad=structuredClone(parts)
 bad[1].fittings.bottom.size='1/8 in'
 assert.match(resolveFittings(nodes,edges,bad).warnings[0].message,/NPR right pressure port.*PG/)
}
const tube={id:'t',type:'tube',label:'Tube',part:'tube',line:{lengthM:1}}
const adapter={id:'a',type:'adapter',part:'adapt',label:'Adapter'}
const edge={id:'e',from:'r',to:'g',fromPort:'left',assembly:[adapter,tube]}
const resolved=resolveFittings(nodes,[edge],parts)
assert(resolved.flipped.has('a'))
assert.equal(resolved.orientations.get('a'),'NPT → Yor-Lok')
assert.deepEqual(downstreamOrder([...downstreamOrder([adapter],true),tube],true),[tube,adapter])
const first=segment(tube,parts),second=segment({...tube,label:'Second',line:{lengthM:2}},parts)
assert(Math.abs(first.idIn-.18)<1e-9)
assert.equal(first.roughnessMm,.015)
assert.equal(segment({...tube,line:{material:'copper'}},parts).roughnessMm,.0015)
const inputs={temperatureK:300,flow:.001,lengthM:20,idIn:.52,roughnessMm:.05,fluid:'liquid',density:998,viscosity:.001,useDiagram:true,sourcePsig:100}
const solve=segments=>pressure.solvePath({nodes:['s','d'],edges:[{id:'pipe',from:'d',to:'s',segments,hydraulics:{lengthM:99,idIn:.8}}]},[{id:'s',kind:'tank',tag:'S'},{id:'d',kind:'sensor',tag:'D'}],inputs)
const run=solve([first,segment(adapter,parts),second])
assert(run.valid&&run.loss>0)
assert.match(run.rows.find(r=>r.id==='pipe:0').label,/Second/)
assert(Math.abs(run.loss-3*solve([first]).loss)<1e-10)
assert(!solve([{...first,lengthM:undefined}]).valid)
console.log('Pressure taps, adapters, reverse order, inventory dimensions and series pressure losses passed.')
