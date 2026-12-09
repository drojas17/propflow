import {useMemo,useState,type ReactNode} from 'react'
import {uid} from './lib/uid'
import {appliesTo,evaluateFailure,failureProblems,wouldCycle,type FailureAnalysis,type FailureEvent,type FailureTree,type Sequence,type TestPlan} from './testModel'

type Component={id:string;tag:string}
type Props={analysis:FailureAnalysis;onChange:(a:FailureAnalysis)=>void;nodes:Component[];allNodes:Component[];tests:TestPlan[];baseline:Sequence[];testId:string;sequenceId:string;initialStepId?:string;sequences:Sequence[];readOnly:boolean;navigation:ReactNode}
export default function FailureWorkspace({analysis,onChange,nodes,allNodes,tests,baseline,testId,sequenceId,initialStepId,sequences,readOnly,navigation}:Props){
 const [treeId,setTreeId]=useState(''),[eventId,setEventId]=useState(''),[query,setQuery]=useState(''),[occurred,setOccurred]=useState<Set<string>>(new Set()),[reuse,setReuse]=useState(''),[scopeTest,setScopeTest]=useState(testId),[scopeSequence,setScopeSequence]=useState(''),[scopeStep,setScopeStep]=useState('');
 const [stepId,setStepId]=useState(initialStepId??'');
 const currentSequence=sequences.find(s=>s.id===sequenceId);
 const steps=currentSequence?.document.steps??[];
 const selectedStep=steps.find(step=>step.id===stepId);
 const applicableTrees=selectedStep
  ?analysis.trees.filter(tree=>appliesTo(tree,testId,sequenceId,selectedStep.id))
  :analysis.trees;
 const tree=applicableTrees.find(t=>t.id===treeId)??applicableTrees[0],event=analysis.events.find(e=>e.id===eventId)??analysis.events.find(e=>e.id===tree?.rootId);
 const byId=useMemo(()=>new Map(analysis.events.map(e=>[e.id,e])),[analysis.events]);const issues=failureProblems(analysis,new Set(allNodes.map(n=>n.id)));
 const contextIds=new Set(nodes.map(n=>n.id));for(const tree of analysis.trees.filter(t=>!t.scopes.length||t.scopes.some(s=>s.testId===testId&&(!s.sequenceId||s.sequenceId===sequenceId)))){const seen=new Set<string>(),pending=[tree.rootId];while(pending.length){const id=pending.pop()!;if(seen.has(id))continue;seen.add(id);const e=byId.get(id);if(!e)continue;if(e.componentIds.some(id=>!contextIds.has(id)))issues.push(`${tree.title}: ${e.title} links to a component absent from this test configuration.`);pending.push(...e.children)}}
 const change=(a:FailureAnalysis)=>{if(!readOnly)onChange(a)};
 const updateEvent=(patch:Partial<FailureEvent>)=>{if(event)change({...analysis,events:analysis.events.map(e=>e.id===event.id?{...e,...patch}:e)})};
 const updateTree=(patch:Partial<FailureTree>)=>{
  if(!tree)return;
  const next={...tree,...patch};
  if(selectedStep&&!appliesTo(next,testId,sequenceId,selectedStep.id))setEventId('');
  change({...analysis,trees:analysis.trees.map(t=>t.id===tree.id?next:t)});
 };
 const newEvent=(kind:FailureEvent['kind']='event'):FailureEvent=>({id:uid(),title:kind==='event'?'New failure event':'New top event',kind,category:'Mechanical',children:[],componentIds:[],detection:'',response:''});
 const addTree=()=>{
  const root=newEvent('or');
  const next:FailureTree={
   id:uid(),
   title:selectedStep?.title.trim()||'New failure tree',
   rootId:root.id,
   scopes:selectedStep?[{testId,sequenceId,stepId:selectedStep.id}]:[],
  };
  change({events:[...analysis.events,root],trees:[...analysis.trees,next]});
  setTreeId(next.id);
  setEventId(root.id);
 };
 const addCause=()=>{if(!event)return;const cause=newEvent();change({...analysis,events:[...analysis.events.map(e=>e.id===event.id?{...e,children:[...e.children,cause.id]}:e),cause]});setEventId(cause.id)};
 const scopeSequences=scopeTest==='baseline'?baseline:tests.find(t=>t.id===scopeTest)?.sequences??[];const scopeSteps=scopeSequences.find(s=>s.id===scopeSequence)?.document.steps??[];
 const outline=(id:string,path:Set<string>=new Set(),depth=0,shown:Set<string>=new Set()):ReactNode=>{const e=byId.get(id);if(!e)return <li>Missing event</li>;if(path.has(id)||depth>30)return <li>Cycle or nesting limit reached</li>;const repeated=shown.has(id);shown.add(id);const next=new Set(path).add(id),result=evaluateFailure(analysis.events,id,occurred),uses=analysis.events.filter(x=>x.children.includes(id)).length;return <li key={id}><button className={e.id===event?.id?'active':''} onClick={()=>setEventId(e.id)}><span className={`gate gate-${e.kind}`}>{e.kind==='event'?'EVENT':e.kind.toUpperCase()}</span><b>{e.title||'Untitled'}</b><span className={result===true?'triggered':'muted'}>{result===null?'Incomplete':result?'Occurred':'Not triggered'}</span>{uses>1&&<small>Shared in {uses} gates</small>}</button>{repeated&&<small>Shared subtree · edit it in the event library.</small>}{!repeated&&e.kind!=='event'&&e.children.length>0&&<ul>{e.children.map(c=>outline(c,next,depth+1,shown))}</ul>}</li>};
 const matchingTrees=applicableTrees.filter(t=>`${t.title} ${t.scopes.map(s=>s.testId).join(' ')}`.toLowerCase().includes(query.toLowerCase()));
 return <section className="failure-workspace">{navigation}<div className="failure-intro"><div><h1>Failure analysis</h1><p>Shared events and trees for every test and SOP step. Edit an event once to update every tree that uses it.</p></div></div>
 <div className="failure-grid"><aside className="failure-list"><label>Find a tree<input value={query} onChange={e=>setQuery(e.target.value)} placeholder="Search failure trees…"/></label>{matchingTrees.map(t=><button key={t.id} className={t.id===tree?.id?'active':''} onClick={()=>{setTreeId(t.id);setEventId(t.rootId)}}><b>{t.title}</b><small>{!t.scopes.length?'All tests · all SOP steps':`${t.scopes.length} linked contexts`}</small></button>)}{!analysis.trees.length&&<p>Create a top event, then add its causes or reuse existing events.</p>}<h3>Shared event library</h3><button disabled={readOnly} onClick={()=>{const e=newEvent();change({...analysis,events:[...analysis.events,e]});setEventId(e.id)}}>+ Library event</button>{analysis.events.filter(e=>(e.title+' '+e.category).toLowerCase().includes(query.toLowerCase())).map(e=><button key={e.id} onClick={()=>setEventId(e.id)}>{e.title} <small>{e.kind.toUpperCase()}</small></button>)}</aside>
 <div className="failure-tree">
 <section className="failure-coverage">
  <div>
   <label>SOP step
    <select
     value={selectedStep?.id??''}
     disabled={!steps.length}
     onChange={e=>{
      setStepId(e.target.value);
      setTreeId('');
      setEventId('');
     }}
    >
     <option value="">{steps.length?'All failure trees':'No steps in this SOP'}</option>
     {steps.map((step,index)=>{
      const count=analysis.trees.filter(tree=>appliesTo(tree,testId,sequenceId,step.id)).length;
      return <option key={step.id} value={step.id}>{index+1}. {step.title||'Untitled step'} ({count} {count===1?'tree':'trees'})</option>;
     })}
    </select>
   </label>
   {!readOnly&&<button onClick={addTree}>{selectedStep?'+ Failure tree for this step':'+ Failure tree'}</button>}
  </div>
 </section>
 {tree?<><label>Tree title<input disabled={readOnly} value={tree.title} onChange={e=>updateTree({title:e.target.value})}/></label><label>Top event<select aria-label="Top event" disabled={readOnly} value={tree.rootId} onChange={e=>{updateTree({rootId:e.target.value});setEventId(e.target.value)}}>{analysis.events.map(e=><option key={e.id} value={e.id}>{e.title}</option>)}</select></label><ul className="failure-outline">{outline(tree.rootId)}</ul><section className="failure-scopes"><h3>Applies to</h3>{!tree.scopes.length&&<p>Every test configuration and every SOP step.</p>}{tree.scopes.map((s,i)=>{const test=tests.find(t=>t.id===s.testId),seq=(s.testId==='baseline'?baseline:test?.sequences)?.find(x=>x.id===s.sequenceId),step=seq?.document.steps.find(x=>x.id===s.stepId);return <div key={i}><span>{s.testId==='baseline'?'Baseline':test?.name??'[removed test]'} · {s.sequenceId?seq?.name??'[removed SOP]':'all SOPs'} · {s.stepId?step?.title??'[removed step]':'all steps'}</span><button disabled={readOnly} onClick={()=>updateTree({scopes:tree.scopes.filter((_,j)=>j!==i)})}>Remove link</button></div>})}<div className="scope-fields"><select aria-label="Failure scope test" disabled={readOnly} value={scopeTest} onChange={e=>{setScopeTest(e.target.value);setScopeSequence('');setScopeStep('')}}><option value="baseline">Baseline</option>{tests.map(t=><option key={t.id} value={t.id}>{t.name}</option>)}</select><select aria-label="Failure scope SOP" disabled={readOnly} value={scopeSequence} onChange={e=>{setScopeSequence(e.target.value);setScopeStep('')}}><option value="">All SOPs</option>{scopeSequences.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select><select aria-label="Failure scope step" disabled={readOnly||!scopeSequence} value={scopeStep} onChange={e=>setScopeStep(e.target.value)}><option value="">All steps</option>{scopeSteps.map(s=><option key={s.id} value={s.id}>{s.title}</option>)}</select><button disabled={readOnly} onClick={()=>{const scope={testId:scopeTest,...(scopeSequence?{sequenceId:scopeSequence}:{}),...(scopeStep?{stepId:scopeStep}:{})};if(!tree.scopes.some(s=>JSON.stringify(s)===JSON.stringify(scope)))updateTree({scopes:[...tree.scopes,scope]})}}>Link context</button>{!!tree.scopes.length&&<button disabled={readOnly} onClick={()=>updateTree({scopes:[]})}>Apply everywhere</button>}</div></section><button className="danger" disabled={readOnly} onClick={()=>{if(window.confirm('Delete this tree? Shared events stay in the library. You can undo this edit.')){setEventId('');change({...analysis,trees:analysis.trees.filter(t=>t.id!==tree.id)})}}}>Delete tree</button></>:<p>{selectedStep?'No failure trees apply to this step.':'No failure trees yet.'}</p>}
 </div><aside className="failure-inspector">{event?<><h2>Shared event</h2><fieldset disabled={readOnly}><label>Event title<input value={event.title} onChange={e=>updateEvent({title:e.target.value})}/></label><label>Logic<select aria-label="Logic" value={event.kind} onChange={e=>updateEvent({kind:e.target.value as FailureEvent['kind'],...(e.target.value==='event'?{children:[]}:{})})}><option value="event">Basic event</option><option value="or">OR · any cause</option><option value="and">AND · all causes</option></select></label><label>Failure type<input aria-label="Failure type" list="failure-categories" value={event.category} onChange={e=>updateEvent({category:e.target.value})}/><datalist id="failure-categories">{['Mechanical','Electrical','Controls','Fluid','Instrumentation','Human factors','Environment'].map(c=><option key={c}>{c}</option>)}</datalist></label><label>Linked components<select aria-label="Linked components" multiple value={event.componentIds} onChange={e=>updateEvent({componentIds:[...e.target.selectedOptions].map(o=>o.value)})}>{[...new Map([...nodes,...allNodes].map(n=>[n.id,n])).values()].map(n=><option key={n.id} value={n.id}>{n.tag||n.id}{!nodes.some(x=>x.id===n.id)?' (other test)':''}</option>)}{event.componentIds.filter(id=>!allNodes.some(n=>n.id===id)).map(id=><option key={id} value={id}>[removed component] {id}</option>)}</select><small>Ctrl/Cmd click to select multiple components.</small></label><label>Detection<textarea value={event.detection} onChange={e=>updateEvent({detection:e.target.value})}/></label><label>Response / mitigation<textarea value={event.response} onChange={e=>updateEvent({response:e.target.value})}/></label>{event.kind!=='event'&&<><h3>Causes</h3>{event.children.map(id=><div className="cause-row" key={id}><button type="button" onClick={()=>setEventId(id)}>{byId.get(id)?.title??'Missing event'}</button><button type="button" aria-label={`Remove cause ${byId.get(id)?.title}`} onClick={()=>updateEvent({children:event.children.filter(x=>x!==id)})}>×</button></div>)}<button type="button" onClick={addCause}>+ New cause</button><label>Reuse library event<select aria-label="Reuse library event" value={reuse} onChange={e=>setReuse(e.target.value)}><option value="">Choose an existing event</option>{analysis.events.filter(e=>!event.children.includes(e.id)&&!wouldCycle(analysis.events,event.id,e.id)).map(e=><option key={e.id} value={e.id}>{e.title}</option>)}</select></label><button type="button" disabled={!reuse||wouldCycle(analysis.events,event.id,reuse)||event.children.includes(reuse)} onClick={()=>{updateEvent({children:[...event.children,reuse]});setReuse('')}}>Link existing cause</button></>}<button type="button" className="danger" disabled={analysis.events.some(e=>e.children.includes(event.id))||analysis.trees.some(t=>t.rootId===event.id)} onClick={()=>change({...analysis,events:analysis.events.filter(e=>e.id!==event.id)})}>Delete unused event</button></fieldset>{event.kind==='event'&&<label className="check-label"><input type="checkbox" checked={occurred.has(event.id)} onChange={e=>setOccurred(prev=>{const next=new Set(prev);if(e.target.checked)next.add(event.id);else next.delete(event.id);return next})}/>Assume this event occurred</label>}<p className="failure-model-note">Boolean scenario preview. No failure probabilities or physical propagation are calculated.</p><button onClick={()=>setOccurred(new Set())}>Reset scenario</button></>:<p>Select an event to edit its causes, detection, and response.</p>}
 {!!issues.length&&<section className="failure-issues" role="status"><h3>{issues.length} items to resolve</h3>{issues.map(i=><p key={i}>{i}</p>)}</section>}</aside></div></section>
}
