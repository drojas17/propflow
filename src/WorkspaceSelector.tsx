import {useEffect, useRef, useState} from 'react'
import {createPortal} from 'react-dom'
import {ChevronDown, CircleGauge, GitBranch, Table2, Waypoints} from 'lucide-react'
import './workspace-selector.css'

type Workspace = 'diagram' | 'ladder' | 'sop' | 'failures'
const options = [
 {value:'diagram', label:'Diagram', Icon:GitBranch},
 {value:'ladder', label:'Pressure ladder', Icon:CircleGauge},
 {value:'sop', label:'SOP states', Icon:Table2},
 {value:'failures', label:'Failure analysis', Icon:Waypoints},
] as const

export default function WorkspaceSelector({value,onChange}:{value:Workspace;onChange:(value:Workspace)=>void}){
 const [position,setPosition]=useState<{left:number;top:number}|null>(null)
 const trigger=useRef<HTMLButtonElement>(null), menu=useRef<HTMLDivElement>(null)
 const selected=options.find(option=>option.value===value)??options[0]
 useEffect(()=>{
  if(!position)return
  const dismiss=(event:PointerEvent)=>{if(!trigger.current?.contains(event.target as Node)&&!menu.current?.contains(event.target as Node))setPosition(null)}
  const key=(event:KeyboardEvent)=>{if(event.key==='Escape'){setPosition(null);trigger.current?.focus()}}
  const close=()=>setPosition(null)
  document.addEventListener('pointerdown',dismiss);document.addEventListener('keydown',key);window.addEventListener('resize',close);window.addEventListener('scroll',close,true)
  return()=>{document.removeEventListener('pointerdown',dismiss);document.removeEventListener('keydown',key);window.removeEventListener('resize',close);window.removeEventListener('scroll',close,true)}
 },[position])
 return <div className="compact-view-select"><button ref={trigger} className="workspace-select-trigger" aria-label="Choose workspace" aria-expanded={!!position} aria-haspopup="true" onClick={()=>{if(position){setPosition(null);return}const rect=trigger.current!.getBoundingClientRect();setPosition({left:rect.left,top:rect.bottom+4})}}><selected.Icon size={15}/><span>{selected.label}</span><ChevronDown size={15}/></button>{position&&createPortal(<div ref={menu} className="workspace-select-menu" style={{left:position.left,top:position.top}}>{options.map(({value:option,label,Icon})=><button key={option} className={value===option?'active':''} onClick={()=>{setPosition(null);onChange(option)}}><Icon size={15}/>{label}</button>)}</div>,document.body)}</div>
}
