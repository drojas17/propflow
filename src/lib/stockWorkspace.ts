import type { Part } from './db'
import { requireSupabase } from './supabase'

export interface StockPart {
  supplier: string
  sku: string
  name: string
  total: number
  catalogIds: string[]
}

export interface ReceiptLine {
  supplier: string
  order: string
  line: string
  sku: string
  name: string
  quantity: number
  stocked?: boolean
}

interface StockBuild {
  project: string
  label: string
  items: Record<string, number>
  selectedParts?: string[]
}

export interface StockDocument {
  projects: string[]
  parts: Record<string, StockPart>
  receipts: Record<string, ReceiptLine>
  builds: Record<string, StockBuild>
}

export interface StockWorkspace {
  id: string
  name: string
  owner: boolean
  open_access: boolean
  projects: string[]
}

export interface StockSnapshot {
  revision: number
  document: StockDocument
  members: string[]
}

async function stockRpc<T>(name: string, args?: Record<string, unknown>): Promise<T> {
  const { data, error } = await requireSupabase().rpc(name, args).abortSignal(AbortSignal.timeout(15000))
  if (error) throw new Error(error.message)
  return data as T
}

export const listStockWorkspaces = () => stockRpc<StockWorkspace[]>('list_stock_workspaces')
export const createStockWorkspace = (name: string) => stockRpc<string>('create_stock_workspace', { workspace_name: name })
export async function readStockWorkspace(id: string) {
  const snapshot = await stockRpc<StockSnapshot | null>('read_stock_workspace', { workspace_id: id })
  if (!snapshot) throw new Error('This inventory workspace is unavailable.')
  return snapshot
}
export const setStockMember = (id: string, email: string, enabled: boolean) =>
  stockRpc<void>('set_stock_workspace_member', { workspace_id: id, member_email: email, enabled })

export async function saveStockWorkspace(id: string, snapshot: StockSnapshot, document: StockDocument) {
  const revision = await stockRpc<number | null>('save_stock_workspace', {
    workspace_id: id, expected_revision: snapshot.revision, next_document: document,
  })
  if (revision === null) throw new Error('A teammate updated inventory. Review the refreshed counts and try again.')
  return { ...snapshot, revision, document }
}

export const MAX_STOCK = 999_999_999
export const countIsValid = (value: number) => Number.isInteger(value) && value >= 0 && value <= MAX_STOCK

function normalizeSupplier(value: string) {
  const normalized = value.trim().toLowerCase()
  return /^mcmaster(?:[ -]carr)?$/.test(normalized) ? 'mcmaster-carr' : normalized
}
const normalizeSku = (value: string) => value.trim().toUpperCase()
export const stockPartKey = (supplier: string, sku: string) => JSON.stringify([normalizeSupplier(supplier), normalizeSku(sku)])
export const receiptKey = (r: ReceiptLine) => JSON.stringify([normalizeSupplier(r.supplier), r.order.trim().toUpperCase(), r.line.trim().toUpperCase()])
export const buildKey = (project: string, configuration: string) => JSON.stringify([project, configuration])

export function allocatedCount(document: StockDocument, id: string, exceptBuild?: string) {
  return Object.entries(document.builds).reduce((total, [key, build]) =>
    total + (key === exceptBuild ? 0 : build.items[id] ?? 0), 0)
}

export function matchStockPart(document: StockDocument, part: Part) {
  const explicit = Object.entries(document.parts).find(([, stock]) => stock.catalogIds.includes(part.id))
  if (explicit) return explicit[0]
  if (!part.partNumber?.trim()) return ''
  for (const supplier of [part.supplier, part.manufacturer]) {
    if (!supplier?.trim()) continue
    const key = stockPartKey(supplier, part.partNumber)
    if (document.parts[key]) return key
  }
  return ''
}

export function setCatalogMatch(document: StockDocument, catalogId: string, stockId: string): StockDocument {
  const parts = Object.fromEntries(Object.entries(document.parts).map(([id, stock]) => {
    const catalogIds = stock.catalogIds.filter(existing => existing !== catalogId)
    if (id === stockId) catalogIds.push(catalogId)
    return [id, { ...stock, catalogIds }]
  }))
  return { ...document, parts }
}

