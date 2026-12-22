import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {stripTypeScriptTypes} from 'node:module'
import vm from 'node:vm'

const app=readFileSync('src/App.tsx','utf8'),model=readFileSync('src/sopModel.ts','utf8')
const extract=(source,name)=>{const start=source.search(new RegExp(`function ${name}(?:<[^>]+>)?\\(`)),end=source.indexOf('\n}',start)+2;return source.slice(start,end)}
const context=vm.createContext({rotatePoint:(p,c,a)=>{const r=a*Math.PI/180,x=p.x-c.x,y=p.y-c.y;return{x:c.x+x*Math.cos(r)-y*Math.sin(r),y:c.y+x*Math.sin(r)+y*Math.cos(r)}},ventsToAmbient:n=>n.boundary==='ambient'||n.ventsToAmbient&&(n.kind!=='valve'||n.state==='open')})
const behavior=readFileSync('src/symbolBehavior.ts','utf8')
const inferred=app.slice(app.indexOf('function inferredPort('),app.indexOf('\n',app.indexOf('function inferredPort(')))
vm.runInContext(stripTypeScriptTypes([extract(app,'portSide'),inferred,extract(behavior,'reliefOpens'),...['loosePoint','looseJunction','joinLooseEnd','flowGraph','trace','displacedReceiverTanks','sopVentRoutes','sopFluidPreview','sopMovingEdges'].map(n=>extract(app,n)),extract(model,'initialValve').split('\n')[0],extract(model,'sopState')].join('\n')),context)
const n=(id,kind,extra={})=>({id,tag:id,kind,x:0,y:0,...extra})
const nodes=[n('nitrogen','tank',{fluid:'GN2',pressure:1000,tankRole:'source'}),n('reg','regulator',{pressure:250}),n('tank','tank',{fluid:'IPA',fluidLocked:true,tankRole:'receiver'}),n('throttle','valve',{state:'open'}),n('vent','ambient',{boundary:'ambient'})]
const edges=[['nitrogen','reg'],['reg','tank'],['tank','throttle'],['throttle','vent']].map(([from,to],i)=>({id:`e${i}`,from,to,fromPort:'right',toPort:'left'}))
const doc={initial:{throttle:'closed'},regulators:{reg:250},steps:[{actions:[{type:'open',target:'throttle'}]},{actions:[{type:'close',target:'throttle'}]}]}
const preview=index=>context.sopFluidPreview(nodes,edges,doc,index,context.sopState(nodes,doc,index))
let flow=preview(-1)
assert.equal(flow.initial.nodeFluids.get('tank'),'IPA')
assert.equal(flow.displaced.size,0,'closed outlet must not consume the tank contents')
flow=preview(0)
assert.equal(flow.initial.edgeFluids.get('e3'),'IPA','opening the throttle starts with the tank contents')
assert.equal(flow.settled.edgeFluids.get('e3'),'GN2','nitrogen must reach the entire downstream path')
assert.equal(flow.settled.nodeFluids.get('tank'),'GN2')
assert.equal(preview(1).initial.nodeFluids.get('tank'),'GN2','following steps retain displaced contents')
assert.equal(preview(-1).initial.nodeFluids.get('tank'),'IPA','rewind recomputes from the original drawing')
assert.equal(nodes[2].fluid,'IPA','preview must never mutate project metadata')
assert(!context.trace(nodes,edges,true).activeNodes.has('vent'),'normal diagram tracing stays unchanged')
for(const patch of [{state:'closed',kind:'valve'},{pressure:0,kind:'regulator'}]){
 const blocked=nodes.map(n=>n.id==='reg'?{...n,...patch}:n)
 assert.equal(context.sopFluidPreview(blocked,edges,{...doc,steps:[]},-1,blocked).displaced.size,0)
}
const supply=nodes.map(n=>n.id==='tank'?{...n,tankRole:'source',pressure:200}:n)
assert.equal(context.trace(supply,edges,true,new Map()).nodeFluids.get('tank'),'IPA','filled supply tanks are not receivers')
const reversed=nodes.map(n=>n.id==='throttle'?{...n,kind:'control',symbolType:'check-valve'}:n)
const wrongWay=edges.map(e=>e.from==='throttle'?{...e,fromPort:'left'}:e.to==='throttle'?{...e,toPort:'right'}:e)
assert.equal(context.displacedReceiverTanks(reversed,wrongWay,context.trace(reversed,wrongWay,true,new Map())).size,0,'reverse check valve blocks discharge')
const relief=n('rv','control',{symbolType:'relief-valve',crackingPressure:250})
const reliefNodes=[nodes[0],nodes[1],relief,nodes[4]]
const reliefEdges=[edges[0],{...edges[1],to:'rv'},{...edges[2],from:'rv',to:'vent'}]
const reliefFlow=(pressure,setting=250)=>context.trace([reliefNodes[0],{...reliefNodes[1],pressure},{...relief,crackingPressure:setting},reliefNodes[3]],reliefEdges,true)
assert.equal(reliefFlow(249).reliefInlets.get('rv'),249)
assert(!reliefFlow(249).activeEdges.has('e2'),'relief outlet stays closed below cracking')
assert(reliefFlow(250).activeEdges.has('e2'),'relief outlet opens at cracking')
assert(!reliefFlow(300,0).activeEdges.has('e2'),'an invalid setpoint cannot open a relief valve')
assert(reliefFlow(300).activeEdges.has('e2'),'relief outlet remains open above cracking')
const reverse=reliefEdges.map(e=>e.to==='rv'?{...e,toPort:'right'}:e.from==='rv'?{...e,fromPort:'left'}:e)
assert(!context.trace(reliefNodes,reverse,true).activeEdges.has('e2'),'relief does not open from the outlet side')
const loopNodes=[n('supply','tank',{tankRole:'source',fluid:'GN2',pressure:1000}),n('fill','valve'),n('check','control',{symbolType:'check-valve'}),n('tee','junction'),n('loop','custom'),n('vent','valve',{ventsToAmbient:true})]
const loopEdges=[['supply','fill'],['fill','check'],['check','tee'],['tee','loop'],['loop','tee'],['tee','vent']].map(([from,to],i)=>({id:`loop${i}`,from,to,fromPort:'right',toPort:'left'}))
const loopSop={initial:{fill:'closed',vent:'closed'},regulators:{},steps:[['open','fill'],['close','fill'],['open','vent'],['close','vent'],['open','fill'],['close','fill']].map(([type,target])=>({actions:[{type,target}]}))}
const loopPreview=index=>context.sopFluidPreview(loopNodes,loopEdges,loopSop,index,context.sopState(loopNodes,loopSop,index))
for(const id of ['loop2','loop3','loop4','loop5']){
 assert(!loopPreview(-1).retained.has(id),'initial state has no retained fluid');
 assert.equal(loopPreview(0).settled.edgeFluids.get(id),'GN2','open fill valve supplies the loop');
 assert.equal(loopPreview(1).retained.get(id),'GN2','closing fill retains the loop fluid');
 assert(!loopPreview(1).settled.activeEdges.has(id),'retained fluid has no supply-flow animation');
 assert(!loopPreview(2).retained.has(id),'opening the vent clears the loop');
 assert(!loopPreview(3).retained.has(id),'closing the vent does not restore discharged fluid');
 assert.equal(loopPreview(5).retained.get(id),'GN2','the isolated loop retains fluid after a second fill');
}
assert(!loopPreview(2).retained.has('loop1'),'the fill-side pocket can drain forward through the check valve');
const upstreamVentNodes=[...loopNodes,n('upstream','junction')];
const upstreamVentEdges=loopEdges.map(e=>e.id==='loop1'?{...e,from:'upstream'}:e.id==='loop5'?{...e,from:'upstream'}:e);
upstreamVentEdges.push({id:'fill-pocket',from:'fill',to:'upstream',fromPort:'right',toPort:'left'});
const upstreamVent=context.sopFluidPreview(upstreamVentNodes,upstreamVentEdges,loopSop,2,context.sopState(upstreamVentNodes,loopSop,2));
assert(!upstreamVent.retained.has('loop1'),'upstream vent drains the fill-side pocket');
assert.equal(upstreamVent.retained.get('loop2'),'GN2','the loop cannot drain backward through the check valve');
const pumpNodes=loopNodes.map(node=>node.id==='loop'?{...node,kind:'electrical',pumpOutlet:'right',rotation:180}:node);
const pumpEdges=[...loopEdges,{id:'dead-end',from:'tee',to:'sensor',fromPort:'top',toPort:'bottom'}];
pumpNodes.push(n('sensor','sensor'));
const pumpSop={...loopSop,steps:[...loopSop.steps,{actions:[{type:'on',target:'loop'}]},{actions:[{type:'off',target:'loop'}]},{actions:[{type:'open',target:'vent'},{type:'on',target:'loop'}]}]};
const movement=(sop,index,nodes=pumpNodes,edges=pumpEdges)=>{
 const state=context.sopState(nodes,sop,index),preview=context.sopFluidPreview(nodes,edges,sop,index,state);
 return context.sopMovingEdges(state,edges,preview.settled,preview.retained);
};
assert.equal(movement(pumpSop,0).pressure.size,0,'a filled dead end has no sustained pressure-driven flow');
assert.equal(movement(pumpSop,5).circulation.size,0,'isolated loop stays stagnant with the pump off');
assert.deepEqual(Array.from(movement(pumpSop,6).circulation,([id,direction])=>[id,direction]),[['loop3',1],['loop4',1]],'only the filled return path moves in the rotated pump outlet direction');
const leftOutlet=pumpNodes.map(node=>node.id==='loop'?{...node,pumpOutlet:'left'}:node);
assert.deepEqual(Array.from(movement(pumpSop,6,leftOutlet).circulation,([id,direction])=>[id,direction]),[['loop4',-1],['loop3',-1]],'the opposite outlet reverses the loop');
assert.equal(movement(pumpSop,7).circulation.size,0,'stopping the pump stops circulation');
assert.equal(movement(pumpSop,8).circulation.size,0,'running the pump cannot circulate a vented loop');
const throughSop={...pumpSop,steps:[{actions:[{type:'open',target:'fill'},{type:'open',target:'vent'}]}]};
assert.deepEqual([...movement(throughSop,0).pressure.keys()],['loop5','loop2','loop1','loop0'],'a live supply to atmosphere keeps animating only its through-path');

