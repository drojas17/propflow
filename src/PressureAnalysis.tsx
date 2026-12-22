import {useMemo,useState} from 'react'
import {sopState,type SopDocument,type PressureLabelUnit} from './sopModel'
import {findPaths,solvePath,ventTime,tubeSizes,roughnessMm,type Material,type HydraulicNode,type HydraulicEdge,type CaseInputs,type LineSpec} from './pressureModel'
import ThermalLoopAnalysis from './ThermalLoopAnalysis'
import './pressure-ladder.css'

const numeric=(s:string)=>s.trim()===''?NaN:Number(s)
const fmt=(n:number|null,d=2)=>n!==null&&Number.isFinite(n)?n.toFixed(d):'—'
function NumberField({label,value,onChange,min,step='any'}:{label:string;value:number;onChange:(n:number)=>void;min?:number;step?:string}){return <label>{label}<input type="number" step={step} min={min} value={Number.isFinite(value)?value:''} onChange={e=>onChange(numeric(e.target.value))}/></label>}

export function LineHydraulics({value={},onChange}:{value?:LineSpec;onChange:(v:LineSpec)=>void}){
 const field=(key:'lengthM'|'idIn'|'roughnessMm',label:string)=> <label>{label}<input type="number" min={key==='idIn'?'.000001':'0'} step="any" value={value[key]??''} placeholder="Use ladder assumption" onChange={e=>onChange({...value,[key]:e.target.value===''?undefined:Math.max(key==='idIn'?.000001:0,+e.target.value)})}/></label>
 return <div className="panel"><h3>Physical line</h3><p>Independent of canvas length. Pressure ladder uses these when “Diagram lines” is selected.</p>{field('lengthM','Length (m)')}{field('idIn','Inside diameter (in)')}<label>Material<select value={value.material??''} onChange={e=>onChange({...value,material:e.target.value as Material||undefined})}><option value="">Use ladder assumption</option><option value="stainless">Stainless steel</option><option value="copper">Copper</option></select></label>{field('roughnessMm','Absolute roughness (mm)')}</div>
}

type AnalysisProps = {pressureLabel:PressureLabelUnit;nodes:HydraulicNode[];edges:HydraulicEdge[];document:SopDocument;index:number}

export default function PressureAnalysis(props: AnalysisProps) {
 const [loop, setLoop] = useState(false)
 return <div className="pressure-analysis-modes">
  <div className="pressure-analysis-switch" role="group" aria-label="Analysis mode">
   <button type="button" aria-pressed={!loop} onClick={()=>setLoop(false)}>Supply route</button>
   <button type="button" aria-pressed={loop} onClick={()=>setLoop(true)}>Thermal loop</button>
  </div>
  <SupplyPressureAnalysis {...props} hidden={loop}/>
  <ThermalLoopAnalysis {...props} hidden={!loop}/>
 </div>
}

