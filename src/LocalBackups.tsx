import {useEffect,useRef,useState} from 'react'
import {historyList,historyRead,type Summary} from './localHistory'
import './localBackups.css'

type Props={
 project?:string
 close:()=>void
 open:(json:string)=>Promise<void>
 download:(name:string,json:string)=>void
}
export default function LocalBackups({project,close,open,download}:Props){
 const modal=useRef<HTMLDialogElement>(null)
 const [rows,setRows]=useState<Summary[]>()
 const [error,setError]=useState('')
 const [busy,setBusy]=useState(false)
 useEffect(()=>{
   const element=modal.current!
   element.showModal()
   historyList(project).then(setRows).catch(()=>setError('Cannot access backups in this browser. Use Download JSON to keep a file.'))
   return ()=>element.close()
 },[project])
 async function read(row:Summary,asFile:boolean){
   setBusy(true)
   try{
     const copy=await historyRead(row.key)
     if(asFile)download(row.name+'-'+row.at,copy.json)
     else await open(copy.json)
   }catch(e){setError(e instanceof Error?e.message:'Unable to read this backup.')}
   finally{setBusy(false)}
 }
 return <dialog ref={modal} className="local-backups" aria-label="Local backups" onCancel={close}>
  <button className="ghost" style={{float:'right'}} onClick={close}>Close</button>
  <h2>Local backups</h2>
  <p>Each backup includes all test configurations. Opening one creates a separate local project and leaves the shared version unchanged.</p>
  <p>Up to 30 versions per project in this browser. Clearing site data removes them. Download a JSON file for a permanent copy.</p>
  {error&&<p role="alert">{error}</p>}
  {!rows&&!error&&<p>Loading…</p>}
  {rows?.length===0&&<p>No backups saved here yet.</p>}
  {rows?.map(row=><div key={row.key} className="backup-row">
   <div><b>{row.name} · {row.configuration}</b><br/>
    {new Date(row.at).toLocaleString()} · {row.nodes} components · {row.pipes} pipes</div>
   <button disabled={busy} onClick={()=>read(row,true)}>Download JSON</button>
   <button disabled={busy} onClick={()=>read(row,false)}>Open copy</button>
  </div>)}
 </dialog>
}