// A two-adapter line ending at the gauge tap is still a stub until explicitly joined.
{
 const tap=n('tap','junction',{x:40,y:20})
 const fixture=[nodes[0],nodes[1],tap,n('PG-2','sensor'),n('orifice','custom'),
  n('fill','valve',{state:'closed',cv:0}),n('check','control',{symbolType:'check-valve'}),
  n('dampener','tank',{tankRole:'receiver',fluid:'GN2'}),n('meter','sensor'),n('PT','sensor',{symbolType:'transducer'})]
 const pipe=(from,to)=>({id:from+'-'+to,from,to,fromPort:'right',toPort:'left'})
 const stub={id:'adapters',from:'orifice',fromPort:'left',end:{x:40,y:20},assembly:[{type:'adapter'},{type:'adapter'}]}
 const plumbing=[edges[0],pipe('tap','reg'),pipe('PG-2','tap'),pipe('orifice','fill'),pipe('fill','check'),pipe('check','dampener'),pipe('dampener','meter'),pipe('meter','PT')]
 plumbing[1].toPort='right'
 const sequence={initial:{},regulators:{},steps:[{actions:[{type:'regulator',target:'reg',value:25}]},{actions:[{type:'open',target:'fill'}]}]}
 const at=(index,line)=>context.trace(context.sopState(fixture,sequence,index),[...plumbing,line],true)
 assert(at(1,stub).activeNodes.has('PG-2'))
 assert(!at(1,stub).activeNodes.has('orifice'))
 assert.equal(context.looseJunction(stub,fixture),tap)
 assert(!context.looseJunction(stub,[...fixture,{...tap,id:'other'}]))
 assert(!context.looseJunction({...stub,from:undefined,start:{x:1,y:1}},fixture))
 const joined=context.joinLooseEnd(stub,tap)
 assert.equal(joined.assembly,stub.assembly)
 assert.equal(joined.end,undefined)
 assert.equal(stub.to,undefined)
 assert.equal(context.joinLooseEnd({to:'orifice',start:stub.end},tap).from,'tap')
 assert(!at(-1,joined).activeEdges.has('adapters'))
 assert(at(0,joined).activeEdges.has('adapters'))
 assert(at(0,joined).activeNodes.has('fill'))
 for(const id of ['check','dampener','meter','PT']){
  assert(!at(0,joined).activeNodes.has(id))
  assert(at(1,joined).activeNodes.has(id))
 }
 assert.equal(fixture.find(x=>x.id==='fill').state,'closed')
}