function SupplyPressureAnalysis({nodes,edges,document,index,pressureLabel,hidden}:AnalysisProps&{hidden:boolean}){
 const sources=nodes.filter(n=>n.kind==='tank'&&(n.tankRole==='source'||n.boundary==='supply'))
 const [sourceId,setSourceId]=useState(''),[destinationId,setDestinationId]=useState(''),[pathIndex,setPathIndex]=useState(0)
 const source=sources.find(n=>n.id===sourceId)??sources.find(n=>n.fluid==='GN2'&&(n.pressure??0)>0)??sources.find(n=>n.fluid==='GN2')??sources[0]
 const destinations=useMemo(()=>nodes.filter(n=>n.id!==source?.id&&n.kind!=='electrical'&&(n.kind!=='junction'||n.ventsToAmbient)),[nodes,source?.id])
 const preferredDestination=useMemo(()=>{
  if(!source)return undefined
  const candidates=[...destinations].filter(n=>n.tankRole!=='source'&&n.boundary!=='supply'&&!(n.kind==='sensor'&&['thermocouple','load-cell'].includes(n.symbolType??'')))
  const score=(n:HydraulicNode)=>n.symbolType==='tca'?100:n.kind==='tank'?90:n.kind==='sensor'?80:n.kind==='regulator'?50:0
  candidates.sort((a,b)=>score(b)-score(a))
  return candidates.find(n=>findPaths(nodes,edges,source.id,n.id).paths.length)??destinations[0]
 },[nodes,edges,source,destinations])
 const destination=destinations.find(n=>n.id===destinationId)??preferredDestination
 const search=useMemo(()=>findPaths(nodes,edges,source?.id??'',destination?.id??''),[nodes,edges,source?.id,destination?.id])
 const path=search.paths[pathIndex]??search.paths[0]
 const [flow,setFlow]=useState(.12545422357),[temp,setTemp]=useState(300),[length,setLength]=useState(1.5),[id,setId]=useState(.430),[material,setMaterial]=useState<Material>('stainless'),[rough,setRough]=useState(.015),[diagram,setDiagram]=useState(true)
 const [density,setDensity]=useState(NaN),[viscosity,setViscosity]=useState(NaN),[liquidConfirmed,setLiquidConfirmed]=useState(false),[pressure,setPressure]=useState<Record<string,number>>({}),[nominal,setNominal]=useState<Record<string,number>>({}),[overrides,setOverrides]=useState<Record<string,'open'|'closed'>>({})
 const [tmin,setTmin]=useState(250),[tmax,setTmax]=useState(350),[tstep,setTstep]=useState(25)
 const [volume,setVolume]=useState(NaN),[start,setStart]=useState(NaN),[target,setTarget]=useState(1),[ventId,setVentId]=useState(NaN),[cd,setCd]=useState(.7)
 const hotfire=index===-2
 const state=useMemo(()=>{
  let current=hotfire?nodes.map(n=>({...n,...(n.kind==='valve'?{state:(n.ventsToAmbient?'closed':'open') as 'open'|'closed'}:{}),...(n.kind==='regulator'?{pressure:nominal[n.id]??n.pressure??document.regulators[n.id]}:{})})):sopState(nodes,document,index)
  current=current.map(n=>({...n,...(overrides[n.id]?{state:overrides[n.id]}:{})}));return current
 },[nodes,document,index,hotfire,nominal,overrides])
 const inputs:CaseInputs={flow,temperatureK:temp,lengthM:length,idIn:id,material,roughnessMm:rough,useDiagram:diagram,fluid:source?.fluid==='GN2'?'nitrogen':'liquid',density,viscosity,sourcePsig:source?pressure[source.id]??source.pressure??NaN:NaN}
 const supported=inputs.fluid==='nitrogen'||liquidConfirmed
 const result=path&&supported?solvePath(path,state,inputs,pressureLabel):null
 const sweepError=![tmin,tmax,tstep].every(Number.isFinite)||tmin<200||tmax>500||tmax<tmin||tstep<=0||Math.floor((tmax-tmin)/tstep)+1>101?'Use 200–500 K, end ≥ start, positive step, and at most 101 temperatures.':null
 const sweep=path&&supported&&!sweepError?Array.from({length:Math.floor((tmax-tmin)/tstep+1e-10)+1},(_,i)=>{const temperature=tmin+i*tstep;return{temperature,result:solvePath(path,state,{...inputs,temperatureK:temperature},pressureLabel)}}):[]
 const ventNodes=state.filter(n=>(n.ventsToAmbient||n.boundary==='ambient')&&(n.kind!=='valve'||n.state==='open'))
 const ventPaths=source?ventNodes.flatMap(n=>findPaths(state,edges,source.id,n.id).paths.filter(p=>{
  const route=p.nodes.map(id=>state.find(item=>item.id===id))
  if(route.some(item=>item?.kind==='valve'&&item.state!=='open'))return false
  return !route.some(item=>item?.symbolType==='relief-valve')||supported&&solvePath(p,state,{...inputs,flow:0}).valid
 })):[]
 const csv=()=>{
  const rows=[['state','source','destination','path','temperature_K','mass_flow_kg_s','fallback_length_m','fallback_ID_in','material','roughness_mm','diagram_lines','source_psig','entity','pressure_psig','drop_psi','model','warnings','pressure_display_label'],...sweep.flatMap(s=>s.result.rows.map(r=>[hotfire?'Hotfire':index<0?'Initial':document.steps[index]?.title,source?.tag,destination?.tag,path?.nodes.join(' > '),s.temperature,flow,length,id,material,rough,diagram,inputs.sourcePsig,r.label,r.pressure,r.drop,r.model,s.result.warnings.join('; '),pressureLabel]))]
  const url=URL.createObjectURL(new Blob([rows.map(row=>row.map(v=>'"'+String(v??'').replaceAll('"','""')+'"').join(',')).join('\r\n')],{type:'text/csv'}));const a=window.document.createElement('a');a.href=url;a.download='propflow-pressure-ladder.csv';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)
 }
 let ventResult:ReturnType<typeof ventTime>|undefined,ventError=''
 try{ventResult=ventTime(volume,start,target,temp,ventId,cd)}catch(e){ventError=(e as Error).message}
 const max=Math.max(1,...(result?.rows.map(r=>r.pressure??0)??[]))
 return <div className="pressure-analysis" hidden={hidden}>
  <header><small>PRESSURE LADDER · EXPLORATORY CASE</small><h2>{hotfire?'Nominal hotfire':index<0?'Initial state':document.steps[index]?.title||'SOP state'}</h2><p>{hotfire?'Feed valves open, ambient vent valves closed, regulators at nominal settings.':'Cumulative SOP commands applied, including valve isolation and regulator settings.'} The pressure label changes the display. Calculations use psig. Case controls and failure overrides are local; they do not operate or edit diagram hardware.</p></header>
  <div className="pressure-controls">
   <label>Source tank<select value={source?.id??''} onChange={e=>{setSourceId(e.target.value);setDestinationId('');setPathIndex(0);setLiquidConfirmed(false)}}><option value="" disabled>Select a source</option>{sources.map(n=><option key={n.id} value={n.id}>{n.tag} · {n.fluid??'unknown fluid'}</option>)}</select></label>
   <label>Destination / line<select value={destination?.id??''} onChange={e=>{setDestinationId(e.target.value);setPathIndex(0)}}><option value="" disabled>Select destination</option>{destinations.map(n=><option key={n.id} value={n.id}>{n.tag||n.kind}{n.ventsToAmbient?' (vent)':''} · {n.fluid??'inherited'}</option>)}</select></label>
   <label>Connected route<select value={Math.min(pathIndex,Math.max(0,search.paths.length-1))} onChange={e=>setPathIndex(+e.target.value)}>{search.paths.length?search.paths.map((p,i)=><option value={i} key={i}>{i+1}: {p.nodes.map(id=>nodes.find(n=>n.id===id)?.tag||'junction').join(' → ')}</option>):<option>No connected process path</option>}</select></label>
   <NumberField label="Demand on this route (kg/s)" value={flow} onChange={setFlow} min={0}/>
   <NumberField label={`Source pressure (${pressureLabel})`} value={inputs.sourcePsig} onChange={n=>source&&setPressure({...pressure,[source.id]:n})} min={0}/>
   <NumberField label="Fluid temperature (K)" value={temp} onChange={setTemp} min={200}/>
   <label>Line inputs<select value={diagram?'diagram':'override'} onChange={e=>setDiagram(e.target.value==='diagram')}><option value="diagram">Diagram lines + missing-data assumptions</option><option value="override">Override entire route tubing</option></select></label>
   <label>Tubing material<select value={material} onChange={e=>{const m=e.target.value as Material;setMaterial(m);setRough(roughnessMm[m])}}><option value="stainless">Stainless steel</option><option value="copper">Copper</option></select></label>
   <label>Example size / ID<select value={tubeSizes.some(s=>s.id===id)?id:'custom'} onChange={e=>e.target.value!=='custom'&&setId(+e.target.value)}>{tubeSizes.map(s=><option value={s.id} key={s.id}>{s.label}</option>)}<option value="custom">Custom inside diameter</option></select></label>
   <NumberField label="Inside diameter (in)" value={id} onChange={setId} min={0}/>
   <NumberField label={diagram?'Total length of unspecified segments (m)':'Total route tubing length (m)'} value={length} onChange={setLength} min={0}/>
   <NumberField label="Absolute roughness (mm)" value={rough} onChange={setRough} min={0}/>
   {inputs.fluid==='liquid'&&<><NumberField label="Single-phase liquid density (kg/m³)" value={density} onChange={setDensity} min={0}/><NumberField label="Dynamic viscosity (Pa·s)" value={viscosity} onChange={setViscosity} min={0}/></>}
  </div>
  {inputs.fluid==='liquid'&&<p className="pressure-warning">Only nitrogen has a gas-property model. For another fluid, enter properties above and confirm the phase for this case: <label><input type="checkbox" checked={liquidConfirmed} onChange={e=>setLiquidConfirmed(e.target.checked)}/> Model this route as a single-phase liquid with the entered properties</label></p>}
  <p className="pressure-note">No Cv = no extra component loss; the physical tubing still contributes friction. Missing lengths share the entered route length, never canvas distance. Material presets assume roughness of 0.015 mm (stainless) / 0.0015 mm (copper); edit to match your tubing. Example OD/ID pairs are from your Python tool and are not a copper sizing standard.</p>
  {hotfire&&state.some(n=>n.kind==='regulator')&&<details><summary>Nominal regulator settings</summary><div className="pressure-controls">{state.filter(n=>n.kind==='regulator').map(n=><NumberField key={n.id} label={`${n.tag} nominal outlet (${pressureLabel})`} value={n.pressure??NaN} onChange={p=>setNominal({...nominal,[n.id]:p})} min={0}/>)}</div></details>}
  <details><summary>Failure / valve overrides {Object.keys(overrides).length?`(${Object.keys(overrides).length} active)`:''}</summary><p>Explore a stuck or vent valve in this state. These assumptions are separate from the Boolean failure trees.</p><button onClick={()=>setOverrides({})}>Clear overrides</button><div className="pressure-controls">{nodes.filter(n=>n.kind==='valve').map(n=><label key={n.id}>{n.tag}<select value={overrides[n.id]??''} onChange={e=>setOverrides(v=>{const next={...v};if(e.target.value)next[n.id]=e.target.value as 'open'|'closed';else delete next[n.id];return next})}><option value="">Use {hotfire?'hotfire':'SOP'} state</option><option value="open">Force open</option><option value="closed">Force closed</option></select></label>)}</div></details>
  {!source&&<p role="status" className="pressure-warning">Add a filled/source tank in the diagram to start a connected ladder.</p>}
  {source&&!path&&<p role="status" className="pressure-warning">No supported path to this destination. Check connections, directional ports, fluid boundaries, and numbered continuations. Tanks do not automatically transfer gas pressure into liquid paths.</p>}
  {search.truncated&&<p className="pressure-warning">Route search is bounded to 16 routes / 20,000 visits. Some alternatives may not be listed.</p>}
  <p className="pressure-note">One selected route at prescribed flow. Other branches are excluded; enter total shared-line demand when comparing an upstream route. Parallel flow splits, regulator droop, dome supply, two-phase flow and liquid temperature-property changes are not solved. Regulators use ideal nominal setpoints.</p>
  {result&&<><div className="pressure-summary"><span>Available destination pressure <b>{fmt(result.outlet)} {pressureLabel}</b></span><span>Tubing + component friction loss <b>{fmt(result.loss)} psi</b></span><span>Model <b>{result.valid?'Preliminary steady state':'Unresolved / outside model'}</b></span></div>{result.warnings.map(w=><p key={w} className="pressure-warning">{w}</p>)}<div className="pressure-table"><table><thead><tr><th>Along selected route</th><th>Pressure ({pressureLabel})</th><th>Loss (psi)</th><th>Model / state</th><th>Re / Darcy f / Mach</th></tr></thead><tbody>{result.rows.map((r,i)=><tr key={`${r.id}:${i}`}><td><b>{r.label}</b><div className="pressure-bar" style={{width:`${100*(r.pressure??0)/max}%`}}/></td><td>{fmt(r.pressure)}</td><td>{fmt(r.drop,3)}</td><td>{r.model}</td><td>{r.re?`${r.re.toPrecision(3)} / ${fmt(r.factor??null,5)} / ${fmt(r.mach??null,3)}`:'—'}</td></tr>)}</tbody></table></div></>}
  <section><h3>Temperature sweep</h3><div className="pressure-controls"><NumberField label="Start (K)" value={tmin} onChange={setTmin}/><NumberField label="End (K)" value={tmax} onChange={setTmax}/><NumberField label="Step (K)" value={tstep} onChange={setTstep}/></div>{sweepError?<p className="pressure-warning">{sweepError}</p>:<><div className="pressure-table"><table><thead><tr><th>Temperature</th><th>Destination ({pressureLabel})</th><th>Friction loss (psi)</th><th>Status</th></tr></thead><tbody>{sweep.map(s=><tr key={s.temperature}><td>{fmt(s.temperature,1)} K</td><td>{fmt(s.result.outlet)}</td><td>{fmt(s.result.loss,3)}</td><td>{s.result.valid?'Preliminary':s.result.warnings.join(' ')}</td></tr>)}</tbody></table></div><button onClick={csv} disabled={!sweep.length}>Download detailed sweep CSV</button></>}</section>
  <section><h3>Accumulated-pressure vent time</h3><p>{ventPaths.length?`${ventPaths.length} open route(s) from the selected source to an ambient outlet in this state.`:'No open vent route from the selected source in this state; isolated volumes may retain pressure.'} Relief opening uses the zero-flow inlet pressure for this route. This separate estimate assumes the trapped volume is isolated from every supply. It does not derive trapped pressure from steady-state isolation or include upstream replenishment.</p><div className="pressure-controls"><NumberField label="Trapped nitrogen volume (L)" value={volume} onChange={setVolume}/><NumberField label={`Initial trapped pressure (${pressureLabel})`} value={start} onChange={setStart}/><NumberField label={`Target pressure (${pressureLabel}, > 0)`} value={target} onChange={setTarget}/><NumberField label="Effective vent diameter (mm)" value={ventId} onChange={setVentId}/><NumberField label="Discharge coefficient Cd (0–1)" value={cd} onChange={setCd}/></div>{ventResult?<p className="pressure-summary">Isolated-reservoir estimate: <b>{fmt(ventResult.seconds,2)} s</b> to {target} {pressureLabel} · initial discharge {fmt(ventResult.initialFlow,4)} kg/s · {ventResult.initiallyChoked?'initially choked':'initially unchoked'}</p>:<p className="pressure-note">{ventError}</p>}<p className="pressure-note">Isothermal ideal nitrogen, γ = 1.4, atmospheric backpressure, choked/subcritical orifice integration. Effective opening and Cd must account for the actual vent restriction; downstream tubing losses and cooling are excluded. This is a separate scenario estimate, not a simulated SOP duration or a safe-to-approach indication.</p></section>
  <details><summary>Calculation sources and limits</summary><p>Nitrogen uses bilinear interpolation of CoolProp 8.0 HEOS density, viscosity and sound speed, bounded to 200–500 K and 1.01325–400 bar absolute. Darcy friction uses laminar 64/Re, Colebrook turbulent, and interpolated transition, matching the supplied Python sweep. Properties are evaluated at each segment inlet. Cases with Mach ≥ 0.3 or individual pressure loss ≥ 10% of absolute inlet are unavailable. Cv uses an incompressible equivalent-area approximation and the same gas limit; no gas capacity/choking prediction is inferred from Cv alone. Entered liquid properties are held fixed across the sweep.</p><p><a href="https://coolprop.org/fluid_properties/fluids/Nitrogen.html" target="_blank" rel="noreferrer">CoolProp nitrogen</a> · <a href="https://www1.grc.nasa.gov/beginners-guide-to-aeronautics/mass-flow-rate-equations/" target="_blank" rel="noreferrer">NASA compressible mass flow</a></p></details>
 </div>
}
