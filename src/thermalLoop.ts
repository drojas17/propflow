import {findPaths, type HydraulicEdge, type HydraulicNode} from './pressureModel'

export type LoopRole = 'pump' | 'heater' | 'bath'
export const loopRoles: LoopRole[] = ['pump', 'heater', 'bath']
export const loopLabels: Record<LoopRole, string> = {pump: 'Pump / circulator', heater: 'Heating rods', bath: 'Ice bath'}
export const loopNext: Record<LoopRole, LoopRole> = {pump: 'heater', heater: 'bath', bath: 'pump'}
export type LoopSelection = Record<LoopRole, string>
export type LoopInputs = {
  fluid: 'nitrogen' | 'helium'
  flowGs: number
  suctionPsia: number
  efficiencyPct: number
  heaterW: number
  heaterLossPsi: number
  bathC: number
  bathUa: number
  bathLossPsi: number
  lossPsi: Record<LoopRole, number>
}

export function isLoopComponent(node: HydraulicNode) {
  return (['custom', 'fitting', 'control', 'sensor'].includes(node.kind)
      || (node.kind === 'electrical' && node.symbolType === 'custom'))
    && node.boundary !== 'ambient' && !node.ventsToAmbient
    && !['relief-valve', 'check-valve', 'burst-disk', 'continuation'].includes(node.symbolType ?? '')
}

export function isLoopVessel(node: HydraulicNode) {
  return node.kind === 'tank' && node.tankRole === 'receiver' && !node.boundary && !node.ventsToAmbient
}

function portAt(edge: HydraulicEdge, nodeId: string) {
  return edge.from === nodeId ? edge.fromPort : edge.toPort
}

export function checkLoopRoute(nodes: HydraulicNode[], edges: HydraulicEdge[], selection: LoopSelection, fluid: LoopInputs['fluid'], vesselId = '') {
  const selected = loopRoles.map(role => selection[role])
  const compatible = nodes.filter(node => (node.kind !== 'electrical' || selected.includes(node.id))
    && (node.kind !== 'tank' || (node.id === vesselId && isLoopVessel(node)))
    && node.kind !== 'regulator' && node.kind !== 'ambient'
    && !['supply', 'ambient'].includes(node.boundary ?? '') && !node.ventsToAmbient
    && !['relief-valve', 'burst-disk'].includes(node.symbolType ?? '')
    && (node.kind !== 'valve' || node.state === 'open')
    && (node.id === vesselId || !node.fluidLocked || !node.fluid ||
      (fluid === 'nitrogen' ? ['gn2', 'n2', 'nitrogen'] : ['ghe', 'he', 'helium']).includes(node.fluid.toLowerCase())))
  if (selected.some(id => !nodes.some(node => node.id === id && isLoopComponent(node)))) {
    return 'Select the three components on this diagram.'
  }
  if (new Set(selected).size !== selected.length) return 'Select a different component for each role.'
  if (selected.some(id => !compatible.some(node => node.id === id))) {
    return 'A selected component is incompatible with the case fluid or loop boundary.'
  }
  if (vesselId && !compatible.some(node => node.id === vesselId)) {
    return 'Select a compatible flow-through vessel or clear the vessel selection.'
  }
  // Only explicit role selections can carry process flow through a custom
  // electrical symbol or a receiver. The network is already filtered for fluid.
  const process = compatible.map(node => ({...node, fluidLocked: false,
    kind: node.kind === 'electrical' || node.id === vesselId ? 'custom' : node.kind}))
  const usedInterior = new Set<string>()
  const arrivals = new Map<string, string>()
  const departures = new Map<string, string>()
  for (const role of loopRoles) {
    const from = selection[role]
    const to = selection[loopNext[role]]
    const search = findPaths(process.filter(node => !selected.includes(node.id) || node.id === from || node.id === to), edges, from, to)
    if (search.truncated) return 'The loop route search reached its limit. Isolate the intended path in the selected procedure state.'
    const paths = search.paths.filter(path => {
      const index = vesselId ? path.nodes.indexOf(vesselId) : -1
      if (index < 0) return true
      const inlet = portAt(path.edges[index - 1], vesselId)
      const outlet = portAt(path.edges[index], vesselId)
      return inlet && outlet && inlet !== outlet
    })
    const portPairs = new Set(paths.map(path => JSON.stringify([
      portAt(path.edges[0], from), portAt(path.edges[path.edges.length - 1], to),
    ])))
    if (portPairs.size > 1) return 'A loop leg uses different possible port pairs. Isolate the intended path in the selected procedure state.'
    // Parallel paths on the same ports share the entered effective leg loss.
    const vesselPaths = vesselId ? paths.filter(path => path.nodes.includes(vesselId)) : []
    const candidates = vesselPaths.length ? vesselPaths : paths
    const path = candidates.reduce<(typeof paths)[number] | undefined>(
      (shortest, candidate) => !shortest || candidate.edges.length < shortest.edges.length ? candidate : shortest, undefined)
    if (!path) return `No open process path from ${loopLabels[role]} to ${loopLabels[loopNext[role]]} in this state.`
    for (const id of path.nodes.slice(1, -1)) {
      if (usedInterior.has(id)) return 'The three legs share a component. Select a single continuous loop.'
      usedInterior.add(id)
    }
    const first = path.edges[0]
    const last = path.edges[path.edges.length - 1]
    const departure = portAt(first, from)
    const arrival = portAt(last, to)
    if (!arrival || !departure) {
      return 'Connect both process ports on each selected component.'
    }
    arrivals.set(to, arrival)
    departures.set(from, departure)
  }
  if (selected.some(id => arrivals.get(id) === departures.get(id))) {
    return 'The inlet and outlet on each selected component must use different ports.'
  }
  if (vesselId && !usedInterior.has(vesselId)) return 'The selected flow-through vessel is outside the loop.'
  return ''
}

