// Read-only pre-edit snapshot. Run with node --env-file=.env scripts/backup-project.mjs <project-id>.
import {createClient} from '@supabase/supabase-js'
import {mkdir,writeFile,readFile} from 'node:fs/promises'
import {projectInventoryParts} from '../src/lib/inventory.ts'
const id=process.argv[2]
if(!id||!/^[a-z0-9_-]+$/i.test(id)) throw Error('Provide a project ID')
const db=createClient(process.env.VITE_SUPABASE_URL,process.env.VITE_SUPABASE_ANON_KEY)
const [project,library]=await Promise.all([
 db.from('project_documents').select('doc,updated_at').eq('project_id',id).single(),
 db.from('global_library').select('data').eq('id',1).single()
])
if(!project.data||!library.data)throw Error('Project or library unavailable. No snapshot written.')
const {_collab,...doc}=project.data.doc,lib=library.data.data
const nodes=[doc,...(doc.testPlans??[])].flatMap(t=>t.nodes)
const ids=new Set(nodes.map(n=>n.customId)),types=new Set(nodes.map(n=>n.symbolType))
const snapshot={...doc,format:'propflow-project',version:2,exportedAt:new Date().toISOString(),
 projectName:(doc.projectName||id)+' - recovery copy',
 parts:projectInventoryParts(doc,lib.parts??[]),
 customSymbols:[...new Map([...(doc.customSymbols??[]),...(lib.customSymbols??[])].filter(n=>ids.has(n.id)).map(n=>[n.id,n])).values()],
 symbolOverrides:Object.fromEntries(Object.entries({...doc.symbolOverrides,...lib.symbolOverrides}).filter(([key])=>types.has(key)))}
const dir='projects/'+id+'/backups'
await mkdir(dir,{recursive:true})
const file=dir+'/'+id+'-'+Date.now()+'.json'
const serialized=JSON.stringify(snapshot)
await writeFile(file,serialized,{flag:'wx'})
if(await readFile(file,'utf8')!==serialized)throw Error('Backup verification failed')
console.log(file,project.data.updated_at,snapshot.testPlans?.map(t=>[t.name,t.nodes.length,t.edges.length]))
