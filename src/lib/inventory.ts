import type {Part, ProjectDoc} from './db'
import { stockPartKey } from './partSource'

export type InventoryChange =
  | {type:'include'; parts:readonly Part[]}
  | {type:'save'; part:Part; requireUniqueSku?:boolean}
  | {type:'archive'; id:string}

export function isInventoryPart(value:unknown):value is Part{
  if(!value||typeof value!=='object')return false;
  const part=value as Partial<Part>;
  return typeof part.id==='string'&&!!part.id&&typeof part.name==='string'&&typeof part.category==='string';
}

export function applyInventoryChange(parts:Part[], change:InventoryChange):Part[]{
  if(change.type==='save'){
    const existing=parts.find(part=>part.id===change.part.id);
    const { supplier, partNumber } = change.part;
    if (change.requireUniqueSku && supplier && partNumber) {
      const key = stockPartKey(supplier, partNumber);
      const duplicate = parts.some(part => part.id !== change.part.id && !part.archived && part.partNumber &&
        [part.supplier, part.manufacturer].some(source => source && stockPartKey(source, part.partNumber!) === key));
      if (duplicate) throw new Error('This supplier and SKU are already in the parts catalog.');
    }
    if(!existing)return [...parts,change.part];
    return parts.map(part=>part.id===change.part.id?{...change.part,archived:part.archived}:part);
  }
  if(change.type==='archive'){
    if(!parts.some(part=>part.id===change.id&&!part.archived))return parts;
    return parts.map(part=>part.id===change.id?{...part,archived:true}:part);
  }
  const known=new Set(parts.map(part=>part.id));
  const additions:Part[]=[];
  for(const part of change.parts){
    if(isInventoryPart(part)&&!known.has(part.id)){
      known.add(part.id);
      additions.push(part);
    }
  }
  return additions.length?[...parts,...additions]:parts;
}

function linkedPartIds(doc:ProjectDoc){
  const ids=new Set<string>();
  for(const diagram of [doc,...(doc.testPlans??[])]){
    for(const node of diagram.nodes as {part?:string}[])if(node.part)ids.add(node.part);
    for(const edge of diagram.edges as {assembly?:{part?:string}[]}[]){
      if(Array.isArray(edge.assembly))for(const item of edge.assembly)if(item?.part)ids.add(item.part);
    }
  }
  return ids;
}

/** Include project-owned entries and the shared definitions required by the drawing. */
export function projectInventoryParts(doc:ProjectDoc, shared:readonly Part[]){
  const linked=linkedPartIds(doc), local=doc.parts??[];
  const merged=new Map(local.map(part=>[part.id,part]));
  for(const part of shared)if(linked.has(part.id)||merged.has(part.id))merged.set(part.id,part);
  return [...merged.values()].filter(part=>!part.archived||linked.has(part.id));
}