// Steady, adiabatic ideal-gas compression with constant cp. The specified leg
// losses are lumped and their sum sets the circulator pressure rise.
export function solveThermalLoop(input: LoopInputs) {
  const {fluid, flowGs, suctionPsia, efficiencyPct, heaterW, heaterLossPsi, bathC, bathUa, bathLossPsi, lossPsi} = input
  const losses = [...loopRoles.map(role => lossPsi[role]), heaterLossPsi, bathLossPsi]
  if (![flowGs, suctionPsia, efficiencyPct, heaterW, bathC, bathUa, ...losses].every(Number.isFinite)) {
    throw Error('Enter a finite value in each field.')
  }
  if (flowGs <= 0 || suctionPsia <= 0 || efficiencyPct <= 0 || efficiencyPct > 100 ||
      heaterW < 0 || bathC <= -273.15 || bathUa <= 0 || losses.some(loss => loss < 0)) {
    throw Error('Use positive flow, absolute suction pressure, and ice-bath UA. Enter efficiency above 0% and at most 100%, bath temperature above absolute zero, and nonnegative heating and losses.')
  }
  const cp = fluid === 'helium' ? 5193 : 1040 // J/(kg·K)
  const gasConstant = fluid === 'helium' ? 2077.3 : 296.803 // J/(kg·K)
  const capacityRate = flowGs / 1000 * cp
  const risePsi = losses.reduce((sum, loss) => sum + loss, 0)
  const compression = Math.expm1(gasConstant / cp * Math.log1p(risePsi / suctionPsia)) / (efficiencyPct / 100)
  const heaterRise = heaterW / capacityRate
  const ntu = bathUa / capacityRate
  const retained = Math.exp(-ntu)
  const closure = -Math.expm1(-ntu) - retained * compression
  if (!(closure > 0)) throw Error('At these inputs, ice-bath cooling cannot balance compression heating at a steady temperature.')

  const bathK = bathC + 273.15
  // T_suction = T_bath + exp(-UA / C) × (T_heater_out - T_bath).
  const suctionK = bathK + retained * (compression * bathK + heaterRise) / closure
  const pumpRise = compression * suctionK
  const hotK = suctionK + pumpRise + heaterRise
  const dischargePsia = suctionPsia + risePsi
  const pumpPowerW = capacityRate * pumpRise
  const bathDutyW = heaterW + pumpPowerW
  const headM = cp * pumpRise * efficiencyPct / 100 / 9.80665
  if (![capacityRate, hotK, dischargePsia, bathDutyW, headM].every(Number.isFinite)) {
    throw Error('The entered values exceed the numerical range of the loop model.')
  }
  const heaterIn = dischargePsia - lossPsi.pump
  const bathOut = suctionPsia + lossPsi.bath
  return {
    risePsi, headM, pumpPowerW, bathDutyW, pumpEnthalpyKjKg: cp * pumpRise / 1000,
    rows: [
      {role: 'pump' as const, inK: suctionK, outK: suctionK + pumpRise, deltaK: pumpRise,
        inPsia: suctionPsia, outPsia: dischargePsia, deltaH: cp * pumpRise / 1000},
      {role: 'heater' as const, inK: suctionK + pumpRise, outK: hotK, deltaK: heaterRise,
        inPsia: heaterIn, outPsia: heaterIn - heaterLossPsi, deltaH: cp * heaterRise / 1000},
      {role: 'bath' as const, inK: hotK, outK: suctionK, deltaK: -(pumpRise + heaterRise),
        inPsia: bathOut + bathLossPsi, outPsia: bathOut, deltaH: -cp * (pumpRise + heaterRise) / 1000},
    ],
  }
}
