import { useEffect, useState } from 'react'
import { X } from 'lucide-react'
import {
  allocatedCount, buildKey, countIsValid, createStockWorkspace, listStockWorkspaces,
  matchStockPart, parseReceiptLines, readStockWorkspace, receiptKey, receiveStock,
  saveStockWorkspace, setBuild, setCatalogMatch, setStockMember, stockPartKey, MAX_STOCK,
  type ReceiptLine, type StockDocument, type StockPart, type StockSnapshot, type StockWorkspace,
} from './lib/stockWorkspace'
import type { Part } from './lib/db'
import { getSupabase } from './lib/supabase'
import type { ReactNode } from 'react'
import './stockWorkspace.css'

export function useStockWorkspaces(userId = '') {
  const [result, setResult] = useState<{ userId: string; folders: StockWorkspace[]; error: string }>()
  const [request, setRequest] = useState(0)
  const connected = !!getSupabase()
  useEffect(() => {
    if (!connected) return
    let active = true
    void listStockWorkspaces().then(
      folders => { if (active) setResult({ userId, folders, error: '' }) },
      error => { if (active) setResult({ userId, folders: [], error: error.message }) },
    )
    return () => { active = false }
  }, [connected, userId, request])
  const current = result?.userId === userId ? result : undefined
  return {
    folders: current?.folders ?? [], error: current?.error ?? '', loading: connected && !current,
    refresh: () => setRequest(value => value + 1),
  }
}

function useStockDocument(id: string, onChange?: () => void) {
  const [snapshot, setSnapshot] = useState<StockSnapshot>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    let active = true
    void readStockWorkspace(id).then(
      value => { if (active) setSnapshot(value) },
      error => { if (active) setError(error.message) },
    )
    return () => { active = false }
  }, [id])

  async function run(action: () => Promise<StockSnapshot>) {
    setBusy(true)
    setError('')
    try {
      setSnapshot(await action())
      onChange?.()
      return true
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Could not update inventory.')
      try { setSnapshot(await readStockWorkspace(id)) } catch { setSnapshot(undefined) }
      return false
    } finally { setBusy(false) }
  }

  return {
    snapshot, busy, error,
    save: (update: (doc: StockDocument) => StockDocument) => {
      if (!snapshot || busy) return Promise.resolve(false)
      return run(() => saveStockWorkspace(id, snapshot, update(snapshot.document)))
    },
    access: (email: string, enabled: boolean) => run(async () => {
      await setStockMember(id, email, enabled)
      return readStockWorkspace(id)
    }),
    refresh: () => run(() => readStockWorkspace(id)),
  }
}