function parseDelimited(text: string) {
  const input = text.replace(/^\uFEFF/, '')
  const delimiter = input.split(/\r?\n/, 1)[0].includes('\t') ? '\t' : ','
  const rows: string[][] = []
  let row: string[] = [], field = '', quoted = false, closed = false
  for (let i = 0; i < input.length; i++) {
    const c = input[i]
    if (quoted) {
      if (c !== '"') field += c
      else if (input[i + 1] === '"') { field += '"'; i++ }
      else { quoted = false; closed = true }
    } else if (c === delimiter || c === '\r' || c === '\n') {
      row.push(field)
      field = ''
      closed = false
      if (c !== delimiter) {
        if (c === '\r' && input[i + 1] === '\n') i++
        if (row.some(value => value.trim())) rows.push(row)
        row = []
      }
    } else if (c === '"' && !field && !closed) quoted = true
    else if (closed || c === '"') throw new Error('Invalid CSV quoting. Quote fields containing commas or quotation marks.')
    else field += c
  }
  if (quoted) throw new Error('An import field is missing its closing quote.')
  row.push(field)
  if (row.some(value => value.trim())) rows.push(row)
  return rows
}

export function parseReceiptLines(text: string): ReceiptLine[] {
  if (text.length > 2_000_000) throw new Error('Split the import into files smaller than 2 MB.')
  const [header = [], ...data] = parseDelimited(text)
  const columns = header.map(v => v.trim().toLowerCase())
  const required = ['supplier', 'order', 'line', 'sku', 'description', 'quantity']
  if (!data.length || required.some(column => !columns.includes(column))) {
    throw new Error('Use headers Supplier, Order, Line, SKU, Description, Quantity, and optionally Units per pack.')
  }
  if (data.length > 2000) throw new Error('Import up to 2,000 lines at a time.')
  const unique = new Map<string, ReceiptLine>()
  for (const [index, row] of data.entries()) {
    const value = (name: string) => row[columns.indexOf(name)]?.trim() ?? ''
    const quantity = value('quantity'), pack = value('units per pack') || '1'
    const r: ReceiptLine = {
      supplier: value('supplier'), order: value('order'), line: value('line'),
      sku: normalizeSku(value('sku')), name: value('description'), quantity: Number(quantity) * Number(pack),
    }
    if (row.length !== header.length || required.some(column => !value(column)) ||
      !/^\d+$/.test(quantity) || !/^\d+$/.test(pack) || !countIsValid(r.quantity) || !r.quantity) {
      throw new Error('Check the columns and positive whole-unit quantity on data row ' + (index + 1) + '.')
    }
    const key = receiptKey(r)
    const prior = unique.get(key)
    if (prior && (prior.sku !== r.sku || prior.quantity !== r.quantity)) {
      throw new Error('Conflicting quantities or SKUs for order ' + r.order + ', line ' + r.line + '.')
    }
    if (!prior) unique.set(key, r)
  }
  return [...unique.values()]
}

export function receiveStock(document: StockDocument, rows: ReceiptLine[], addToStock: boolean): StockDocument {
  const parts = { ...document.parts }, receipts = { ...document.receipts }
  for (const r of rows) {
    const key = receiptKey(r), id = stockPartKey(r.supplier, r.sku)
    const prior = receipts[key]
    if (prior && (stockPartKey(prior.supplier, prior.sku) !== id || prior.quantity !== r.quantity)) {
      throw new Error('Order ' + r.order + ', line ' + r.line + ' conflicts with an existing receipt.')
    }
    if (prior && (!addToStock || prior.stocked)) continue
    const part = parts[id] ?? { supplier: r.supplier, sku: r.sku, name: r.name, total: 0, catalogIds: [] }
    const total = part.total + (addToStock ? r.quantity : 0)
    if (!countIsValid(total)) throw new Error('Stock count is too large for ' + r.sku + '.')
    parts[id] = { ...part, total }
    receipts[key] = { ...r, stocked: addToStock }
  }
  return { ...document, parts, receipts }
}

export function setBuild(document: StockDocument, key: string, build: StockBuild | null): StockDocument {
  const builds = { ...document.builds }
  if (build) {
    if (!document.projects.includes(build.project)) throw new Error('This project is no longer in the inventory workspace.')
    for (const [id, count] of Object.entries(build.items)) {
      const part = document.parts[id]
      if (!part || part.total - allocatedCount(document, id, key) < count) {
        throw new Error('Insufficient available stock for ' + (part?.sku ?? id) + '.')
      }
    }
    builds[key] = build
  } else delete builds[key]
  return { ...document, builds }
}
