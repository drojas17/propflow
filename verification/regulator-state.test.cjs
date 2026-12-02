const assert = require('node:assert/strict');
const fs = require('node:fs');
const {stripTypeScriptTypes} = require('node:module');
function load(path, exports, imports = {}) {
  let code = stripTypeScriptTypes(fs.readFileSync(path, 'utf8'), {mode:'strip'});
  code = code.replace(/^export \{stateLabel\} from .+$/m,'').replace(/^import nitrogen from .+$/m, 'const nitrogen = imports.nitrogen;').replace(/^export /gm,'');
  return new Function('imports', `${code}\nreturn {${exports.join(',')}};`)(imports);
}
const sop = load('src/sopModel.ts',['emptySop','sopState','sopSentence']);
const pressure = load('src/pressureModel.ts',['solvePath'],{nitrogen:JSON.parse(fs.readFileSync('src/nitrogenProperties.json','utf8'))});
const nodes = [{id:'source',tag:'T-1',kind:'tank',x:0,y:0},{id:'reg',tag:'PR-1',kind:'regulator',x:1,y:0},{id:'sink',tag:'PT-1',kind:'sensor',x:2,y:0}];
const action = (value) => ({id:'a',type:'regulator',target:'reg',name:'',value,text:''});
const doc = {...sop.emptySop(),steps:[{id:'s1',title:'Engage',role:'SO',actions:[action(100)]},{id:'s2',title:'Close',role:'SO',actions:[action(0)]}]};
const path = {nodes:['source','reg','sink'],edges:[{id:'e1',from:'source',to:'reg'},{id:'e2',from:'reg',to:'sink'}]};
const inputs = {flow:0,temperatureK:300,lengthM:0,idIn:.43,material:'stainless',roughnessMm:.015,useDiagram:false,fluid:'nitrogen',density:1,viscosity:.00001,sourcePsig:500};
const initial=sop.sopState(nodes,doc,-1), engaged=sop.sopState(nodes,doc,0), closed=sop.sopState(nodes,doc,1);
assert.equal(initial[1].state,'closed'); assert.equal(engaged[1].state,'open'); assert.equal(closed[1].state,'closed');
assert.match(sop.sopSentence(action(0),nodes),/Close.*PR-1/);
assert.equal(pressure.solvePath(path,initial,inputs).outlet,null);
assert.ok(Math.abs(pressure.solvePath(path,engaged,inputs).outlet-100)<1e-6);
assert.equal(pressure.solvePath(path,closed,inputs).outlet,null);
assert.match(pressure.solvePath(path,closed,inputs).warnings.join(' '),/closed/);
console.log('Regulator initial, engagement, closure, and pressure isolation checks passed.');
