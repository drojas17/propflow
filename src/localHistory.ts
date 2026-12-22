import {useLayoutEffect, useRef, useState} from 'react'

type Snapshot = {
  key:string; project:string; name:string; at:number; configuration:string
  nodes:number; pipes:number; json:string
}
export type Summary=Omit<Snapshot,'json'>
let connection:Promise<IDBDatabase>|undefined
function database(){
  if(!connection)connection=new Promise<IDBDatabase>((resolve,reject)=>{
    const req=indexedDB.open('propflow-local-history',1)
    req.onupgradeneeded=()=>{
      const store=req.result.createObjectStore('copies',{keyPath:'key'})
      store.createIndex('project','project')
    }
    req.onsuccess=()=>resolve(req.result)
    req.onerror=()=>reject(req.error)
  }).catch(error=>{connection=undefined;throw error})
  return connection
}

async function write(copy:Snapshot){
  const db=await database()
  await new Promise<void>((resolve,reject)=>{
    const tx=db.transaction('copies','readwrite'),store=tx.objectStore('copies')
    store.put(copy)
    const lookup=store.index('project').getAllKeys(copy.project)
    lookup.onsuccess=()=>{
      // Timestamp-prefixed keys keep independent editing sessions separate.
      const keys=lookup.result.sort()
      for(const key of keys.slice(0,-30))store.delete(key)
    }
    tx.oncomplete=()=>resolve()
    tx.onabort=()=>reject(tx.error)
  })
}

export async function historyList(project?:string){
  const db=await database()
  return new Promise<Summary[]>((resolve,reject)=>{
    const store=db.transaction('copies').objectStore('copies')
    const req=project?store.index('project').openCursor(project):store.openCursor()
    const rows:Summary[]=[]
    req.onsuccess=()=>{
      const c=req.result
      if(!c){resolve(rows.sort((a,b)=>b.at-a.at));return}
      const {json,...summary}=c.value as Snapshot
      rows.push(summary)
      c.continue()
    }
    req.onerror=()=>reject(req.error)
  })
}
export async function historyRead(key:string){
  const db=await database()
  return new Promise<Snapshot>((resolve,reject)=>{
    const req=db.transaction('copies').objectStore('copies').get(key)
    req.onsuccess=()=>req.result?resolve(req.result):reject(Error('Snapshot expired. Reopen Local backups.'))
    req.onerror=()=>reject(req.error)
  })
}

type Capture=Pick<Snapshot,'name'|'configuration'|'nodes'|'pipes'> & {serialize:()=>string}
export function useLocalHistory(project:string|null){
  const [failed,setFailed]=useState(false)
  const api=useRef<{capture:(next:Capture,boundary:boolean)=>void;flush:()=>Promise<void>}|null>(null)
  useLayoutEffect(()=>{
    if(!project)return
    let active=true, timer:number|undefined, current:Capture|undefined, dirty=false
    let slot='', started=0, previous:Promise<void>=Promise.resolve()
    const flush=()=>{
      window.clearTimeout(timer)
      timer=undefined
      if(!dirty||!current)return previous
      dirty=false
      const {serialize,...summary}=current
      const at=Date.now()
      if(!slot||at-started>=60000){
        started=at
        slot=at+'-'+crypto.randomUUID()
      }
      try{
        const copy={...summary,key:slot,project,at,json:serialize()}
        previous=write(copy).then(()=>{if(active)setFailed(false)}).catch(()=>{
          if(active)setFailed(true)
        })
      }catch{if(active)setFailed(true)}
      return previous
    }
    const capture=(next:Capture,boundary:boolean)=>{
      // Keep a separate checkpoint before a remote replacement, deletion or diagram switch.
      if(current&&(boundary||current.configuration!==next.configuration||current.nodes>next.nodes||current.pipes>next.pipes)){
        void flush()
        slot=''
      }
      current=next
      dirty=true
      if(!slot)void flush()
      else if(timer===undefined)timer=window.setTimeout(flush,750)
    }
    const hide=()=>{if(document.hidden)void flush()}
    api.current={capture,flush}
    window.addEventListener('pagehide',flush)
    document.addEventListener('visibilitychange',hide)
    return ()=>{
      active=false
      void flush()
      api.current=null
      window.removeEventListener('pagehide',flush)
      document.removeEventListener('visibilitychange',hide)
    }
  },[project])
  return {api,failed}
}