if(process.argv[2]){
 const project=JSON.parse(readFileSync(process.argv[2],'utf8'))
 const p=context.sopFluidPreview(project.nodes,project.edges,project.sop,12,context.sopState(project.nodes,project.sop,12))
 const throttle=project.nodes.find(n=>n.tag==='FTV-1'),tank=project.nodes.find(n=>n.tag==='TK-1')
 assert.equal(p.initial.nodeFluids.get(throttle.id),'IPA')
 assert.equal(p.settled.nodeFluids.get(throttle.id),'GN2')
 assert.equal(p.settled.nodeFluids.get(tank.id),'GN2')
 assert.equal(context.sopFluidPreview(project.nodes,project.edges,project.sop,13,context.sopState(project.nodes,project.sop,13)).initial.nodeFluids.get(tank.id),'GN2')
 console.log('OSIRIS steps 13/14: FTV-1 starts IPA, settles GN2, and TK-1 retains GN2 after closing.')
}
// A vent on a tee is an open branch. A valve downstream can still isolate a second outlet.
{
 const branch=[nodes[0],n('tee','junction',{symbolType:'tee',ventsToAmbient:true}),n('isolate','valve',{state:'open'}),n('end','fitting',{symbolType:'adapter',ventsToAmbient:true})]
 const pipes=branch.slice(1).map((item,i)=>({id:'pipe'+i,from:branch[i].id,to:item.id,fromPort:'right',toPort:'left'}))
 const run=()=>context.sopMovingEdges(branch,pipes,context.trace(branch,pipes,true),new Map())
 assert.deepEqual([...run().suppliedVents].sort(),['end','tee'])
 branch[2].state='closed'
 assert.deepEqual([...run().suppliedVents],['tee'])
 branch[1].ventsToAmbient=false
 assert.equal(run().suppliedVents.size,0)
}
console.log('SOP fluid checks passed: nitrogen displacement, isolation, venting, pressure-driven flow, pump direction, step inheritance, rewind and immutable drawing.')