export function StockModal({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  return <div className="stock-shade" onClick={e => { if (e.target === e.currentTarget) onClose() }}>
    <section className="stock-modal" role="dialog" aria-modal="true" aria-label={title}
      onKeyDown={e => { if (e.key === 'Escape') { e.stopPropagation(); onClose() } }}>
      <div className="stock-header"><h2>{title}</h2><button type="button" aria-label="Close inventory" onClick={onClose}><X size={17}/></button></div>
      {children}
    </section>
  </div>
}

function ReceiptImport({ document, busy, save }: {
  document: StockDocument; busy: boolean; save: (update: (doc: StockDocument) => StockDocument) => Promise<boolean>
}) {
  const [text, setText] = useState('')
  const [rows, setRows] = useState<ReceiptLine[]>([])
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [stocked, setStocked] = useState(false)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  function preview(value: string) {
    setError('')
    setMessage('')
    setRows([])
    try {
      const parsed = parseReceiptLines(value)
      setRows(parsed)
      setSelected(new Set(parsed.map(receiptKey)))
    } catch (error) { setError((error as Error).message) }
  }
  const pending = rows.filter(r => {
    const prior = document.receipts[receiptKey(r)]
    return selected.has(receiptKey(r)) && (!prior || (stocked && !prior.stocked))
  })
  return <section>
    <h3>Import purchases</h3>
    <p>Paste or upload CSV or TSV from McMaster or another supplier. Quantities are converted to individual units.</p>
    <label>Purchase lines<textarea value={text} rows={4} onChange={e => { setText(e.target.value); setRows([]); setMessage('') }}
      placeholder={'Supplier,Order,Line,SKU,Description,Quantity,Units per pack'}/></label>
    <div className="stock-actions">
      <input aria-label="Upload purchase CSV or TSV" type="file" accept=".csv,.tsv,.txt" onChange={e => {
        const file = e.target.files?.[0]
        e.target.value = ''
        if (!file) return
        if (file.size > 2_000_000) { setError('Split the import into files smaller than 2 MB.'); return }
        void file.text().then(value => { setText(value); preview(value) }).catch(() => setError('Could not read the import file.'))
      }}/>
      <button type="button" disabled={!text.trim() || busy} onClick={() => preview(text)}>Preview import</button>
    </div>
    {error && <p role="alert">{error}</p>}
    {message && <p role="status">{message}</p>}
    {!!rows.length && <>
      <div className="stock-actions">
        <button type="button" onClick={() => setSelected(new Set(rows.map(receiptKey)))}>Select all</button>
        <button type="button" onClick={() => setSelected(new Set())}>Clear selection</button>
        <label className="stock-checkbox"><input type="checkbox" checked={stocked} onChange={e => setStocked(e.target.checked)}/> Add selected units to stock</label>
      </div>
      <div className="stock-table stock-preview"><table>
        <thead><tr><th>Import</th><th>Order / line</th><th>Part</th><th>Units</th><th>Status</th></tr></thead>
        <tbody>{rows.map(r => {
          const id = receiptKey(r), prior = document.receipts[id]
          return <tr key={id}><td><input type="checkbox" checked={selected.has(id)} aria-label={'Import ' + r.order + ', line ' + r.line} onChange={e => {
            const next = new Set(selected)
            if (e.target.checked) next.add(id)
            else next.delete(id)
            setSelected(next)
          }}/></td><td>{r.order} / {r.line}</td><td><b>{r.name}</b><small>{r.supplier} · {r.sku}</small></td><td>{r.quantity}</td>
            <td>{prior?.stocked ? 'Already added to stock' : prior ? 'In purchase history' : 'New'}</td></tr>
        })}</tbody>
      </table></div>
      <button type="button" disabled={busy || !pending.length} onClick={() => {
        const chosen = rows.filter(r => selected.has(receiptKey(r)))
        void save(doc => receiveStock(doc, chosen, stocked)).then(saved => {
          if (saved) {
            setRows([]); setText(''); setStocked(false)
            setMessage(pending.length + (stocked ? ' purchase lines added to stock.' : ' purchase lines saved to history.'))
          }
        })
      }}>{stocked ? 'Add' : 'Import'} {pending.length} lines</button>
    </>}
  </section>
}

function StockFolder({ folder, projects, names, onChange, onClose, catalog, onCatalogPart }: {
  folder: StockWorkspace; projects: string[]; names: Record<string, string>; onChange?: () => void; onClose: () => void;
  catalog?: Part[]; onCatalogPart?: (part: StockPart) => void
}) {
  const { snapshot, error, busy, save, access, refresh } = useStockDocument(folder.id, onChange)
  const [email, setEmail] = useState('')
  const [project, setProject] = useState('')
  const [query, setQuery] = useState('')
  const [selectedPart, setSelectedPart] = useState('')
  const [section, setSection] = useState<'stock' | 'import' | 'settings'>('stock')
  const doc = snapshot?.document
  const canOrganize = folder.owner || folder.open_access
  const catalogMatches = new Set(doc && catalog ? catalog.map(part => matchStockPart(doc, part)) : [])
  return <StockModal title={folder.name + ' physical stock'} onClose={onClose}>
    {error && <p role="alert">{error}</p>}
    {!doc && !error && <p role="status">Loading inventory…</p>}
    <div className="stock-actions">
      <button type="button" aria-pressed={section === 'stock'} onClick={() => setSection('stock')}>Stock</button>
      <button type="button" aria-pressed={section === 'import'} onClick={() => setSection('import')}>Purchases</button>
      {canOrganize && <button type="button" aria-pressed={section === 'settings'} onClick={() => setSection('settings')}>Folder settings</button>}
      <button type="button" disabled={busy} onClick={() => void refresh()}>Refresh</button>
    </div>
    {doc && <>
      <div hidden={section !== 'stock'}>
        <p>Physical counts for this folder. Available stock is the total owned minus units allocated to assemblies.</p>
        <label>Find stock<input type="search" value={query} onChange={e => setQuery(e.target.value)} placeholder="Part, SKU, or supplier"/></label>
        <div className="stock-table"><table>
          <thead><tr><th>Part</th><th>Total</th><th>In assembly</th><th>Available</th>{catalog && <th>Parts catalog</th>}<th></th></tr></thead>
          <tbody>{Object.entries(doc.parts).filter(([, p]) => [p.name, p.sku, p.supplier].join(' ').toLowerCase().includes(query.toLowerCase()))
            .sort(([, a], [, b]) => a.name.localeCompare(b.name)).map(([id, p]) => {
              const allocated = allocatedCount(doc, id)
              return <tr key={id}><td><b>{p.name}</b><small>{p.supplier} · {p.sku}</small></td><td>{p.total}</td><td>{allocated}</td><td>{p.total - allocated}</td>
                {catalog && <td>{catalogMatches.has(id) ? 'In catalog' : onCatalogPart &&
                  <button type="button" aria-label={'Add ' + p.sku + ' to parts catalog'} onClick={() => onCatalogPart(p)}>Add to catalog</button>}</td>}
                <td><button type="button" onClick={() => setSelectedPart(id)}>Set count</button></td></tr>
            })}</tbody>
        </table></div>
        {!Object.keys(doc.parts).length && <p>Add a stock item or import your first purchase.</p>}
        <button type="button" onClick={() => setSelectedPart('new')}>Add stock item</button>
        {selectedPart && <form key={selectedPart} onSubmit={e => {
          e.preventDefault()
          const values = new FormData(e.currentTarget)
          const existing = doc.parts[selectedPart]
          const supplier = existing?.supplier ?? String(values.get('supplier')).trim()
          const sku = existing?.sku ?? String(values.get('sku')).trim()
          const name = existing?.name ?? String(values.get('name')).trim()
          const total = Number(values.get('total'))
          const id = stockPartKey(supplier, sku)
          void save(current => {
            if (!supplier || !sku || !name || !countIsValid(total)) throw new Error('Enter a supplier, SKU, name, and whole-unit count.')
            if (!existing && current.parts[id]) throw new Error('That supplier and SKU are already in stock. Use Set count.')
            if (total < allocatedCount(current, id)) throw new Error('Total stock cannot be lower than the quantity in assemblies.')
            return { ...current, parts: { ...current.parts, [id]: { supplier, sku, name, total, catalogIds: existing?.catalogIds ?? [] } } }
          }).then(saved => { if (saved) setSelectedPart('') })
        }} className="stock-form">
          {doc.parts[selectedPart] ? <b>{doc.parts[selectedPart].name}</b> : <>
            <label>Supplier<input name="supplier" required maxLength={100}/></label>
            <label>SKU<input name="sku" required maxLength={100}/></label>
            <label>Part name<input name="name" required maxLength={500}/></label>
          </>}
          <label>Total units including assemblies<input name="total" type="number" min={0} max={MAX_STOCK} step={1} required defaultValue={doc.parts[selectedPart]?.total ?? 0}/></label>
          <div className="stock-actions"><button disabled={busy}>Save count</button><button type="button" onClick={() => setSelectedPart('')}>Cancel</button></div>
        </form>}
        {!!Object.keys(doc.builds).length && <section><h3>Allocated assemblies</h3><ul className="stock-list">
          {Object.entries(doc.builds).map(([key, build]) => <li key={key}><span>{build.label} · {Object.values(build.items).reduce((a, b) => a + b, 0)} units</span>
            <button type="button" disabled={busy} onClick={() => {
              if (window.confirm('Return the parts from ' + build.label + ' to available stock?')) void save(current => setBuild(current, key, null))
            }}>Return parts</button></li>)}
        </ul></section>}
      </div>
      <div hidden={section !== 'import'}>
        <ReceiptImport document={doc} busy={busy} save={save}/>
        {!!Object.keys(doc.receipts).length && <details><summary>Purchase history ({Object.keys(doc.receipts).length} lines)</summary>
          <div className="stock-table"><table><thead><tr><th>Supplier / order / line</th><th>Part</th><th>Units</th><th>Recorded as</th></tr></thead><tbody>
            {Object.entries(doc.receipts).map(([id, r]) => <tr key={id}><td>{r.supplier} · {r.order} / {r.line}</td><td>{r.name}<small>{r.sku}</small></td><td>{r.quantity}</td><td>{r.stocked ? 'Stock received' : 'Purchase only'}</td></tr>)}
          </tbody></table></div>
        </details>}
      </div>
      {canOrganize && section === 'settings' && <>
        <h3>Projects</h3>
        <ul className="stock-list">{doc.projects.map(id => <li key={id}><span>{names[id] || id}</span><button type="button" disabled={busy} onClick={() => {
          void save(current => {
            if (Object.values(current.builds).some(build => build.project === id)) throw new Error('Return this project’s allocated parts before removing it.')
            return { ...current, projects: current.projects.filter(projectId => projectId !== id) }
          })
        }}>Remove from folder</button></li>)}</ul>
        <form className="stock-actions" onSubmit={e => {
          e.preventDefault()
          if (project) void save(current => ({ ...current, projects: [...new Set([...current.projects, project])] })).then(saved => { if (saved) setProject('') })
        }}><label>Add existing project<select value={project} onChange={e => setProject(e.target.value)} required>
          <option value="">Select a project</option>
          {projects.filter(id => !doc.projects.includes(id) && id !== 'local' && id !== 'tour-local' && !id.startsWith('local-') && !id.startsWith('share-'))
            .map(id => <option key={id} value={id}>{names[id] || id}</option>)}
        </select></label><button disabled={busy || !project}>Add to folder</button></form>
        {folder.owner && !folder.open_access && <>
        <h3>Cofounder access</h3>
        <p>Use each cofounder’s verified PropFlow sign-in email. Access applies to the inventory folder and its purchase records.</p>
        <form className="stock-actions" onSubmit={e => {
          e.preventDefault()
          void access(email, true).then(saved => { if (saved) setEmail('') })
        }}><label>PropFlow email<input type="email" value={email} onChange={e => setEmail(e.target.value)} required maxLength={254}/></label>
          <button disabled={busy || !email.trim()}>Grant access</button></form>
        <ul className="stock-list">{snapshot.members.map(member => <li key={member}><span>{member}</span>
          <button type="button" disabled={busy} onClick={() => void access(member, false)}>Revoke access</button></li>)}</ul>
        </>}
      </>}
    </>}
  </StockModal>
}

export function StockFolders({ userId, projects, names, renderProject }: {
  userId?: string; projects: string[]; names: Record<string, string>; renderProject: (id: string) => ReactNode
}) {
  const { folders, error, loading, refresh } = useStockWorkspaces(userId)
  const [active, setActive] = useState<StockWorkspace>()
  const [creating, setCreating] = useState(false)
  const [name, setName] = useState('Interstellar')
  const [createError, setCreateError] = useState('')
  const [busy, setBusy] = useState(false)
  const grouped = new Set(folders.flatMap(folder => folder.projects))
  return <>
    {!!userId && <div className="stock-folder-tools">
      <button className="ghost" onClick={() => { setCreateError(''); setCreating(true) }}>New inventory folder</button>
    </div>}
    {loading && <p role="status">Loading inventory folders…</p>}
    {error && <p role="alert">{error} <button className="ghost" onClick={refresh}>Retry</button></p>}
    {folders.map(folder => <section key={folder.id} className="stock-folder">
      <div className="stock-actions"><h3>{folder.name}</h3><button type="button" onClick={() => setActive(folder)}>Open physical stock</button></div>
      <div className="landing-grid">{folder.projects.filter(id => projects.includes(id)).map(renderProject)}</div>
    </section>)}
    <div className="landing-grid">{projects.filter(id => !grouped.has(id)).map(renderProject)}</div>
    {active && (active.open_access || userId) && <StockFolder key={active.id} folder={active} projects={projects} names={names} onChange={refresh} onClose={() => setActive(undefined)}/>}
    {userId && creating && <StockModal title="New inventory folder" onClose={() => setCreating(false)}>
      <form className="stock-form" onSubmit={e => {
        e.preventDefault()
        if (busy || !name.trim()) return
        setBusy(true); setCreateError('')
        void createStockWorkspace(name.trim()).then(async id => {
          const updated = await listStockWorkspaces()
          setActive(updated.find(folder => folder.id === id))
          setCreating(false)
          refresh()
        }).catch(error => setCreateError(error.message)).finally(() => setBusy(false))
      }}><label>Folder name<input autoFocus required value={name} maxLength={80} onChange={e => setName(e.target.value)}/></label>
        {createError && <p role="alert">{createError}</p>}
        <button disabled={busy || !name.trim()}>Create folder</button>
      </form>
    </StockModal>}
  </>
}

export function ProjectStock({ userId, projectId, projects, names, catalog, onCatalogPart, onClose }: {
  userId?: string; projectId: string; projects: string[]; names: Record<string, string>; catalog?: Part[];
  onCatalogPart: (part: StockPart) => void; onClose: () => void
}) {
  const { folders, error, loading, refresh } = useStockWorkspaces(userId)
  const [selected, setSelected] = useState('')
  const eligible = folders.filter(folder => folder.projects.includes(projectId))
  const current = eligible.find(folder => folder.id === selected) ?? (eligible.length === 1 ? eligible[0] : undefined)
  if (current) return <StockFolder key={current.id} folder={current} projects={projects} names={names}
    catalog={current.open_access ? catalog : undefined} onCatalogPart={current.open_access ? onCatalogPart : undefined} onClose={onClose}/>
  return <StockModal title="Physical stock" onClose={onClose}>
    {loading && <p role="status">Loading stock folders...</p>}
    {error && <p role="alert">{error} <button onClick={refresh}>Retry</button></p>}
    {!loading && !error && (eligible.length
      ? <div className="stock-actions">{eligible.map(folder => <button key={folder.id} onClick={() => setSelected(folder.id)}>{folder.name}</button>)}</div>
      : <p>Add this project to a stock folder from PropFlow's home page to track physical quantities.</p>)}
  </StockModal>
}

export interface StockDemand {
  part: Part
  quantity: number
}

function AssemblyAllocation({ folder, project, configuration, label, demand }: {
  folder: StockWorkspace; project: string; configuration: string; label: string; demand: StockDemand[]
}) {
  const { snapshot, error, busy, save, refresh } = useStockDocument(folder.id)
  const [selection, setSelection] = useState<Record<string, boolean>>({})
  const key = buildKey(project, configuration)
  const doc = snapshot?.document
  if (!doc) return error ? <p role="alert">{error} <button onClick={() => void refresh()}>Retry</button></p> : <p role="status">Loading stock…</p>
  const existing = doc.builds[key], rows = demand.map(({ part, quantity }) => ({ part, quantity, id: matchStockPart(doc, part) }))
  const checked = (part: Part, id: string) => !!id && (
    selection[part.id] ?? (existing ? (existing.selectedParts?.includes(part.id) ?? !!existing.items[id]) : true)
  )
  const chosen = rows.filter(row => checked(row.part, row.id))
  const items: Record<string, number> = {}
  for (const row of chosen) items[row.id] = (items[row.id] ?? 0) + row.quantity
  const shortage = Object.entries(items).some(([id, required]) => doc.parts[id].total - allocatedCount(doc, id, key) < required)
  const unmatched = rows.filter(row => !row.id)
  const sameStock = !!existing && Object.keys(existing.items).length === Object.keys(items).length &&
    Object.entries(items).every(([id, count]) => existing.items[id] === count) &&
    (existing.selectedParts ?? []).length === chosen.length &&
    chosen.every(row => existing.selectedParts?.includes(row.part.id))
  return <>
    {error && <p role="alert">{error}</p>}
    <p>{existing ? 'Parts are allocated to this configuration.' : 'Select the parts you are using in this build. Allocating them reduces available stock across the folder.'}</p>
    <div className="stock-table"><table>
      <thead><tr><th>Use</th><th>Catalog part</th><th>Required</th><th>Physical stock item</th><th>Available for this build</th></tr></thead>
      <tbody>{rows.map(({ part, quantity, id }) => {
        const available = id ? doc.parts[id].total - allocatedCount(doc, id, key) : 0
        return <tr key={part.id}><td><input type="checkbox" aria-label={'Allocate ' + part.name} disabled={busy || !id}
          checked={checked(part, id)} onChange={e => setSelection({ ...selection, [part.id]: e.target.checked })}/></td>
          <td>{part.name}<small>{part.partNumber}</small></td><td>{quantity}</td>
          <td><select aria-label={'Stock match for ' + part.name} value={id} disabled={busy} onChange={e => {
            const selected = e.target.value
            void save(current => setCatalogMatch(current, part.id, selected))
          }}>
            <option value="" disabled={!!id && !Object.values(doc.parts).some(stock => stock.catalogIds.includes(part.id))}>Choose a stock item</option>
            {Object.entries(doc.parts).sort(([, a], [, b]) => a.name.localeCompare(b.name)).map(([id, p]) =>
              <option key={id} value={id}>{p.sku} · {p.name}</option>)}
          </select></td><td>{id ? available : '—'}</td></tr>
      })}</tbody>
    </table></div>
    {!rows.length && <p>Link the physical components and pipe parts in the diagram to BOM parts to allocate stock.</p>}
    {!!unmatched.length && <p>{unmatched.length} BOM part types still need stock matches. Add missing items in {folder.name} inventory.</p>}
    {shortage && <p role="status">There is insufficient stock for this assembly.</p>}
    <div className="stock-actions">
      <button type="button" disabled={busy || shortage || !chosen.length || sameStock} onClick={() => {
        if (existing && !window.confirm('Update the allocation to match this BOM? Parts removed from the allocation return to available stock.')) return
        void save(current => setBuild(current, key, { project, label, items, selectedParts: chosen.map(row => row.part.id) })).then(saved => {
          if (saved) setSelection({})
        })
      }}>{existing ? 'Update allocation' : 'Allocate parts'}</button>
      {existing && <button type="button" disabled={busy} onClick={() => {
        if (window.confirm('Return the assembly parts to available stock?')) {
          void save(current => setBuild(current, key, null)).then(saved => { if (saved) setSelection({}) })
        }
      }}>Return parts</button>}
      <button type="button" disabled={busy} onClick={() => void refresh()}>Refresh stock</button>
    </div>
  </>
}

export function AssemblyStock({ userId, project, configuration, label, demand, unlinked }: {
  userId?: string; project: string; configuration: string; label: string; demand: StockDemand[]; unlinked: number
}) {
  const { folders, error, loading, refresh } = useStockWorkspaces(userId)
  const [selected, setSelected] = useState('')
  const eligible = folders.filter(folder => folder.projects.includes(project))
  const current = eligible.find(folder => folder.id === selected) ?? eligible[0]
  return <section className="assembly-stock" aria-label="Assembly stock">
    <h3>Assembly stock</h3>
    {error && <p role="alert">{error} <button onClick={refresh}>Retry</button></p>}
    {loading && <p role="status">Loading inventory folders…</p>}
    {!loading && !error && !current && <p>Add this project to an inventory folder from PropFlow’s home page to allocate stock.</p>}
    {current && <>
      {eligible.length > 1 ? <label>Stock folder<select value={current.id} onChange={e => setSelected(e.target.value)}>
        {eligible.map(folder => <option key={folder.id} value={folder.id}>{folder.name}</option>)}
      </select></label> : <b>{current.name}</b>}
      {!!unlinked && <p>{unlinked} diagram entries have missing or unlinked BOM parts. Link any physical items you also want to allocate.</p>}
      <AssemblyAllocation key={current.id + buildKey(project, configuration)} folder={current} project={project} configuration={configuration} label={label} demand={demand}/>
    </>}
  </section>
}
