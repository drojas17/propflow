import {useId, useRef, useState} from 'react'
import type {Part} from './lib/db'
import './assemblyInventory.css'

type Props = {
  label: string
  value?: string
  inventory: Part[]
  onChange: (id?: string) => void
}

const describe = (part: Part) =>
  [part.name, part.partNumber, part.manufacturer].filter(Boolean).join(' · ') + (part.archived ? ' (archived)' : '')

export default function AssemblyInventory({label, value, inventory, onChange}: Props) {
  const id = useId()
  const input = useRef<HTMLInputElement>(null)
  const [query, setQuery] = useState<string | null>(null)
  const [index, setIndex] = useState(0)
  const selected = inventory.find(item => item.id === value)
  const display = selected ? describe(selected) : value ? 'Missing inventory part' : ''
  const open = query !== null
  const terms = query?.toLowerCase().trim().split(/\s+/) ?? []
  const options = open ? inventory.filter(item => {
    if (item.archived && item.id !== value) return false
    const text = [item.name, item.partNumber, item.category, item.manufacturer, item.supplier,
      ...Object.values(item.specs ?? {}), ...Object.values(item.fittings ?? {}).flatMap(f=>f?[f.size,f.standard,f.end]:[])].join(' ').toLowerCase()
    return terms.every(term => text.includes(term))
  }).map(item => ({id:item.id, title:describe(item)})) : []
  if (open && !query.trim()) options.unshift({id:'', title:'No inventory part'})
  const active = Math.max(0, Math.min(index, options.length - 1))
  function search(text: string) {
    setQuery(text)
    setIndex(text.trim()?0:-1)
  }
  function choose(next: string) {
    setQuery(null)
    if ((next || undefined) !== value) onChange(next || undefined)
  }
  return <div className="assembly-inventory">
    <input ref={input} role="combobox" autoComplete="off" aria-autocomplete="list" aria-expanded={open}
      aria-label={'Inventory part for '+label} aria-controls={open?id:undefined}
      aria-activedescendant={options.length && index>=0?id+'-'+active:undefined}
      value={query ?? display} title={display || 'Search inventory'}
      placeholder="Search inventory…"
      onFocus={()=>search('')} onClick={()=>{if (!open) search('')}}
      onBlur={()=>setQuery(null)} onChange={e=>search(e.target.value)}
      onKeyDown={e=>{
        e.stopPropagation()
        if (e.key==='Escape') {e.preventDefault(); e.currentTarget.blur()}
        if (e.key==='Enter') {
          e.preventDefault()
          if (options[active] && (index >= 0)) {choose(options[active].id); e.currentTarget.blur()}
        }
        if (e.key==='ArrowDown'||e.key==='ArrowUp') {
          e.preventDefault()
          const next = Math.max(0,Math.min(options.length-1,index+(e.key==='ArrowDown'?1:-1)))
          setIndex(next)
          document.getElementById(id+'-'+next)?.scrollIntoView({block:'nearest'})
        }
      }}/>
    {open && <div role="listbox" id={id} aria-label={'Inventory matches for '+label}>
      {options.map((option,i)=><div key={option.id} id={id+'-'+i} role="option"
        aria-selected={index>=0 && i===active} onMouseDown={e=>e.preventDefault()}
        onClick={()=>{choose(option.id);input.current?.blur()}}>
        {option.title}{value===option.id?' ✓':''}
      </div>)}
      {!options.length && <div role="status">No matching parts</div>}
    </div>}
  </div>
}
