import {useMemo, useState} from 'react'
import {sopState, type SopDocument} from './sopModel'
import type {HydraulicEdge, HydraulicNode} from './pressureModel'
import {
  checkLoopRoute, isLoopComponent, isLoopVessel, loopLabels, loopNext, loopRoles, solveThermalLoop,
  type LoopInputs, type LoopSelection,
} from './thermalLoop'

const example: LoopInputs = {
  fluid: 'nitrogen', flowGs: 3.11, suctionPsia: 38, efficiencyPct: 70,
  heaterW: 1200, heaterLossPsi: 0, bathC: 2, bathUa: 8, bathLossPsi: 0.5,
  lossPsi: {pump: 0.4, heater: 0.4, bath: 0.3},
}
const number = (value: number) => value.toLocaleString('en-US', {maximumFractionDigits: 2})
const delta = (value: number) => (value > 0 ? '+' : '') + number(value)
const celsius = (kelvin: number) => number(kelvin - 273.15)

function LoopNumber({label, value, onChange}: {label: string; value: number; onChange: (value: number) => void}) {
  return <label>{label}<input type="number" step="any" value={Number.isFinite(value) ? value : ''}
    onChange={event => onChange(event.target.value === '' ? NaN : event.target.valueAsNumber)}/></label>
}

export default function ThermalLoopAnalysis({nodes, edges, document, index, hidden}: {
  nodes: HydraulicNode[]; edges: HydraulicEdge[]; document: SopDocument; index: number; hidden: boolean;
}) {
  const [linked, setLinked] = useState(false)
  const [inputs, setInputs] = useState(example)
  const [selection, setSelection] = useState<LoopSelection>({pump: '', heater: '', bath: ''})
  const [vesselId, setVesselId] = useState('')
  const options = nodes.filter(isLoopComponent)
  const routeError = useMemo(() => {
    if (hidden || !linked) return ''
    const state = index === -2 ? nodes.map(node => node.kind === 'valve'
      ? {...node, state: node.ventsToAmbient ? 'closed' as const : 'open' as const}
      : node) : sopState(nodes, document, index)
    return checkLoopRoute(state, edges, selection, inputs.fluid, vesselId)
  }, [hidden, linked, nodes, edges, document, index, selection, inputs.fluid, vesselId])
  let result: ReturnType<typeof solveThermalLoop> | undefined
  let error = routeError
  if (!hidden && !error) {
    try { result = solveThermalLoop(inputs) }
    catch (failure) { error = (failure as Error).message }
  }
  const field = (key: Exclude<keyof LoopInputs, 'fluid' | 'lossPsi'>, label: string) =>
    <LoopNumber label={label} value={inputs[key]} onChange={value => setInputs(previous => ({...previous, [key]: value}))}/>
  const stateName = index === -2 ? 'Nominal hotfire' : index < 0 ? 'Initial state' : document.steps[index]?.title || 'SOP state'

  return <div className="pressure-analysis" hidden={hidden}>
    <header>
      <h2>Thermal loop</h2>
      <p>Estimate the steady-state pressure and temperature through a gas circulator, heating rods, and ice bath at a prescribed mass flow.</p>
    </header>
    <div className="pressure-controls">
      <label>Loop source<select value={linked ? 'diagram' : 'example'} onChange={event => setLinked(event.target.value === 'diagram')}>
        <option value="example">Illustrative loop</option><option value="diagram">Use this diagram</option>
      </select></label>
      <label>Gas<select value={inputs.fluid} onChange={event => setInputs(previous => ({...previous, fluid: event.target.value as LoopInputs['fluid']}))}>
        <option value="nitrogen">Nitrogen</option><option value="helium">Helium</option>
      </select></label>
      {linked && loopRoles.map(role => <label key={role}>{loopLabels[role]}
        <select value={selection[role]} onChange={event => setSelection(previous => ({...previous, [role]: event.target.value}))}>
          <option value="">Select component</option>
          {options.map(node => <option key={node.id} value={node.id}>{node.tag || node.kind}</option>)}
        </select>
      </label>)}
      {linked && <label>Flow-through vessel<select value={vesselId} onChange={event => setVesselId(event.target.value)}>
        <option value="">None</option>
        {nodes.filter(isLoopVessel).map(node => <option key={node.id} value={node.id}>{node.tag || 'Receiver'}</option>)}
      </select></label>}
    </div>
    {linked && <p className="pressure-note">Checking connections and valve positions in {stateName}. The case assumes the circulator is running and uses the selected gas in the flow-through vessel.</p>}
    <section aria-label="Operating inputs">
      <h3>Operating inputs</h3>
      <div className="pressure-controls">
        {field('flowGs', 'Mass flow (g/s)')}
        {field('suctionPsia', 'Pump inlet pressure (psia)')}
        {field('efficiencyPct', 'Pump isentropic efficiency (%)')}
        {field('heaterW', 'Heating power into gas (W)')}
        {field('bathC', 'Ice-bath temperature (°C)')}
        {field('bathUa', 'Ice-bath effective UA (W/K)')}
      </div>
      <h3>Pressure losses</h3>
      <div className="pressure-controls">
        {field('heaterLossPsi', 'Heating rods loss (psi)')}
        {field('bathLossPsi', 'Ice-bath coil loss (psi)')}
        {loopRoles.map(role => <LoopNumber key={role} label={`${loopLabels[role]} → ${loopLabels[loopNext[role]]} loss (psi)`}
          value={inputs.lossPsi[role]} onChange={value => setInputs(previous => ({...previous, lossPsi: {...previous.lossPsi, [role]: value}}))}/>)}
      </div>
    </section>
    {error && <p className="pressure-warning" role="status">{error}</p>}
    {result && <>
      <div className="pressure-summary" aria-label="Thermal loop results">
        <span>Required pump pressure rise<b>{number(result.risePsi)} psi</b></span>
        <span>Pump isentropic head<b>{number(result.headM)} m</b></span>
        <span>Pump enthalpy rise<b>{number(result.pumpEnthalpyKjKg)} kJ/kg</b></span>
        <span>Pump power into gas<b>{number(result.pumpPowerW)} W</b></span>
        <span>Ice-bath cooling duty<b>{number(result.bathDutyW)} W</b></span>
      </div>
      <div className="pressure-table">
        <table aria-label="Pressure and temperature by stage">
          <thead><tr><th scope="col">Stage</th><th scope="col">In → out (psia)</th><th scope="col">In → out (°C)</th><th scope="col">ΔT (°C)</th><th scope="col">Δh (kJ/kg)</th></tr></thead>
          <tbody>{result.rows.map(row => {
            const tag = linked ? nodes.find(node => node.id === selection[row.role])?.tag : undefined
            return <tr key={row.role}>
              <th scope="row">{loopLabels[row.role]}{tag && ` · ${tag}`}</th>
              <td>{number(row.inPsia)} → {number(row.outPsia)}</td>
              <td>{celsius(row.inK)} → {celsius(row.outK)}</td>
              <td>{delta(row.deltaK)}</td><td>{delta(row.deltaH)}</td>
            </tr>
          })}</tbody>
        </table>
      </div>
    </>}
    <p className="pressure-note">Uses constant gas properties, adiabatic compression, and a fixed bath temperature. The required pump rise equals the sum of entered losses. Pump curves, branch flows, tube sizing, and ice depletion are outside this estimate. Inputs are local to this session.</p>
  </div>
}
