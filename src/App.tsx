import {assemblyLayout,terminalBranchAnchors} from './assemblyLayout'
import AssemblyInventory from './AssemblyInventory'
import { ProjectStock } from './StockWorkspace'
import LocalBackups from './LocalBackups'
import {useLocalHistory} from './localHistory'
import WorkspaceSelector from './WorkspaceSelector'
import {segment,downstreamOrder,type EdgePart} from './assemblySpecs'
import { resolveFittings } from './lib/fittingCompatibility';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { User } from '@supabase/supabase-js'
import { uid } from './lib/uid'
import { mergeCustomSymbols } from './lib/customLibrary'
import {applyCustomBehavior,shapeVisible,appearanceColor,reliefOpens,ventsToAmbient,isPressureInstrument,sopPumpOutlet} from './symbolBehavior'
import { ArrowLeftRight, ArrowUpDown, Box, Check, CircleGauge, Database, Download, Upload, FlaskConical, Gauge, GitBranch, GraduationCap, MessageSquare, MousePointer2, Menu, PanelRight, Pencil, Play, Plus, Sun, Moon, RotateCw, Save, Search, SlidersHorizontal, Table2, ToggleLeft, Trash2, Undo2, Waypoints, Wind, Wrench, X , Package} from 'lucide-react'
import SymbolWorkshop,{type CustomSymbol,type WorkshopElement,type WorkshopPoint} from './SymbolWorkshop'
import { jsPDF } from 'jspdf'
import { prepareDrawingExport } from './drawingExport'
import SopWorkspace from './SopWorkspace'
import PressureLadderWorkspace from './PressureLadderWorkspace'
import PressureAnalysis,{LineHydraulics} from './PressureAnalysis'
import type {LineSpec} from './pressureModel'
import {actuatorPaths,linkedSolenoid,actuatorEdges} from './pneumatics'
import SidebarResizers from './SidebarResizers'
import {emptySop,sopState,pressureLabelFor,sopMeasurementUnit,type SopDocument,type PressureLabelUnit} from './sopModel'
import ProjectControls from './ProjectControls'
import ComponentFinder from './ComponentFinder'
import FailureWorkspace from './FailureWorkspace'
import {emptyFailures,sequencesFor,appliesTo,type Sequence,type TestPlan,type FailureAnalysis,type DiagramSnapshot} from './testModel'
import {captureDiagram,selectedDiagram} from './projectPlanning'
import {parseProjectFile,prepareProjectAppend} from './projectImport'
import './test-planning.css'
const DEFAULT_TOUR_REF={nodes:[
{id:'ref-tank',kind:'tank',symbolType:'tank',tag:'GN2 T-Bottle',x:90,y:210,fluid:'GN2',fluidLocked:true,pressure:3000,volume:42,tankRole:'source',boundary:'supply'},
{id:'ref-mv',kind:'valve',symbolType:'manual-ball',tag:'MV-1',x:240,y:210,fluid:'GN2',state:'closed'},
{id:'ref-j2',kind:'junction',symbolType:'junction',tag:'',x:300,y:210},
{id:'ref-pt2',kind:'sensor',symbolType:'transducer',tag:'PT-2',x:300,y:315,fluid:'GN2'},
{id:'ref-j1',kind:'junction',symbolType:'junction',tag:'',x:375,y:210},
{id:'ref-pt1',kind:'sensor',symbolType:'transducer',tag:'PT-1',x:375,y:315,fluid:'GN2'},
{id:'ref-rv',kind:'control',symbolType:'relief-valve',tag:'RV-1',x:450,y:315,fluid:'GN2'},
{id:'ref-sv',kind:'valve',symbolType:'solenoid',tag:'SV-1',x:505,y:210,fluid:'GN2',state:'open',ventsToAmbient:true}],edges:[
{id:'ref-e1',from:'ref-tank',to:'ref-mv'},{id:'ref-e2',from:'ref-mv',to:'ref-j2'},{id:'ref-e3',from:'ref-j2',to:'ref-j1'},{id:'ref-e4',from:'ref-j1',to:'ref-sv'},{id:'ref-e5',from:'ref-j2',to:'ref-pt2'},{id:'ref-e6',from:'ref-j1',to:'ref-pt1'},{id:'ref-e7',from:'ref-j1',to:'ref-rv'}]}
import { openProjectRecovery } from './lib/projectRecovery'
import { createProjectPersistence, loadCanonicalProject, restoreProject, mergePersistedProject } from './lib/projectPersistence'
import * as Y from 'yjs'
import { getSupabase, isPublicMode } from './lib/supabase'
import { listProjects, listProjectNames, renameProject, ensureProject, loadProjectDoc, loadProjectUpdatedAt, loadProjectSnapshot, compareAndSwapProjectDoc, saveProjectDoc, loadLibrary, saveLibraryDoc, saveTourReference, createShareLink, resolveShareToken, emptyProjectDoc, submitFeedback, type ProjectDoc, type LibraryDoc, type FeedbackCategory, type Part} from './lib/db'
import {ensureSharedInventory, loadSharedInventory, saveSharedInventory, type InventorySnapshot} from './lib/db'
import {projectInventoryParts} from './lib/inventory'
import PartsPanel from './components/PartsPanel';
import PartDialog from './components/PartDialog';
import PartDetails from './components/PartDetails';
import BOMView from './components/BOMView';
import PartSelector from './components/PartSelector';
import Landing from './Landing';
import Tutorial from './Tutorial';
import TourGuide from './TourGuide';
import { createCollabDoc, docToProject, pushStateToDoc, readDocState, setLocalPresence, readPeers, makeIdentity, attachRealtimeSync, attachDbSync, type CollabDoc, type DocState, type SyncHandle, type PeerPresence } from './lib/collab'

type Kind='electrical'|'tank'|'valve'|'sensor'|'regulator'|'control'|'ambient'|'junction'|'fitting'|'custom'
type SymbolType='tank'|'manual-ball'|'pneumatic-ball'|'solenoid'|'servo-ball'|'burst-disk'|'relief-valve'|'regulator'|'check-valve'|'gauge'|'transducer'|'thermocouple'|'load-cell'|'ambient'|'continuation'|'tee'|'cross'|'adapter'|'tube'|'flex-hose'|'tca'|'asi'|'custom'
type Point={x:number;y:number}
type Side='left'|'right'
type PortName=`${Side}:${2|3}`|'left'|'right'|'top'|'bottom'|'actuator'|`border:${number}:${number}`
type SopDiagramNode=Node & {pumpOutlet?:'left'|'right'};
type Node={adapterFlipped?:boolean;inlets?:Partial<Record<Side,number>>;id:string;kind:Kind;pressureLabelUnit?:PressureLabelUnit;measurement?:string;unit?:string;symbolType?:SymbolType;customId?:string;tag:string;x:number;y:number;rotation?:number;labelX?:number;labelY?:number;portRx?:number;portRy?:number;portOffsets?:{left?:number;right?:number;top?:number;bottom?:number};state?:'open'|'closed';part?:string;cv?:number;pressure?:number;crackingPressure?:number;fluid?:string;fluidLocked?:boolean;ventsToAmbient?:boolean;connectedSolenoidId?:string;actuatorOffset?:Point;volume?:number;meop?:number;mawp?:number;tankWidth?:number;tankHeight?:number;tankRole?:'source'|'receiver';boundary?:'supply'|'ambient';transientSource?:boolean;pressureTap?:{regulatorId:string;side:'left'|'right'};slide?:{a:string;b:string}}

type Edge={buildDirection?:1|-1;hydraulics?:LineSpec;id:string;from?:string;to?:string;fromPort?:PortName;toPort?:PortName;start?:Point;end?:Point;waypoints?:Point[];lineType?:'tube'|'flex';assembly?:EdgePart[];bend?:number;bendAxis?:'x'|'y'}
type View='diagram'|'ladder'|'sop'|'failures'
type Tool='select'|'connect'|'branch'|'line'|'rect'|'ellipse'|'bisect-x'|'bisect-y'
type Shape={id:string;type:'line'|'rect'|'ellipse';x1:number;y1:number;x2:number;y2:number;stroke:string;fill:string}



type LibraryItem={label:string;kind:Kind;symbolType:SymbolType;prefix:string}
const librarySections:{title:string;items:LibraryItem[]}[]=[
 {title:'Vessels & boundaries',items:[{label:'Storage tank',kind:'tank',symbolType:'tank',prefix:'TK'}]},
 {title:'Valves',items:[{label:'Manual ball valve',kind:'valve',symbolType:'manual-ball',prefix:'MV'},{label:'Pneumatic ball valve',kind:'valve',symbolType:'pneumatic-ball',prefix:'PV'},{label:'Solenoid valve',kind:'valve',symbolType:'solenoid',prefix:'SV'},{label:'Servo ball valve',kind:'valve',symbolType:'servo-ball',prefix:'FV'}]},
 {title:'Relief & control',items:[{label:'Burst disk',kind:'control',symbolType:'burst-disk',prefix:'BD'},{label:'Relief valve',kind:'control',symbolType:'relief-valve',prefix:'RV'},{label:'Pressure regulator',kind:'regulator',symbolType:'regulator',prefix:'PR'},{label:'Check valve',kind:'control',symbolType:'check-valve',prefix:'CV'}]},
 {title:'Sensors',items:[{label:'Pressure gauge',kind:'sensor',symbolType:'gauge',prefix:'PG'},{label:'Pressure transducer',kind:'sensor',symbolType:'transducer',prefix:'PT'},{label:'Thermocouple',kind:'sensor',symbolType:'thermocouple',prefix:'TC'},{label:'Load cell',kind:'sensor',symbolType:'load-cell',prefix:'LC'}]},
 {title:'Combustion chambers',items:[{label:'TCA',kind:'control',symbolType:'tca',prefix:'TCA'},{label:'ASI',kind:'control',symbolType:'asi',prefix:'ASI'}]},
 {title:'Connections',items:[{label:'Numbered continuation',kind:'fitting',symbolType:'continuation',prefix:'CONT'}]},
 {title:'Fittings & hardware',items:[{label:'T fitting',kind:'junction',symbolType:'tee',prefix:'TEE'},{label:'Cross fitting',kind:'junction',symbolType:'cross',prefix:'X'},{label:'Reducer / adapter',kind:'fitting',symbolType:'adapter',prefix:'ADP'}]},
]

const editableBuiltIns:Partial<Record<SymbolType,CustomSymbol>>={
 'regulator':{id:'builtin-regulator',name:'Pressure regulator',elements:[
  {id:'r1',type:'line',x1:25,y1:140,x2:145,y2:140},{id:'r2',type:'triangle',x1:120,y1:100,x2:205,y2:180},{id:'r3',type:'triangle',x1:215,y1:100,x2:300,y2:180},{id:'r4',type:'circle',x1:190,y1:120,x2:230,y2:160},{id:'r5',type:'line',x1:210,y1:120,x2:210,y2:92},{id:'r6',type:'line',x1:210,y1:92,x2:195,y2:82},{id:'r7',type:'line',x1:195,y1:82,x2:225,y2:70},{id:'r8',type:'line',x1:225,y1:70,x2:195,y2:58},{id:'r9',type:'line',x1:195,y1:58,x2:225,y2:46},{id:'r10',type:'line',x1:225,y1:46,x2:210,y2:36},{id:'r11',type:'line',x1:190,y1:34,x2:230,y2:34},{id:'r12',type:'line',x1:275,y1:140,x2:395,y2:140}]},
 'relief-valve':{id:'builtin-relief',name:'Relief valve',elements:[
  {id:'v1',type:'line',x1:210,y1:280,x2:210,y2:175},{id:'v2',type:'triangle',x1:175,y1:115,x2:245,y2:175},{id:'v3',type:'line',x1:170,y1:175,x2:250,y2:175},{id:'v4',type:'line',x1:245,y1:145,x2:395,y2:145},{id:'v5',type:'line',x1:210,y1:115,x2:210,y2:92},{id:'v6',type:'line',x1:210,y1:92,x2:195,y2:82},{id:'v7',type:'line',x1:195,y1:82,x2:225,y2:70},{id:'v8',type:'line',x1:225,y1:70,x2:195,y2:58},{id:'v9',type:'line',x1:195,y1:58,x2:225,y2:46},{id:'v10',type:'line',x1:225,y1:46,x2:210,y2:36},{id:'v11',type:'line',x1:190,y1:34,x2:230,y2:34}]}
}

function primitiveSymbol(type:SymbolType,name:string):CustomSymbol{
 let i=0;const elements:WorkshopElement[]=[]
 const line=(x1:number,y1:number,x2:number,y2:number)=>elements.push({id:`${type}-${i++}`,type:'line',x1,y1,x2,y2})
 const curve=(points:WorkshopPoint[])=>elements.push({id:`${type}-${i++}`,type:'curve',x1:points[0].x,y1:points[0].y,x2:points[2].x,y2:points[2].y,points})
 const circle=(x1:number,y1:number,x2:number,y2:number,fill?:'none'|'solid'|'accent',shadeOnClosed?:boolean)=>elements.push({id:`${type}-${i++}`,type:'circle',x1,y1,x2,y2,fill,shadeOnClosed})
 const rect=(x1:number,y1:number,x2:number,y2:number,fill?:'none'|'solid'|'accent',shadeOnClosed?:boolean)=>elements.push({id:`${type}-${i++}`,type:'rect',x1,y1,x2,y2,fill,shadeOnClosed})
 const triangle=(x1:number,y1:number,x2:number,y2:number,rotation=0,points?:WorkshopPoint[],fill?:'none'|'solid'|'accent',shadeOnClosed?:boolean)=>elements.push({id:`${type}-${i++}`,type:'triangle',x1,y1,x2,y2,rotation,points,fill,shadeOnClosed})
 const text=(x:number,y:number,value:string)=>elements.push({id:`${type}-${i++}`,type:'text',x1:x,y1:y,x2:x,y2:y,text:value})
 const ball=()=>{triangle(60,95,210,185,0,[{x:60,y:95},{x:210,y:140},{x:60,y:185}],'none',true);triangle(210,95,360,185,0,[{x:360,y:95},{x:360,y:185},{x:210,y:140}],'none',true);circle(175,105,245,175,'solid',false)}
 if(type==='tank'){rect(10,40,410,250);circle(10,5,410,80);circle(10,215,410,280)}
 else if(type==='ambient'){line(70,140,300,140);line(250,90,310,140);line(250,190,310,140);text(180,105,'ATM')}
 else if(type==='manual-ball'){ball();line(210,105,210,55);line(165,55,255,55)}
 else if(type==='pneumatic-ball'){ball();line(210,105,210,45);circle(195,15,225,45,'solid',false)}
 else if(type==='servo-ball'){ball();line(210,105,210,65);rect(165,15,255,65,'solid',false);text(198,52,'S')}
 else if(type==='solenoid'){triangle(60,95,210,185,0,[{x:60,y:95},{x:210,y:140},{x:60,y:185}],'none',true);triangle(210,95,360,185,0,[{x:360,y:95},{x:360,y:185},{x:210,y:140}],'none',true);line(210,140,210,50);rect(165,5,255,50);text(198,40,'S')}
 else if(type==='burst-disk'){line(60,140,150,140);curve([{x:150,y:75},{x:255,y:140},{x:150,y:205}]);curve([{x:270,y:75},{x:165,y:140},{x:270,y:205}]);line(270,140,360,140)}
 else if(type==='relief-valve'){line(210,250,210,175);triangle(165,105,255,175);line(155,175,265,175);line(255,140,360,140);line(210,105,210,70);line(180,70,240,45);line(240,45,180,20)}
 else if(type==='regulator'){ball();line(210,105,210,75);line(180,75,240,50);line(240,50,180,25);line(175,15,245,15)}
 else if(type==='check-valve'){line(60,140,145,140);triangle(140,75,250,205,90);line(255,70,255,210);line(255,140,360,140)}
 else if(type==='gauge'){circle(120,45,300,225);line(210,140,255,95);line(210,225,210,270)}
 else if(type==='transducer'||type==='thermocouple'){circle(120,50,300,230);text(175,155,type==='transducer'?'PT':'TC');line(210,230,210,275);line(210,50,210,15)}
 else if(type==='load-cell'){rect(100,70,320,210);text(175,155,'LC');line(210,70,210,20);line(210,210,210,260)}
 else if(type==='tca'){rect(35,45,385,235);text(135,170,'TCA')}
 else if(type==='asi'){rect(70,75,350,205);text(155,160,'ASI')}
 else if(type==='tee'){line(65,140,355,140);line(210,140,210,260);circle(190,120,230,160)}
 else if(type==='cross'){line(65,140,355,140);line(210,20,210,260);circle(190,120,230,160)}
 else if(type==='adapter'){rect(65,100,155,180);line(155,100,250,70);line(155,180,250,210);rect(250,70,355,210)}
 else if(type==='tube'){line(55,140,365,140)}
 else if(type==='flex-hose'){line(55,140,90,100);line(90,100,130,180);line(130,180,170,100);line(170,100,210,180);line(210,180,250,100);line(250,100,290,180);line(290,180,330,100);line(330,100,365,140)}
 return{id:`builtin-${type}`,name,elements}
}
librarySections.flatMap(section=>section.items).forEach(item=>{if(!['tank','continuation'].includes(item.symbolType)&&!editableBuiltIns[item.symbolType])editableBuiltIns[item.symbolType]=primitiveSymbol(item.symbolType,item.label)})
function symbolPortRadii(symbol:CustomSymbol){const boxes=symbol.elements.filter(mark=>mark.type!=='text').map(mark=>{if(mark.type==='triangle'||mark.type==='curve'){const points=mark.points?.length===3?mark.points:mark.type==='triangle'?[{x:(mark.x1+mark.x2)/2,y:mark.y1},{x:mark.x2,y:mark.y2},{x:mark.x1,y:mark.y2}]:[{x:mark.x1,y:mark.y1},{x:(mark.x1+mark.x2)/2,y:(mark.y1+mark.y2)/2},{x:mark.x2,y:mark.y2}],xs=points.map(p=>p.x),ys=points.map(p=>p.y);return{x1:Math.min(...xs),x2:Math.max(...xs),y1:Math.min(...ys),y2:Math.max(...ys)}}return{x1:Math.min(mark.x1,mark.x2),x2:Math.max(mark.x1,mark.x2),y1:Math.min(mark.y1,mark.y2),y2:Math.max(mark.y1,mark.y2)}}),horizontal=boxes.filter(b=>b.y1<=140&&b.y2>=140),vertical=boxes.filter(b=>b.x1<=210&&b.x2>=210),leftXs=horizontal.flatMap(b=>[b.x1,b.x2]).filter(x=>x<=210),rightXs=horizontal.flatMap(b=>[b.x1,b.x2]).filter(x=>x>=210),topYs=vertical.flatMap(b=>[b.y1,b.y2]).filter(y=>y<=140),bottomYs=vertical.flatMap(b=>[b.y1,b.y2]).filter(y=>y>=140),allXs=boxes.flatMap(b=>[b.x1,b.x2]),allYs=boxes.flatMap(b=>[b.y1,b.y2]),leftBound=leftXs.length?Math.min(...leftXs):(allXs.length?Math.min(...allXs):130),rightBound=rightXs.length?Math.max(...rightXs):(allXs.length?Math.max(...allXs):290),topBound=topYs.length?Math.min(...topYs):(allYs.length?Math.min(...allYs):70),bottomBound=bottomYs.length?Math.max(...bottomYs):(allYs.length?Math.max(...allYs):210),left=Math.max(6,Math.round(Math.abs(leftBound*.2-42))),right=Math.max(6,Math.round(Math.abs(rightBound*.2-42))),top=Math.max(6,Math.round(Math.abs(topBound*.2-28))),bottom=Math.max(6,Math.round(Math.abs(bottomBound*.2-28)));const actuator=symbol.elements.find(mark=>mark.type==='circle'&&Math.max(mark.y1,mark.y2)<110);return{actuatorOffset:actuator?{x:(actuator.x1+actuator.x2)/2*.2-42,y:Math.min(actuator.y1,actuator.y2)*.2-28}:undefined,portRx:Math.max(left,right),portRy:Math.max(top,bottom),portOffsets:{left,right,top,bottom}}}

const colors:Record<string,string>={GN2:'#75c96b',IPA:'#d44545',Methane:'#9b6cff',N2O:'#4f8ff7',GOX:'#ff5fbf',Water:'#55b8ef',Exhaust:'#ff9f1c'}
const initial:Node[]=[
 {id:'n1',kind:'tank',symbolType:'tank',tag:'NK-2',x:75,y:105,pressure:2640,fluid:'GN2',fluidLocked:true,volume:56.2,meop:2640,mawp:2640,tankRole:'source',boundary:'supply'},
 {id:'n2',kind:'regulator',symbolType:'regulator',tag:'NPR-1',x:245,y:125,pressure:900,fluid:'GN2'},
 {id:'n3',kind:'valve',symbolType:'manual-ball',tag:'NFV-1',x:405,y:125,state:'open',part:'Swagelok SS-4P4T',cv:.35,fluid:'GN2'},
 {id:'n4',kind:'tank',symbolType:'tank',tag:'NK-1',x:580,y:105,pressure:820,fluid:'GN2',fluidLocked:true,volume:13,meop:2100,mawp:2320,tankRole:'receiver'},
 {id:'n5',kind:'sensor',symbolType:'transducer',tag:'NPT-1',x:750,y:125,fluid:'GN2'},
 {id:'n6',kind:'valve',symbolType:'manual-ball',tag:'FKV-1',x:405,y:300,state:'closed',part:'Habonim 1/2 in ball valve',cv:1.1,fluid:'IPA'},
 {id:'n7',kind:'tank',symbolType:'tank',tag:'FK-1',x:580,y:280,pressure:583,fluid:'IPA',fluidLocked:true,volume:8.7,meop:583,mawp:900,tankRole:'source'},
 {id:'n8',kind:'sensor',symbolType:'transducer',tag:'FPT-2',x:750,y:300,fluid:'IPA'},
 {id:'n9',kind:'valve',symbolType:'manual-ball',tag:'OKV-1',x:405,y:480,state:'closed',cv:.8,fluid:'N2O'},
 {id:'n10',kind:'tank',symbolType:'tank',tag:'OK-1',x:580,y:460,pressure:722,fluid:'N2O',fluidLocked:true,volume:22.7,meop:722,mawp:900,tankRole:'source'},
 {id:'n11',kind:'sensor',symbolType:'transducer',tag:'OPT-4',x:750,y:480,fluid:'N2O'},
]
const initialEdges:Edge[]=[['n1','n2'],['n2','n3'],['n3','n4'],['n4','n5'],['n6','n7'],['n7','n8'],['n9','n10'],['n10','n11']].map(([from,to],i)=>({id:`e${i}`,from,to}))

function svgPoint(svg:SVGSVGElement,clientX:number,clientY:number){const p=new DOMPoint(clientX,clientY),ctm=svg.getScreenCTM();return ctm?p.matrixTransform(ctm.inverse()):p}
function nextTag(prefix:string,nodes:Node[]){const escaped=prefix.replace(/[.*+?^${}()|[\]\\]/g,'\\$&'),pattern=new RegExp(`^${escaped}-(\\d+)$`,'i'),used=new Set(nodes.flatMap(node=>{const match=node.tag.match(pattern);return match?[Number(match[1])]:[]}));let serial=1;while(used.has(serial))serial++;return`${prefix}-${serial}`}
function nextContinuationTag(nodes:Node[]){const counts=new Map<number,number>();nodes.filter(n=>n.symbolType==='continuation').forEach(n=>{const id=Number(n.tag);if(Number.isInteger(id)&&id>0)counts.set(id,(counts.get(id)??0)+1)});const unmatched=[...counts].filter(([,count])=>count===1).map(([id])=>id).sort((a,b)=>a-b)[0];if(unmatched)return String(unmatched);let id=1;while((counts.get(id)??0)>=2)id++;return String(id)}
type FlowLink={edgeId?:string;other:string;selfPort?:PortName;otherPort?:PortName}
// A coordinate alone is never a connection. Only offer an explicit repair
// for a single coincident junction, leaving stubs and crossings intact.
function loosePoint(edge:Edge){
 return edge.from&&!edge.to?edge.end:edge.to&&!edge.from?edge.start:undefined
}
function looseJunction(edge:Edge,nodes:Node[]){
 const point=loosePoint(edge)
 if(!point)return
 const matches=nodes.filter(n=>n.kind==='junction'&&n.id!==(edge.from??edge.to)&&Math.hypot(n.x-point.x,n.y-point.y)<0.01)
 return matches.length===1?matches[0]:undefined
}
function joinLooseEnd(edge:Edge,junction:Node):Edge{
 return edge.from?{...edge,to:junction.id,toPort:undefined,end:undefined}:{...edge,from:junction.id,fromPort:undefined,start:undefined}
}
function inferredPort(node:Node|undefined,other:Node|undefined,explicit?:PortName):PortName|undefined{if(explicit||!other||!node)return portSide(explicit);const local=rotatePoint(other,node,-(node.rotation??0)),dx=local.x-node.x,dy=local.y-node.y;return Math.abs(dx)>=Math.abs(dy)?(dx<0?'left':'right'):(dy<0?'top':'bottom')}
function flowGraph<T extends Node>(nodes:T[],edges:Edge[]){
 const byId=new Map(nodes.map(n=>[n.id,n])),adj=new Map<string,FlowLink[]>()
 const link=(id:string,item:FlowLink)=>adj.set(id,[...(adj.get(id)??[]),item])
 edges.forEach(edge=>{if(!edge.from||!edge.to)return;const from=byId.get(edge.from),to=byId.get(edge.to);if(!from||!to)return;link(edge.from,{edgeId:edge.id,other:edge.to,selfPort:inferredPort(from,to,edge.fromPort),otherPort:inferredPort(to,from,edge.toPort)});link(edge.to,{edgeId:edge.id,other:edge.from,selfPort:inferredPort(to,from,edge.toPort),otherPort:inferredPort(from,to,edge.fromPort)})})
 const continuations=new Map<string,Node[]>();nodes.filter(n=>n.symbolType==='continuation').forEach(n=>continuations.set(n.tag,[...(continuations.get(n.tag)??[]),n]));continuations.forEach(group=>{for(let i=1;i<group.length;i++){link(group[0].id,{other:group[i].id});link(group[i].id,{other:group[0].id})}})
 return {byId,adj};
}
function trace(nodes:Node[],edges:Edge[],respectValveState:boolean,receiverFluids?:ReadonlyMap<string,string>){
 // SOP-only contents overrides are local to the preview, never the drawing.
 if(receiverFluids)nodes=nodes.map(n=>receiverFluids.has(n.id)?{...n,fluid:receiverFluids.get(n.id)}:n)
 // Actuator air terminates at a separate graph node, never the process valve.
 const actuators=nodes.filter(n=>n.symbolType==='pneumatic-ball');
 edges=edges.map(e=>({...e,from:e.fromPort==='actuator'?`${e.from}:actuator`:e.from,to:e.toPort==='actuator'?`${e.to}:actuator`:e.to}));
 nodes=[...nodes,...actuators.map(n=>({id:`${n.id}:actuator`,kind:'ambient' as const,boundary:'ambient' as const,tag:'',x:n.x,y:n.y}))];
 const edgeOrigins=new Map(edges.map(e=>[e.id,e.from])),edgeDirections=new Map<string,1|-1>();
 const {byId,adj}=flowGraph(nodes,edges);
 const tankSources=nodes.filter(n=>n.kind==='tank'&&(n.tankRole==='source'||n.boundary==='supply'||n.transientSource)),exhaustSources=nodes.filter(n=>n.fluid==='Exhaust'&&n.kind!=='junction'&&n.boundary!=='ambient'&&!tankSources.some(source=>source.id===n.id)),sources=[...tankSources,...exhaustSources].sort((a,b)=>(b.pressure??0)-(a.pressure??0)),nodeFluids=new Map<string,string>(),edgeFluids=new Map<string,string>()
 sources.forEach(source=>nodeFluids.set(source.id,source.fluid??'GN2'))
 const nitrogenTanks=new Set<string>(),reliefInlets=new Map<string,number>()
 for(const source of sources){if(nodeFluids.has(source.id)&&nodeFluids.get(source.id)!==(source.fluid??'GN2'))continue;const queue:{id:string;inPort?:PortName;fluid:string;pressure?:number}[]=[{id:source.id,fluid:source.fluid??'GN2',pressure:source.pressure}],visited=new Map<string,number>()
  while(queue.length){const current=queue.shift()!,fluid=current.fluid,visitKey=`${current.id}:${current.inPort??'source'}:${fluid}`;const inlet=current.pressure,priority=inlet!==undefined&&Number.isFinite(inlet)?inlet:-Infinity;
   if(visited.has(visitKey)&&priority<=visited.get(visitKey)!)continue;visited.set(visitKey,priority);
   const node=byId.get(current.id);if(!node)continue;
   const relief=respectValveState&&node.symbolType==='relief-valve';
   if(relief){
    if(current.inPort!=='left')continue;
    if(inlet!==undefined&&Number.isFinite(inlet)&&inlet>(reliefInlets.get(node.id)??-Infinity))reliefInlets.set(node.id,inlet);
    if(!reliefOpens(node.crackingPressure,inlet))continue;
   }
   if(ventsToAmbient(node)&&node.kind!=='junction'&&node.kind!=='fitting')continue;if(respectValveState&&node.kind==='valve'&&node.state==='closed')continue;if(respectValveState&&node.kind==='regulator'&&!(Number.isFinite(node.pressure)&&(node.pressure??0)>0))continue
   const regulator=respectValveState&&node.kind==='regulator';
   const outlet=regulator&&inlet!==undefined?Math.min(inlet,node.pressure!):inlet;
   for(const connection of adj.get(node.id)??[]){if(relief&&connection.selfPort!=='right')continue;if(fluid==='Exhaust'&&node.id===source.id&&connection.selfPort!=='right')continue;if(node.symbolType==='check-valve'&&current.inPort&&(current.inPort!=='left'||connection.selfPort!=='right'))continue;const existingEdge=connection.edgeId?edgeFluids.get(connection.edgeId):undefined;if(existingEdge&&existingEdge!==fluid)continue;if(connection.edgeId){if(!edgeDirections.has(connection.edgeId))edgeDirections.set(connection.edgeId,edgeOrigins.get(connection.edgeId)===node.id?1:-1);edgeFluids.set(connection.edgeId,fluid);}const other=byId.get(connection.other);if(!other)continue;
    const receiver=!!receiverFluids&&fluid==='GN2'&&other.kind==='tank'&&other.tankRole!=='source'&&other.boundary!=='supply';
    if(receiver)nitrogenTanks.add(other.id);
    const nextFluid=receiver?(other.fluid??fluid):fluid,explicitDifferent=(other.kind==='tank'||other.fluidLocked===true||other.fluid==='Exhaust')&&!!other.fluid&&other.fluid!==fluid;
    if(explicitDifferent&&!receiver)continue;const existing=nodeFluids.get(other.id);if(existing&&existing!==nextFluid)continue;if(!existing)nodeFluids.set(other.id,nextFluid);queue.push({id:other.id,inPort:connection.otherPort,fluid:nextFluid,pressure:relief||regulator&&(current.inPort!=='left'&&current.inPort!=='right'||connection.selfPort!=='left'&&connection.selfPort!=='right'||connection.selfPort===current.inPort)?undefined:outlet})}
  }
 }
 return{activeNodes:new Set(nodeFluids.keys()),activeEdges:new Set(edgeFluids.keys()),nodeFluids,edgeFluids,edgeDirections,nitrogenTanks,reliefInlets,sourceIds:sources.map(source=>source.id)}
}
function displacedReceiverTanks(nodes:Node[],edges:Edge[],flow:ReturnType<typeof trace>){
 const byId=new Map(nodes.map(n=>[n.id,n])),outgoing=new Map<string,string[]>();
 for(const e of edges){if(!e.from||!e.to||e.fromPort==='actuator'||e.toPort==='actuator'||!flow.activeEdges.has(e.id))continue;const [from,to]=flow.edgeDirections.get(e.id)===-1?[e.to,e.from]:[e.from,e.to];outgoing.set(from,[...(outgoing.get(from)??[]),to])}
 // Numbered continuations are virtual links in the same flow network.
 const groups=new Map<string,string[]>();for(const n of nodes)if(n.symbolType==='continuation')groups.set(n.tag,[...(groups.get(n.tag)??[]),n.id]);for(const group of groups.values())for(const id of group)outgoing.set(id,[...(outgoing.get(id)??[]),...group.filter(other=>other!==id)]);
 const displaced=new Set<string>();
 for(const tank of flow.nitrogenTanks){const queue=[tank],seen=new Set<string>();while(queue.length){const id=queue.shift()!;if(seen.has(id))continue;seen.add(id);const n=byId.get(id);if(!n||n.kind==='valve'&&n.state!=='open'||n.kind==='regulator'&&!(n.pressure!>0))continue;if(id!==tank&&n.kind==='tank')continue;if(n.symbolType==='relief-valve'&&!reliefOpens(n.crackingPressure,flow.reliefInlets.get(n.id)))continue;if(ventsToAmbient(n)){displaced.add(tank);break}queue.push(...(outgoing.get(id)??[]))}}
 return displaced;
}
function sopVentRoutes(nodes:Node[],edges:Edge[],reliefInlets:ReadonlyMap<string,number>){
 const {byId,adj}=flowGraph(nodes,edges);
 type DrainRoute={vent:string;edgeId:string;direction:1|-1;next?:DrainRoute};
 type OutletEntry={id:string;vent:string;outPort?:PortName;route?:DrainRoute;via?:string;atVent?:boolean};
 const origins=new Map(edges.map(edge=>[edge.id,edge.from]));
 const queue:OutletEntry[]=nodes.filter(ventsToAmbient).map(n=>({id:n.id,vent:n.id,atVent:true}));
 const visited=new Set<string>(),vented=new Map<string,DrainRoute>(),openVents=new Set<string>();
 // Walk backward from each outlet so one-way devices only drain their inlet side.
 for(let i=0;i<queue.length;i++){
  const {id,vent,outPort,route,via,atVent}=queue[i],key=`${id}:${atVent?'vent':outPort??''}`,node=byId.get(id)!;
  if(visited.has(key))continue;
  visited.add(key);
  if(node.kind==='valve'&&node.state!=='open')continue;
  const relief=node.symbolType==='relief-valve';
  if(relief&&!reliefOpens(node.crackingPressure,reliefInlets.get(id)))continue;
  if(node.kind==='regulator'&&!(Number.isFinite(node.pressure)&&(node.pressure??0)>0))continue;
  const oneWay=relief||node.symbolType==='check-valve'||node.kind==='regulator';
  if(oneWay&&!atVent&&outPort!=='right')continue;
  if(node.kind==='valve'||relief)openVents.add(vent);
  for(const link of adj.get(id)??[]){
   if(oneWay&&link.selfPort!=='left'||link.edgeId&&link.edgeId===via)continue;
   const next:DrainRoute|undefined=link.edgeId?{vent,edgeId:link.edgeId,direction:origins.get(link.edgeId)===link.other?1:-1,next:route}:route;
   if(next&&link.edgeId&&!vented.has(link.edgeId))vented.set(link.edgeId,next);
   queue.push({id:link.other,vent,outPort:link.otherPort,route:next,via:link.edgeId});
  }
 }
 return {vented,openVents};
}
function sopFluidPreview(nodes:Node[],edges:Edge[],document:SopDocument,index:number,current:Node[]){
 const contents=new Map<string,string>();
 const processEdges=edges.filter(e=>e.fromPort!=='actuator'&&e.toPort!=='actuator');
 const filled=new Map<string,string>();
 const previewStep=(state:Node[])=>{
  const initial=trace(state,edges,true,contents),displaced=displacedReceiverTanks(state,edges,initial);
  for(const id of displaced)contents.set(id,'GN2');
  const settled=displaced.size?trace(state,edges,true,contents):initial;
  const {vented,openVents}=sopVentRoutes(state,processEdges,settled.reliefInlets);
  const retained=new Map<string,string>(),newlyFilled=new Set<string>();
  const draining=new Map<string,{fluid:string;direction:1|-1}>(),drainingVents=new Set<string>();
  for(const edge of processEdges){
   const fluid=settled.edgeFluids.get(edge.id),previous=filled.get(edge.id);
   const outlet=vented.get(edge.id);
   if(fluid){filled.set(edge.id,fluid);if(!previous)newlyFilled.add(edge.id)}
   else if(outlet&&previous){
    filled.delete(edge.id);
    drainingVents.add(outlet.vent);
    for(let route:typeof outlet|undefined=outlet;route;route=route.next){
     if(route.edgeId===edge.id||!draining.has(route.edgeId))draining.set(route.edgeId,{fluid:previous,direction:route.direction});
    }
   }
   else if(previous)retained.set(edge.id,previous);
  }
  return {initial,settled,displaced,retained,newlyFilled,draining,drainingVents,openVents};
 };
 // Replay preceding steps so direct selection, rewind and reload agree.
 for(let i=-1;i<index;i++)previewStep(sopState(nodes,document,i));
 return previewStep(current);
}
function sopMovingEdges(nodes:SopDiagramNode[],edges:Edge[],flow:ReturnType<typeof trace>,retained:ReadonlyMap<string,string>){
 const processEdges=edges.filter(e=>e.fromPort!=='actuator'&&e.toPort!=='actuator');
 const {adj,byId}=flowGraph(nodes,processEdges);
 const origins=new Map(processEdges.map(e=>[e.id,e.from]));
 const pressure=new Map<string,1|-1>(),circulation=new Map<string,1|-1>(),suppliedVents=new Set<string>();
 type RouteEntry={id:string;inPort?:PortName;via?:string;previous?:RouteEntry};
 const findRoutes=(start:SopDiagramNode,motion:Map<string,1|-1>,outlet?:'left'|'right',fluid?:string)=>{
  const queue:RouteEntry[]=[{id:start.id}],visited=new Set<string>(),reachedVents=new Set<string>();
  const record=(entry:RouteEntry)=>{
   for(let step=entry;step.previous;step=step.previous){
    if(step.via&&!motion.has(step.via))motion.set(step.via,origins.get(step.via)===step.previous.id?1:-1);
   }
  };
  for(let i=0;i<queue.length;i++){
   const current=queue[i],node=byId.get(current.id)!;
   if(outlet&&current.previous&&node.id===start.id&&current.inPort===(outlet==='left'?'right':'left')){record(current);return}
   const key=`${node.id}:${current.inPort??''}`;
   if(visited.has(key))continue;
   visited.add(key);
   if(ventsToAmbient(node)){
    if(!outlet&&current.previous&&!reachedVents.has(node.id)&&(node.symbolType!=='relief-valve'||current.inPort==='left'&&reliefOpens(node.crackingPressure,flow.reliefInlets.get(node.id)))){record(current);reachedVents.add(node.id);suppliedVents.add(node.id)}
    if(node.kind!=='junction'&&node.kind!=='fitting')continue;
   }
   if(node.kind==='valve'&&node.state!=='open')continue;
   if(current.previous&&(node.id===start.id||flow.sourceIds.includes(node.id)))continue;
   const relief=node.symbolType==='relief-valve';
   if(relief&&(outlet||!reliefOpens(node.crackingPressure,flow.reliefInlets.get(node.id))))continue;
   if(node.kind==='regulator'&&!(Number.isFinite(node.pressure)&&(node.pressure??0)>0))continue;
   const throughRight=relief||node.symbolType==='check-valve'||node.kind==='regulator';
   if(throughRight&&current.inPort!=='left')continue;
   const pumpOutlet=node.pumpOutlet;
   if(outlet&&pumpOutlet&&node.id!==start.id&&(node.state!=='open'||current.inPort===pumpOutlet))continue;
   const exitPort=!current.previous?outlet:throughRight?'right':outlet&&pumpOutlet?pumpOutlet:undefined;
   for(const link of adj.get(node.id)??[]){
    if(exitPort&&link.selfPort!==exitPort)continue;
    if(link.edgeId){
     if(link.edgeId===current.via)continue;
     const supplied=flow.edgeFluids.get(link.edgeId);
     if(outlet?(supplied??retained.get(link.edgeId))!==fluid:!supplied)continue;
    }
    let ancestor=current.previous;
    while(ancestor&&ancestor.id!==link.other)ancestor=ancestor.previous;
    if(ancestor&&!(outlet&&link.other===start.id))continue;
    queue.push({id:link.other,inPort:link.otherPort,via:link.edgeId,previous:current});
   }
  }
 };
 for(const id of flow.sourceIds){const source=byId.get(id);if(source)findRoutes(source,pressure)}
 for(const pump of nodes){
  if(!pump.pumpOutlet||pump.state!=='open'||ventsToAmbient(pump))continue;
  const fluids=new Set<string>();
  for(const link of adj.get(pump.id)??[]){
   const fluid=link.edgeId&&(flow.edgeFluids.get(link.edgeId)??retained.get(link.edgeId));
   if(link.selfPort===pump.pumpOutlet&&fluid)fluids.add(fluid);
  }
  for(const fluid of fluids)findRoutes(pump,circulation,pump.pumpOutlet,fluid);
 }
 return {pressure,circulation,suppliedVents};
}
function deleteDiagramEntities(nodes:Node[],edges:Edge[],nodeIds:string[],edgeIds:string[]){
 const deletedNodes=new Set(nodeIds),deletedEdges=new Set(edgeIds),affected=new Set<string>();
 let changed=true;
 while(changed){changed=false;
  for(const edge of edges){if(deletedEdges.has(edge.id)||deletedNodes.has(edge.from??'')||deletedNodes.has(edge.to??'')){deletedEdges.add(edge.id);if(edge.from)affected.add(edge.from);if(edge.to)affected.add(edge.to)}}
  for(const node of nodes){if(node.kind!=='junction'||node.part||node.tag||node.ventsToAmbient||deletedNodes.has(node.id)||!affected.has(node.id))continue;const remaining=edges.filter(e=>!deletedEdges.has(e.id)&&(e.from===node.id||e.to===node.id));if(remaining.length<2&&!remaining.some(e=>(!e.from&&e.start)||(!e.to&&e.end))){deletedNodes.add(node.id);changed=true}}
 }
 return{nodes:nodes.filter(n=>!deletedNodes.has(n.id)).map(n=>n.slide&&(deletedNodes.has(n.slide.a)||deletedNodes.has(n.slide.b))?{...n,slide:undefined}:n),edges:edges.filter(e=>!deletedEdges.has(e.id)),deletedNodes,deletedEdges};
}
function radius(n:Node):[number,number]{if(n.kind==='junction'||n.symbolType==='tee'||n.symbolType==='cross')return[0,0];if(n.kind==='tank')return[Math.max(130,n.tankWidth??140)/2,Math.max(120,n.tankHeight??150)/2];if(n.symbolType==='continuation')return[12,12];if(n.portRx||n.portRy)return[n.portRx??28,n.portRy??28];if(n.symbolType==='regulator')return[35,28];if(n.symbolType==='relief-valve')return[35,26];if(n.kind==='sensor')return[16,26];if(n.kind==='fitting')return[20,16];if(n.kind==='custom')return[40,26];if(n.kind==='ambient')return[23,10];return[28,28]}
function rotatePoint(p:Point,center:Point,degrees=0){const r=degrees*Math.PI/180,c=Math.cos(r),s=Math.sin(r),dx=p.x-center.x,dy=p.y-center.y;return{x:center.x+dx*c-dy*s,y:center.y+dx*s+dy*c}}
function borderPort(n:Node,p:Point):PortName{const local=rotatePoint(p,n,-(n.rotation??0)),[rx,ry]=radius(n),dx=local.x-n.x,dy=local.y-n.y;if(!dx&&!dy)return `border:${rx}:0`;const scale=1/Math.max(Math.abs(dx)/(rx||1),Math.abs(dy)/(ry||1));return `border:${+(dx*scale).toFixed(1)}:${+(dy*scale).toFixed(1)}`}
function portSide(port?:PortName){
 if(port==='left:2'||port==='left:3')return 'left'
 if(port==='right:2'||port==='right:3')return 'right'
 return port
}
function inletCount(n:Node,side:Side){
 const count=n.inlets?.[side]
 return count===2||count===3?count:1
}
function portPoint(n:Node,port:PortName){
 const side=portSide(port)
 if(n.kind!=='junction'&&n.symbolType!=='tee'&&n.symbolType!=='cross'&&(side==='left'||side==='right')){
  const [rx,ry]=radius(n),distance=n.portOffsets?.[side]??n.portRx??rx
  const count=inletCount(n,side),slot=port===side?1:port.endsWith(':2')?2:3
  const spacing=Math.max(16,ry*0.65)
  const offset=slot>count?0:(slot-(count+1)/2)*spacing
  return rotatePoint({x:n.x+(side==='left'?-distance:distance),y:n.y+offset},n,n.rotation??0)
 }
 if(n.kind==='junction'||n.symbolType==='tee'||n.symbolType==='cross')return{x:n.x,y:n.y};if(port==='actuator'){const p=n.actuatorOffset??{x:0,y:-25};return rotatePoint({x:n.x+p.x,y:n.y+p.y},n,n.rotation??0)}if(port.startsWith('border:')){const [,x,y]=port.split(':');return rotatePoint({x:n.x+Number(x),y:n.y+Number(y)},n,n.rotation??0)}const[rx,ry]=radius(n),left=n.portOffsets?.left??(n.portRx??rx),right=n.portOffsets?.right??(n.portRx??rx),top=n.portOffsets?.top??(n.portRy??ry),bottom=n.portOffsets?.bottom??(n.portRy??ry),p=port==='left'?{x:n.x-left,y:n.y}:port==='right'?{x:n.x+right,y:n.y}:port==='top'?{x:n.x,y:n.y-top}:{x:n.x,y:n.y+bottom};return rotatePoint(p,n,n.rotation??0)}
function portAxis(n:Node,port?:PortName){if(!port)return null;const p=portPoint(n,portSide(port)!);return Math.abs(p.x-n.x)>=Math.abs(p.y-n.y)?'x':'y'}
function labelPosition(n:Node){const vertical=(Math.abs(n.rotation??0)%180)===90,[rx,ry]=radius(n);return vertical?{x:rx+12,y:4,anchor:'start' as const}:{x:0,y:ry+19,anchor:'middle' as const}}
function hasFreeformPerimeterPorts(n:Node){return n.symbolType==='asi'||n.symbolType==='tca'}
function portsFor(n:Node){const ports:PortName[]=n.symbolType==='pneumatic-ball'?['left','right','actuator']:n.symbolType==='regulator'||n.symbolType==='relief-valve'||n.symbolType==='check-valve'?['left','right']:n.symbolType==='ambient'?['left']:n.symbolType==='tee'?['left','right','bottom']:['left','right','top','bottom'];
 if(n.kind!=='junction')for(const side of ['left','right'] as const){
  if(!ports.includes(side))continue
  const count=inletCount(n,side)
  if(count>=2)ports.push(`${side}:2`)
  if(count===3)ports.push(`${side}:3`)
 }
 return ports.map(port=>({port,p:portPoint(n,port)}))}
function nearestBorderPort(n:Node,p:Point){const port=borderPort(n,p),q=portPoint(n,port);return{port,p:q,d:Math.hypot(p.x-q.x,p.y-q.y)}}
function boundaryToward(a:Node,target:Point){const[rx,ry]=radius(a),local=rotatePoint(target,a,-(a.rotation??0)),dx=local.x-a.x,dy=local.y-a.y;if(!rx||!ry||(!dx&&!dy))return{x:a.x,y:a.y};const scale=1/Math.sqrt((dx*dx)/(rx*rx)+(dy*dy)/(ry*ry)),hit={x:a.x+dx*scale,y:a.y+dy*scale};return rotatePoint(hit,a,a.rotation??0)}
function pointsPath(points:Point[]){return points.length?`M${points.map(p=>`${p.x} ${p.y}`).join(' L')}`:''}
function InlineParts({edge,layout,route,flipped}:{flipped:Set<string>;edge:Edge;layout:ReturnType<typeof assemblyLayout>;route:Point[]}){
 return <>{layout.placements(edge.id,route).map(({x,y,lines,vertical,angle},index)=>{
  const part=edge.assembly![index]
  return <g key={part.id} data-assembly-part={part.label} pointerEvents="all" style={{cursor:"pointer"}} transform={`translate(${x} ${y})`}>
   <g transform={`rotate(${angle+(flipped.has(part.id)?180:0)})`} stroke="var(--symbol-text)" strokeWidth="1.8" fill="var(--symbol-bg)">
    {part.type==='adapter'?<path d="M-10-6H-3L3-9H10V9H3L-3 6H-10Z"/>:part.type==='flex-hose'?<path d="M-10 0q3-8 6 0t6 0 6 0" fill="none"/>:<rect x="-10" y="-4" width="20" height="8" fill="#657681"/>}
   </g>
   <text textAnchor={vertical?'end':'middle'} fill="var(--symbol-text)" fontFamily="Arial, sans-serif" fontSize="10" fontWeight="700" style={{paintOrder:'stroke',stroke:'var(--symbol-bg)',strokeWidth:3,strokeLinejoin:'round'}}>
    {lines.map((line,i)=><tspan key={i} x={vertical?-16:0} y={vertical?3+(i-(lines.length-1)/2)*12:-16-(lines.length-1-i)*12}>{line}</tspan>)}
   </text>
  </g>
 })}</>
}
function edgeAxis(edge:Edge){if(edge.bendAxis)return edge.bendAxis;return edge.fromPort==='top'||edge.fromPort==='bottom'||edge.toPort==='top'||edge.toPort==='bottom'?'y':'x'}
function edgeRoute(edge:Edge,nodes:Node[]){const a=edge.from?nodes.find(n=>n.id===edge.from):undefined,b=edge.to?nodes.find(n=>n.id===edge.to):undefined,rawStart=edge.start??(a?{x:a.x,y:a.y}:{x:0,y:0}),rawEnd=edge.end??(b?{x:b.x,y:b.y}:{x:rawStart.x+100,y:rawStart.y}),start=a?(edge.fromPort?portPoint(a,edge.fromPort):boundaryToward(a,rawEnd)):rawStart,end=b?(edge.toPort?portPoint(b,edge.toPort):boundaryToward(b,start)):rawEnd;if((edge.from&&!a)||(edge.to&&!b))return[];if(edge.waypoints?.length)return[start,...edge.waypoints,end];if(!a||!b)return[start,end];if(edgeAxis(edge)==='y'){const bend=edge.bend??(start.y+end.y)/2;return[start,{x:start.x,y:bend},{x:end.x,y:bend},end]}const bend=edge.bend??(start.x+end.x)/2;return[start,{x:bend,y:start.y},{x:bend,y:end.y},end]}
// Split the rendered route, preserving bends and original component ports.
// Project onto the drawn run, including its actual ports and elbows.
function insertOnRun(nodes:Node[],target:Edge,junction:Node){
 // A second split changes one neighbor of each existing sliding junction.
 const result=nodes.map(n=>{
  if(n.id===junction.id)return junction
  const old=n.id===target.from?target.to:n.id===target.to?target.from:undefined
  if(!old||!n.slide||n.slide.a!==old&&n.slide.b!==old)return n
  return {...n,slide:{a:n.slide.a===old?junction.id:n.slide.a,b:n.slide.b===old?junction.id:n.slide.b}}
 })
 if(!result.some(n=>n.id===junction.id))result.push(junction)
 return result
}
function junctionRun(node:Node,nodes:Node[],edges:Edge[]){
 if(!node.slide)return
 const link=(id:string)=>edges.find(e=>e.from===node.id&&e.to===id||e.to===node.id&&e.from===id)
 const a=link(node.slide.a),b=link(node.slide.b)
 if(!a||!b||a===b)return
 const left=edgeRoute(a,nodes),right=edgeRoute(b,nodes)
 if(a.from===node.id)left.reverse()
 if(b.to===node.id)right.reverse()
 const route:Point[]=[]
 for(const p of [...left,...right]){
  const last=route.at(-1),prev=route.at(-2)
  if(last&&Math.hypot(p.x-last.x,p.y-last.y)<.001)continue
  if(prev&&last){
   const dx=last.x-prev.x,dy=last.y-prev.y
   if(Math.abs(dx*(p.y-last.y)-dy*(p.x-last.x))<.001&&dx*(p.x-last.x)+dy*(p.y-last.y)>=0)route.pop()
  }
  route.push(p)
 }
 if(route.length<2)return
 return {a,b,route}
}
function slideWaypoints(run:NonNullable<ReturnType<typeof junctionRun>>,hit:ReturnType<typeof projectToRoute>,edge:Edge,nodeId:string){
 const first=edge.id===run.a.id
 const points=first?run.route.slice(1,hit.segment+1):run.route.slice(hit.segment+1,-1)
 const end=first?run.route[0]:run.route.at(-1)!
 if(!points.length)points.push({x:(end.x+hit.p.x)/2,y:(end.y+hit.p.y)/2})
 if(first?edge.from===nodeId:edge.to===nodeId)points.reverse()
 return points
}
function junctionCandidate(p:Point,nodes:Node[],edges:Edge[],zoom:number,controls:Set<string>,exclude?:string){
 let best:(ReturnType<typeof projectToRoute>&{edge:Edge})|undefined
 for(const edge of edges){
  if(!edge.from||!edge.to||edge.from===exclude||edge.to===exclude||controls.has(edge.id))continue
  const route=edgeRoute(edge,nodes)
  if(route.length<2)continue
  const hit=projectToRoute(p,route)
  if(hit.d>(12/zoom)**2||best&&hit.d>=best.d)continue
  if([route[0],route.at(-1)!].some(pt=>Math.hypot(pt.x-hit.p.x,pt.y-hit.p.y)<4/zoom))continue
  best={edge,...hit}
 }
 return best
}
function splitRenderedEdge(edge:Edge,nodes:Node[],hit:{p:Point;segment:number},junction:string):[Edge,Edge]{
 const route=edgeRoute(edge,nodes),a=nodes.find(n=>n.id===edge.from),b=nodes.find(n=>n.id===edge.to);
 const fixedPort=(node:Node|undefined,port:PortName|undefined,p:Point):PortName|undefined=>{if(port||!node||node.kind==='junction')return port;const local=rotatePoint(p,node,-(node.rotation??0));return `border:${local.x-node.x}:${local.y-node.y}`};
 const routeLength=route.slice(1).reduce((sum,p,i)=>sum+Math.hypot(p.x-route[i].x,p.y-route[i].y),0),leftLength=route.slice(1,hit.segment+1).reduce((sum,p,i)=>sum+Math.hypot(p.x-route[i].x,p.y-route[i].y),0)+Math.hypot(hit.p.x-route[hit.segment].x,hit.p.y-route[hit.segment].y),fraction=routeLength?leftLength/routeLength:.5;
 const physical=(ratio:number)=>!edge.assembly?.length&&edge.hydraulics?{...edge.hydraulics,...(edge.hydraulics.lengthM!==undefined?{lengthM:edge.hydraulics.lengthM*ratio}:{})}:undefined;
 const left=route.slice(1,hit.segment+1),right=route.slice(hit.segment+1,-1);
 // A straight half also needs a waypoint to prevent a new automatic bend.
 if(!left.length)left.push({x:(route[0].x+hit.p.x)/2,y:(route[0].y+hit.p.y)/2});
 if(!right.length)right.push({x:(route.at(-1)!.x+hit.p.x)/2,y:(route.at(-1)!.y+hit.p.y)/2});
 return[
  {...edge,assembly:edge.assembly?.filter((_,i)=>(i+1)/((edge.assembly?.length??0)+1)<=fraction),hydraulics:physical(fraction),id:uid(),to:junction,fromPort:fixedPort(a,edge.fromPort,route[0]),toPort:undefined,end:undefined,bend:undefined,waypoints:left},
  {...edge,assembly:edge.assembly?.filter((_,i)=>(i+1)/((edge.assembly?.length??0)+1)>fraction),hydraulics:physical(1-fraction),id:uid(),from:junction,fromPort:undefined,toPort:fixedPort(b,edge.toPort,route.at(-1)!),start:undefined,bend:undefined,waypoints:right}
 ];
}
// A junction has no named ports: its connected run supplies the alignment axis.
function snapConnectedNode(node:Node,nodes:Node[],edges:Edge[],moving:string[],delta:Point){
 const wired=edges.flatMap(edge=>{
  if(edge.from!==node.id&&edge.to!==node.id)return[];
  const from=edge.from===node.id,other=nodes.find(n=>n.id===(from?edge.to:edge.from));
  if(!other||moving.includes(other.id))return[];
  const ownPort=from?edge.fromPort:edge.toPort,otherPort=from?edge.toPort:edge.fromPort,ownAxis=portAxis(node,ownPort);
  const otherAxis=other.kind==='junction'?ownAxis:portAxis(other,otherPort);
  return[{own:ownPort?portPoint(node,ownPort):{x:node.x,y:node.y},target:otherPort?portPoint(other,otherPort):{x:other.x,y:other.y},ownAxis,otherAxis}];
 });
 if(!wired.length)return null;
 const xPorts=wired.filter(c=>c.ownAxis==='x').length,yPorts=wired.filter(c=>c.ownAxis==='y').length;
 const axis=xPorts>yPorts||(xPorts===yPorts&&Math.abs(delta.x)>=Math.abs(delta.y))?'x':'y';
 const tiers=[wired.filter(c=>c.ownAxis===axis&&c.otherAxis===axis),wired.filter(c=>c.otherAxis===axis),wired];
 const refs=tiers.find(t=>t.length)!,coordinate=axis==='x'?'y':'x';
 const best=refs.map(c=>({amount:c.target[coordinate]-c.own[coordinate],guide:c.target[coordinate]})).reduce((a,b)=>Math.abs(b.amount-delta[coordinate])<Math.abs(a.amount-delta[coordinate])?b:a);
 return{axis,delta:{...delta,[coordinate]:best.amount},guide:best.guide};
}
// Recompute from the drag-start route on every frame; never accumulate total deltas.
function nudgeDiagram(nodes:Node[],edges:Edge[],ids:Set<string>,delta:Point,size:{w:number;h:number}){
 const moving=nodes.filter(n=>ids.has(n.id));if(!moving.length)return{nodes,edges};
 // Clamp the shared delta, not each node: a selection must remain rigid at the canvas limits.
 const dx=Math.max(Math.min(0,60-Math.min(...moving.map(n=>n.x))),Math.min(Math.max(0,size.w-60-Math.max(...moving.map(n=>n.x))),delta.x)),dy=Math.max(Math.min(0,55-Math.min(...moving.map(n=>n.y))),Math.min(Math.max(0,size.h-55-Math.max(...moving.map(n=>n.y))),delta.y));
 const nextNodes=nodes.map(n=>ids.has(n.id)?{...n,x:n.x+dx,y:n.y+dy}:n);
 const nextEdges=edges.map(edge=>{
  const from=ids.has(edge.from??''),to=ids.has(edge.to??'');if(!from&&!to)return edge;
  return{...edge,waypoints:movedEdgeWaypoints(edge,nodes,nextNodes),bend:from&&to&&edge.bend!==undefined?edge.bend+(edgeAxis(edge)==='x'?dx:dy):edge.bend};
 });
 return{nodes:nextNodes,edges:nextEdges};
}
function movedEdgeWaypoints(edge:Edge,before:Node[],after:Node[]){
 if(!edge.waypoints?.length)return edge.waypoints;
 const original=edgeRoute(edge,before),updated=edgeRoute(edge,after);
 if(original.length<2||updated.length<2)return edge.waypoints;
 const start=updated[0],end=updated.at(-1)!,ds={x:start.x-original[0].x,y:start.y-original[0].y},de={x:end.x-original.at(-1)!.x,y:end.y-original.at(-1)!.y};
 if(Math.abs(ds.x-de.x)<1e-8&&Math.abs(ds.y-de.y)<1e-8)return edge.waypoints.map(p=>({x:p.x+ds.x,y:p.y+ds.y}));
 const orthogonal=original.slice(1).every((p,i)=>Math.abs(p.x-original[i].x)<1e-8||Math.abs(p.y-original[i].y)<1e-8);
 if(!orthogonal){
  // Preserve intentionally diagonal routes, tapering movement toward the fixed end.
  const lengths=original.slice(1).map((p,i)=>Math.hypot(p.x-original[i].x,p.y-original[i].y)),total=lengths.reduce((a,b)=>a+b,0);let distance=0;
  return edge.waypoints.map((p,i)=>{distance+=lengths[i];const t=total?distance/total:.5;return{x:p.x+ds.x*(1-t)+de.x*t,y:p.y+ds.y*(1-t)+de.y*t}});
 }
 const route:Point[]=[];
 for(const p of original){
  if(route.length&&Math.hypot(p.x-route.at(-1)!.x,p.y-route.at(-1)!.y)<1e-8)continue;
  while(route.length>1){const a=route.at(-2)!,b=route.at(-1)!;if(Math.abs((b.x-a.x)*(p.y-b.y)-(b.y-a.y)*(p.x-b.x))>1e-8)break;route.pop()}
  route.push({...p});
 }
 if(route.length<3){
  const horizontal=original.some((p,i)=>i>0&&Math.abs(p.x-original[i-1].x)>1e-8);
  return horizontal?[{x:(start.x+end.x)/2,y:start.y},{x:(start.x+end.x)/2,y:end.y}]:[{x:start.x,y:(start.y+end.y)/2},{x:end.x,y:(start.y+end.y)/2}];
 }
 const firstHorizontal=Math.abs(route[0].y-route[1].y)<1e-8,lastHorizontal=Math.abs(route.at(-1)!.y-route.at(-2)!.y)<1e-8;
 route[1][firstHorizontal?'y':'x']=start[firstHorizontal?'y':'x'];
 route[route.length-2][lastHorizontal?'y':'x']=end[lastHorizontal?'y':'x'];
 return route.slice(1,-1);
}
function projectToRoute(raw:Point,points:Point[]){let best={p:points[0],segment:0,d:Infinity};for(let i=0;i<points.length-1;i++){const a=points[i],b=points[i+1],dx=b.x-a.x,dy=b.y-a.y,t=Math.max(0,Math.min(1,((raw.x-a.x)*dx+(raw.y-a.y)*dy)/(dx*dx+dy*dy||1))),p={x:a.x+t*dx,y:a.y+t*dy},d=(raw.x-p.x)**2+(raw.y-p.y)**2;if(d<best.d)best={p,segment:i,d}}return best}
function autoLabelPosition(n:Node,nodes:Node[],edges:Edge[]){const[rx,ry]=radius(n),vertical=(Math.abs(n.rotation??0)%180)===90,candidates=vertical?[{x:rx+12,y:4,anchor:'start' as const},{x:-rx-12,y:4,anchor:'end' as const},{x:0,y:ry+19,anchor:'middle' as const},{x:0,y:-ry-11,anchor:'middle' as const}]:[{x:0,y:ry+19,anchor:'middle' as const},{x:rx+12,y:4,anchor:'start' as const},{x:-rx-12,y:4,anchor:'end' as const},{x:0,y:-ry-11,anchor:'middle' as const}],routes=edges.filter(e=>e.from===n.id||e.to===n.id).map(e=>edgeRoute(e,nodes)),vent=n.ventsToAmbient?ventRoute(n,edges,nodes):null;return candidates.map((candidate,index)=>{const p={x:n.x+candidate.x,y:n.y+candidate.y},nodePenalty=nodes.filter(other=>other.id!==n.id).reduce((sum,other)=>{const[ox,oy]=radius(other);return sum+(Math.abs(p.x-other.x)<ox+45&&Math.abs(p.y-other.y)<oy+14?10000:0)},0),pipePenalty=routes.reduce((sum,route)=>sum+(projectToRoute(p,route).d<18*18?2500:0),0),ventPenalty=vent&&projectToRoute(p,vent).d<28*28?12000:0;return{candidate,score:nodePenalty+pipePenalty+ventPenalty+index}}).sort((a,b)=>a.score-b.score)[0].candidate}

function StandardGlyph({type,c,state,detail}:{type:SymbolType;c:string;state?:'open'|'closed';detail:'schematic'|'assembly'}){const line={fill:'none',stroke:c,strokeWidth:2.2} as const,ball=<><path d="M-30-14L-7 0-30 14ZM30-14L7 0 30 14Z" fill={state==='closed'?c:'none'} stroke={c} strokeWidth="2.2"/><circle r="7" fill="var(--symbol-bg)" stroke={c} strokeWidth="2.2"/></>;if(type==='manual-ball')return <>{ball}<path d="M0-7V-23M-9-23H9" {...line}/></>;if(type==='pneumatic-ball')return <>{ball}<path d="M0-7V-31" {...line}/><circle cy="-34" r="3" fill="var(--symbol-bg)" stroke={c} strokeWidth="2"/></>;if(type==='solenoid')return <><path d="M-28-13L0 0-28 13ZM28-13L0 0 28 13Z" {...line} fill={state==='closed'?c:'none'}/><path d="M0 0V-19" {...line}/><rect x="-10" y="-35" width="20" height="16" {...line}/><text x="0" y="-23" textAnchor="middle" fill={c} fontSize="10" fontWeight="800">S</text></>;if(type==='servo-ball')return <>{ball}<path d="M0-7V-20" {...line}/><rect x="-10" y="-36" width="20" height="16" {...line}/><text x="0" y="-24" textAnchor="middle" fill={c} fontSize="10" fontWeight="800">S</text></>;if(type==='burst-disk')return <><path d="M-30 0H-8M8 0H30M-8-16Q8 0-8 16M8-16Q-8 0 8 16" {...line}/></>;if(type==='relief-valve')return <><path d="M0 30V8M10 0H30M-10 8H10M-9 7L0-5L9 7ZM0-5V-14M0-14l-6-4 12-4-12-4 12-4M-8-34H8" {...line}/></>;if(type==='regulator')return <><path d="M-30-13L-7 0-30 13ZM30-13L7 0 30 13Z" {...line} fill={state==='closed'?c:'none'}/><circle r="7" {...line}/><path d="M0-7V-14l-5-3 10-4-10-4 10-4M-8-33H8" {...line}/></>;if(type==='check-valve')return <><path d="M-30 0H-12M-12-14L8 0-12 14ZM10-15V15M10 0H30" {...line}/></>;if(type==='gauge')return <><circle r="18" fill="var(--symbol-bg)" stroke={c} strokeWidth="2.2"/><path d="M0 18V30M-6 6L5-6M5-6l5 2" {...line}/></>;if(type==='transducer'||type==='thermocouple')return <><circle r="18" fill="var(--symbol-bg)" stroke={c} strokeWidth="2.2"/><text y="4" textAnchor="middle" fill={c} fontSize="10" fontWeight="800">{type==='transducer'?'PT':'TC'}</text><path d="M0 18V30M0-18V-28" {...line}/></>;if(type==='load-cell')return <><rect x="-20" y="-14" width="40" height="28" rx="5" fill="var(--symbol-bg)" stroke={c} strokeWidth="2.2"/><text y="4" textAnchor="middle" fill={c} fontSize="10" fontWeight="800">LC</text><path d="M0 14V28M0-14V-27M-5-22L0-27 5-22" {...line}/></>;if(type==='tee')return detail==='assembly'?<><path d="M-24 0H24M0 0V24" stroke="#b7c2c8" strokeWidth="8"/><path d="M-24 0H24M0 0V24" stroke="#4e5c65" strokeWidth="3"/></>:<><path d="M-22 0H22M0 0V22" {...line}/><circle r="4" fill={c}/></>;if(type==='cross')return detail==='assembly'?<><path d="M-24 0H24M0-24V24" stroke="#b7c2c8" strokeWidth="8"/><path d="M-24 0H24M0-24V24" stroke="#4e5c65" strokeWidth="3"/></>:<><path d="M-22 0H22M0-22V22" {...line}/><circle r="4" fill={c}/></>;if(type==='adapter')return <><path d="M-28-10H-8L8-16H28V16H8L-8 10H-28Z" fill={detail==='assembly'?'#8f9ba2':'none'} stroke={c} strokeWidth="2"/></>;if(type==='tube')return detail==='assembly'?<><path d="M-32 0H32" stroke="#b7c2c8" strokeWidth="10"/><path d="M-32 0H32" stroke="#4e5c65" strokeWidth="3"/></>:<path d="M-32 0H32" {...line}/>;if(type==='flex-hose')return <path d="M-30 0c6-18 12 18 18 0s12 18 18 0 12 18 18 0 12 18 18 0" {...line}/>;return null}
function CustomGlyph({symbol,c='#dce7ef',filledTriangles=false,active=true}:{symbol:CustomSymbol;c?:string;filledTriangles?:boolean;active?:boolean}){c=appearanceColor(symbol.appearance,active,c);return <g transform="translate(-42 -28) scale(.2)">{symbol.image&&<image href={symbol.image} x="0" y="0" width="420" height="280" preserveAspectRatio="xMidYMid meet"/>}{symbol.elements.filter(mark=>shapeVisible(mark,active)).map(mark=><WorkshopGlyph key={mark.id} mark={symbol.behavior?.kind==='electrical'&&mark.shadeOnClosed===undefined?{...mark,shadeOnClosed:false}:mark} c={c} filledTriangles={filledTriangles}/>)}</g>}
function WorkshopGlyph({mark:s,c,filledTriangles=false}:{mark:WorkshopElement;c:string;filledTriangles?:boolean}){const x=Math.min(s.x1,s.x2),y=Math.min(s.y1,s.y2),w=Math.abs(s.x2-s.x1),h=Math.abs(s.y2-s.y1),points=s.type==='triangle'?(s.points?.length===3?s.points:[{x:x+w/2,y},{x:x+w,y:y+h},{x,y:y+h}]):[],curve=s.type==='curve'?(s.points?.length===3?s.points:[{x:s.x1,y:s.y1},{x:(s.x1+s.x2)/2,y:(s.y1+s.y2)/2},{x:s.x2,y:s.y2}]):[],geometry=points.length?points:curve,xs=geometry.map(q=>q.x),ys=geometry.map(q=>q.y),cx=geometry.length?(Math.min(...xs)+Math.max(...xs))/2:(s.x1+s.x2)/2,cy=geometry.length?(Math.min(...ys)+Math.max(...ys))/2:(s.y1+s.y2)/2,isShadedOnClosed=filledTriangles&&(s.shadeOnClosed===true||(s.shadeOnClosed!==false&&s.type==='triangle')),fill=isShadedOnClosed?c:(s.fill==='accent'?c:s.fill==='solid'?'var(--symbol-bg)':'none'),p={fill,stroke:c,strokeWidth:15,strokeLinecap:'square' as const,strokeLinejoin:'miter' as const},shape=s.type==='line'?<line x1={s.x1} y1={s.y1} x2={s.x2} y2={s.y2} {...p} fill="none"/>:s.type==='curve'?<path d={`M${curve[0].x} ${curve[0].y} Q${curve[1].x} ${curve[1].y} ${curve[2].x} ${curve[2].y}`} {...p} fill="none"/>:s.type==='circle'?<ellipse cx={cx} cy={cy} rx={w/2} ry={h/2} {...p}/>:s.type==='arc'?<path d={`M${x} ${y+h} A${w/2} ${h} 0 0 1 ${x+w} ${y+h} L${x} ${y+h} Z`} {...p}/>:s.type==='rect'?<rect x={x} y={y} width={w} height={h} {...p}/>:s.type==='triangle'?<polygon points={points.map(q=>`${q.x},${q.y}`).join(' ')} {...p}/>:<text x={s.x1} y={s.y1} fill={c} fontSize={s.fontSize??16} fontWeight="700">{s.text}</text>;return <g transform={`rotate(${s.rotation??0} ${cx} ${cy})`}>{shape}</g>}

function VentIndicator({n,edges,nodes,c}:{n:Node;edges:Edge[];nodes:Node[];c:string}){const[,ry]=radius(n),spread=Math.max(24,ry*.85),offsets=n.symbolType==='tca'?Array.from({length:6},(_,i)=>-spread+i*(spread*2/5)):[0],length=n.symbolType==='tca'?34:22,head=length-9;return <g transform={ventTransform(n,edges,nodes)} pointerEvents="none">{offsets.map(offset=><path key={offset} d={`M0 ${offset}H${length}M${head} ${offset-7}L${length} ${offset} ${head} ${offset+7}`} fill="none" stroke={c} strokeWidth="3"/>)}</g>}
function AsiExhaustArrow({n,edges,nodes,c,ventColor}:{n:Node;edges:Edge[];nodes:Node[];c:string;ventColor?:string}){const byId=new Map(nodes.map(node=>[node.id,node])),edge=edges.find(e=>(e.from===n.id&&byId.get(e.to??'')?.symbolType==='tca')||(e.to===n.id&&byId.get(e.from??'')?.symbolType==='tca'))??edges.find(e=>(e.from===n.id&&!e.to&&!!e.end)||(e.to===n.id&&!e.from&&!!e.start));if(!edge)return null;const route=edgeRoute(edge,nodes),fromAsi=edge.from===n.id,tip=fromAsi?route.at(-1)!:route[0],inside=fromAsi?route.at(-2)!:route[1],local=rotatePoint(tip,n,-(n.rotation??0)),angle=Math.atan2(tip.y-inside.y,tip.x-inside.x)*180/Math.PI-(n.rotation??0),flow=trace(nodes,edges,false),fluid=flow.edgeFluids.get(edge.id)??n.fluid??'GN2',stroke=ventColor??(c==='#495a64'?'#495a64':actuatorEdges(nodes,edges).has(edge.id)?'#b3dfa5':flow.activeEdges.has(edge.id)?(colors[fluid]||'#789'):'#617069');return <path transform={`translate(${local.x-n.x} ${local.y-n.y}) rotate(${angle})`} d="M-11-8L0 0-11 8" fill="none" stroke={stroke} strokeWidth="3" opacity="1" pointerEvents="none"/>}
type VisualBounds={x1:number,y1:number,x2:number,y2:number};
const STANDARD_BOUNDS:Partial<Record<string,VisualBounds>>={
 'manual-ball':{x1:-30,y1:-23,x2:30,y2:14},
 'pneumatic-ball':{x1:-30,y1:-37,x2:30,y2:14},
 'solenoid':{x1:-28,y1:-35,x2:28,y2:13},
 'servo-ball':{x1:-30,y1:-36,x2:30,y2:14},
 'burst-disk':{x1:-30,y1:-16,x2:30,y2:16},
 'relief-valve':{x1:-10,y1:-34,x2:30,y2:30},
 'regulator':{x1:-30,y1:-33,x2:30,y2:13},
 'check-valve':{x1:-30,y1:-15,x2:30,y2:15},
 'gauge':{x1:-18,y1:-18,x2:18,y2:30},
 'transducer':{x1:-18,y1:-28,x2:18,y2:30},
 'thermocouple':{x1:-18,y1:-28,x2:18,y2:30},
 'load-cell':{x1:-20,y1:-27,x2:20,y2:28},
 'tee':{x1:-28,y1:-4,x2:28,y2:28},
 'cross':{x1:-28,y1:-28,x2:28,y2:28},
 'adapter':{x1:-28,y1:-16,x2:28,y2:16},
 'tube':{x1:-32,y1:-5,x2:32,y2:5},
 'flex-hose':{x1:-30,y1:-18,x2:42,y2:18},
};
function symbolVisualBounds(symbol:CustomSymbol):VisualBounds{
 let x1=Infinity,y1=Infinity,x2=-Infinity,y2=-Infinity;
 const add=(ax1:number,ay1:number,ax2:number,ay2:number)=>{x1=Math.min(x1,ax1);y1=Math.min(y1,ay1);x2=Math.max(x2,ax2);y2=Math.max(y2,ay2)};
 if(symbol.image)add(0,0,420,280);
 for(const s of symbol.elements){
  const x=Math.min(s.x1,s.x2),y=Math.min(s.y1,s.y2),w=Math.abs(s.x2-s.x1),h=Math.abs(s.y2-s.y1);
  let bx1=x,by1=y,bx2=x+w,by2=y+h;
  if((s.type==='triangle'||s.type==='curve')&&s.points?.length===3){const xs=s.points.map(p=>p.x),ys=s.points.map(p=>p.y);bx1=Math.min(...xs);by1=Math.min(...ys);bx2=Math.max(...xs);by2=Math.max(...ys)}
  if(s.type==='text'){const fs=s.fontSize??16;bx1=s.x1;by1=s.y1-fs;bx2=s.x1+Math.max(6,(s.text??'').length)*fs*.62;by2=s.y1+fs*.25}
  else{bx1-=7.5;by1-=7.5;bx2+=7.5;by2+=7.5}
  const rot=(s.rotation??0)*Math.PI/180;
  if(rot){const cx=(bx1+bx2)/2,cy=(by1+by2)/2,cos=Math.cos(rot),sin=Math.sin(rot);let rx1=Infinity,ry1=Infinity,rx2=-Infinity,ry2=-Infinity;for(const[px,py]of[[bx1,by1],[bx2,by1],[bx1,by2],[bx2,by2]]){const dx=px-cx,dy=py-cy,qx=cx+dx*cos-dy*sin,qy=cy+dx*sin+dy*cos;rx1=Math.min(rx1,qx);ry1=Math.min(ry1,qy);rx2=Math.max(rx2,qx);ry2=Math.max(ry2,qy)}bx1=rx1;by1=ry1;bx2=rx2;by2=ry2}
  add(bx1,by1,bx2,by2);
 }
 if(!isFinite(x1))return{x1:-42,y1:-28,x2:42,y2:28};
 return{x1:x1*.2-42,y1:y1*.2-28,x2:x2*.2-42,y2:y2*.2-28};
}
function nodeVisualBounds(n:Node,custom?:CustomSymbol,override?:CustomSymbol):VisualBounds{
 const[rx,ry]=radius(n);
 let b:VisualBounds;
 if(n.kind==='tank')b={x1:-rx,y1:-ry,x2:rx,y2:ry};
 else if(n.symbolType==='continuation')b={x1:-11,y1:-11,x2:11,y2:11};
 else if(override)b=symbolVisualBounds(override);
 else if(n.customId&&custom)b=symbolVisualBounds(custom);
 else if(n.kind==='ambient')b={x1:-25,y1:-21,x2:20,y2:11};
 else b=STANDARD_BOUNDS[n.symbolType??'']??{x1:-rx,y1:-ry,x2:rx,y2:ry};
 if(n.customId&&custom&&override){const cb=symbolVisualBounds(custom);b={x1:Math.min(b.x1,cb.x1),y1:Math.min(b.y1,cb.y1),x2:Math.max(b.x2,cb.x2),y2:Math.max(b.y2,cb.y2)}}
 for(const{p}of portsFor({...n,x:0,y:0,rotation:0})){b={x1:Math.min(b.x1,p.x),y1:Math.min(b.y1,p.y),x2:Math.max(b.x2,p.x),y2:Math.max(b.y2,p.y)}}
 return b;
}
function FittingVent({n,edges,update}:{n:Node;edges:Edge[];update:(p:Partial<Node>)=>void}){
 const count=edges.filter(e=>e.from===n.id||e.to===n.id).length
 const capacity=n.kind==='junction'||n.symbolType==='tee'||n.symbolType==='cross'?4:2
 const full=count>=capacity
 return <>
  <label style={{display:'flex',alignItems:'center',gap:8}}>
   <input type="checkbox" style={{width:16,height:16,margin:0}} checked={!!n.ventsToAmbient} disabled={full&&!n.ventsToAmbient} onChange={e=>update({ventsToAmbient:e.target.checked})}/>
   Vents to ambient
  </label>
  {full?<p>{n.ventsToAmbient?'Vent conflicts with a connected port. Disconnect a pipe or clear the vent.':'All openings are connected.'}</p>:
   n.ventsToAmbient&&<p>Always open to atmosphere. Use a separate valve for a switchable vent.</p>}
 </>
}
function JunctionOpenings({n,edges,nodes,c}:{n:Node;edges:Edge[];nodes:Node[];c:string}){
 const attached=edges.filter(e=>e.from===n.id||e.to===n.id)
 const capacity=junctionType(n,edges)==='cross'?4:3
 const unused=Math.max(0,capacity-attached.length-Number(!!n.ventsToAmbient))
 const occupied=new Set<string>()
 for(const edge of attached){
  const route=edgeRoute(edge,nodes)
  if(edge.to===n.id)route.reverse()
  const p=route.find(p=>Math.hypot(p.x-n.x,p.y-n.y)>.01)
  if(!p)continue
  const dx=p.x-n.x,dy=p.y-n.y
  occupied.add(Math.abs(dx)>=Math.abs(dy)?dx<0?'left':'right':dy<0?'top':'bottom')
 }
 if(n.ventsToAmbient)occupied.add(ventOutlet(n,edges,nodes))
 const dirs=[['right',1,0],['left',-1,0],['bottom',0,1],['top',0,-1]] as const
 return <g data-open-junction="" stroke={c} strokeWidth="2.2">{dirs.filter(([side])=>!occupied.has(side)).slice(0,unused).map(([side,x,y])=><line key={side} x1={x*4} y1={y*4} x2={x*19} y2={y*19}/>)}</g>
}
function junctionType(n:Node,edges:Edge[]){
 const count=edges.filter(e=>e.from===n.id||e.to===n.id).length+Number(!!n.ventsToAmbient)
 return n.pressureTap?'tap':n.symbolType==='cross'||count>=4?'cross':'tee'
}
function Symbol({edges=[],networkNodes=[],n,pressureLabel,selected,energized=true,ventColor,connecting,connectMode,onDown,onClick,onPortDown,onLabelDown,label,detail,custom,override,onLabelDoubleClick}:{edges?:Edge[];networkNodes?:Node[];n:Node;pressureLabel:PressureLabelUnit;selected:boolean;energized?:boolean;ventColor?:string;connecting:boolean;connectMode?:boolean;onDown:(e:React.PointerEvent)=>void;onClick:(e:React.MouseEvent)=>void;onPortDown:(port:PortName,e:React.PointerEvent<SVGElement>)=>void;onLabelDown:(e:React.PointerEvent<SVGTextElement>)=>void;onLabelDoubleClick?:(n:Node,e:React.MouseEvent)=>void;label:{x:number;y:number;anchor:'start'|'middle'|'end'};detail:'schematic'|'assembly';custom?:CustomSymbol;override?:CustomSymbol}){const isLoadCell=n.symbolType==='load-cell',base=isLoadCell?'#a7b1bf':(colors[n.fluid||'']||'#a7b1bf'),c=energized?base:'var(--inactive-symbol,'+(isLoadCell?'#a7b1bf':'#65736f')+')',opacity=energized||n.kind==='electrical'?1:'var(--inactive-symbol-opacity,'+(isLoadCell?'1':'.42')+')',[tankRx,tankRy]=radius(n),tankCap=Math.min(18,Math.max(12,tankRy*.2)),vb=nodeVisualBounds(n,custom,override),vPad=8;if(n.kind==='junction'||n.symbolType==='tee'||n.symbolType==='cross')return <g data-junction={junctionType(n,edges)} transform={`translate(${n.x} ${n.y})`} onClick={onClick} onPointerDown={onDown} aria-label="Pipe junction" style={{cursor:'move'}}><circle r={11} fill="transparent"/>{(selected||connecting)&&<circle r={10} fill="none" stroke="#55d7ff" strokeWidth="2" pointerEvents="none"/>} {n.ventsToAmbient&&<g aria-label="Ambient vent" transform={`rotate(${n.rotation??0})`}><VentIndicator n={n} edges={edges} nodes={networkNodes} c={ventColor??c}/></g>}
 {detail==='assembly'&&!n.pressureTap&&<g pointerEvents="none">
  <JunctionOpenings n={n} edges={edges} nodes={networkNodes} c={c}/>
  <circle r="4" fill={c} stroke="var(--symbol-bg)" strokeWidth="2"/>
  {n.tag&&<text x="12" y="-13" fontSize="11" fill="var(--symbol-text)">{n.tag}</text>}
 </g>}
 {(detail!=='assembly'||n.pressureTap)&&<circle r={detail==='assembly'?7:4} fill={detail==='assembly'?'#9da8ae':c} stroke="var(--symbol-bg)" strokeWidth="2" pointerEvents="none"/>}{selected&&!connectMode&&(['left','right','top','bottom'] as PortName[]).map(port=><circle key={port} aria-label={`Start pipe ${port}`} cx={port==='left'?-18:port==='right'?18:0} cy={port==='top'?-18:port==='bottom'?18:0} r={5} fill="#55d7ff" stroke="var(--symbol-bg)" strokeWidth="1.5" style={{cursor:'crosshair'}} onPointerDown={e=>onPortDown(port,e)} onClick={e=>e.stopPropagation()}/>)}</g>;return <g transform={`translate(${n.x} ${n.y})`} onPointerDown={onDown} onClick={onClick} className="symbol" data-energized={energized} opacity={opacity} aria-label={`${n.tag} ${n.kind}`}><rect x={vb.x1-vPad} y={vb.y1-vPad} width={vb.x2-vb.x1+vPad*2} height={vb.y2-vb.y1+vPad*2} fill="transparent" style={{pointerEvents:connectMode?"none":"all"}}/><g transform={`rotate(${n.rotation??0})`}>
 {selected&&<rect className="selected-hitbox" x={vb.x1-vPad} y={vb.y1-vPad} width={vb.x2-vb.x1+vPad*2} height={vb.y2-vb.y1+vPad*2} rx="12" fill="transparent" pointerEvents="all" stroke="#52d4ff" strokeWidth="2" strokeDasharray="5 4"/>}
 <g transform={n.adapterFlipped?'rotate(180)':undefined}>{n.kind==='tank'?<><path d={`M${-tankRx} ${-tankRy+tankCap}V${tankRy-tankCap}Q${-tankRx} ${tankRy} 0 ${tankRy}Q${tankRx} ${tankRy} ${tankRx} ${tankRy-tankCap}V${-tankRy+tankCap}`} fill={`color-mix(in srgb, ${c} 18%, var(--symbol-bg))`} stroke={c} strokeWidth="2.8"/><ellipse cy={-tankRy+tankCap} rx={tankRx} ry={tankCap} fill={`color-mix(in srgb, ${c} 18%, var(--symbol-bg))`} stroke={c} strokeWidth="2.8"/></>:n.symbolType==='continuation'?<><circle r="11" fill="var(--symbol-bg)" stroke={c} strokeWidth="2.5"/><text y="4" textAnchor="middle" fill="var(--symbol-text)" fontSize="10" fontWeight="900">{n.tag}</text></>:n.customId?null:override?<CustomGlyph symbol={override} c={n.kind==='ambient'?ventColor??c:c} active={n.state!=='closed'} filledTriangles={(n.kind==='valve'||n.kind==='regulator')&&n.state==='closed'}/>:!['ambient','custom'].includes(n.kind)?<StandardGlyph type={n.symbolType??'manual-ball'} c={c} state={n.state} detail={detail}/>:null}</g>
 {n.kind==='tank'&&<><text y={Math.min(48,tankRy-10)} textAnchor="middle" fill={c} fontSize="8" fontWeight="900" letterSpacing="1">{n.tankRole==='source'||n.boundary==='supply'?'FILLED SOURCE':'RUN / RECEIVER'}</text><text y="-20" textAnchor="middle" fill="var(--symbol-text)" fontSize="13" fontWeight="800">{n.tag}</text><text y="-3" textAnchor="middle" fill="var(--symbol-text-dim)" fontSize="11" fontWeight="700">{n.volume??'—'} LITERS</text><text y="14" textAnchor="middle" fill="var(--symbol-text-dim)" fontSize="10" fontWeight="700">MEOP {n.meop??'—'} {pressureLabelFor(n,pressureLabel).toUpperCase()}</text><text y="31" textAnchor="middle" fill="var(--symbol-text-dim)" fontSize="10" fontWeight="700">MAWP {n.mawp??'—'} {pressureLabelFor(n,pressureLabel).toUpperCase()}</text></>}
 {n.customId&&custom&&<CustomGlyph symbol={custom} c={c} active={n.state!=='closed'} filledTriangles={n.state==='closed'}/>}
 {n.kind==='ambient'&&!override&&<><path d="M-25 0H18M8-11L20 0 8 11" fill="none" stroke={ventColor??c} strokeWidth="3"/><text y="-12" textAnchor="middle" fill={c} fontSize="9" fontWeight="800">ATM</text></>}
 {n.ventsToAmbient&&(n.symbolType==='asi'?<AsiExhaustArrow n={n} edges={edges} nodes={networkNodes} c={detail==='assembly'?'#495a64':energized?c:'#617069'} ventColor={ventColor}/>:<VentIndicator n={n} edges={edges} nodes={networkNodes} c={ventColor??c}/>)}
 {connecting&&hasFreeformPerimeterPorts(n)&&<rect className="border-connection-target" x={vb.x1-vPad} y={vb.y1-vPad} width={vb.x2-vb.x1+vPad*2} height={vb.y2-vb.y1+vPad*2} rx="12" fill="transparent" pointerEvents="all" onPointerDown={e=>{const svg=e.currentTarget.ownerSVGElement;if(svg)onPortDown(borderPort(n,svgPoint(svg,e.clientX,e.clientY)),e)}}/>}
 {(selected||connecting)&&portsFor({...n,x:0,y:0,rotation:0}).map(({port,p})=><circle key={port} data-port={port} className="port fitting-port" cx={p.x} cy={p.y} r={n.symbolType==='tee'||n.symbolType==='cross'?5:7} onPointerDown={e=>onPortDown(port,e)}/>)}</g>{n.kind!=='tank'&&n.symbolType!=='continuation'&&!(detail==='schematic'&&n.kind==='fitting')&&<text x={label.x+(n.labelX??0)} y={label.y+(n.labelY??0)} textAnchor={label.anchor} fill="var(--symbol-text)" fontSize="12" fontWeight="700" style={{cursor:'move',pointerEvents:'auto',paintOrder:'stroke',stroke:'var(--symbol-bg)',strokeWidth:3}} onPointerDown={onLabelDown} onDoubleClick={(e)=>{e.stopPropagation();onLabelDoubleClick?.(n,e)}}>{n.tag}</text>}</g>}

function ventOutlet(n:Node,edges:Edge[],nodes:Node[]){
 if(n.kind==='junction'||n.kind==='fitting'){
  const occupied=new Set<PortName>()
  for(const edge of edges){
   if(edge.from!==n.id&&edge.to!==n.id)continue
   const route=edgeRoute(edge,nodes)
   if(edge.to===n.id)route.reverse()
   const near=route.find(p=>Math.hypot(p.x-n.x,p.y-n.y)>0.01)
   if(!near)continue
   const local=rotatePoint(near,n,-(n.rotation??0)),dx=local.x-n.x,dy=local.y-n.y
   occupied.add(Math.abs(dx)>=Math.abs(dy)?dx<0?'left':'right':dy<0?'top':'bottom')
  }
  const sides:PortName[]=['right','left','bottom','top']
  return sides.find(side=>!occupied.has(side))??'right'
 }
 if(n.symbolType==='relief-valve'&&n.crackingPressure!==undefined)return 'right';
 const edge=edges.find(e=>(e.from===n.id&&e.fromPort!=='actuator')||(e.to===n.id&&e.toPort!=='actuator'));
 let inlet=portSide(edge?(edge.from===n.id?edge.fromPort:edge.toPort):undefined);
 if(edge&&!inlet){const route=edgeRoute(edge,nodes),near=edge.from===n.id?route[1]:route[route.length-2],local=rotatePoint(near,n,-(n.rotation??0)),dx=local.x-n.x,dy=local.y-n.y;inlet=Math.abs(dx)>=Math.abs(dy)?(dx<0?'left':'right'):(dy<0?'top':'bottom')}
 return inlet==='right'?'left':inlet==='top'?'bottom':inlet==='bottom'?'top':'right' as PortName;
}
function ventRoute(n:Node,edges:Edge[],nodes:Node[]){const outlet=ventOutlet(n,edges,nodes),start=portPoint(n,outlet),angle=outlet==='left'?Math.PI:outlet==='top'?-Math.PI/2:outlet==='bottom'?Math.PI/2:0;return[start,{x:start.x+30*Math.cos(angle),y:start.y+30*Math.sin(angle)}]}
function ventTransform(n:Node,edges:Edge[],nodes:Node[]){
 const outlet=ventOutlet(n,edges,nodes),p=portPoint({...n,x:0,y:0,rotation:0},outlet),angle=outlet==='left'?180:outlet==='top'?-90:outlet==='bottom'?90:0;
 return `translate(${p.x} ${p.y}) rotate(${angle})`;
}
function ventingReceiverTanks(nodes:Node[],edges:Edge[]){
 const byId=new Map(nodes.map(n=>[n.id,n])),adj=new Map<string,string[]>();
 for(const edge of edges){if(!edge.from||!edge.to||edge.fromPort==='actuator'||edge.toPort==='actuator')continue;adj.set(edge.from,[...(adj.get(edge.from)??[]),edge.to]);adj.set(edge.to,[...(adj.get(edge.to)??[]),edge.from])}
 // The playback timer assumes an always-open route to zero gauge pressure.
 const venting=new Set<string>();
 for(const tank of nodes.filter(n=>n.kind==='tank'&&n.tankRole!=='source'&&n.boundary!=='supply'&&(n.pressure??0)>0)){const queue=[tank.id],seen=new Set<string>();while(queue.length){const id=queue.shift()!;if(seen.has(id))continue;seen.add(id);const node=byId.get(id);if(!node||node.symbolType==='relief-valve')continue;if(id!==tank.id&&(node.kind==='valve'&&node.state!=='open'||node.kind==='regulator'&&!(node.pressure!>0)))continue;if(ventsToAmbient(node)){venting.add(tank.id);break}for(const other of adj.get(id)??[])queue.push(other)}}
 return venting;
}
function roughSopPressures(nodes:Node[],edges:Edge[]){
 const result=new Map<string,number>(),byId=new Map(nodes.map(n=>[n.id,n])),queue=nodes.filter(n=>n.kind==='tank'&&(n.tankRole==='source'||n.boundary==='supply'||n.transientSource)&&n.pressure!==undefined).map(n=>({id:n.id,p:n.pressure!}));
 const flow=trace(nodes,edges,true),visited=new Map<string,number>();let budget=Math.max(1,nodes.length*edges.length*4);
 while(queue.length&&budget-->0){queue.sort((a,b)=>b.p-a.p);const {id,p}=queue.shift()!,n=byId.get(id);if(!n||p<=(visited.get(id)??-1))continue;visited.set(id,p);const outlet=n.kind==='regulator'?Math.min(p,Math.max(0,n.pressure??0)):p;result.set(id,outlet);if((ventsToAmbient(n)&&n.kind!=='junction'&&n.kind!=='fitting')||n.symbolType==='relief-valve'||n.kind==='valve'&&n.state!=='open'||n.kind==='regulator'&&!(outlet>0))continue;
 // Follow the source-derived direction, not drawing order or unrotated port names.
 for(const e of edges){if(e.fromPort==='actuator'||e.toPort==='actuator')continue;const direction=flow.edgeDirections.get(e.id),other=direction===1&&e.from===id?e.to:direction===-1&&e.to===id?e.from:undefined;if(!other||!flow.activeEdges.has(e.id)||!flow.activeNodes.has(other))continue;queue.push({id:other,p:outlet})}}
 return result;
}
function sopPressureLabels(nodes:Node[],edges:Edge[]){
 const occupied:{x:number;y:number;w:number;h:number}[]=[],result=new Map<string,Point>();
 for(const n of nodes){const [rx,ry]=radius(n),vertical=Math.abs(n.rotation??0)%180===90;occupied.push({x:n.x-(vertical?ry:rx)-5,y:n.y-(vertical?rx:ry)-5,w:2*(vertical?ry:rx)+10,h:2*(vertical?rx:ry)+10});
  const label=autoLabelPosition(n,nodes,edges),w=n.tag.length*8+12,x=n.x+label.x+(n.labelX??0),y=n.y+label.y+(n.labelY??0);if(n.kind!=='tank')occupied.push({x:x-(label.anchor==='middle'?w/2:label.anchor==='end'?w:0),y:y-14,w,h:20});
 }
 const overlaps=(a:{x:number;y:number;w:number;h:number})=>occupied.some(b=>a.x<b.x+b.w&&a.x+a.w>b.x&&a.y<b.y+b.h&&a.y+a.h>b.y);
 for(const n of nodes.filter(n=>isPressureInstrument(n)||n.symbolType==='relief-valve')){const [rx,ry]=radius(n),label=autoLabelPosition(n,nodes,edges),candidates:Point[]=[];
  for(let offset=0;offset<800;offset+=20){candidates.push({x:n.x+label.x+(n.labelX??0)+(label.anchor==='end'?-56:label.anchor==='start'?56:0),y:n.y+label.y+(n.labelY??0)+22+offset},{x:n.x+rx+74+offset,y:n.y+5},{x:n.x-rx-74-offset,y:n.y+5},{x:n.x,y:n.y+ry+48+offset})}
  const p=candidates.find(p=>p.x>=58&&p.y>=18&&!overlaps({x:p.x-56,y:p.y-12,w:112,h:18}))??candidates[candidates.length-1];occupied.push({x:p.x-56,y:p.y-12,w:112,h:18});result.set(n.id,p);
 }return result;
}
function SopDiagram({nodes,edges,pressureLabel,changed,playing,onPick,size,customs,overrides,baseNodes,document,index,speed}:{baseNodes:SopDiagramNode[];document:SopDocument;index:number;speed:number;nodes:SopDiagramNode[];edges:Edge[];pressureLabel:PressureLabelUnit;changed:Set<string>;playing:boolean;onPick:(id:string)=>void;size:{w:number;h:number};customs:CustomSymbol[];overrides:Partial<Record<SymbolType,CustomSymbol>>}){
 const preview=useMemo(()=>sopFluidPreview(baseNodes,edges,document,index,nodes),[baseNodes,edges,document,index,nodes]);
 const transitionKey=JSON.stringify([index,document,nodes.map(n=>[n.id,n.state,n.kind==='regulator'?n.pressure:undefined]),edges]);
 const [settledKey,setSettledKey]=useState('');
 useEffect(()=>{setSettledKey('');const timer=setTimeout(()=>setSettledKey(transitionKey),Math.max(100,speed*650));return()=>clearTimeout(timer)},[transitionKey,speed,playing]);
 const transitioning=settledKey!==transitionKey;
 const flow=transitioning?preview.initial:preview.settled,pressure=roughSopPressures(nodes,edges),pressureLabels=sopPressureLabels(nodes,edges),controlEdges=actuatorEdges(nodes,edges);
 const movement=useMemo(()=>sopMovingEdges(nodes,edges,flow,preview.retained),[nodes,edges,flow,preview.retained]);
 const venting=playing&&transitioning;
 const retainedNodes=new Map<string,string>();
 for(const edge of edges){
  const fluid=preview.retained.get(edge.id)??(venting?preview.draining.get(edge.id)?.fluid:undefined);
  if(!fluid)continue;
  if(edge.from)retainedNodes.set(edge.from,fluid);
  if(edge.to)retainedNodes.set(edge.to,fluid);
 }
 return <svg className={movement.circulation.size?'playing':undefined} width={size.w} height={size.h} viewBox={`0 0 ${size.w} ${size.h}`}>{edges.map(e=>{
  const supplied=flow.activeEdges.has(e.id),retained=preview.retained.get(e.id);
  const drain=venting&&!supplied?preview.draining.get(e.id):undefined;
  const fluid=flow.edgeFluids.get(e.id)??drain?.fluid??retained;
  const control=controlEdges.has(e.id),circulation=movement.circulation.get(e.id);
  const filling=transitioning&&index>=0&&preview.newlyFilled.has(e.id);
  const direction=drain?.direction??(control?(playing?flow.edgeDirections.get(e.id):undefined):circulation??(playing?(movement.pressure.get(e.id)??(filling?flow.edgeDirections.get(e.id):undefined)):undefined));
  const color=control&&supplied?'#b3dfa5':fluid?colors[fluid]:'var(--sop-inactive-pipe,#46534d)';
  return <path key={e.id} data-fluid-state={supplied?'supplied':drain?'draining':retained?'retained':undefined} data-circulation={circulation} className={direction?(control?'sop-control-flow':'sop-flow'):''} style={{animationDirection:direction===-1?'reverse':'normal',animationDuration:drain?'0.55s':undefined}} d={pointsPath(edgeRoute(e,nodes))} strokeDasharray={control?'10 4 2 4':undefined} fill="none" stroke={color} strokeWidth="3"/>;
 })}{nodes.map(n=>{
  const outlet=n.ventsToAmbient||n.kind==='ambient';
  const activeVent=preview.openVents.has(n.id)||movement.suppliedVents.has(n.id)||venting&&preview.drainingVents.has(n.id);
  const ventColor=outlet?(activeVent?'#75c96b':'var(--sop-inactive-pipe,#46534d)'):undefined;
  return <g key={n.id}>{changed.has(n.id)&&<circle cx={n.x} cy={n.y} r={Math.max(...radius(n))+12} fill="var(--sop-change-fill,#ffe18c18)" stroke="var(--sop-change,#ffe18c)" strokeWidth="2"/>}<Symbol pressureLabel={pressureLabel} networkNodes={nodes} edges={edges} n={{...n,fluid:flow.nodeFluids.get(n.id)??retainedNodes.get(n.id)??n.fluid}} ventColor={ventColor} selected={false} connecting={false} energized={activeVent||flow.activeNodes.has(n.id)||retainedNodes.has(n.id)} detail="schematic" label={autoLabelPosition(n,nodes,edges)} custom={customs.find(s=>s.id===n.customId)} override={n.symbolType?overrides[n.symbolType]??editableBuiltIns[n.symbolType]:undefined} onDown={()=>{}} onClick={()=>onPick(n.id)} onPortDown={()=>{}} onLabelDown={()=>{}}/>{(n.symbolType==='relief-valve'||isPressureInstrument(n)&&pressure.has(n.id))&&<text x={pressureLabels.get(n.id)?.x} y={pressureLabels.get(n.id)?.y} textAnchor="middle" fill="var(--sop-pressure,#ffc979)" fontSize="10" style={{paintOrder:'stroke',stroke:'var(--sop-canvas,#0a1219)',strokeWidth:4,pointerEvents:'none'}}>{n.symbolType==='relief-valve'?(n.crackingPressure===undefined?'Cracking pressure unset':reliefOpens(n.crackingPressure,flow.reliefInlets.get(n.id))?(n.ventsToAmbient?'Venting':'Open'):`Closed · ${n.crackingPressure} ${pressureLabelFor(n,pressureLabel)}`):`≈ ${Math.round(pressure.get(n.id)!)} ${pressureLabelFor(n,pressureLabel)}`}</text>}</g>
 })}<ActuatorMarkers nodes={nodes} edges={edges}/></svg>
}
export default function App(){
 const publicOnly=isPublicMode()
 const [sop,setSop]=useState<SopDocument>(emptySop)
 const [pressureLabel,setPressureLabel]=useState<PressureLabelUnit>(()=>{try{return localStorage.getItem('propflow-pressure-label')==='psia'?'psia':'psig'}catch{return 'psig'}})
 const changePressureLabel=(unit:PressureLabelUnit)=>{
  setPressureLabel(unit);
  try{localStorage.setItem('propflow-pressure-label',unit)}catch{}
 };
  const [panelCollapsed,setPanelCollapsed]=useState(false);
  const [editingTag,setEditingTag]=useState<{id:string;x:number;y:number;tag:string}|null>(null);

const [nodes,setNodes]=useState<Node[]>([])
  const [projectParts,setProjectParts]=useState<Part[]>([])
  const [inventory,setInventory]=useState<InventorySnapshot|null>(null)
  const [inventoryError,setInventoryError]=useState('')
  const [showInventory,setShowInventory]=useState(false)
  const [showPhysicalStock,setShowPhysicalStock]=useState(false)
  const [showBOM,setShowBOM]=useState(false)
  const [partDialog,setPartDialog]=useState<{part:Part|null;prefill?:Pick<Part,'name'|'supplier'|'partNumber'>;linkNodeId?:string;linkLinePart?:{edgeId:string;itemId:string};returnToSelector?:boolean}|null>(null)
  const [showPartSelector,setShowPartSelector]=useState(false),[edges,setEdges]=useState<Edge[]>([]),[shapes,setShapes]=useState<Shape[]>([]),[selected,setSelected]=useState(''),[selectedIds,setSelectedIds]=useState<string[]>([]),[selectedEdge,setSelectedEdge]=useState<string|null>(null),[selectedShape,setSelectedShape]=useState<string|null>(null),[selectionBox,setSelectionBox]=useState<{x1:number;y1:number;x2:number;y2:number}|null>(null),[canvasSize,setCanvasSize]=useState({w:850,h:580}),[zoom,setZoom]=useState(1),[view,setView]=useState<View>('diagram'),[detail,setDetail]=useState<'schematic'|'assembly'>('schematic'),[sideTab,setSideTab]=useState<'inspector'|'simulation'>('inspector'),[previewStepId,setPreviewStepId]=useState<string|null>(null),[ladderStep,setLadderStep]=useState(-2),[saved,setSaved]=useState(true),[query,setQuery]=useState(''),[workshopTarget,setWorkshopTarget]=useState<{type?:SymbolType;customId?:string}|null>(null),[customSymbols,setCustomSymbols]=useState<CustomSymbol[]>([]),[symbolOverrides,setSymbolOverrides]=useState<Partial<Record<SymbolType,CustomSymbol>>>({}),[tool,setTool]=useState<Tool>('select'),[connectStart,setConnectStart]=useState<string|null>(null),[guideY,setGuideY]=useState<number|null>(null),[guideX,setGuideX]=useState<number|null>(null),[snapTarget,setSnapTarget]=useState<{nodeId:string;port:PortName}|null>(null),[bisectGap]=useState(50),[bisectPreview,setBisectPreview]=useState<{axis:'x'|'y';x:number;y:number}|null>(null),[feedbackOpen,setFeedbackOpen]=useState(false),[theme,setTheme]=useState(()=>(typeof localStorage!=='undefined'&&localStorage.getItem('propflow-theme'))||'dark')
 // Reopen the inspector when selection changes; hooks must stay in the component body.
 useEffect(()=>{if(selected||selectedIds.length){document.body.classList.remove('panel-open');setPanelCollapsed(false)}},[selected,selectedIds])
 const [failureEntry,setFailureEntry]=useState<{projectId:string;testId:string;sequenceId:string;stepId?:string}|null>(null);
 useEffect(()=>{if(view!=='failures')setFailureEntry(null)},[view]);
 const svgRef=useRef<SVGSVGElement>(null),canvasScrollRef=useRef<HTMLDivElement>(null),didDrag=useRef(false),sidebarDragging=useRef(false),[undoDepth,setUndoDepth]=useState(0),[redoDepth,setRedoDepth]=useState(0)
 const collabRef=useRef<CollabDoc|null>(null),syncHandleRef=useRef<SyncHandle|null>(null),dbSyncRef=useRef<{leave:()=>void}|null>(null),suppressBroadcast=useRef(false),suppressReactSync=useRef(false),pushGuard=useRef(false),readOnlyRef=useRef(false),cursorRef=useRef<{x:number;y:number}|null>(null),lastCursorSent=useRef(0),selectedIdsRef=useRef<string[]>([]),lastPushedRef=useRef<DocState|null>(null),explicitlyDeletedRef=useRef<Set<string>>(new Set()),pendingLocalRef=useRef(false),hydratedRef=useRef(false),lastPersistedHashRef=useRef(''),persistNowRef=useRef<()=>Promise<void>>(async()=>{})
 const [peers,setPeers]=useState<PeerPresence[]>([]),[identity,setIdentity]=useState(makeIdentity),[user,setUser]=useState<User|null>(null)
 const identityRef=useRef(identity);identityRef.current=identity
 const [hydrated,setHydrated]=useState(false),[loadError,setLoadError]=useState(''),[loadAttempt,setLoadAttempt]=useState(0),[saveError,setSaveError]=useState('')
 const [projectName,setProjectName]=useState(''),[projectNames,setProjectNames]=useState<Record<string,string>>({}),[testPlans,setTestPlans]=useState<TestPlan[]>([]),[baselineSequences,setBaselineSequences]=useState<Sequence[]>([]),[failureAnalysis,setFailureAnalysis]=useState<FailureAnalysis>(emptyFailures),[testId,setTestId]=useState('baseline'),[sequenceId,setSequenceId]=useState('baseline-sop');
 const selectionRef=useRef({testId:'baseline',sequenceId:'baseline-sop'}),namesRef=useRef(projectNames);namesRef.current=projectNames;
 const baseDiagramRef=useRef<DiagramSnapshot>({nodes:[],edges:[],shapes:[],canvasSize:{w:850,h:580},sop:emptySop(),sequences:[]});
 const planningDoc=()=>{
  const captured=captureDiagram({...baseDiagramRef.current,sequences:baselineSequences},testPlans,testId,sequenceId,{nodes,edges,shapes,canvasSize,sop});
  return {...captured.base,projectName:projectName||namesRef.current[projectId]||projectId,testPlans:captured.tests,failureAnalysis,parts:projectParts,customSymbols,symbolOverrides} as ProjectDoc;
 };
 // Selection is browser-local. Remote updates refresh the selected configuration without switching peers.
 const applyPlanning=(state:ProjectDoc,reset=false)=>{
  const base:DiagramSnapshot={nodes:state.nodes,edges:state.edges,shapes:state.shapes,canvasSize:state.canvasSize,sop:(state.sop as SopDocument)??emptySop(),sequences:state.sequences??[]};
  baseDiagramRef.current=base;setBaselineSequences(base.sequences);const tests=(state.testPlans??[]).map(test=>{const libraryCustoms=(state.customSymbols??[]) as CustomSymbol[],libraryOverrides=(state.symbolOverrides??{}) as Partial<Record<SymbolType,CustomSymbol>>;const testNodes=(test.nodes as Node[]).map(n=>{const normalized:Node={...n,fluid:n.fluid==='Fuel'?'IPA':n.fluid,fluidLocked:n.kind==='tank'?true:n.fluidLocked},drawing=n.customId?libraryCustoms.find(s=>s.id===n.customId):n.symbolType?(libraryOverrides[n.symbolType]??editableBuiltIns[n.symbolType]):undefined;return drawing?{...normalized,...symbolPortRadii(drawing)}:normalized});const ids=new Set(testNodes.map(n=>n.id));return{...test,nodes:testNodes,edges:(test.edges as Edge[]).filter(e=>(!e.from||ids.has(e.from))&&(!e.to||ids.has(e.to))).map(edge=>{const from=testNodes.find(n=>n.id===edge.from),to=testNodes.find(n=>n.id===edge.to);return{...edge,fromPort:from?.symbolType==='relief-valve'&&edge.fromPort==='bottom'?'left':edge.fromPort,toPort:to?.symbolType==='relief-valve'&&edge.toPort==='bottom'?'left':edge.toPort}})}});setTestPlans(tests);setFailureAnalysis(state.failureAnalysis??emptyFailures());setProjectName(state.projectName||namesRef.current[projectId]||projectId);if(state.projectName)setProjectNames(prev=>prev[projectId]===state.projectName?prev:{...prev,[projectId]:state.projectName!});
  const selection=reset?{testId:'baseline',sequenceId:'baseline-sop'}:selectionRef.current;const tid=tests.some(t=>t.id===selection.testId)?selection.testId:'baseline';const current=selectedDiagram(base,tests,tid,selection.sequenceId);selectionRef.current={testId:tid,sequenceId:current.selected.id};setTestId(tid);setSequenceId(current.selected.id);setNodes(current.source.nodes as Node[]);setEdges(current.source.edges as Edge[]);setShapes(current.source.shapes as Shape[]);setCanvasSize(current.source.canvasSize);setSop(current.selected.document);
 };
 const selectContext=(nextTest:string,nextSequence?:string)=>{
  const current=planningDoc();baseDiagramRef.current={...current,sop:current.sop as SopDocument,sequences:current.sequences??[]};setBaselineSequences(current.sequences??[]);setTestPlans(current.testPlans??[]);
  const next=selectedDiagram(baseDiagramRef.current,current.testPlans??[],nextTest,nextSequence??'');selectionRef.current={testId:nextTest,sequenceId:next.selected.id};setTestId(nextTest);setSequenceId(next.selected.id);setNodes(next.source.nodes as Node[]);setEdges(next.source.edges as Edge[]);setShapes(next.source.shapes as Shape[]);setCanvasSize(next.source.canvasSize);setSop(next.selected.document);setSelected('');setSelectedIds([]);setSelectedEdge(null);setSelectedShape(null);setLadderStep(-1);setConnectStart(null);setTool('select');setBisectPreview(null);setGuideX(null);setGuideY(null);
 };
 const installPlan=(plan:TestPlan,existing=planningDoc())=>{
  baseDiagramRef.current={...existing,sop:existing.sop as SopDocument,sequences:existing.sequences??[]};setBaselineSequences(existing.sequences??[]);setTestPlans([...(existing.testPlans??[]),plan]);selectionRef.current={testId:plan.id,sequenceId:plan.sequences[0].id};setTestId(plan.id);setSequenceId(plan.sequences[0].id);setNodes(plan.nodes as Node[]);setEdges(plan.edges as Edge[]);setShapes(plan.shapes as Shape[]);setCanvasSize(plan.canvasSize);setSop(plan.sequences[0].document);setSelected('');setSelectedIds([]);setSelectedEdge(null);setSelectedShape(null);setLadderStep(-1);setView('diagram');setSaved(false);
 };
 const addTest=(name:string,type:TestPlan['type'])=>{
  const current=planningDoc(),source=selectedDiagram({...current,sop:current.sop as SopDocument,sequences:current.sequences??[]},current.testPlans??[],testId,sequenceId).source;
  const plan=structuredClone({...source,id:uid(),name,type,sequences:sequencesFor(source.sop,source.sequences).map(s=>({...s,id:uid()}))}) as TestPlan;installPlan(plan,current);
 };
 const editSequence=(operation:'add'|'rename'|'delete',name='',copy=false)=>{
  const current=planningDoc(),base={...current,sop:current.sop as SopDocument,sequences:current.sequences??[]},selected=selectedDiagram(base,current.testPlans??[],testId,sequenceId);let sequences=selected.sequences, sid=sequenceId;
  if(operation==='add'){sid=uid();sequences=[...sequences,{id:sid,name,document:copy?structuredClone(sop):{...emptySop(),title:name}}]}
  else if(operation==='rename')sequences=sequences.map(s=>s.id===sequenceId?{...s,name}:s);
  else {if(sequences.length<=1)return;sequences=sequences.filter(s=>s.id!==sequenceId);sid=sequences[0].id;if(testId==='baseline')explicitlyDeletedRef.current.add('sequence:'+sequenceId)}
  const snapshot={...selected.source,sequences,sop:sequences[0].document};if(testId==='baseline'){baseDiagramRef.current=snapshot;setBaselineSequences(sequences);setTestPlans(current.testPlans??[])}else{baseDiagramRef.current=base;setBaselineSequences(base.sequences);setTestPlans((current.testPlans??[]).map(t=>t.id===testId?{...t,...snapshot}:t))}
  selectionRef.current={testId,sequenceId:sid};setSequenceId(sid);setSop(sequences.find(s=>s.id===sid)!.document);setLadderStep(-1);setSaved(false);
 };
 const changeFailures=(next:FailureAnalysis)=>{if(readOnlyRef.current)return;for(const e of failureAnalysis.events)if(!next.events.some(x=>x.id===e.id))explicitlyDeletedRef.current.add('failureEvent:'+e.id);for(const t of failureAnalysis.trees)if(!next.trees.some(x=>x.id===t.id))explicitlyDeletedRef.current.add('failureTree:'+t.id);setFailureAnalysis(next);setSaved(false)};
 const renameCurrentProject=async(name:string)=>{if(readOnlyRef.current)return;if(!publicOnly&&!projectId.startsWith('local-')&&projectId!=='tour-local')await renameProject(projectId,name);setProjectName(name);setProjectNames(prev=>({...prev,[projectId]:name}));setSaved(false)};
 useEffect(()=>{
  if(!hydrated)return;
  const normalize=(items:Node[])=>{const next=items.map(n=>applyCustomBehavior(n,customSymbols.find(s=>s.id===n.customId)));return next.every((n,i)=>n===items[i])?items:next};
  setNodes(normalize);
  const base=baseDiagramRef.current,baseNodes=normalize(base.nodes as Node[]);if(baseNodes!==base.nodes)baseDiagramRef.current={...base,nodes:baseNodes};
  setTestPlans(tests=>{const next=tests.map(test=>{const nodes=normalize(test.nodes as Node[]);return nodes===test.nodes?test:{...test,nodes}});return next.every((t,i)=>t===tests[i])?tests:next});
 },[customSymbols,hydrated]);
 const [projectId,setProjectId]=useState(()=>{const share=publicOnly?null:new URLSearchParams(window.location.search).get('share');return share?`share-${share}`:publicOnly?'local':'osiris'})
 const sharedInventoryScope=!publicOnly&&projectId!=='local'&&projectId!=='tour-local'&&!projectId.startsWith('local-')&&!projectId.startsWith('share-')
 const shareInventoryScope=projectId.startsWith('share-')
 const acceptInventory=(next:InventorySnapshot)=>setInventory(previous=>
  !previous||Date.parse(next.updatedAt??'')>=(Date.parse(previous.updatedAt??'')||0)?next:previous
 )
 const parts=useMemo(()=>{
  if(!sharedInventoryScope&&!shareInventoryScope)return projectParts;
  const catalog=new Map(projectParts.map(part=>[part.id,part]));
  for(const part of inventory?.parts??[])catalog.set(part.id,part);
  return [...catalog.values()];
 },[projectParts,inventory,sharedInventoryScope,shareInventoryScope])
 const availableParts=useMemo(()=>parts.filter(part=>!part.archived),[parts])
 const ladderBaseNodes=useMemo(()=>nodes.map(n=>n.symbolType==='pneumatic-ball'?{...n,connectedSolenoidId:solenoidFor(n,nodes,edges)?.id}:n),[nodes,edges])
 // Assembly coordinates exist only in the rendered view. All edits, sync and
 // physical line specs continue to use the original schematic.
 const active=nodes.find(n=>n.id===selected)
 const previewIndex=sop.steps.findIndex(step=>step.id===previewStepId)
 const simulating=view==='diagram'&&sideTab==='simulation'
 const liveNodes=useMemo(()=>simulating?sopState(ladderBaseNodes,sop,previewIndex):nodes,[simulating,ladderBaseNodes,sop,previewIndex,nodes])
 // In simulation, only a traced path can supply a sensor. Its neighbor may be a closed valve.
 const energized=useMemo(()=>trace(liveNodes,edges,simulating),[liveNodes,edges,simulating])
 const projectedLayout=useMemo(()=>{
  if(detail!=='assembly')return null
  const ctx=document.createElement('canvas').getContext('2d')!
  ctx.font='700 10px Arial'
  return assemblyLayout(edges.flatMap(edge=>edge.assembly?.length?[{
   id:edge.id,route:edgeRoute(edge,nodes),labels:edge.assembly.map(p=>p.label)
  }]:[]),s=>ctx.measureText(s).width)
 },[detail,nodes,edges])
 // Keep the projection stable while dragging. Refit after the gesture ends.
 const [dragLayout,setDragLayout]=useState<typeof projectedLayout>(null)
 const layout=projectedLayout&&(dragLayout??projectedLayout)
 useEffect(()=>{
  if(!dragLayout)return
  const release=()=>setDragLayout(null)
  window.addEventListener('pointerup',release)
  window.addEventListener('pointercancel',release)
  return ()=>{window.removeEventListener('pointerup',release);window.removeEventListener('pointercancel',release)}
 },[dragLayout])
 const branchAnchors=useMemo(()=>layout?terminalBranchAnchors(nodes,edges,n=>n.kind==='sensor'&&isPressureInstrument(n)):null,[layout,nodes,edges])
 const displayNodes=useMemo(()=>layout?liveNodes.map(n=>({...n,...layout.projectNear(n,branchAnchors?.byNode.get(n.id))})):liveNodes,[layout,liveNodes,branchAnchors])
 const displayEdges=useMemo(()=>layout?edges.map(e=>{
  const anchor=branchAnchors?.byEdge.get(e.id),axis=edgeAxis(e)
  const project=(p:Point)=>layout.projectNear(p,anchor)
  return {...e,start:e.start&&project(e.start),end:e.end&&project(e.end),waypoints:e.waypoints?.map(project),
   bend:e.bend===undefined?undefined:anchor?e.bend+layout.project(anchor)[axis]-anchor[axis]:layout[axis](e.bend)}
 }):edges,[layout,edges,branchAnchors])
 const box=selectionBox
 const fit=useMemo(()=>{
  const byId=new Map(nodes.map(n=>[n.id,n]))
  return resolveFittings(nodes,edges.map(e=>{
   const a=byId.get(e.from??''),b=byId.get(e.to??'')
   // Junction snaps share the same coordinates. Resolve the physical side from the run.
   const side=(n?:Node,other?:Node,port?:PortName)=>inferredPort(n,other,(n?.kind==='junction'||n?.symbolType==='tee'||n?.symbolType==='cross')&&other?undefined:port)
   return {...e,fromPort:side(a,b,e.fromPort),toPort:side(b,a,e.toPort)}
  }),parts)
 },[nodes,edges,parts])
 const buildReverse=useMemo(()=>{
  const edge=edges.find(e=>e.id===selectedEdge)
  if(!edge)return false
  const dir=edge.buildDirection??trace(nodes,edges,false).edgeDirections.get(edge.id)
  if(dir)return dir===-1
  const route=edgeRoute(edge,nodes),a=route[0],b=route.at(-1)
  return !!(a&&b&&(Math.abs(a.x-b.x)>=Math.abs(a.y-b.y)?a.x>b.x:a.y>b.y))
 },[selectedEdge,nodes,edges])
 const warnings=useMemo(()=>fit.warnings.flatMap(w=>{
  const edge=displayEdges.find(e=>e.id===w.id)
  if(!edge)return []
  const route=edgeRoute(edge,displayNodes)
  if(route.length<2)return []
  const parallel=edges.some(e=>e.id!==edge.id&&((e.from===edge.from&&e.to===edge.to)||(e.from===edge.to&&e.to===edge.from)))
  // Anchor at half the drawn length, including bends and assembly spacing.
  const lengths=route.slice(1).map((p,i)=>Math.hypot(p.x-route[i].x,p.y-route[i].y))
  let remaining=lengths.reduce((sum,d)=>sum+d,0)/2
  let i=0
  while(i<lengths.length-1&&remaining>lengths[i])remaining-=lengths[i++]
  const a=route[i],b=route[i+1],t=remaining/(lengths[i]||1)
  const anchor={x:a.x+t*(b.x-a.x),y:a.y+t*(b.y-a.y)}
  return [{...w,route,anchor,parallel,vertical:Math.abs(b.y-a.y)>Math.abs(b.x-a.x)}]
 }),[fit,edges,displayEdges,displayNodes])
 const focusPipe=(id:string,p:Point)=>{
  setSelectedEdge(id);setSelected('');setSelectedIds([]);setSelectedShape(null);setSideTab('inspector');setPanelCollapsed(false)
  const el=canvasScrollRef.current
  if(el)el.scrollTo({left:p.x*zoom-el.clientWidth/2,top:p.y*zoom-el.clientHeight/2,behavior:'smooth'})
 }
 const displaySize=layout?{w:layout.x(canvasSize.w),h:layout.y(canvasSize.h)}:canvasSize
 const schematicViewport=useRef<{projectId:string;testId:string;zoom:number;left:number;top:number}|null>(null)
 const switchDetail=(next:typeof detail)=>{
  if(next===detail)return
  const el=canvasScrollRef.current,saved=schematicViewport.current
  if(next==='assembly'&&el)schematicViewport.current={projectId,testId,zoom,left:el.scrollLeft,top:el.scrollTop}
  if(next==='schematic'&&saved?.projectId===projectId&&saved.testId===testId)setZoom(saved.zoom)
  setDetail(next)
 }
 useLayoutEffect(()=>{
  const el=canvasScrollRef.current,saved=schematicViewport.current
  if(!saved)return
  if(saved.projectId!==projectId||saved.testId!==testId){schematicViewport.current=null;return}
  if(detail==='schematic'){
   el?.scrollTo(saved.left,saved.top)
   schematicViewport.current=null
  }
 },[detail,projectId,testId])
 const point=(svg:SVGSVGElement,x:number,y:number,anchor?:Point)=>{
  const p=svgPoint(svg,x,y)
  return layout?layout.unprojectNear(p,anchor):p
 }
 const ladderEdges=useMemo(()=>{const excluded=actuatorEdges(nodes,edges);return edges.filter(e=>!excluded.has(e.id)).map(e=>({...e,segments:e.assembly?.map(item=>segment(item,parts)),fromPort:inferredPort(nodes.find(n=>n.id===e.from),nodes.find(n=>n.id===e.to),e.fromPort),toPort:inferredPort(nodes.find(n=>n.id===e.to),nodes.find(n=>n.id===e.from),e.toPort)}))},[nodes,edges,parts])
 const [availableProjects,setAvailableProjects]=useState<string[]>(publicOnly?['local']:['osiris','polaris','helios','asteria','16-83']),[isSaving,setIsSaving]=useState(false)


 const jsonFileRef=useRef<HTMLInputElement>(null)
 const localDocsRef=useRef<Map<string,ProjectDoc>>(new Map())
 const shareSourceRef=useRef<string>('')
 const [importDraft,setImportDraft]=useState<{doc:ProjectDoc;name:string;warnings:string[]}|null>(null),[importBusy,setImportBusy]=useState(false),[importError,setImportError]=useState('')
 const slugifyProjectName=(raw:string)=>raw.toLowerCase().replace(/[^a-z0-9_-]+/g,'-').replace(/^-+|-+$/g,'').replace(/^local-/,'')
 const serializeProjectJSON=(doc:ProjectDoc,name:string,library?:LibraryDoc|null,sharedParts:readonly Part[]=[])=>{
  const docNodes=[...(doc.nodes??[]),...(doc.testPlans??[]).flatMap(t=>t.nodes)] as Node[],usedCustomIds=new Set(docNodes.map(n=>n.customId).filter(Boolean) as string[]),usedOverrideKeys=new Set(docNodes.map(n=>n.symbolType).filter(Boolean) as string[])
  const customs=((doc.customSymbols??[]) as CustomSymbol[]).filter(s=>usedCustomIds.has(s.id)),libCustoms=((library?.customSymbols??[]) as CustomSymbol[]).filter(s=>usedCustomIds.has(s.id)&&!customs.some(c=>c.id===s.id))
  const docOverrides=(doc.symbolOverrides??{}) as Record<string,unknown>,overrides:Record<string,unknown>={}
  for(const k of usedOverrideKeys){const v=docOverrides[k]??(library?.symbolOverrides??{})[k];if(v!==undefined)overrides[k]=v}
  return JSON.stringify({format:'propflow-project',version:2,exportedAt:new Date().toISOString(),projectName:name,nodes:doc.nodes??[],edges:doc.edges??[],shapes:doc.shapes??[],canvasSize:doc.canvasSize??{w:850,h:580},sop:doc.sop??emptySop(),parts:projectInventoryParts(doc,sharedParts),testPlans:doc.testPlans??[],sequences:doc.sequences??[],failureAnalysis:doc.failureAnalysis??emptyFailures(),customSymbols:[...customs,...libCustoms],symbolOverrides:overrides},null,2)}
 const downloadJSONText=(name:string,text:string)=>{const blob=new Blob([text],{type:'application/json'}),url=URL.createObjectURL(blob),link=document.createElement('a');link.href=url;link.download=`propflow-${name.replace(/[^a-z0-9_-]/gi,'-')}.json`;link.click();URL.revokeObjectURL(url)}
 const exportName=()=>projectId.startsWith('share-')?(shareSourceRef.current||'shared-project'):projectId.replace(/^local-/,'')
 const downloadProjectJSON=()=>{if(!hydrated)return;downloadJSONText(exportName(),serializeProjectJSON(planningDoc(),projectName||exportName(),null,sharedInventoryScope||shareInventoryScope?inventory?.parts:undefined))}
 const downloadSavedProjectJSON=async(id:string)=>{try{const local=localDocsRef.current.get(id);if(local){const nm=id.replace(/^local-/,'')||id;downloadJSONText(nm,serializeProjectJSON(local,nm));return}const[doc,library,catalog]=await Promise.all([loadProjectDoc(id),loadLibrary().catch(()=>null),loadSharedInventory()]);if(!doc)throw new Error('Could not load that project.');downloadJSONText(id,serializeProjectJSON(doc,id,library,catalog?.parts))}catch(error){window.alert(error instanceof Error?error.message:'Could not download project JSON')}}
 const parseProjectJSON=parseProjectFile
 const uniqueImportId=async(base:string)=>{
  const taken=new Set<string>([...availableProjects,'local','tour-local'])
  try{for(const id of await listProjects())taken.add(id)}catch{}
  for(const id of localDocsRef.current.keys())taken.add(id)
  if(!taken.has(base))return base
  if(!taken.has(`${base}-imported`))return `${base}-imported`
  for(let i=2;;i++)if(!taken.has(`${base}-imported-${i}`))return `${base}-imported-${i}`}
 const openImportedProject=(id:string)=>{setTourMode(false);setSelected('');setSelectedIds([]);setSelectedEdge(null);setSelectedShape(null);setView('diagram');setHydrated(false);setProjectId(id);setScreen('editor')}
 const onImportFile=async(file?:File)=>{if(!file||importBusy)return;try{setImportError('');setImportDraft(await parseProjectJSON(file))}catch(error){window.alert(error instanceof Error?error.message:'Could not open project JSON')}}
 const confirmImport=async(destination:'server'|'local'|'current')=>{
  if(!importDraft||importBusy)return
  setImportBusy(true);setImportError('')
  try{
   if(destination==='current'){
    if(!hydrated||readOnlyRef.current)throw new Error('Open an editable project first.');const catalog=sharedInventoryScope?await ensureSharedInventory():null;const appended=prepareProjectAppend(importDraft.doc,new Set(catalog?.parts.map(part=>part.id)));const current=planningDoc();const used=new Set((current.testPlans??[]).map(t=>t.name));for(const t of appended.plans){const original=t.name;let i=2;while(used.has(t.name))t.name=original+' ('+i+++')';used.add(t.name)}
    if(sharedInventoryScope&&appended.parts.length){acceptInventory(await saveSharedInventory({type:'include',parts:appended.parts}))}
    else if(appended.parts.length)setProjectParts(previous=>[...previous,...appended.parts]);
    setCustomSymbols([...customSymbols,...appended.customSymbols as CustomSymbol[]]);changeFailures({events:[...failureAnalysis.events,...appended.failureAnalysis.events],trees:[...failureAnalysis.trees,...appended.failureAnalysis.trees]});installPlan(appended.plans[0],{...current,testPlans:[...(current.testPlans??[]),...appended.plans.slice(1)]});setImportDraft(null);return;
   }
   if(destination==='local'){
    const base=`local-${importDraft.name}`;let id=base
    if(localDocsRef.current.has(id)||availableProjects.includes(id)){const stem=`${base}-imported`;id=stem;let i=2;while(localDocsRef.current.has(id))id=`${stem}-${i++}`}
    localDocsRef.current.set(id,importDraft.doc)
    setAvailableProjects(projects=>projects.includes(id)?projects:[...projects,id])
    setImportDraft(null);openImportedProject(id);return
   }
   if(hydrated&&!readOnlyRef.current&&!publicOnly&&projectId!=='tour-local'&&!projectId.startsWith('local-')){try{await saveProject()}catch{}}
   let id=await uniqueImportId(importDraft.name)
   if(await loadProjectDoc(id).catch(()=>null)){id=await uniqueImportId(`${importDraft.name}-imported`);if(await loadProjectDoc(id).catch(()=>null))throw new Error('A project with that name just appeared — please import again.')}
   await ensureProject(id,id);await saveProjectDoc(id,importDraft.doc)
   setAvailableProjects(projects=>projects.includes(id)?projects:[...projects,id])
   setImportDraft(null);openImportedProject(id)
  }catch(error){setImportError(error instanceof Error?error.message:'Import failed — your file is still here, so you can try opening it locally instead.')}
  finally{setImportBusy(false)}}
 const saveInventoryPart=async(part:Part)=>{
  const dialog=partDialog;
  if(!dialog||readOnlyRef.current)return;
  if(sharedInventoryScope){
   acceptInventory(await saveSharedInventory({type:'save',part,requireUniqueSku:!!dialog.prefill}));
  }else{
   checkpoint();
   setProjectParts(previous=>previous.some(item=>item.id===part.id)?previous.map(item=>item.id===part.id?part:item):[...previous,part]);
  }
  if(sharedInventoryScope&&(dialog.linkNodeId||dialog.linkLinePart))checkpoint();
  if(dialog.linkNodeId)setNodes(previous=>previous.map(node=>node.id===dialog.linkNodeId?{...node,part:part.id}:node));
  if(dialog.linkLinePart){
   const {edgeId,itemId}=dialog.linkLinePart;
   setEdges(previous=>previous.map(edge=>edge.id===edgeId?{...edge,assembly:edge.assembly?.map(item=>item.id===itemId?{...item,part:part.id}:item)}:edge));
  }
  if(!sharedInventoryScope||dialog.linkNodeId||dialog.linkLinePart)setSaved(false);
  if(dialog.returnToSelector)setShowPartSelector(true);
  setPartDialog(null);
 };
 const removeInventoryPart=async(id:string)=>{
  if(readOnlyRef.current)return;
  if(sharedInventoryScope){
   if(!confirm('Archive this part in the shared catalog? Existing links will keep working.'))return;
   try{
    const catalog=await saveSharedInventory({type:'archive',id});
    if(!catalog.parts.some(part=>part.id===id&&part.archived))throw new Error('This part is unavailable in the shared catalog.');
    acceptInventory(catalog);
   }catch(error){window.alert(error instanceof Error?error.message:'Could not archive the shared part.')}
   return;
  }
  if(!confirm('Delete this part?'))return;
  explicitlyDeletedRef.current.add('part:'+id);
  setProjectParts(previous=>previous.filter(part=>part.id!==id));
  setSaved(false);
 };
 const hasPendingChanges=()=>!saved||!!(collabRef.current&&JSON.stringify(docToProject(collabRef.current))!==lastPersistedHashRef.current);
 const saveProject=async()=>{if(!hydrated)return false;if(projectId.startsWith('local-')){downloadProjectJSON();return true}if(publicOnly||projectId==='tour-local'){if(publicOnly)downloadProjectJSON();else setSaved(true);return true}if(readOnlyRef.current){setSaved(true);return true}const collab=collabRef.current;if(!collab)return false;setIsSaving(true);try{suppressReactSync.current=true;const st=planningDoc() as DocState;if(pushStateToDoc(collab,st,lastPushedRef.current,explicitlyDeletedRef.current)){lastPushedRef.current=st;explicitlyDeletedRef.current.clear()};suppressReactSync.current=false;await persistNowRef.current();return true}catch(error){setSaved(false);setSaveError(error instanceof Error?error.message:'Could not save. Retrying.');return false}finally{setIsSaving(false);suppressReactSync.current=false}}
 const signInWithMit=async()=>{const sb=getSupabase();if(!sb)return;if(hydrated&&!(await saveProject()))return;void sb.auth.signInWithOAuth({provider:'custom:petrock',options:{redirectTo:window.location.href}})}
 const signOut=()=>{const sb=getSupabase();if(sb)void sb.auth.signOut()}
 useEffect(()=>{const sb=getSupabase();if(!sb||publicOnly)return;sb.auth.getSession().then(({data})=>setUser(data.session?.user??null));const {data:{subscription}}=sb.auth.onAuthStateChange((_event,session)=>setUser(session?.user??null));return ()=>subscription.unsubscribe()},[publicOnly])
 useEffect(()=>{const name=user?.email?.split('@')[0];setIdentity(name?{...makeIdentity(),name}:makeIdentity())},[user])
  useEffect(()=>{document.documentElement.setAttribute('data-theme',theme);try{localStorage.setItem('propflow-theme',theme)}catch{}},[theme])
 const shareProject=async()=>{if(readOnlyRef.current||publicOnly)return;try{if(!(await saveProject()))throw new Error('The project could not be saved. Please retry before sharing.');const link=await createShareLink(projectId);await navigator.clipboard.writeText(link.url);window.alert(`Read-only share link copied. It expires ${new Date(link.expiresAt).toLocaleDateString()}.`)}catch(error){window.alert(error instanceof Error?error.message:'Could not create share link')}}
 const createProject=async()=>{if(screen==='editor'&&hydrated&&hasPendingChanges()&&!(await saveProject()))return;setTourMode(false);const name=window.prompt('New project name');if(!name?.trim())return;const id=name.trim().toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'');if(!id){window.alert('Enter a project name with at least one letter or number.');return}try{if(publicOnly||projectId==='tour-local'){setAvailableProjects(projects=>[...projects,id]);setProjectId(id);setNodes([]);setEdges([]);setShapes([]);setSop(emptySop());setCanvasSize({w:850,h:580});setSaved(true);setHydrated(true);setView('diagram');setSelected('');setSelectedIds([]);setSelectedEdge(null);setSelectedShape(null);return}await ensureProject(id,id);await saveProjectDoc(id,{...emptyProjectDoc(),sop:emptySop()});setAvailableProjects(projects=>projects.includes(id)?projects:[...projects,id]);setHydrated(false);setProjectId(id);setView('diagram');setSelected('');setSelectedIds([]);setSelectedEdge(null);setSelectedShape(null)}catch(error){window.alert(error instanceof Error?error.message:'Could not create project')}}
 const saveLibrary=async(overrides:Partial<Record<SymbolType,CustomSymbol>>,customs:CustomSymbol[])=>{if(publicOnly)return;try{await saveLibraryDoc({customSymbols:customs,symbolOverrides:overrides as Record<string,unknown>})}catch(err){console.error('Failed to save library',err);window.alert('The symbol is saved in this project, but could not be saved to the shared library. Reopen the symbol and save it again to retry.')}}
 const checkpoint=()=>{/* no-op: local edits are captured by the Yjs UndoManager via the collab sync effect */}
 const syncUndoDepths=(collab:CollabDoc)=>{setUndoDepth(collab.undoManager.undoStack.length);setRedoDepth(collab.undoManager.redoStack.length)}
 const undo=()=>{const collab=collabRef.current;if(!collab||readOnlyRef.current)return;collab.undoManager.undo();syncUndoDepths(collab);setSaved(false)}
 const redo=()=>{const collab=collabRef.current;if(!collab||readOnlyRef.current)return;collab.undoManager.redo();syncUndoDepths(collab);setSaved(false)}
 const update=(patch:Partial<Node>)=>{if(readOnlyRef.current||!selected)return;checkpoint();setNodes(v=>v.map(n=>n.id===selected?{...n,...patch}:n));setSaved(false)}
 const rotateSelected=()=>{if(!selectedIds.length)return;checkpoint();const ids=new Set(selectedIds);setNodes(v=>v.map(n=>ids.has(n.id)?{...n,rotation:((n.rotation??0)+90)%360}:n));setSaved(false)}
 const nudgeSelected=(key:string,snap:boolean)=>{if(!selectedIds.length)return;const ids=new Set(selectedIds),anchor=nodes.find(n=>n.id===(selected||selectedIds.at(-1)));if(!anchor)return;let dx=key==='arrowleft'?-1:key==='arrowright'?1:0,dy=key==='arrowup'?-1:key==='arrowdown'?1:0;if(snap){const grid=10;if(dx<0)dx=(Math.ceil(anchor.x/grid)-1)*grid-anchor.x;else if(dx>0)dx=(Math.floor(anchor.x/grid)+1)*grid-anchor.x;if(dy<0)dy=(Math.ceil(anchor.y/grid)-1)*grid-anchor.y;else if(dy>0)dy=(Math.floor(anchor.y/grid)+1)*grid-anchor.y}checkpoint();const next=nudgeDiagram(nodes,edges,ids,{x:dx,y:dy},canvasSize);setNodes(next.nodes);setEdges(next.edges);setSaved(false)}
 const bisect=(axis:'x'|'y',at:number)=>{const amount=bisectGap*2,halfGap=amount/2,coordinate=(n:Node)=>axis==='x'?n.x:n.y,nodeMoves=new Map(nodes.map(n=>[n.id,coordinate(n)>=at]));
  // A gauge tapped directly into a pipe on the divider must travel with that tap.
  for(const gauge of nodes.filter(n=>n.symbolType==='gauge')){for(const edge of edges){const otherId=edge.from===gauge.id?edge.to:edge.to===gauge.id?edge.from:undefined;if(!otherId)continue;const anchor=nodes.find(n=>n.id===otherId);if(anchor&&Math.abs(coordinate(anchor)-at)<=8){nodeMoves.set(gauge.id,nodeMoves.get(anchor.id)??false);break}}}
  // Split around the divider instead of treating it as an insertion point: content
  // on either side travels half the new gap away from the divider.
  const shiftCoordinate=(value:number)=>value>=at?value+halfGap:value-halfGap,shiftPoint=(p:Point)=>axis==='x'?{...p,x:shiftCoordinate(p.x)}:{...p,y:shiftCoordinate(p.y)};
  checkpoint();setNodes(v=>v.map(n=>axis==='x'?{...n,x:n.x+(nodeMoves.get(n.id)?halfGap:-halfGap)}:{...n,y:n.y+(nodeMoves.get(n.id)?halfGap:-halfGap)}));setEdges(v=>v.map(edge=>{const start=edge.start?shiftPoint(edge.start):undefined,end=edge.end?shiftPoint(edge.end):undefined,waypoints=edge.waypoints?.map(shiftPoint),bend=edge.bend!==undefined&&edgeAxis(edge)===axis?shiftCoordinate(edge.bend):edge.bend;return{...edge,start,end,waypoints,bend}}));setShapes(v=>v.map(shape=>axis==='x'?{...shape,x1:shiftCoordinate(shape.x1),x2:shiftCoordinate(shape.x2)}:{...shape,y1:shiftCoordinate(shape.y1),y2:shiftCoordinate(shape.y2)}));setCanvasSize(size=>axis==='x'?{...size,w:size.w+amount}:{...size,h:size.h+amount});setSaved(false);setSelected('');setSelectedIds([]);setSelectedEdge(null);setSelectedShape(null);setBisectPreview(null);setGuideX(null);setGuideY(null);setTool('select')}
 const beginOrConfirmBisect=()=>{if(bisectPreview){bisect(bisectPreview.axis,bisectPreview.axis==='x'?bisectPreview.x:bisectPreview.y);return}const preview={axis:'x' as const,x:canvasSize.w/2,y:canvasSize.h/2};setTool('bisect-x');setConnectStart(null);setBisectPreview(preview);setGuideX(preview.x);setGuideY(null)}
 const cancelBisect=()=>{setBisectPreview(null);setGuideX(null);setGuideY(null);setTool('select')}
 // Apply at the actual click position before node/pipe drag handlers run.
 const bisectCanvas=(e:React.PointerEvent<SVGSVGElement>)=>{if(!bisectPreview||e.button!==0)return;e.preventDefault();e.stopPropagation();const p=point(e.currentTarget,e.clientX,e.clientY);bisect(bisectPreview.axis,bisectPreview.axis==='x'?p.x:p.y)}
 const addTube=(lineType:'tube'|'flex',at?:Point)=>{checkpoint();const p=at??{x:Math.min(canvasSize.w-100,(active?.x??420)+90),y:active?.y??220},id=uid();setEdges(v=>[...v,{id,start:{x:p.x-65,y:p.y},end:{x:p.x+65,y:p.y},lineType}]);setSelected('');setSelectedIds([]);setSelectedShape(null);setSelectedEdge(id);setSaved(false)}
 const canvasWheel=(e:WheelEvent)=>{const scroller=canvasScrollRef.current;if(!e.altKey||!scroller||!(e.target instanceof Node)||!scroller.contains(e.target))return;e.preventDefault();e.stopImmediatePropagation();const delta=Math.abs(e.deltaY)>=Math.abs(e.deltaX)?e.deltaY:e.deltaX,rect=scroller.getBoundingClientRect(),cx=e.clientX-rect.left,cy=e.clientY-rect.top;setZoom(old=>{const next=Math.max(.4,Math.min(2,+(old*(delta<0?1.1:.9)).toFixed(2))),ratio=next/old,scrollLeft=scroller.scrollLeft,scrollTop=scroller.scrollTop;requestAnimationFrame(()=>{scroller.scrollLeft=(scrollLeft+cx)*ratio-cx;scroller.scrollTop=(scrollTop+cy)*ratio-cy});return next})}
 useEffect(()=>{window.addEventListener('wheel',canvasWheel,{passive:false,capture:true});return()=>window.removeEventListener('wheel',canvasWheel,{capture:true})},[])
 useEffect(()=>{if(!bisectPreview)return;const move=(e:PointerEvent)=>{const svg=svgRef.current;if(!svg)return;const bounds=svg.getBoundingClientRect();if(e.clientX<bounds.left||e.clientX>bounds.right||e.clientY<bounds.top||e.clientY>bounds.bottom)return;const p=point(svg,e.clientX,e.clientY);setBisectPreview(current=>current?{...current,x:p.x,y:p.y}:null);if(bisectPreview.axis==='x')setGuideX(p.x);else setGuideY(p.y)};window.addEventListener('pointermove',move);return()=>window.removeEventListener('pointermove',move)},[bisectPreview?.axis])
 const canvasPan=(e:React.PointerEvent<HTMLDivElement>)=>{if(e.button!==1)return;e.preventDefault();e.stopPropagation();const scroller=canvasScrollRef.current;if(!scroller)return;const sx=e.clientX,sy=e.clientY,left=scroller.scrollLeft,top=scroller.scrollTop;const move=(ev:PointerEvent)=>{scroller.scrollLeft=left-(ev.clientX-sx);scroller.scrollTop=top-(ev.clientY-sy)},up=()=>{window.removeEventListener('pointermove',move);window.removeEventListener('pointerup',up)};window.addEventListener('pointermove',move);window.addEventListener('pointerup',up)}
 // Touch pan / pinch-zoom for the diagram canvas (mobile viewing). One finger
 // on the canvas background pans; two fingers pinch-zoom and pan. Taps (no
 // movement) still fire click, so component selection keeps working.
 const touchPts=useRef(new Map<number,{x:number,y:number}>());
 const touchPan=useRef<null|{id:number;sx:number;sy:number;sl:number;st:number}>(null);
 const touchPinch=useRef<null|{d:number;cx:number;cy:number;zoom:number;sl:number;st:number}>(null);
 const canvasTouchBackground=(e:React.PointerEvent<HTMLDivElement>)=>{
   const t=e.target as Element|null;
   if(t===e.currentTarget)return true;
   if(!t||typeof t.closest!=='function')return false;
   if(t.closest('rect[data-canvas]'))return true;
   const svg=t.closest('svg');
   return !!svg&&t===svg;
 };
 const touchCanvasDown=(e:React.PointerEvent<HTMLDivElement>)=>{
   if(e.pointerType!=='touch')return;
   const pts=touchPts.current;pts.set(e.pointerId,{x:e.clientX,y:e.clientY});
   const scroller=e.currentTarget;
   if(pts.size===2){
     const[a,b]=[...pts.values()];
     touchPinch.current={d:Math.hypot(a.x-b.x,a.y-b.y)||1,cx:(a.x+b.x)/2,cy:(a.y+b.y)/2,zoom,sl:scroller.scrollLeft,st:scroller.scrollTop};
     touchPan.current=null;e.stopPropagation();e.preventDefault();
   }else if(pts.size===1&&canvasTouchBackground(e)){
     touchPan.current={id:e.pointerId,sx:e.clientX,sy:e.clientY,sl:scroller.scrollLeft,st:scroller.scrollTop};
     e.stopPropagation();
   }
 };
 const touchCanvasMove=(e:React.PointerEvent<HTMLDivElement>)=>{
   if(e.pointerType!=='touch')return;
   const pts=touchPts.current;if(!pts.has(e.pointerId))return;
   pts.set(e.pointerId,{x:e.clientX,y:e.clientY});
   const scroller=e.currentTarget,pz=touchPinch.current;
   if(pz&&pts.size>=2){
     const[a,b]=[...pts.values()],d=Math.hypot(a.x-b.x,a.y-b.y)||1,cx=(a.x+b.x)/2,cy=(a.y+b.y)/2;
     const z1=+Math.min(2.5,Math.max(.05,pz.zoom*d/pz.d)).toFixed(2);
     const px=(pz.sl+pz.cx)/pz.zoom,py=(pz.st+pz.cy)/pz.zoom;
     setZoom(z1);
     scroller.scrollLeft=px*z1-cx;scroller.scrollTop=py*z1-cy;
     touchPinch.current={d,cx,cy,zoom:z1,sl:scroller.scrollLeft,st:scroller.scrollTop};
     e.stopPropagation();
   }else{
     const pn=touchPan.current;
     if(pn&&pn.id===e.pointerId){scroller.scrollLeft=pn.sl-(e.clientX-pn.sx);scroller.scrollTop=pn.st-(e.clientY-pn.sy);e.stopPropagation()}
   }
 };
 const touchCanvasEnd=(e:React.PointerEvent<HTMLDivElement>)=>{
   const pts=touchPts.current;pts.delete(e.pointerId);
   if(pts.size<2)touchPinch.current=null;
   if(touchPan.current&&touchPan.current.id===e.pointerId)touchPan.current=null;
 };
 const add=(kind:Kind,autoConnect=false,symbolType?:SymbolType,prefix?:string,customId?:string,at?:Point)=>{if(readOnlyRef.current)return;if(symbolType==='tube'||symbolType==='flex-hose'){addTube(symbolType==='flex-hose'?'flex':'tube',at);return}checkpoint();const defaults:Partial<Record<Kind,SymbolType>>={tank:'tank',valve:'manual-ball',sensor:'transducer',regulator:'regulator',ambient:'ambient',fitting:'tee',custom:'custom'},id=uid(),origin=active,proposed=at??(origin?{x:origin.x+135,y:origin.y}:{x:520,y:200}),tagPrefix=prefix??kind[0].toUpperCase(),n:Node={id,kind,symbolType:symbolType??defaults[kind],customId,tag:kind==='ambient'?'ATM':symbolType==='continuation'?nextContinuationTag(nodes):nextTag(tagPrefix,nodes),x:Math.max(60,Math.min(canvasSize.w-60,proposed.x)),y:Math.max(55,Math.min(canvasSize.h-55,proposed.y)),state:kind==='valve'?'closed':undefined,fluid:origin?.fluid??'GN2',volume:kind==='tank'?1:undefined,meop:kind==='tank'?100:undefined,mawp:kind==='tank'?150:undefined,tankRole:kind==='tank'?'receiver':undefined,fluidLocked:kind==='tank'?true:undefined,boundary:kind==='ambient'?'ambient':undefined,pressure:kind==='ambient'?0:undefined};const drawing=customId?customSymbols.find(s=>s.id===customId):symbolType?(symbolOverrides[symbolType]??editableBuiltIns[symbolType]):undefined;if(drawing&&kind!=='junction')Object.assign(n,symbolPortRadii(drawing),applyCustomBehavior(n,drawing));let splitTarget:Edge|undefined
 if(kind==='junction'&&at){
  const controls=actuatorEdges(nodes,edges)
  const hit=edges.filter(e=>e.from&&e.to&&!controls.has(e.id)).map(edge=>({edge,...projectToRoute(at,edgeRoute(edge,nodes))})).filter(h=>h.d<=(12/zoom)**2).sort((a,b)=>a.d-b.d)[0]
  if(hit){
   const nearby=nodes.find(m=>m.kind==='junction'&&(m.id===hit.edge.from||m.id===hit.edge.to)&&Math.hypot(m.x-hit.p.x,m.y-hit.p.y)<14/zoom)
   if(nearby){
    if(!nearby.pressureTap)setNodes(v=>v.map(m=>m.id===nearby.id?{...m,tag:m.tag||n.tag,symbolType:n.symbolType}:m))
    setSelected(nearby.id);setSelectedIds([nearby.id]);setSelectedEdge(null);setSelectedShape(null);setSaved(false);return
   }
   const run=edgeRoute(hit.edge,nodes)
   if([run[0],run.at(-1)!].every(pt=>Math.hypot(pt.x-hit.p.x,pt.y-hit.p.y)>4/zoom)){
    splitTarget=hit.edge
    Object.assign(n,hit.p,{slide:{a:hit.edge.from,b:hit.edge.to},fluid:nodes.find(m=>m.id===hit.edge.from)?.fluid})
    explicitlyDeletedRef.current.add('edge:'+hit.edge.id)
    setEdges(v=>[...v.filter(e=>e.id!==hit.edge.id),...splitRenderedEdge(hit.edge,nodes,hit,id)])
   }
  }
 }
 setNodes(v=>splitTarget?insertOnRun(v,splitTarget,n):[...v,n]);if(autoConnect&&origin&&!at)setEdges(v=>[...v,{id:uid(),from:origin.id,to:id}]);setSelected(id);setSelectedIds([id]);setSelectedEdge(null);setSelectedShape(null);setSaved(false)}
 const nodeClick=(id:string,e:React.MouseEvent)=>{e.stopPropagation();if(didDrag.current){didDrag.current=false;return}if(tool==='connect'||tool==='branch'){if(!connectStart){setConnectStart(id);return}if(connectStart!==id&&!edges.some(x=>(x.from===connectStart&&x.to===id)||(x.from===id&&x.to===connectStart))){checkpoint();setEdges(v=>[...v,{id:uid(),from:connectStart,to:id}])}setConnectStart(null);setTool('select');setSaved(false);return}if(e.shiftKey){const next=selectedIds.includes(id)?selectedIds.filter(x=>x!==id):[...selectedIds,id];setSelectedIds(next);setSelected(next.at(-1)??'')}else{setSelectedIds([id]);setSelected(id)}setSelectedEdge(null);setSelectedShape(null)}
 const dragLabel=(id:string,e:React.PointerEvent<SVGTextElement>)=>{if(tool!=='select')return;e.preventDefault();e.stopPropagation();const svg=e.currentTarget.ownerSVGElement!,branchAnchor=branchAnchors?.byNode.get(id),start=point(svg,e.clientX,e.clientY,branchAnchor),node=nodes.find(n=>n.id===id);if(!node)return;const ox=node.labelX??0,oy=node.labelY??0,base=autoLabelPosition(node,nodes,edges),baseX=node.x+base.x,baseY=node.y+base.y,targets=nodes.filter(m=>m.id!==id&&m.kind!=='junction'&&m.kind!=='tank'&&m.symbolType!=='continuation').map(m=>{const l=autoLabelPosition(m,nodes,edges);return{x:m.x+l.x+(m.labelX??0),y:m.y+l.y+(m.labelY??0)}});checkpoint();setSelectedIds([id]);setSelected(id);const move=(ev:PointerEvent)=>{const p=point(svg,ev.clientX,ev.clientY,branchAnchor);let lx=ox+p.x-start.x,ly=oy+p.y-start.y;setGuideX(null);setGuideY(null);if(ev.shiftKey){const vertical=Math.abs(ly-oy)>=Math.abs(lx-ox);if(vertical){const snap=targets.map(t=>t.x).sort((a,b)=>Math.abs(a-(baseX+lx))-Math.abs(b-(baseX+lx)))[0];if(snap!==undefined&&Math.abs(snap-(baseX+lx))<=24){lx=snap-baseX;setGuideX(snap)}}else{const snap=targets.map(t=>t.y).sort((a,b)=>Math.abs(a-(baseY+ly))-Math.abs(b-(baseY+ly)))[0];if(snap!==undefined&&Math.abs(snap-(baseY+ly))<=24){ly=snap-baseY;setGuideY(snap)}}}setNodes(v=>v.map(n=>n.id===id?{...n,labelX:lx,labelY:ly}:n));setSaved(false)};const up=()=>{setGuideX(null);setGuideY(null);window.removeEventListener('pointermove',move);window.removeEventListener('pointerup',up)};window.addEventListener('pointermove',move);window.addEventListener('pointerup',up)}
 const spliceEdge=(edge:Edge,e:React.MouseEvent)=>{e.stopPropagation();if((tool!=='connect'&&tool!=='branch')||!connectStart||edge.from===connectStart||edge.to===connectStart)return;const a=nodes.find(n=>n.id===edge.from),b=nodes.find(n=>n.id===edge.to),svg=(e.currentTarget as SVGGElement).ownerSVGElement;if(!a||!b||!svg)return;const route=edgeRoute(edge,nodes),raw=point(svg,e.clientX,e.clientY,branchAnchors?.byEdge.get(edge.id)),hit=projectToRoute(raw,route);checkpoint();explicitlyDeletedRef.current.add('edge:'+edge.id);if(tool==='connect'){setNodes(v=>v.map(n=>n.id===connectStart?{...n,x:hit.p.x,y:hit.p.y}:n));setEdges(v=>[...v.filter(x=>x.id!==edge.id),...splitRenderedEdge(edge,nodes,hit,connectStart)])}else{const junction=uid(),j:Node={id:junction,kind:'junction',symbolType:'tee',tag:'',x:hit.p.x,y:hit.p.y,fluid:a.fluid,slide:{a:edge.from!,b:edge.to!}};setNodes(v=>insertOnRun(v,edge,j));setEdges(v=>[...v.filter(x=>x.id!==edge.id),...splitRenderedEdge(edge,nodes,hit,junction),{id:uid(),from:junction,to:connectStart}])}setConnectStart(null);setTool('select');setSaved(false)}
 const nearestPort=(p:Point,excludeId?:string)=>{let best:{nodeId:string;port:PortName;d:number}|null=null;for(const n of displayNodes){if(n.id===excludeId)continue;if(hasFreeformPerimeterPorts(n)){const border=nearestBorderPort(n,p);if(border.d<=24/zoom&&(!best||border.d<best.d))best={nodeId:n.id,...border}}for(const {port,p:q} of portsFor(n)){const d=Math.hypot(p.x-q.x,p.y-q.y);if(d<=24/zoom&&(!best||d<best.d))best={nodeId:n.id,port,d}}}return best}
 const freeEndAtPort=(nodeId:string,port:PortName)=>{
  const displayNode=displayNodes.find(n=>n.id===nodeId)!
  const p=portPoint(displayNode,port)
  return layout?layout.unproject(p):p
 }
 const startPortConnection=(nodeId:string,port:PortName,e:React.PointerEvent<SVGElement>)=>{e.preventDefault();e.stopPropagation();const svg=e.currentTarget.ownerSVGElement!,start=portPoint(nodes.find(n=>n.id===nodeId)!,port),id=uid(),ctrlEdges=actuatorEdges(nodes,edges);
  // A click on a port must not persist a zero-length pipe or count as a link.
  let drawing=false
  const begin=(ev:PointerEvent)=>{
   if(drawing)return true
   if(Math.hypot(ev.clientX-e.clientX,ev.clientY-e.clientY)<4)return false
   drawing=true
   checkpoint();setEdges(v=>[...v,{id,from:nodeId,fromPort:port,end:start,lineType:'tube'}]);setSelected('');setSelectedIds([]);setSelectedEdge(id);
   return true
  }
  let candidate:{nodeId:string;port:PortName;d:number}|null=null,lineHit:{edge:Edge;point:Point;segment:number}|null=null;const nearestEdgeHit=(p:Point,displayPoint:Point)=>{let best:{edge:Edge;point:Point;segment:number;d:number}|null=null;for(const e2 of edges){if(e2.id===id||!e2.from||!e2.to||ctrlEdges.has(e2.id))continue;const a=nodes.find(n=>n.id===e2.from),b=nodes.find(n=>n.id===e2.to);if(!a||!b)continue;const anchor=branchAnchors?.byEdge.get(e2.id),raw=anchor&&layout?layout.unprojectNear(displayPoint,anchor):p,hit=projectToRoute(raw,edgeRoute(e2,nodes)),d=Math.sqrt(hit.d);if(d<=12/zoom&&(!best||d<best.d))best={edge:e2,point:hit.p,segment:hit.segment,d}}return best};const move=(ev:PointerEvent)=>{if(!begin(ev))return;const p=point(svg,ev.clientX,ev.clientY);const displayPoint=svgPoint(svg,ev.clientX,ev.clientY);candidate=nearestPort(displayPoint,nodeId);lineHit=candidate?null:nearestEdgeHit(p,displayPoint);setSnapTarget(candidate);setEdges(v=>v.map(edge=>edge.id===id?{...edge,end:candidate?freeEndAtPort(candidate.nodeId,candidate.port):lineHit?(layout?layout.unproject(layout.projectNear(lineHit.point,branchAnchors?.byEdge.get(lineHit.edge.id))):lineHit.point):p}:edge));setSaved(false)};const up=(ev:PointerEvent)=>{
   window.removeEventListener('pointermove',move)
   window.removeEventListener('pointerup',up)
   if(!begin(ev))return
   move(ev)
   if(candidate){setEdges(v=>v.map(edge=>edge.id===id?{...edge,to:candidate!.nodeId,toPort:candidate!.port,end:undefined}:edge))}else if(lineHit){const target=lineHit.edge,a=nodes.find(n=>n.id===target.from)!,b=nodes.find(n=>n.id===target.to)!,hp=lineHit.point,routePts=edgeRoute(target,nodes),nearA=a.id!==nodeId&&Math.hypot(hp.x-routePts[0].x,hp.y-routePts[0].y)<=14/zoom,nearB=!nearA&&b.id!==nodeId&&Math.hypot(hp.x-routePts[routePts.length-1].x,hp.y-routePts[routePts.length-1].y)<=14/zoom,nearJ=nodes.filter(n=>n.kind==='junction'&&Math.hypot(n.x-hp.x,n.y-hp.y)<=14/zoom&&Math.sqrt(projectToRoute({x:n.x,y:n.y},routePts).d)<=6/zoom).sort((m,n)=>Math.hypot(m.x-hp.x,m.y-hp.y)-Math.hypot(n.x-hp.x,n.y-hp.y))[0];if(nearA||nearB){const t=nearA?a:b;setEdges(v=>v.map(edge=>edge.id===id?{...edge,to:t.id,toPort:nearA?target.fromPort:target.toPort,end:undefined}:edge))}else if(nearJ){setEdges(v=>v.map(edge=>edge.id===id?{...edge,to:nearJ.id,toPort:undefined,end:undefined}:edge))}else{explicitlyDeletedRef.current.add('edge:'+target.id);const J:Node={id:uid(),kind:'junction',symbolType:'tee',tag:'',x:hp.x,y:hp.y,fluid:a.fluid,slide:{a:target.from!,b:target.to!}};const halves=splitRenderedEdge(target,nodes,{p:hp,segment:lineHit.segment},J.id);setNodes(v=>insertOnRun(v,target,J));setEdges(v=>[...v.filter(x=>x.id!==target.id).map(x=>x.id===id?{...x,to:J.id,toPort:undefined,end:undefined}:x),...halves])}}setSnapTarget(null)};window.addEventListener('pointermove',move);window.addEventListener('pointerup',up)}
 const dragEdgeEndpoint=(edgeId:string,endName:'start'|'end',e:React.PointerEvent<SVGCircleElement>)=>{
  e.preventDefault();e.stopPropagation()
  const svg=e.currentTarget.ownerSVGElement!,edge=edges.find(x=>x.id===edgeId)
  if(!edge)return
  checkpoint()
  const movingFrom=endName==='start',otherId=movingFrom?edge.to:edge.from
  const controls=actuatorEdges(nodes,edges),targets=edges.filter(t=>t.id!==edgeId)
  let candidate:ReturnType<typeof nearestPort>=null,hit:ReturnType<typeof junctionCandidate>
  const move=(ev:PointerEvent)=>{
   const p=point(svg,ev.clientX,ev.clientY)
   candidate=nearestPort(svgPoint(svg,ev.clientX,ev.clientY),otherId)
   hit=candidate||controls.has(edgeId)?undefined:junctionCandidate(p,nodes,targets,zoom,controls)
   const end=candidate?freeEndAtPort(candidate.nodeId,candidate.port):hit?.p??p
   setSnapTarget(candidate);setJunctionSnap(hit?.p??null)
   setEdges(v=>v.map(x=>x.id!==edgeId?x:movingFrom?
    {...x,from:undefined,fromPort:undefined,start:end,waypoints:undefined}:
    {...x,to:undefined,toPort:undefined,end,waypoints:undefined}))
   setSaved(false)
  }
  const up=()=>{
   const target=hit?.edge
   const junction:Node|undefined=target&&hit?{id:uid(),kind:'junction',symbolType:'tee',tag:'',...hit.p,
    fluid:nodes.find(n=>n.id===target.from)?.fluid,slide:{a:target.from!,b:target.to!}}:undefined
   const nodeId=candidate?.nodeId??junction?.id,port=candidate?.port
   let halves:Edge[]=[]
   if(junction&&target&&hit){
    halves=splitRenderedEdge(target,nodes,hit,junction.id)
    explicitlyDeletedRef.current.add('edge:'+target.id)
    setNodes(v=>insertOnRun(v,target,junction))
   }
   if(nodeId)setEdges(v=>[...v.filter(x=>x.id!==target?.id).map(x=>x.id!==edgeId?x:movingFrom?
    {...x,from:nodeId,fromPort:port,start:undefined}:{...x,to:nodeId,toPort:port,end:undefined}),...halves])
   setSnapTarget(null);setJunctionSnap(null)
   window.removeEventListener('pointermove',move);window.removeEventListener('pointerup',up)
  }
  window.addEventListener('pointermove',move);window.addEventListener('pointerup',up)
 }
 const dragEdgeBend=(edgeId:string,e:React.PointerEvent<SVGCircleElement>)=>{
  e.preventDefault();e.stopPropagation();const svg=e.currentTarget.ownerSVGElement!,edge=edges.find(x=>x.id===edgeId);if(!edge)return;
  const axis=edgeAxis(edge),route=edgeRoute(edge,nodes),coordinate=(p:Point)=>axis==='x'?p.x:p.y;
  const targets=[coordinate(route[0]),coordinate(route[route.length-1])];
  for(const other of edges){if(other.id===edgeId)continue;const points=edgeRoute(other,nodes);for(let i=1;i<points.length;i++){if(Math.abs(coordinate(points[i])-coordinate(points[i-1]))<.01)targets.push(coordinate(points[i]))}}
  checkpoint();
  const move=(ev:PointerEvent)=>{const p=point(svg,ev.clientX,ev.clientY,branchAnchors?.byEdge.get(edgeId));let bend=coordinate(p);setGuideX(null);setGuideY(null);if(ev.shiftKey){const nearest=targets.reduce((best,value)=>Math.abs(value-bend)<Math.abs(best-bend)?value:best,targets[0]);if(Math.abs(nearest-bend)<=24){bend=nearest;if(axis==='x')setGuideX(bend);else setGuideY(bend)}}setEdges(v=>v.map(x=>x.id===edgeId?{...x,bend,bendAxis:axis,waypoints:undefined}:x));setSaved(false)};
  const up=()=>{setGuideX(null);setGuideY(null);window.removeEventListener('pointermove',move);window.removeEventListener('pointerup',up)};window.addEventListener('pointermove',move);window.addEventListener('pointerup',up)
 }
 const edgeDown=(edgeId:string,e:React.PointerEvent<SVGGElement>)=>{if(tool!=='select')return;e.preventDefault();e.stopPropagation();const svg=e.currentTarget.ownerSVGElement!,edge=edges.find(x=>x.id===edgeId);if(!edge)return;const route=edgeRoute(edge,nodes),a=route[0],b=route[route.length-1],start=point(svg,e.clientX,e.clientY);setSelected('');setSelectedIds([]);setSelectedShape(null);setSelectedEdge(edgeId);let moved=false;const move=(ev:PointerEvent)=>{const p=point(svg,ev.clientX,ev.clientY),dx=p.x-start.x,dy=p.y-start.y;if(!moved){if(Math.hypot(dx,dy)*zoom<4)return;checkpoint();moved=true;didDrag.current=true}setEdges(v=>v.map(x=>x.id===edgeId?{...x,from:undefined,to:undefined,fromPort:undefined,toPort:undefined,start:{x:a.x+dx,y:a.y+dy},end:{x:b.x+dx,y:b.y+dy},waypoints:undefined}:x));setSaved(false)},up=()=>{setTimeout(()=>{didDrag.current=false},0);window.removeEventListener('pointermove',move);window.removeEventListener('pointerup',up)};window.addEventListener('pointermove',move);window.addEventListener('pointerup',up)}
 const [junctionSnap,setJunctionSnap]=useState<Point|null>(null)
 const dragNode=(id:string,e:React.PointerEvent)=>{if(tool!=='select')return;e.preventDefault();e.stopPropagation();const group=selectedIds.includes(id)?selectedIds:[id],origins=new Map(nodes.filter(n=>group.includes(n.id)).map(n=>[n.id,{x:n.x,y:n.y}])),anchor=origins.get(id)!,dragEdges=new Map(edges.map(edge=>[edge.id,edge]));if(!selectedIds.includes(id)&&!e.shiftKey){setSelectedIds([id]);setSelected(id)}setSelectedEdge(null);setSelectedShape(null);const svg=(e.currentTarget as SVGGElement).ownerSVGElement!,branchAnchor=branchAnchors?.byNode.get(id),start=point(svg,e.clientX,e.clientY,branchAnchor);let captured=false,finalP:Point|null=null;
const dragged=nodes.find(n=>n.id===id)!
const singleJunction=group.length===1&&(dragged.kind==='junction'||dragged.symbolType==='tee'||dragged.symbolType==='cross')
const run=singleJunction?junctionRun(dragged,nodes,edges):undefined
const capacity=edges.filter(edge=>edge.from===id||edge.to===id).length+Number(!!dragged.ventsToAmbient)
const controls=singleJunction?actuatorEdges(nodes,edges):new Set<string>()
let incoming:ReturnType<typeof junctionCandidate>
const move=(ev:PointerEvent)=>{if(!captured){if(Math.hypot(ev.clientX-e.clientX,ev.clientY-e.clientY)<3)return
 if(layout)setDragLayout(layout)
 checkpoint();captured=true;didDrag.current=true;if(!selectedIds.includes(id)){setSelectedIds([id]);setSelected(id)}}const p=point(svg,ev.clientX,ev.clientY,branchAnchor);let dx=p.x-start.x,dy=p.y-start.y;if(ev.shiftKey){
  const selfNode=nodes.find(n=>n.id===id)!,snap=snapConnectedNode(selfNode,nodes,edges,group,{x:dx,y:dy});
  const alignH=snap?.axis==='x'||(!snap&&Math.abs(dx)>=Math.abs(dy)),snapped=!!snap;
  if(snap){dx=snap.delta.x;dy=snap.delta.y;setGuideX(snap.axis==='y'?snap.guide:null);setGuideY(snap.axis==='x'?snap.guide:null)}
  if(!snapped){
    let applied=false;
    if(alignH){const snap=nodes.filter(n=>!group.includes(n.id)).map(n=>n.y).sort((a,b)=>Math.abs(a-(anchor.y+dy))-Math.abs(b-(anchor.y+dy)))[0];if(snap!==undefined){dy=snap-anchor.y;setGuideY(snap);setGuideX(null);applied=true}}
    else{const snap=nodes.filter(n=>!group.includes(n.id)).map(n=>n.x).sort((a,b)=>Math.abs(a-(anchor.x+dx))-Math.abs(b-(anchor.x+dx)))[0];if(snap!==undefined){dx=snap-anchor.x;setGuideX(snap);setGuideY(null);applied=true}}
    if(!applied){setGuideX(null);setGuideY(null)}
  }
}
 const desired={x:anchor.x+dx,y:anchor.y+dy}
 const slide=run?projectToRoute(desired,run.route):undefined
 if(singleJunction&&!run&&!dragged.pressureTap&&capacity<=2){
  incoming=junctionCandidate(desired,nodes,edges,zoom,controls,id)
  if(incoming&&nodes.some(n=>n.id!==id&&n.kind==='junction'&&Math.hypot(n.x-desired.x,n.y-desired.y)<14/zoom))incoming=undefined
  setJunctionSnap(incoming?.p??null)
 }
 const snappedPoint=slide?.p??incoming?.p
 if(snappedPoint){dx=snappedPoint.x-anchor.x;dy=snappedPoint.y-anchor.y;setGuideX(null);setGuideY(null)}
 finalP={x:anchor.x+dx,y:anchor.y+dy};setNodes(v=>v.map(n=>{const origin=origins.get(n.id);return origin?{...n,x:Math.max(60,Math.min(canvasSize.w-60,origin.x+dx)),y:Math.max(55,Math.min(canvasSize.h-55,origin.y+dy))}:n}));
// Anchor fixed endpoints and compute every frame from the drag-start geometry.
const nextNodes=nodes.map(n=>{const origin=origins.get(n.id);return origin?{...n,x:Math.max(60,Math.min(canvasSize.w-60,origin.x+dx)),y:Math.max(55,Math.min(canvasSize.h-55,origin.y+dy))}:n});
setEdges(v=>v.map(e=>{
 const original=dragEdges.get(e.id)
 if(run&&slide&&original&&(e.id===run.a.id||e.id===run.b.id)){
  return {...e,waypoints:slideWaypoints(run,slide,original,id)}
 }
 if(!original?.waypoints?.length)return e
 if(!origins.has(original.from??'')&&!origins.has(original.to??''))return e;
 return{...e,waypoints:movedEdgeWaypoints(original,nodes,nextNodes)};
}));
setSaved(false)};const up=()=>{setGuideY(null);setGuideX(null);setJunctionSnap(null);setDragLayout(null)
 const jUp=dragged
 if(incoming&&finalP&&singleJunction){
  const target=incoming.edge,halves=splitRenderedEdge(target,nodes,incoming,id)
  explicitlyDeletedRef.current.add('edge:'+target.id)
  setNodes(v=>insertOnRun(v,target,{...jUp,kind:'junction',...incoming!.p,slide:{a:target.from!,b:target.to!}}))
  setEdges(v=>[...v.filter(edge=>edge.id!==target.id),...halves])
  setSelected(id);setSelectedIds([id]);setSaved(false)
 }else if(finalP&&singleJunction){const other=nodes.filter(n=>n.id!==id&&n.kind==='junction'&&Math.hypot(n.x-finalP!.x,n.y-finalP!.y)<=14/zoom).sort((m,n)=>Math.hypot(m.x-finalP!.x,m.y-finalP!.y)-Math.hypot(n.x-finalP!.x,n.y-finalP!.y))[0];if(other&&!jUp.pressureTap&&!other.pressureTap&&!jUp.part&&!jUp.tag&&!jUp.ventsToAmbient){setNodes(v=>v.filter(n=>n.id!==id).map(n=>{if(!n.slide||(n.slide.a!==id&&n.slide.b!==id))return n;let na=n.slide.a===id?other.id:n.slide.a,nb=n.slide.b===id?other.id:n.slide.b;if(na===n.id)na=jUp.slide&&jUp.slide.a!==other.id?jUp.slide.a:jUp.slide&&jUp.slide.b!==other.id?jUp.slide.b:na;if(nb===n.id)nb=jUp.slide&&jUp.slide.b!==other.id?jUp.slide.b:jUp.slide&&jUp.slide.a!==other.id?jUp.slide.a:nb;return{...n,slide:na===nb||na===n.id||nb===n.id?undefined:{a:na,b:nb}}}));setEdges(v=>v.map(e=>({...e,from:e.from===id?other.id:e.from,to:e.to===id?other.id:e.to})).filter(e=>!(e.from&&e.from===e.to&&e.from===other.id)));setSelected(other.id);setSelectedIds([other.id]);setSaved(false)}}setTimeout(()=>{didDrag.current=false},0);window.removeEventListener('pointermove',move);window.removeEventListener('pointerup',up)};window.addEventListener('pointermove',move);window.addEventListener('pointerup',up)}
 const marquee=(e:React.PointerEvent<SVGRectElement>)=>{if(tool!=='select')return;e.preventDefault();const svg=e.currentTarget.ownerSVGElement!,start=svgPoint(svg,e.clientX,e.clientY),extend=e.shiftKey;setSelectionBox({x1:start.x,y1:start.y,x2:start.x,y2:start.y});const move=(ev:PointerEvent)=>{const p=svgPoint(svg,ev.clientX,ev.clientY);setSelectionBox({x1:start.x,y1:start.y,x2:p.x,y2:p.y})};const up=(ev:PointerEvent)=>{const end=svgPoint(svg,ev.clientX,ev.clientY),minX=Math.min(start.x,end.x),maxX=Math.max(start.x,end.x),minY=Math.min(start.y,end.y),maxY=Math.max(start.y,end.y),moved=Math.abs(end.x-start.x)>3||Math.abs(end.y-start.y)>3,inside=moved?displayNodes.filter(n=>n.x>=minX&&n.x<=maxX&&n.y>=minY&&n.y<=maxY).map(n=>n.id):[],next=extend?[...new Set([...selectedIds,...inside])]:inside;setSelectedIds(next);setSelected(next.at(-1)??'');setSelectedEdge(null);setSelectedShape(null);setSelectionBox(null);window.removeEventListener('pointermove',move);window.removeEventListener('pointerup',up)};window.addEventListener('pointermove',move);window.addEventListener('pointerup',up)}
 const exportCanvas=async(format:'png'|'pdf')=>{const source=svgRef.current;if(!source)return;const light=theme==='light';
  const seen=new Set<string>();
  const entries=nodes.flatMap(n=>{
   if(n.kind==='junction'||n.kind==='tank'||['tank','asi','tca','tee','cross'].includes(n.symbolType??''))return[];
   const key=n.customId??n.symbolType??n.kind;if(seen.has(key))return[];seen.add(key);
   const label=(n.customId?customSymbols.find(s=>s.id===n.customId)?.name:librarySections.flatMap(s=>s.items).find(item=>item.symbolType===n.symbolType)?.label)??key.replaceAll('-',' ');
   if(['storage tank','asi','spark plug','vent','tca','cross fitting','t fitting'].includes(label.toLowerCase().replace(/[^a-z0-9]+/g,' ').trim()))return[];
   return[{label,ariaLabel:`${n.tag} ${n.kind}`,tank:false}];
  });
  const {svg:clone,width:cropW,height:totalH}=prepareDrawingExport(source,entries,colors,light,detail,displayEdges.map(e=>edgeRoute(e,displayNodes)));
  const xml=new XMLSerializer().serializeToString(clone),blob=new Blob([xml],{type:'image/svg+xml;charset=utf-8'}),url=URL.createObjectURL(blob),img=new Image();await new Promise<void>((resolve,reject)=>{img.onload=()=>resolve();img.onerror=()=>reject(new Error('Could not render diagram for export.'));img.src=url});const scale=Math.min(2,4096/cropW),canvas=document.createElement('canvas');canvas.width=Math.round(cropW*scale);canvas.height=Math.round(totalH*scale);const ctx=canvas.getContext('2d')!;ctx.fillStyle=light?'#ffffff':'#071018';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(img,0,0,canvas.width,canvas.height);URL.revokeObjectURL(url);if(format==='png'){const output=await new Promise<Blob>((resolve,reject)=>canvas.toBlob(blob=>blob?resolve(blob):reject(new Error('Could not encode PNG.')),'image/png'));const downloadUrl=URL.createObjectURL(output),a=document.createElement('a');a.href=downloadUrl;a.download='propflow-pid.png';a.click();window.setTimeout(()=>URL.revokeObjectURL(downloadUrl),1000)}else{const data=canvas.toDataURL('image/png');const pdf=new jsPDF({orientation:cropW>totalH?'landscape':'portrait',unit:'px',format:[cropW,totalH],hotfixes:['px_scaling']});pdf.addImage(data,'PNG',0,0,cropW,totalH);pdf.save('propflow-pid.pdf')}}
 const draw=(e:React.PointerEvent<SVGRectElement>)=>{if(!['line','rect','ellipse'].includes(tool))return;checkpoint();const svg=e.currentTarget.ownerSVGElement!,p=point(svg,e.clientX,e.clientY),id=uid(),type=tool as Shape['type'];setShapes(v=>[...v,{id,type,x1:p.x,y1:p.y,x2:p.x,y2:p.y,stroke:'#c7d3dc',fill:'transparent'}]);const move=(ev:PointerEvent)=>{const q=point(svg,ev.clientX,ev.clientY);setShapes(v=>v.map(s=>s.id===id?{...s,x2:q.x,y2:q.y}:s))};const up=()=>{setTool('select');setSelectedShape(id);setSaved(false);window.removeEventListener('pointermove',move);window.removeEventListener('pointerup',up)};window.addEventListener('pointermove',move);window.addEventListener('pointerup',up)}
 const removeSelected=()=>{if(readOnlyRef.current)return;if(!selectedShape&&!selectedEdge&&!selectedIds.length)return;checkpoint();if(selectedShape){explicitlyDeletedRef.current.add('shape:'+selectedShape);setShapes(v=>v.filter(s=>s.id!==selectedShape));setSelectedShape(null)}else{const result=deleteDiagramEntities(nodes,edges,selectedEdge?[]:selectedIds,selectedEdge?[selectedEdge]:[]);for(const id of result.deletedNodes)explicitlyDeletedRef.current.add('node:'+id);for(const id of result.deletedEdges)explicitlyDeletedRef.current.add('edge:'+id);setNodes(result.nodes);setEdges(result.edges);setSelected('');setSelectedIds([]);setSelectedEdge(null)}setSaved(false)}
 const dragLibrary=(payload:LibraryItem|{label:string;kind:'custom';symbolType:'custom';prefix:string;customId:string},e:React.DragEvent<HTMLButtonElement>)=>{sidebarDragging.current=true;e.dataTransfer.effectAllowed='copy';e.dataTransfer.setData('application/x-propflow-component',JSON.stringify(payload))}
 const dropLibrary=(e:React.DragEvent<SVGSVGElement>)=>{if(readOnlyRef.current)return;const raw=e.dataTransfer.getData('application/x-propflow-component');if(!raw||!svgRef.current)return;e.preventDefault();e.stopPropagation();try{const item=JSON.parse(raw) as LibraryItem&{customId?:string};add(item.kind,false,item.symbolType,item.prefix,item.customId,point(svgRef.current,e.clientX,e.clientY))}catch{/* ignore foreign drag data */}sidebarDragging.current=false}
 useEffect(()=>{if(publicOnly)return;let cancelled=false;void(async()=>{try{const names=await listProjectNames();if(!cancelled){setProjectNames(names);const list=Object.keys(names);if(list.length)setAvailableProjects(prev=>Array.from(new Set([...prev,...list])))}}catch(error){console.error('Could not load project list',error)}})();return()=>{cancelled=true}},[])
  const [screen,setScreen]=useState<'landing'|'tutorial'|'editor'>(()=>{const share=new URLSearchParams(window.location.search).get('share');return share||publicOnly?'editor':'landing'});
  useEffect(()=>{
   if(screen!=='editor'||!hydrated||(!sharedInventoryScope&&!shareInventoryScope))return;
   let active=true,loading=false;
   const refresh=async()=>{
    if(loading||document.visibilityState==='hidden')return;
    loading=true;
    try{
     const catalog=sharedInventoryScope?await ensureSharedInventory():await loadSharedInventory();
     if(!active)return;
     if(catalog)acceptInventory(catalog);
     setInventoryError('');
    }catch{
     if(active)setInventoryError('Could not load the shared parts catalog. Retrying…');
    }finally{loading=false}
   };
   void refresh();
   const interval=window.setInterval(()=>{void refresh()},5000);
   window.addEventListener('focus',refresh);
   return()=>{active=false;window.clearInterval(interval);window.removeEventListener('focus',refresh)};
  },[screen,hydrated,sharedInventoryScope,shareInventoryScope]);
  const [tourMode,setTourMode]=useState(false);const [tourKey,setTourKey]=useState(0);const [tourPhase,setTourPhase]=useState<'build'|'sop'>('build');const [sopPlayed,setSopPlayed]=useState(false);const [sopSafingSeen,setSopSafingSeen]=useState(false);const [editingRef,setEditingRef]=useState(false);const [tourRef,setTourRef]=useState<{nodes:Node[];edges:Edge[]}|null>(null);const skipToSop=()=>{const ref=tourRef??DEFAULT_TOUR_REF;setNodes(structuredClone(ref.nodes) as Node[]);setEdges(structuredClone(ref.edges) as Edge[]);setSop(emptySop());setSopPlayed(false);setSopSafingSeen(false);setTourPhase('sop');setView('sop')};
  const startTour=async()=>{if(screen==='editor'&&hydrated&&hasPendingChanges()&&!(await saveProject()))return;setEditingRef(false);setTourPhase('build');setTourKey(k=>k+1);setTourMode(true);setView('diagram');setProjectId('tour-local');setScreen('editor');};
  useEffect(()=>{if(projectId!=='tour-local')setEditingRef(false)},[projectId]);
  const editReference=()=>{const ref=tourRef??DEFAULT_TOUR_REF;setNodes(structuredClone(ref.nodes) as Node[]);setEdges(structuredClone(ref.edges) as Edge[]);setSop(emptySop());setSopPlayed(false);setSopSafingSeen(false);setView('diagram');setTourMode(false);setEditingRef(true)};
 const [showBackups,setShowBackups]=useState(false)
 const backupProject=screen==='editor'&&hydrated&&!tourMode&&!editingRef&&!projectId.startsWith('share-')&&projectId!=='tour-local'?projectId:null
 const {api:historyApi,failed:backupFailed}=useLocalHistory(backupProject)
 useLayoutEffect(()=>{
  if(!backupProject||!hydratedRef.current)return
  const doc=planningDoc()
  const name=projectName||exportName()
  historyApi.current?.capture({name,configuration:testPlans.find(t=>t.id===testId)?.name||'Baseline',
    nodes:nodes.length,pipes:edges.length,serialize:()=>serializeProjectJSON(doc,name,null,sharedInventoryScope?inventory?.parts:undefined)
  },pushGuard.current)
 },[backupProject,testId,sequenceId,nodes,edges,shapes,projectParts,customSymbols,symbolOverrides,canvasSize,sop,testPlans,baselineSequences,failureAnalysis,projectName,inventory])
 const viewBackups=async()=>{await historyApi.current?.flush();setShowBackups(true)}
 const openBackup=async(json:string)=>{
  const {doc,name}=await parseProjectFile(new File([json],'recovery.json',{type:'application/json'}))
  if(backupProject&&!projectId.startsWith('local-')&&!publicOnly&&hasPendingChanges()&&!(await saveProject())){
   throw Error('The current project has unsaved changes. Download the backup instead or retry after saving.')
  }
  const localId='local-'+name+'-recovered-'+Date.now()
  localDocsRef.current.set(localId,{...doc,projectName:(doc.projectName||name)+' (recovered)'})
  setAvailableProjects(list=>[...list,localId])
  setShowBackups(false)
  openImportedProject(localId)
 }
  const saveReference=async()=>{try{await saveTourReference({nodes:nodes as unknown[],edges:edges as unknown[]});setTourRef({nodes:structuredClone(nodes),edges:structuredClone(edges)});window.alert('Practice P&ID saved. Skip to SOP building will now load this diagram.')}catch(error){window.alert(error instanceof Error?error.message:'Could not save practice P&ID')}};
  useEffect(() => {
    if (screen !== 'editor') return;
    let cancelled = false;
    setHydrated(false);
    setSaved(false); setLoadError(''); setSaveError(''); setIsSaving(false);
    hydratedRef.current = false;
    lastPushedRef.current = null;
    lastPersistedHashRef.current = '';
    explicitlyDeletedRef.current.clear();
    pendingLocalRef.current = false;
    setUndoDepth(0); setRedoDepth(0);
    const collab = createCollabDoc();
    collabRef.current = collab;
    const isReadOnly = projectId.startsWith('share-');
    const durable = !isReadOnly && !publicOnly && projectId !== 'tour-local' && !projectId.startsWith('local-');
    readOnlyRef.current = isReadOnly;
    setTool('select'); setConnectStart(null);
    const sb = getSupabase();
    let replayingRecovery = false;
    let lastServerRevision = '';
    let recovery: Awaited<ReturnType<typeof openProjectRecovery>> | null = null;
    const store = {
      load: () => loadProjectSnapshot(projectId),
      compareAndSwap: async (doc: ProjectDoc, previous: Awaited<ReturnType<typeof loadProjectSnapshot>>) => {
        // Capture before yielding: edits arriving during the network request
        // remain journaled until the next acknowledged snapshot.
        const captured = recovery?.capture();
        const saved = await compareAndSwapProjectDoc(projectId, doc, previous);
        if (saved) lastServerRevision = saved.updatedAt ?? '';
        if (saved && captured) void captured.then(ids => recovery?.acknowledge(ids)).catch(error => console.error('Backup cleanup failed', error));
        return saved;
      },
    };
    const persistence = createProjectPersistence(collab, store, {
      isActive: () => !cancelled,
      onAcknowledged: hash => {
        if (cancelled) return;
        lastPersistedHashRef.current = hash;
        setSaveError('');
        const clean = JSON.stringify(docToProject(collab)) === hash;
        setSaved(clean);
        if (clean && recovery) {
          const journal = recovery;
          void journal.capture().then(ids => journal.acknowledge(ids)).catch(error => console.error('Backup cleanup failed', error));
        }
      },
    });
    let persistTimer: number | undefined;
    const persistNow = async () => {
      if (cancelled || !durable || !hydratedRef.current) return;
      window.clearTimeout(persistTimer);
      await persistence.save();
      // A cosmetic project-list name failure must not turn a durable save into
      // a failed save or prevent the editor from switching projects.
      const name = docToProject(collab).projectName;
      if (name && !cancelled) void renameProject(projectId, name).catch(error => console.error('Project list name sync failed', error));
    };
    persistNowRef.current = persistNow;
    const schedulePersist = () => {
      if (cancelled || !durable || !hydratedRef.current || !sb) return;
      window.clearTimeout(persistTimer);
      persistTimer = window.setTimeout(() => {
        void persistNow().catch(error => {
          console.error('Autosave failed; will retry', error);
          if (!cancelled) { setSaved(false); setSaveError(error instanceof Error ? error.message : 'Could not reach the server. Retrying.'); schedulePersist(); }
        });
      }, 1000);
    };
    const refreshUndoDepths = () => syncUndoDepths(collab);
    collab.undoManager.on('stack-item-added', refreshUndoDepths);
    collab.undoManager.on('stack-item-popped', refreshUndoDepths);
    collab.undoManager.on('stack-cleared', refreshUndoDepths);
    setLocalPresence(collab, identityRef.current, null, []);
    const syncDocToReact=()=>{const state=readDocState(collab);lastPushedRef.current=state;pushGuard.current=true;setNodes(state.nodes as Node[]);setEdges(state.edges as Edge[]);setShapes(state.shapes as Shape[]);setProjectParts((state.parts as Part[])??[]);setCustomSymbols((state.customSymbols as CustomSymbol[])??[]);setSymbolOverrides((state.symbolOverrides as Partial<Record<SymbolType,CustomSymbol>>)??{});applyPlanning(state as ProjectDoc);const context=selectionRef.current,current=selectedDiagram({...state,sop:state.sop as SopDocument,sequences:state.sequences??[]},state.testPlans??[],context.testId,context.sequenceId),visible=current.source,nodeIds=new Set((visible.nodes as Node[]).map(n=>n.id)),edgeIds=new Set((visible.edges as Edge[]).map(e=>e.id)),shapeIds=new Set((visible.shapes as Shape[]).map(s=>s.id));setSelected(id=>nodeIds.has(id)?id:'');setSelectedIds(ids=>ids.every(id=>nodeIds.has(id))?ids:ids.filter(id=>nodeIds.has(id)));setSelectedEdge(id=>id&&edgeIds.has(id)?id:null);setSelectedShape(id=>id&&shapeIds.has(id)?id:null)};
    const onDocUpdate = (update: Uint8Array, origin: unknown) => {
      if (origin === 'init' || cancelled || !hydratedRef.current) return;
      if (!replayingRecovery) recovery?.append(update);
      if (origin !== 'remote' && !suppressBroadcast.current) syncHandleRef.current?.broadcastUpdate(update);
      if (!suppressReactSync.current && !pendingLocalRef.current) syncDocToReact();
      setSaved(false);
      schedulePersist();
    };
    collab.doc.on('update', onDocUpdate);
    const enrichProject=(project:ProjectDoc,library:LibraryDoc|null)=>{const projCustoms=((project as any).customSymbols??[]) as CustomSymbol[],projOverrides=((project as any).symbolOverrides??{}) as Partial<Record<SymbolType,CustomSymbol>>,loadedCustom=mergeCustomSymbols(projCustoms,(library?.customSymbols??[]) as CustomSymbol[]),loadedOverrides=(library?(library.symbolOverrides??{}):projOverrides) as Partial<Record<SymbolType,CustomSymbol>>;setCustomSymbols(loadedCustom);setSymbolOverrides(loadedOverrides);const libTourRef=(library as any)?.tourReference as {nodes:Node[];edges:Edge[]}|undefined;if(libTourRef&&libTourRef.nodes&&libTourRef.nodes.length)setTourRef(libTourRef);const enrichedNodes=(project.nodes as Node[]).map(n=>{const normalized:Node={...n,fluid:n.fluid==='Fuel'?'IPA':n.fluid,fluidLocked:n.kind==='tank'?true:n.fluidLocked},drawing=normalized.customId?loadedCustom.find(s=>s.id===normalized.customId):normalized.symbolType?(loadedOverrides[normalized.symbolType]??editableBuiltIns[normalized.symbolType]):undefined;return drawing?{...normalized,...symbolPortRadii(drawing)}:normalized});const enrichedNodeIds=new Set(enrichedNodes.map(n=>n.id));const enriched:ProjectDoc={nodes:enrichedNodes,parts:((project as any).parts??[]) as Part[],customSymbols:loadedCustom,symbolOverrides:loadedOverrides,edges:(project.edges as Edge[]).filter(edge=>(!edge.from||enrichedNodeIds.has(edge.from))&&(!edge.to||enrichedNodeIds.has(edge.to))).map(edge=>{const from=enrichedNodes.find(n=>n.id===edge.from),to=enrichedNodes.find(n=>n.id===edge.to);return{...edge,fromPort:from?.symbolType==='relief-valve'&&edge.fromPort==='bottom'?'left':edge.fromPort,toPort:to?.symbolType==='relief-valve'&&edge.toPort==='bottom'?'left':edge.toPort}}),shapes:(project.shapes as Shape[]|undefined)??[],canvasSize:project.canvasSize??{w:850,h:580},sop:(project.sop as SopDocument|undefined)??emptySop(),projectName:project.projectName||namesRef.current[projectId]||projectId,testPlans:project.testPlans??[],sequences:project.sequences??[],failureAnalysis:project.failureAnalysis??emptyFailures()};return enriched;};const hydrate=(project:ProjectDoc,library:LibraryDoc|null)=>{const enriched=enrichProject(project,library);const enrichedNodes=enriched.nodes as Node[];suppressReactSync.current=true;restoreProject(collab,project);const restored=readDocState(collab);pushStateToDoc(collab,enriched as DocState,restored);suppressReactSync.current=false;collab.undoManager.clear();lastPushedRef.current=readDocState(collab);hydratedRef.current=true;lastPersistedHashRef.current=JSON.stringify(docToProject(collab));pushGuard.current=true;setSop(enriched.sop as SopDocument);setNodes(enrichedNodes);setEdges(enriched.edges as Edge[]);setShapes(enriched.shapes as Shape[]);setCanvasSize(enriched.canvasSize);setSelected('');setSelectedIds([]);setSelectedEdge(null);setSelectedShape(null);setProjectParts(enriched.parts??[]);applyPlanning(enriched,true);setSaved(true);setHydrated(true)};
    let initialSnapshot: ProjectDoc | null = null;
    const refreshFromServer = async () => {
      if (!durable || !hydratedRef.current || cancelled) return;
      const revision = await loadProjectUpdatedAt(projectId);
      if (cancelled) return;
      if (revision && Date.parse(revision) === Date.parse(lastServerRevision)) {
        if (JSON.stringify(docToProject(collab)) !== lastPersistedHashRef.current) schedulePersist();
        return;
      }
      const remote = await store.load();
      if (cancelled || !remote) return;
      mergePersistedProject(collab, remote.doc, initialSnapshot);
      initialSnapshot = remote.doc;
      lastServerRevision = remote.updatedAt ?? '';
      // Also retries unsent changes after reconnect, even when no broadcast or
      // Postgres notification arrived (sleeping/background tabs, dropped WS).
      if (JSON.stringify(docToProject(collab)) !== lastPersistedHashRef.current) schedulePersist();
    };
    const recoverConnection = () => { void refreshFromServer().catch(error => console.error('Refresh failed', error)); };
    const flushOnHide = () => { if (document.visibilityState === 'hidden') void persistNow().catch(() => {}); else recoverConnection(); };
    const beforeUnload = (event: BeforeUnloadEvent) => {
      if (durable && hydratedRef.current && JSON.stringify(docToProject(collab)) !== lastPersistedHashRef.current) {
        void persistNow().catch(() => {});
        event.preventDefault(); event.returnValue = '';
      }
    };
    window.addEventListener('online', recoverConnection);
    window.addEventListener('focus', recoverConnection);
    window.addEventListener('beforeunload', beforeUnload);
    document.addEventListener('visibilitychange', flushOnHide);
    void (async () => {
      try {
        if (projectId.startsWith('local-')) {
          const local = localDocsRef.current.get(projectId);
          if (!cancelled) hydrate(local ?? { ...emptyProjectDoc(), sop: emptySop() }, null);
          return;
        }
        if (publicOnly || projectId === 'tour-local') {
          const library = publicOnly ? null : await loadLibrary().catch(() => null);
          if (!cancelled) hydrate({ ...emptyProjectDoc(), sop: emptySop() }, library);
          return;
        }
        if (isReadOnly) {
          const resolved = await resolveShareToken(projectId.slice('share-'.length));
          if (!resolved) throw new Error('Share link is invalid or expired');
          shareSourceRef.current = resolved.projectId;
          const [project, library] = await Promise.all([loadProjectDoc(resolved.projectId), loadLibrary()]);
          if (!cancelled) hydrate(project ?? { ...emptyProjectDoc(), sop: emptySop() }, library);
          return;
        }
        if (!sb) throw new Error('Supabase is not configured');
        await ensureProject(projectId, projectId);
        const library = await loadLibrary();
        if (cancelled) return;
        const snapshot = await loadCanonicalProject(store, project => enrichProject(project, library));
        if (cancelled) return;
        initialSnapshot = snapshot.doc;
        lastServerRevision = snapshot.updatedAt ?? '';
        persistence.setBase(snapshot.doc);
        try {
          const journal = await openProjectRecovery(projectId);
          if (cancelled) { journal.close(); return; }
          recovery = journal;
        } catch (error) { console.error('Local recovery unavailable', error); }
        hydrate(snapshot.doc, library);
        void (async()=>{
          try{
            let catalog=await ensureSharedInventory();
            const known=new Set(catalog.parts.map(part=>part.id));
            const missing=(snapshot.doc.parts??[]).filter(part=>!known.has(part.id));
            if(missing.length)catalog=await saveSharedInventory({type:'include',parts:missing});
            if(!cancelled)acceptInventory(catalog);
          }catch{
            if(!cancelled)setInventoryError('Could not load the shared parts catalog. Retrying…');
          }
        })();
        if (recovery?.updates.length) {
          // Suppress journaling the replay itself; original records remain until
          // the recovered history is safely on the server.
          replayingRecovery = true;
          try { for (const update of recovery.updates) Y.applyUpdate(collab.doc, update, 'remote'); }
          finally { replayingRecovery = false; }
          syncDocToReact();
          setSaved(false);
        }
        const handle = attachRealtimeSync(sb, projectId, collab, {
          onRemoteUpdate: update => {
            if (cancelled) return;
            try { Y.applyUpdate(collab.doc, update, 'remote'); }
            catch (error) { console.error('applyUpdate failed', error); }
          },
          onPeersChanged: () => { if (!cancelled) setPeers(readPeers(collab)); },
          onRealtimeUp: recoverConnection,
        });
        syncHandleRef.current = handle;
        const dbSync = attachDbSync(sb, projectId, {
          onRemoteDoc: (remote, updatedAt) => {
            if (!cancelled && hydratedRef.current) {
              mergePersistedProject(collab, remote, initialSnapshot);
              initialSnapshot = remote;
              lastServerRevision = updatedAt;
            }
          },
        });
        dbSyncRef.current = dbSync;
        handle.setHydrated();
        // Close the fetch/subscribe window and persist normalized legacy data.
        recoverConnection();
        schedulePersist();
      } catch (error) {
        console.error('Project load failed', error);
        if (!cancelled) { hydratedRef.current = false; setSaved(false); setHydrated(false); setLoadError(error instanceof Error ? error.message : 'Could not load this project. Please retry.'); }
      }
    })();
    const heartbeat = globalThis.setInterval(() => {
      if (cancelled || !hydratedRef.current || !durable) return;
      setLocalPresence(collab, identityRef.current, cursorRef.current, selectedIdsRef.current ?? []);
      setPeers(readPeers(collab));
      recoverConnection();
    }, 15000);
    return () => {
      cancelled = true;
      globalThis.clearInterval(heartbeat);
      window.clearTimeout(persistTimer);
      window.removeEventListener('online', recoverConnection);
      window.removeEventListener('focus', recoverConnection);
      window.removeEventListener('beforeunload', beforeUnload);
      document.removeEventListener('visibilitychange', flushOnHide);
      syncHandleRef.current?.leave(); syncHandleRef.current = null;
      dbSyncRef.current?.leave(); dbSyncRef.current = null;
      collab.doc.off('update', onDocUpdate);
      collab.undoManager.off('stack-item-added', refreshUndoDepths);
      collab.undoManager.off('stack-item-popped', refreshUndoDepths);
      collab.undoManager.off('stack-cleared', refreshUndoDepths);
      collabRef.current = null;
      persistNowRef.current = async () => {};
      setPeers([]);
      recovery?.close();
      collab.awareness.destroy();
      collab.doc.destroy();
    };
  }, [projectId, screen, loadAttempt]);
  useEffect(()=>{if(!hydrated||publicOnly||readOnlyRef.current)return;pendingLocalRef.current=true;if(pushGuard.current){pushGuard.current=false;pendingLocalRef.current=false;return}const collab=collabRef.current;if(!collab)return;suppressReactSync.current=true;try{const st=planningDoc() as DocState;if(pushStateToDoc(collab,st,lastPushedRef.current,explicitlyDeletedRef.current)){lastPushedRef.current=st;explicitlyDeletedRef.current.clear()}}finally{suppressReactSync.current=false;pendingLocalRef.current=false}},[hydrated,nodes,edges,shapes,projectParts,customSymbols,symbolOverrides,canvasSize,sop,testPlans,baselineSequences,failureAnalysis,projectName])
  useEffect(()=>{if(hydrated&&projectId.startsWith('local-'))localDocsRef.current.set(projectId,planningDoc())},[hydrated,projectId,nodes,edges,shapes,projectParts,customSymbols,symbolOverrides,canvasSize,sop,testPlans,baselineSequences,failureAnalysis,projectName])
  useEffect(()=>{const collab=collabRef.current;if(!collab||!hydrated||publicOnly||readOnlyRef.current)return;selectedIdsRef.current=selectedIds;setLocalPresence(collab,identityRef.current,cursorRef.current,selectedIds)},[hydrated,selectedIds])
  const trackCursor=(e:React.PointerEvent<SVGSVGElement>)=>{const collab=collabRef.current,svg=svgRef.current;if(!collab||!svg||!hydrated||publicOnly||readOnlyRef.current)return;const p=point(svg,e.clientX,e.clientY),now=Date.now();if(now-lastCursorSent.current<60)return;lastCursorSent.current=now;const cursor={x:Math.round(p.x),y:Math.round(p.y)};cursorRef.current=cursor;setLocalPresence(collab,identityRef.current,cursor,selectedIds)}
  const clearCursor=()=>{const collab=collabRef.current;if(!collab)return;cursorRef.current=null;setLocalPresence(collab,identityRef.current,null,selectedIds)}
  useEffect(()=>{const key=(e:KeyboardEvent)=>{if(readOnlyRef.current||workshopTarget||view==='sop'||view==='failures')return;const typing=e.target instanceof HTMLInputElement||e.target instanceof HTMLSelectElement||e.target instanceof HTMLTextAreaElement||(e.target instanceof HTMLElement&&e.target.isContentEditable)||!!document.querySelector('.feedback-shade'),k=e.key.toLowerCase();if(e.key==='Escape'){cancelBisect();setConnectStart(null);return}if(bisectPreview&&!typing&&(e.key==='Enter'||k==='r')){e.preventDefault();if(e.key==='Enter')bisect(bisectPreview.axis,bisectPreview.axis==='x'?bisectPreview.x:bisectPreview.y);else{const axis=bisectPreview.axis==='x'?'y':'x';setBisectPreview(p=>p?{...p,axis}:null);setGuideX(axis==='x'?bisectPreview.x:null);setGuideY(axis==='y'?bisectPreview.y:null);setTool(axis==='x'?'bisect-x':'bisect-y')}return}if(e.altKey&&k==='a'&&!typing){e.preventDefault();const all=nodes.map(n=>n.id);setSelectedIds(all);setSelected(all.at(-1)??'');setSelectedEdge(null);setSelectedShape(null)}else if((e.ctrlKey||e.metaKey)&&k==='z'&&e.shiftKey&&!typing){e.preventDefault();redo()}else if((e.ctrlKey||e.metaKey)&&k==='z'&&!typing){e.preventDefault();undo()}else if((e.ctrlKey||e.metaKey)&&k==='y'&&!typing){e.preventDefault();redo()}else if(['arrowleft','arrowright','arrowup','arrowdown'].includes(k)&&!typing&&selectedIds.length){e.preventDefault();nudgeSelected(k,e.shiftKey)}else if((e.key==='Delete'||e.key==='Backspace')&&!typing)removeSelected();else if(k==='r'&&!typing){e.preventDefault();rotateSelected()}};window.addEventListener('keydown',key);return()=>window.removeEventListener('keydown',key)})
  useEffect(()=>{const context=(document as Document&{modelContext?:{registerTool:(tool:unknown,options?:{signal?:AbortSignal})=>void|Promise<void>}}).modelContext;if(!context?.registerTool)return;const lifecycle=new AbortController();void Promise.resolve(context.registerTool({name:'add_pid_component',title:'Add P&ID component',description:'Add a tank, valve, sensor, regulator, or ambient vent to the visible canvas.',inputSchema:{type:'object',properties:{kind:{type:'string',enum:['tank','valve','sensor','regulator','ambient']}},required:['kind'],additionalProperties:false},annotations:{readOnlyHint:false,untrustedContentHint:false},execute:(input:unknown)=>{const kind=(input as {kind?:Kind}).kind;if(!kind||!['tank','valve','sensor','regulator','ambient'].includes(kind))throw new Error('Unsupported component');add(kind);return{added:kind}}},{signal:lifecycle.signal})).catch(()=>{});return()=>lifecycle.abort()},[])
  const importModal=showBackups?<LocalBackups project={backupProject??undefined} close={()=>setShowBackups(false)} open={openBackup} download={downloadJSONText}/>:importDraft?<ImportProjectModal draft={importDraft} busy={importBusy} error={importError} canCurrent={screen==='editor'&&hydrated&&!readOnlyRef.current&&!tourMode} canServer={!!user&&!!getSupabase()&&!publicOnly} onConfirm={d=>{void confirmImport(d)}} onClose={()=>{if(!importBusy){setImportDraft(null);setImportError('')}}}/>:null
  const mobileFitKey=useRef('');
  useEffect(()=>{if(screen!=='editor'||!hydrated||view!=='diagram'||!nodes.length||!window.matchMedia('(max-width:900px), (max-width:1100px) and (max-height:600px) and (pointer:coarse)').matches)return;const key=projectId+':'+testId;if(mobileFitKey.current===key)return;mobileFitKey.current=key;requestAnimationFrame(()=>{const el=canvasScrollRef.current;if(!el)return;const points=nodes.flatMap(n=>{const b=nodeVisualBounds(n);return [{x:n.x+b.x1,y:n.y+b.y1},{x:n.x+b.x2,y:n.y+b.y2}]}).concat(edges.flatMap(e=>edgeRoute(e,nodes)));if(!points.length)return;const x=Math.min(...points.map(p=>p.x)),y=Math.min(...points.map(p=>p.y)),w=Math.max(...points.map(p=>p.x))-x,h=Math.max(...points.map(p=>p.y))-y,z=Math.min(1,(el.clientWidth-24)/(w+40),(el.clientHeight-24)/(h+40));setZoom(z);requestAnimationFrame(()=>{el.scrollLeft=Math.max(0,(x-20)*z);el.scrollTop=Math.max(0,(y-20)*z)})})},[screen,hydrated,view,projectId,testId,nodes.length]);
  const appHeader=<header>{tourMode&&<TourGuide key={tourKey+'-'+tourPhase} phase={tourPhase} nodes={nodes} edges={edges} view={view} sop={{steps:sop.steps.length,titled:sop.steps.filter(s=>s.title.trim()).length,actions:sop.steps.reduce((n,s)=>n+s.actions.length,0),initialAllClosed:(()=>{const vs=nodes.filter(n=>n.kind==='valve');return vs.length>0&&vs.every(v=>(sop.initial[v.id]??v.state??'closed')==='closed')})(),played:sopPlayed,safingSeen:sopSafingSeen}} onStartSop={()=>{setTourPhase('sop');setView('sop');setSopPlayed(false);setSopSafingSeen(false)}} onSkipToSop={skipToSop} onEditReference={editReference} onExit={()=>{setTourMode(false);setScreen('landing')}} onOpenTutorial={()=>{setTourMode(false);setScreen('tutorial')}} onKeepBuilding={()=>setTourMode(false)}/>}<button className="menu-toggle" aria-label="Toggle component library" onClick={()=>document.body.classList.toggle('sidebar-open')}><Menu size={18}/></button><div className="brand" onClick={async()=>{if(!projectId.startsWith('share-')&&!publicOnly&&!isSaving){if(hydrated&&!projectId.startsWith('local-')&&hasPendingChanges()&&!(await saveProject()))return;setTourMode(false);setScreen('landing')}}} title="Back to home" style={{cursor:'pointer'}}><div className="mark"><Waypoints size={19}/></div><div><b>PropFlow</b><span>Flow Systems Studio</span></div></div><div className="project"><i></i>{(tourMode||editingRef)?<span className="tour-project-name">{editingRef?'Practice P&ID':'Training Lab'}</span>:<select value={projectId} disabled={isSaving} onChange={async e=>{const nextProjectId=e.target.value;if(hydrated&&!projectId.startsWith('local-')&&hasPendingChanges()&&!(await saveProject()))return;setTourMode(false);setHydrated(false);setNodes([]);setEdges([]);setShapes([]);setSelected('');setSelectedIds([]);setSelectedEdge(null);setSelectedShape(null);setProjectId(nextProjectId)}}>{projectId.startsWith('share-')&&<option value={projectId}>Shared read-only</option>}{availableProjects.map(id=><option key={id} value={id}>{projectNames[id]||id.toUpperCase()}</option>)}</select>}{!tourMode&&!projectId.startsWith('share-')&&<button className="new-project" onClick={createProject} title="Create a new project" aria-label="Create a new project"><Plus size={14}/></button>}<small>{projectId.startsWith('share-')?'read-only shared project':projectId.startsWith('local-')?'local only — Save downloads a JSON backup':editingRef?'default for Training Lab':tourMode?'practice canvas':'shared live project'}</small></div><select className="default-pressure-label" aria-label="Default pressure label" title="Changes display labels only. Pressure calculations use psig." value={pressureLabel} onChange={e=>changePressureLabel(e.target.value as PressureLabelUnit)}><option value="psig">psig</option><option value="psia">psia</option></select><div className="actions"><ComponentFinder nodes={nodes.map(n=>({...n,name:n.customId?customSymbols.find(s=>s.id===n.customId)?.name:librarySections.flatMap(s=>s.items).find(item=>item.symbolType===n.symbolType)?.label}))} onPick={id=>{setView('diagram');setSelected(id);setSelectedIds([id]);setSelectedEdge(null);setSelectedShape(null);setSideTab('inspector');setPanelCollapsed(false);document.body.classList.remove('panel-open');requestAnimationFrame(()=>{const n=displayNodes.find(n=>n.id===id),el=canvasScrollRef.current;if(n&&el)el.scrollTo({left:Math.max(0,n.x*zoom-el.clientWidth/2),top:Math.max(0,n.y*zoom-el.clientHeight/2),behavior:'smooth'})})}}/><span title={saveError||undefined} className={!saved?'unsaved':isSaving?'saving':'saved'}>{readOnlyRef.current?'Read-only':isSaving?'Saving…':saveError?'Save failed — retrying':saved?'All changes saved':'Unsaved changes'}</span>{!projectId.startsWith('share-')&&!publicOnly&&projectId!=='tour-local'&&<button className="ghost" onClick={shareProject}>Share</button>}<span className="identity" style={{display:'inline-flex',alignItems:'center',gap:6,fontSize:12,opacity:.85}} title={peers.length?`Online now: ${peers.map(p=>p.name).join(', ')}`:'Only you here right now'}><i style={{background:identity.color,width:10,height:10,borderRadius:'50%',display:'inline-block'}}></i>{identity.name}{peers.length>0&&` +${peers.length}`}</span>{!publicOnly&&getSupabase()&&(user?<span className="auth-user" title={user.email??'Signed in'}><i></i>{user.email?.split('@')[0]}<button className="ghost" onClick={signOut}>Sign out</button></span>:<button className="ghost mobile-auth" onClick={signInWithMit} title="Sign in with MIT Touchstone">Sign in with MIT</button>)}{editingRef&&<><button className="ghost" onClick={()=>{void saveReference()}}>Save practice P&ID</button><button className="ghost" onClick={()=>{setEditingRef(false);startTour()}}>Back to Training Lab</button></>}<button className="ghost" data-tour="restart-tour" onClick={startTour}><GraduationCap size={15}/>Training lab</button>{!readOnlyRef.current&&<button className="ghost" onClick={saveProject}><Save size={15}/>Save</button>} {backupProject&&<button className="ghost" onClick={viewBackups} title="Open a separate recovery copy from this browser">{backupFailed?'Local backup failed':'Local backups'}</button>}<button className="ghost" onClick={downloadProjectJSON} disabled={!hydrated} title="Download this project as a JSON file"><Download size={15}/>Download JSON</button><button className="ghost" onClick={()=>jsonFileRef.current?.click()} title={projectId.startsWith('share-')?'Import a project JSON as your own copy':'Import JSON into a new test configuration or a new project'}><Upload size={15}/>Import JSON</button><input ref={jsonFileRef} type="file" accept=".json,application/json" style={{display:'none'}} onChange={e=>{const f=e.target.files?.[0];e.target.value='';void onImportFile(f??undefined)}}/>{!publicOnly&&getSupabase()&&<><button className="ghost" onClick={()=>setTheme(theme==='dark'?'light':'dark')} title={theme==='dark'?'Switch to light mode':'Switch to dark mode'}>{theme==='dark'?<Sun size={15}/>:<Moon size={15}/>}</button><button className="ghost" onClick={()=>setFeedbackOpen(true)} title="Send feedback to the PropFlow team"><MessageSquare size={15}/>Feedback</button></>}{!readOnlyRef.current&&<button onClick={()=>setShowInventory(true)} title="Parts catalog"><Database size={15}/>Parts catalog</button>}{view==='diagram'&&sharedInventoryScope&&hydrated&&!readOnlyRef.current&&<button onClick={()=>setShowPhysicalStock(true)}><Package size={15}/>Physical stock</button>}<button onClick={()=>setShowBOM(true)} title="Bill of materials"><Package size={15}/>BOM</button><button onClick={()=>{setView('ladder');setSideTab('simulation')}}><Play size={15}/>Run simulation</button></div></header>;
  const effectiveDoc=planningDoc(),effectiveTests=effectiveDoc.testPlans??[],effectiveBase={...effectiveDoc,sop:effectiveDoc.sop as SopDocument,sequences:effectiveDoc.sequences??[]},currentContext=selectedDiagram(effectiveBase,effectiveTests,testId,sequenceId);
  const planningControls=!tourMode&&!editingRef&&hydrated?<ProjectControls name={projectName||projectId} onRename={renameCurrentProject} tests={effectiveTests} testId={testId} onTest={id=>selectContext(id)} sequences={currentContext.sequences} sequenceId={sequenceId} onSequence={id=>selectContext(testId,id)} onAddTest={addTest} onAddSequence={(name,copy)=>editSequence('add',name,copy)} onRenameSequence={name=>editSequence('rename',name)} onDeleteSequence={()=>editSequence('delete')} onEditTest={(name,type)=>{setTestPlans(effectiveTests.map(t=>t.id===testId?{...t,name,type}:t));setSaved(false)}} onDeleteTest={()=>{const remaining=effectiveTests.filter(t=>t.id!==testId);explicitlyDeletedRef.current.add('testPlan:'+testId);applyPlanning({...effectiveDoc,testPlans:remaining},true);setSaved(false)}} readOnly={readOnlyRef.current}/>:null;
  const failureButton=<button className={view==='failures'?'active':''} onClick={()=>setView('failures')}>Failure analysis</button>;
  if(screen==='editor'&&!hydrated)return <div className="app">{appHeader}{importModal}<div style={{padding:24}}>{loadError?<><p role="alert">{loadError}</p><button onClick={()=>setLoadAttempt(attempt=>attempt+1)}>Retry loading</button></>:<p role="status">Loading project…</p>}</div></div>;
  const initialFailureStep=failureEntry?.projectId===projectId&&failureEntry.testId===testId&&failureEntry.sequenceId===sequenceId?failureEntry.stepId:undefined;
  const failureContext=(index:number)=>{const stepId=sop.steps[index]?.id,trees=failureAnalysis.trees.filter(t=>appliesTo(t,testId,sequenceId,stepId));return <div className="failure-context"><b>Failure trees for {index<0?'initial state':'this step'}</b>{trees.length?trees.map(t=><p key={t.id}>{t.title}</p>):<p>No trees linked yet. Create a shared tree or link one to this step.</p>}<button onClick={()=>{setFailureEntry({projectId,testId,sequenceId,stepId});setView('failures')}}>Manage failure analysis</button></div>};
  if(screen==='editor'&&view==='failures')return <div className="app">{appHeader}{importModal}{planningControls}<FailureWorkspace key={projectId+testId+sequenceId} analysis={failureAnalysis} onChange={changeFailures} nodes={nodes} allNodes={[...effectiveDoc.nodes,...effectiveTests.flatMap(t=>t.nodes)] as Node[]} tests={effectiveTests} baseline={sequencesFor(effectiveBase.sop,effectiveBase.sequences)} testId={testId} sequenceId={sequenceId} initialStepId={initialFailureStep} sequences={currentContext.sequences} readOnly={readOnlyRef.current} navigation={<div className="toolbar viewbar"><button onClick={()=>setView('diagram')}>Diagram</button><button onClick={()=>setView('sop')}>SOP states</button>{failureButton}<button disabled={!undoDepth||readOnlyRef.current} onClick={undo}>Undo</button><button disabled={!redoDepth||readOnlyRef.current} onClick={redo}>Redo</button></div>}/></div>;
  if(screen==='landing')return <>{importModal}<Landing user={user} signIn={signInWithMit} signOut={signOut} projects={availableProjects} names={projectNames} onRenameProject={async(id,name)=>{const local=localDocsRef.current.get(id);if(local){localDocsRef.current.set(id,{...local,projectName:name});if(id===projectId)setProjectName(name)}else{const c=createCollabDoc();try{const store={load:()=>loadProjectSnapshot(id),compareAndSwap:(doc:ProjectDoc,previous:Awaited<ReturnType<typeof loadProjectSnapshot>>)=>compareAndSwapProjectDoc(id,doc,previous)};const snapshot=await loadCanonicalProject(store);restoreProject(c,snapshot.doc);c.meta.set('projectName',name);await createProjectPersistence(c,store,{isActive:()=>true,onAcknowledged:()=>{}}).save();await renameProject(id,name)}finally{c.awareness.destroy();c.doc.destroy()}}setProjectNames(prev=>({...prev,[id]:name}))}} onOpenProject={id=>{setProjectId(id);setScreen('editor')}} onNewProject={()=>{void createProject().then(()=>setScreen('editor'))}} onTour={startTour} onBackups={viewBackups} onImportJSON={f=>{void onImportFile(f)}} onDownloadProject={id=>{void downloadSavedProjectJSON(id)}}/></>;
  if(screen==='tutorial')return <Tutorial onBack={()=>setScreen('landing')} onOpenEditor={()=>setScreen('editor')}/>;
  if(['ladder'].includes(view))return <div className="app">{appHeader}{importModal}{planningControls}<PressureLadderWorkspace pressureLabel={pressureLabel} key={projectId+testId+sequenceId} document={sop} nodes={ladderBaseNodes} index={ladderStep} onSelect={setLadderStep} navigation={<div className="toolbar viewbar sop-navigation"><button className="mobile-mode" onClick={()=>setView('diagram')}><GitBranch size={15}/>Diagram</button><button className="active" aria-current="page"><CircleGauge size={15}/>Pressure ladder</button><button onClick={()=>setView('sop')}><Table2 size={15}/>SOP states</button>{failureButton}</div>}><PressureAnalysis pressureLabel={pressureLabel} nodes={ladderBaseNodes} edges={ladderEdges} document={sop} index={ladderStep}/></PressureLadderWorkspace></div>
  if(['sop'].includes(view)){
   const sopNodes:SopDiagramNode[]=nodes.map(n=>{
    const symbol=n.customId?customSymbols.find(s=>s.id===n.customId):undefined;
    const pumpOutlet=sopPumpOutlet(symbol);
    if(pumpOutlet)return {...n,kind:'electrical',pumpOutlet,state:n.state??symbol?.behavior?.defaultState??'closed'};
    if(n.symbolType==='pneumatic-ball')return {...n,connectedSolenoidId:solenoidFor(n,nodes,edges)?.id};
    return n;
   });
   return <div className="app">{appHeader}{importModal}{planningControls}<SidebarResizers key="sop" sop/><SopWorkspace pressureLabel={pressureLabel} key={projectId+testId+sequenceId} failurePanel={failureContext} readOnly={readOnlyRef.current} project={projectName||projectId} nodes={sopNodes} document={sop} onPlay={()=>setSopPlayed(true)} onSafingView={()=>setSopSafingSeen(true)} onChange={d=>{setSop(d);setSaved(false)}} navigation={<div className="toolbar viewbar sop-navigation"><button className="mobile-mode" onClick={()=>setView('diagram')}><GitBranch size={15}/>Diagram</button><button onClick={()=>{setView('ladder');setSideTab('simulation')}}><CircleGauge size={15}/>Pressure ladder</button><button className="active mobile-mode" aria-current="page" onClick={()=>setView('sop')}><Table2 size={15}/>SOP states</button>{failureButton}</div>} actuationErrors={(ns,actions)=>pneumaticErrors(ns,edges,actions)} ventingTanks={ns=>ventingReceiverTanks(ns,edges)} pressures={ns=>roughSopPressures(ns,edges)} renderDiagram={(ns,changed,playing,onPick,index,speed)=><SopDiagram pressureLabel={pressureLabel} baseNodes={sopNodes} document={sop} index={index} speed={speed} nodes={ns} edges={edges} changed={changed} playing={playing} onPick={onPick} size={canvasSize} customs={customSymbols} overrides={symbolOverrides}/>}/></div>
  }
  return <div className="app">{appHeader}{importModal}{planningControls}<SidebarResizers key="diagram"/>
  <main><aside className="left component-sidebar"><div className="search"><Search size={15}/><input placeholder="Search components" value={query} onChange={e=>setQuery(e.target.value)}/><kbd>⌘K</kbd></div><button disabled={readOnlyRef.current} className="symbol-workshop-button" onClick={()=>setWorkshopTarget({})}><Wrench size={17}/><div><b>Create or import symbol</b><small>Draw shapes or import Google Drawings SVG/PNG</small></div><Plus size={14}/></button><div className="component-groups" inert={readOnlyRef.current}>{librarySections.map(section=>{const items=section.items.filter(item=>item.label.toLowerCase().includes(query.toLowerCase()));if(!items.length)return null;return <section key={section.title}><div className="eyebrow">{section.title}</div><div className="component-list">{items.map(item=>{const editable=editableBuiltIns[item.symbolType],drawing=symbolOverrides[item.symbolType]??editable;return <div className="component-card" key={item.symbolType}><button data-tour={item.symbolType==='tank'?'tank':item.symbolType==='manual-ball'?'valve':item.symbolType==='transducer'?'sensor':item.symbolType==='solenoid'?'solenoid':item.symbolType==='relief-valve'?'relief':undefined} className="component-add" draggable onDragStart={e=>dragLibrary(item,e)} onDragEnd={()=>setTimeout(()=>{sidebarDragging.current=false},0)} onClick={()=>{if(!sidebarDragging.current)add(item.kind,item.kind==='ambient',item.symbolType,item.prefix)}} title="Drag to the canvas or click to add"><svg viewBox="-40 -40 80 80">{drawing?<CustomGlyph symbol={drawing} c="#9edcf1"/>:<StandardGlyph type={item.symbolType} c="#9edcf1" detail={detail}/>} {item.symbolType==='tank'&&<path d="M-25-12C-25-24 25-24 25-12V13C25 25-25 25-25 13Z" fill="none" stroke="#9edcf1" strokeWidth="2"/>}{item.symbolType==='ambient'&&<path d="M-28 0H16M7-9L18 0 7 9" fill="none" stroke="#9edcf1" strokeWidth="2"/>}</svg><span>{item.label}</span><Plus size={13}/></button>{editable&&<button className="edit-symbol" title={`Edit ${item.label} drawing`} onClick={()=>setWorkshopTarget({type:item.symbolType})}><Pencil size={11}/></button>}</div>})}</div></section>})}{customSymbols.length>0&&<section><div className="eyebrow">Custom</div><div className="component-list">{customSymbols.filter(symbol=>symbol.name.toLowerCase().includes(query.toLowerCase())).map(symbol=>{const payload={label:symbol.name,kind:'custom' as const,symbolType:'custom' as const,prefix:'CUS',customId:symbol.id};return <div className="component-card" key={symbol.id}><button className="component-add" draggable onDragStart={e=>dragLibrary(payload,e)} onDragEnd={()=>setTimeout(()=>{sidebarDragging.current=false},0)} onClick={()=>{if(!sidebarDragging.current)add('custom',false,'custom','CUS',symbol.id)}}><svg viewBox="-50 -40 100 80"><CustomGlyph symbol={symbol}/></svg><span>{symbol.name}</span><Plus size={13}/></button><button className="edit-symbol" title={`Edit ${symbol.name}`} onClick={()=>setWorkshopTarget({customId:symbol.id})}><Pencil size={11}/></button></div>})}</div></section>}</div><div className="export-panel"><span>EXPORT DRAWING + KEY</span><div><button onClick={()=>{void exportCanvas('png').catch(error=>window.alert(error instanceof Error?error.message:'Export failed.'))}}>PNG</button><button onClick={()=>{void exportCanvas('pdf').catch(error=>window.alert(error instanceof Error?error.message:'Export failed.'))}}>PDF</button></div></div><div className="library"><Box size={17}/><div><b>Parts catalog</b><small>Link reusable parts to your diagram</small></div><button disabled={readOnlyRef.current} onClick={()=>setShowInventory(true)}>Browse</button></div></aside>
  <section className="workspace"><div className="toolbar viewbar"><WorkspaceSelector value={view} onChange={next=>{setView(next);if(next==='ladder')setSideTab('simulation')}}/><button className={view==='diagram'?'active mobile-mode view-tab':'mobile-mode view-tab'} onClick={()=>setView('diagram')}><GitBranch size={15}/>Diagram</button><button className={view==='ladder'?'active view-tab':'view-tab'} onClick={()=>{setView('ladder');setSideTab('simulation')}}><CircleGauge size={15}/>Pressure ladder</button><button data-tour="sop-states" className={view==='sop'?'active mobile-mode view-tab':'mobile-mode view-tab'} onClick={()=>setView('sop')}><Table2 size={15}/>SOP states</button><span className="view-tab">{failureButton}</span>{view!=='ladder'&&<div className="detail-toggle"><button className={detail==='schematic'?'on':''} onClick={()=>switchDetail('schematic')}>Schematic</button><button className={detail==='assembly'?'on':''} onClick={()=>switchDetail('assembly')}>Assembly</button></div>}{detail==='assembly'&&hydrated&&sharedInventoryScope&&!readOnlyRef.current&&<button onClick={()=>setShowBOM(true)}><Package size={15}/>Assembly stock</button>}<span></span>{view!=='ladder'&&!readOnlyRef.current&&<DrawingTools tool={tool} setTool={t=>{setBisectPreview(null);setGuideX(null);setGuideY(null);setTool(t);setConnectStart(t==='connect'||t==='branch'?(selected||null):null)}} bisect={beginOrConfirmBisect} remove={removeSelected} undo={undo} canUndo={undoDepth>0} redo={redo} canRedo={redoDepth>0}/>}<button className="panel-toggle" title={panelCollapsed?'Show sidebar':'Hide sidebar'} aria-label={panelCollapsed?'Show sidebar':'Hide sidebar'} onClick={()=>{
  const open=document.body.classList.toggle('panel-open');
  setPanelCollapsed(open);
}}><PanelRight size={15}/><span>{panelCollapsed?'Show sidebar':'Hide sidebar'}</span></button></div>
  <div className="canvas">{warnings.length>0&&<div style={{position:'absolute',zIndex:6,left:16,bottom:65,maxWidth:400,maxHeight:150,overflowY:'auto',padding:'10px 12px',background:'#392a12',border:'1px solid #c58b39',borderRadius:8,color:'#ffe0a4',fontSize:11}}><b>Possible fitting mismatches ({warnings.length})</b><div>Check the connecting line and any adapters; fittings may use different naming.</div>{warnings.map((w,i)=><button key={w.id+':'+i} type="button" onClick={()=>focusPipe(w.id,w.anchor)} style={{display:'block',background:'transparent',border:0,color:'#ffe0a4',textAlign:'left',padding:'5px 0',cursor:'pointer'}}><strong style={{color:'#ffad43'}}>{i+1}. </strong>{w.message}{w.parallel?' (parallel pipe without adapters)':''}</button>)}</div>}<div className="canvas-title"><span>{simulating?'Simulation / '+(sop.steps[previewIndex]?.title||'Initial SOP state'):`${testId==='baseline'?'BASELINE':effectiveTests.find(t=>t.id===testId)?.name.toUpperCase()} · ${detail.toUpperCase()}`}</span><small>{readOnlyRef.current?'Read-only view · inspect components, zoom, or download a copy':tool==='connect'?(connectStart?`Continue run: click a pipe to place ${active?.tag??'component'} inline`:'Select a component first'):tool==='branch'?(connectStart?`Branch line: click a pipe to add a tee toward ${active?.tag??'component'}`:'Select a component first'):`Drag parts from the sidebar · select a part, then drag a blue port to connect · Alt + scroll to zoom · ${selectedEdge?'tube selected':`${selectedIds.length} selected`}`}</small></div><div className="canvas-controls"><button onClick={()=>setZoom(z=>Math.max(.4,+(z-.1).toFixed(1)))}>−</button><span>{Math.round(zoom*100)}%</span><button onClick={()=>setZoom(z=>Math.min(2,+(z+.1).toFixed(1)))}>+</button><button disabled={readOnlyRef.current} onClick={()=>setCanvasSize(s=>({...s,w:s.w+400}))}>+ Width</button><button disabled={readOnlyRef.current} onClick={()=>setCanvasSize(s=>({...s,h:s.h+300}))}>+ Height</button></div><div className="canvas-scroll" ref={canvasScrollRef} onPointerDownCapture={e=>{canvasPan(e);touchCanvasDown(e)}} onPointerMove={touchCanvasMove} onPointerUp={touchCanvasEnd} onPointerCancel={touchCanvasEnd}><svg ref={svgRef} className="diagram-svg" onPointerMove={trackCursor} onPointerLeave={clearCursor} style={{width:displaySize.w*zoom,height:displaySize.h*zoom,cursor:tool==='bisect-x'?'col-resize':tool==='bisect-y'?'row-resize':undefined}} viewBox={`0 0 ${displaySize.w} ${displaySize.h}`} onPointerDownCapture={e=>{if(readOnlyRef.current)e.stopPropagation();else {if(layout)setDragLayout(layout);bisectCanvas(e)}}} onDoubleClickCapture={e=>{if(readOnlyRef.current)e.stopPropagation()}} onDragOver={e=>{if(e.dataTransfer.types.includes('application/x-propflow-component')){e.preventDefault();e.dataTransfer.dropEffect='copy'}}} onDrop={dropLibrary} onClick={()=>{setSelectedShape(null);if(tool==='connect'||tool==='branch')setConnectStart(null)}}><defs><pattern id="grid" width="20" height="20" patternUnits="userSpaceOnUse"><path d="M20 0H0V20" fill="none" stroke="#263441" strokeWidth=".6"/></pattern></defs><rect data-canvas width={displaySize.w} height={displaySize.h} fill="url(#grid)" onPointerDown={marquee}/>{junctionSnap&&<circle data-junction-snap="" className="export-exclude" cx={layout?layout.x(junctionSnap.x):junctionSnap.x} cy={layout?layout.y(junctionSnap.y):junctionSnap.y} r={16/zoom} fill="none" stroke="#29c4e8" strokeWidth={2/zoom} pointerEvents="none"/>}{guideY!==null&&<line x1="20" x2={displaySize.w-20} y1={layout?layout.y(guideY):guideY} y2={layout?layout.y(guideY):guideY} stroke="#55d7ff" strokeWidth="1" strokeDasharray="6 5"/>}{guideX!==null&&<line x1={layout?layout.x(guideX):guideX} x2={layout?layout.x(guideX):guideX} y1="20" y2={displaySize.h-20} stroke="#55d7ff" strokeWidth="1" strokeDasharray="6 5"/>}{displayEdges.map(edge=>{const a=displayNodes.find(n=>n.id===edge.from),b=displayNodes.find(n=>n.id===edge.to),on=energized.activeEdges.has(edge.id),fluid=energized.edgeFluids.get(edge.id)??a?.fluid??b?.fluid??'GN2',c=actuatorEdges(displayNodes,displayEdges).has(edge.id)?'#b3dfa5':on?(colors[fluid]||'#789'):'#617069',route=edgeRoute(edge,displayNodes),d=pointsPath(route),connecting=(tool==='connect'||tool==='branch')&&!!connectStart,isSelected=selectedEdge===edge.id;return <g key={edge.id} data-export-pipe className={`${connecting?`connectable-pipe ${tool}`:''} ${isSelected?'selected-pipe':''}`} onPointerDown={e=>edgeDown(edge.id,e)} onClick={e=>spliceEdge(edge,e)}><path d={d} fill="none" stroke="transparent" strokeWidth="20" pointerEvents="stroke"/>{isSelected&&<path d={d} fill="none" stroke="#55d7ff" strokeWidth="9" opacity=".18" pointerEvents="none"/>}{detail==='assembly'&&<path d={d} fill="none" stroke="#bac3c8" strokeWidth="8" opacity={on?1:.35} pointerEvents="none"/>}<path d={d} fill="none" stroke={detail==='assembly'?'#495a64':c} strokeWidth="3" strokeDasharray={actuatorEdges(displayNodes,displayEdges).has(edge.id)?'10 4 2 4':detail==='assembly'&&edge.lineType==='flex'?'7 5':undefined} opacity={on?1:.38} pointerEvents="none"/></g>})}
   {layout&&displayEdges.map(edge=>edge.assembly?.length?<g key={edge.id} data-export-pipe
    onPointerDown={e=>edgeDown(edge.id,e)} onClick={e=>spliceEdge(edge,e)}>
    <InlineParts flipped={fit.flipped} edge={edge} layout={layout} route={edgeRoute(edge,displayNodes)}/>
   </g>:null)}
   {displayNodes.map((n,index)=>{const networkFluid=energized.nodeFluids.get(n.id);return <Symbol pressureLabel={pressureLabel} networkNodes={displayNodes} edges={displayEdges} key={n.id} n={{...n,fluid:networkFluid??n.fluid,adapterFlipped:fit.flipped.has(n.id)}} selected={selectedIds.includes(n.id)} energized={energized.activeNodes.has(n.id)} connecting={connectStart===n.id||snapTarget?.nodeId===n.id} connectMode={tool==='connect'||tool==='branch'} detail={detail} label={autoLabelPosition(liveNodes[index],liveNodes,edges)} custom={customSymbols.find(s=>s.id===n.customId)} override={n.symbolType?symbolOverrides[n.symbolType]??editableBuiltIns[n.symbolType]:undefined} onDown={e=>dragNode(n.id,e)} onClick={e=>nodeClick(n.id,e)} onPortDown={(port,e)=>startPortConnection(n.id,port,e)} onLabelDown={e=>dragLabel(n.id,e)} onLabelDoubleClick={(n,e)=>{const rect=(e.target as SVGElement).getBoundingClientRect();setEditingTag({id:n.id,x:rect.left+rect.width/2,y:rect.top,tag:n.tag});}}/>})}{<ActuatorMarkers nodes={displayNodes} edges={displayEdges}/>} {selectedEdge&&(()=>{const edge=displayEdges.find(x=>x.id===selectedEdge);if(!edge)return null;const route=edgeRoute(edge,displayNodes);if(route.length<2)return null;const a=route[0],b=route[route.length-1],axis=edgeAxis(edge),bend=axis==='x'?{x:edge.bend??(a.x+b.x)/2,y:(a.y+b.y)/2}:{x:(a.x+b.x)/2,y:edge.bend??(a.y+b.y)/2};return <g className="edge-handles"><circle cx={a.x} cy={a.y} r="8" onPointerDown={e=>dragEdgeEndpoint(edge.id,'start',e)}/><circle className="bend-handle" cx={bend.x} cy={bend.y} r="7" onPointerDown={e=>dragEdgeBend(edge.id,e)}/><circle cx={b.x} cy={b.y} r="8" onPointerDown={e=>dragEdgeEndpoint(edge.id,'end',e)}/></g>})()}{displayEdges.map(edge=>{
   const p=loosePoint(edge)
   return p&&edge.id!==selectedEdge&&<rect key={edge.id} className="export-exclude" x={p.x-4/zoom} y={p.y-4/zoom} width={8/zoom} height={8/zoom} stroke="#62ccff" strokeWidth={1.5/zoom} fill="#10202c" cursor="pointer" onPointerDown={e=>e.stopPropagation()} onClick={e=>{e.stopPropagation();focusPipe(edge.id,p)}}><title>Unconnected pipe end</title></rect>
  })}
  {warnings.map(({id,message,anchor,route,vertical},i)=>{
   const offset=warnings.slice(0,i).filter(w=>w.id===id).length*22/zoom
   const x=anchor.x+(vertical?24/zoom:offset),y=anchor.y+(vertical?offset:25/zoom)
   const color=selectedEdge===id?'#ffd779':'#ff9e31'
   return <g key={id+':'+i} className="export-exclude" pointerEvents="none">
    <path d={pointsPath(route)} fill="none" stroke={color} strokeWidth={(selectedEdge===id?4:2)/zoom} strokeDasharray={selectedEdge===id?undefined:'5 3'}/>
    {[route[0],route[route.length-1]].map((p,k)=><circle key={k} cx={p.x} cy={p.y} r={3/zoom} fill={color} stroke="#201507" strokeWidth={1/zoom}/>)}
    <line x1={anchor.x} y1={anchor.y} x2={x} y2={y} stroke={color} strokeWidth={1.5/zoom}/>
    <g transform={`translate(${x} ${y}) scale(${1/zoom})`} pointerEvents="all" cursor="pointer" onPointerDown={e=>e.stopPropagation()} onClick={e=>{e.stopPropagation();focusPipe(id,anchor)}}>
     <title>{message}</title>
     <circle r="9" fill={color} stroke="#241605" strokeWidth="1.5"/>
     <text y="4" textAnchor="middle" fontSize="11" fontWeight="800" fill="#241605">{i+1}</text>
    </g>
   </g>
  })}{box&&<rect className="selection-marquee" x={Math.min(box.x1,box.x2)} y={Math.min(box.y1,box.y2)} width={Math.abs(box.x2-box.x1)} height={Math.abs(box.y2-box.y1)} fill="#55d7ff20" stroke="#55d7ff" strokeWidth="1.5" strokeDasharray="6 4"/>}{peers.map(peer=>{const cursor=peer.cursor&&layout?layout.project(peer.cursor):peer.cursor;if(!cursor)return null;return <g key={peer.clientId} transform={`translate(${cursor.x} ${cursor.y})`} pointerEvents="none" opacity="0.95"><path d="M0 0L0 15L4.2 11.4L6.4 16L8.8 14.8L6.6 10L11.4 10Z" fill={peer.color} stroke="#0b1520" strokeWidth="1"/><text x="13" y="11" fontSize="11" fontWeight="700" fill={peer.color} stroke="#0b1520" strokeWidth="3" paintOrder="stroke">{peer.name}</text></g>})}</svg></div><div className="legend">{Object.entries(colors).map(([k,c])=><span key={k}><i style={{background:c}}></i>{k}</span>)}</div></div></section>
  <aside className="right"><fieldset disabled={readOnlyRef.current} style={{border:0,padding:0,margin:0,minWidth:0}}><div className="tabs"><button className={sideTab==='inspector'?'on':''} onClick={()=>setSideTab('inspector')}>INSPECTOR</button><button className={sideTab==='simulation'?'on':''} onClick={()=>setSideTab('simulation')}>SIMULATION</button></div>{sideTab==='inspector'?(selectedEdge?<><PipeEndpoints edge={edges.find(e=>e.id===selectedEdge)} nodes={nodes} join={junction=>{
    checkpoint()
    setEdges(list=>list.map(edge=>edge.id===selectedEdge&&looseJunction(edge,nodes)?.id===junction.id?joinLooseEnd(edge,junction):edge))
    setSaved(false)
  }}/>{!edges.find(e=>e.id===selectedEdge)?.assembly?.length&&<LineHydraulics value={edges.find(e=>e.id===selectedEdge)?.hydraulics} onChange={hydraulics=>{checkpoint();setEdges(v=>v.map(e=>e.id===selectedEdge?{...e,hydraulics}:e));setSaved(false)}}/>}{(detail==='assembly'||!!edges.find(e=>e.id===selectedEdge)?.assembly?.length)&&<LineAssembly
    reverse={buildReverse} orientations={fit.orientations} nodes={nodes}
     changeDirection={()=>{checkpoint();setEdges(v=>v.map(e=>e.id===selectedEdge?{...e,buildDirection:buildReverse?1 as const:-1 as const}:e));setSaved(false)}} inventory={parts} edge={edges.find(e=>e.id===selectedEdge)} onCreatePart={(itemId)=>setPartDialog({part:null,linkLinePart:{edgeId:selectedEdge,itemId}})} update={assembly=>{checkpoint();setEdges(v=>v.map(e=>e.id===selectedEdge?{...e,assembly}:e));setSaved(false)}}/>}</>:<Inspector pressureLabel={pressureLabel} custom={customSymbols.find(s=>s.id===active?.customId)} nodes={nodes} active={active} update={update} edges={edges} networkFluid={energized.nodeFluids.get(selected)} parts={parts} onEditPart={p=>setPartDialog({part:p})} onLinkPart={()=>setShowPartSelector(true)}/>):<Simulation nodes={liveNodes} supplied={energized.activeNodes} sop={sop} index={previewIndex} select={setPreviewStepId} analyze={()=>{setLadderStep(previewIndex);setView('ladder')}}/>}</fieldset></aside></main> {feedbackOpen&&<FeedbackModal onClose={()=>setFeedbackOpen(false)} userEmail={user?.email??null} userName={identity.name} projectId={projectId} view={view}/>}{editingTag&&<input
      autoFocus
      value={editingTag.tag}
      onChange={e=>setEditingTag({...editingTag,tag:e.target.value})}
      onKeyDown={e=>{
        if(e.key==='Enter'){
          const node=nodes.find(n=>n.id===editingTag.id);
          if(node&&editingTag.tag.trim()&&editingTag.tag.trim()!==node.tag){
            checkpoint();
            setNodes(v=>v.map(n=>n.id===editingTag.id?{...n,tag:editingTag.tag.trim()}:n));
            setSaved(false);
          }
          setEditingTag(null);
        }else if(e.key==='Escape'){
          setEditingTag(null);
        }
        e.stopPropagation();
      }}
      onBlur={()=>{
        const node=nodes.find(n=>n.id===editingTag.id);
        if(node&&editingTag.tag.trim()&&editingTag.tag.trim()!==node.tag){
          checkpoint();
          setNodes(v=>v.map(n=>n.id===editingTag.id?{...n,tag:editingTag.tag.trim()}:n));
          setSaved(false);
        }
        setEditingTag(null);
      }}
      onPointerDown={e=>e.stopPropagation()}
      onClick={e=>e.stopPropagation()}
      style={{
        position:'fixed',
        left:editingTag.x-60,
        top:editingTag.y-14,
        width:120,
        zIndex:1000,
        background:'#0d1822',
        border:'2px solid #0e7aa8',
        borderRadius:6,
        color:'#e8f1f6',
        fontSize:13,
        fontWeight:700,
        textAlign:'center',
        padding:'4px 8px',
        outline:'none',
      }}
    />}{workshopTarget&&<SymbolWorkshop custom={!workshopTarget.type} initial={workshopTarget.type?(symbolOverrides[workshopTarget.type]??editableBuiltIns[workshopTarget.type]):workshopTarget.customId?customSymbols.find(s=>s.id===workshopTarget.customId):undefined} onClose={()=>setWorkshopTarget(null)} onSave={symbol=>{const ports=symbolPortRadii(symbol);if(workshopTarget.type){const type=workshopTarget.type,nextOverrides={...symbolOverrides,[type]:symbol};setSymbolOverrides(nextOverrides);setNodes(v=>v.map(n=>n.symbolType===type?{...n,...ports}:n));void saveLibrary(nextOverrides,[])}else{const exists=customSymbols.some(x=>x.id===symbol.id),nextCustom=exists?customSymbols.map(x=>x.id===symbol.id?symbol:x):[...customSymbols,symbol];setCustomSymbols(nextCustom);setNodes(v=>v.map(n=>n.customId===symbol.id?{...n,...ports}:n));void saveLibrary(symbolOverrides,[symbol])}setWorkshopTarget(null);setSaved(false)}}/>}{showInventory&&<div style={{position:'fixed',inset:0,zIndex:999,display:'flex'}}><div style={{width:360,background:'#111827',borderRight:'1px solid #374151',overflowY:'auto'}}><PartsPanel parts={availableParts} shared={sharedInventoryScope} status={sharedInventoryScope?inventoryError||(!inventory?'Loading shared parts catalog…':''):''} onAdd={()=>setPartDialog({part:null})} onEdit={(p)=>setPartDialog({part:p})} onDelete={id=>{void removeInventoryPart(id)}} /></div><div style={{flex:1}} onClick={()=>setShowInventory(false)} /></div>}{showPhysicalStock&&sharedInventoryScope&&<ProjectStock key={projectId} userId={user?.id} projectId={projectId} projects={availableProjects} names={projectNames} catalog={inventory?availableParts:undefined} onClose={()=>setShowPhysicalStock(false)} onCatalogPart={part=>{setShowPhysicalStock(false);setPartDialog({part:null,prefill:{name:part.name,supplier:part.supplier,partNumber:part.sku}})}}/>}{partDialog&&<PartDialog part={partDialog.part} prefill={partDialog.prefill} initialCategory={partDialog.linkLinePart?({adapter:'Fittings',tube:'Tubing','flex-hose':'Hoses'} as const)[edges.find(e=>e.id===partDialog.linkLinePart!.edgeId)?.assembly?.find(item=>item.id===partDialog.linkLinePart!.itemId)?.type??'adapter']:undefined} propertyOptions={[...new Set(parts.flatMap(p=>Object.keys(p.specs??{})))]} onSave={saveInventoryPart} onClose={()=>{if(partDialog.returnToSelector)setShowPartSelector(true);setPartDialog(null)}} />}{showBOM&&<BOMView stock={detail==='assembly'&&hydrated&&sharedInventoryScope&&!readOnlyRef.current?{userId:user?.id,project:projectId,configuration:testId,label:(projectName||projectId)+' · '+(effectiveTests.find(t=>t.id===testId)?.name??'Baseline')}:undefined} nodes={[...nodes.filter(n=>n.kind!=='junction'||(!n.pressureTap&&(n.part||n.tag||n.ventsToAmbient||edges.filter(e=>e.from===n.id||e.to===n.id).length>=3))).map(n=>n.kind==='junction'?{...n,tag:n.tag|| (junctionType(n,edges)==='cross'?'Cross':'T fitting'),symbolType:junctionType(n,edges)}:n),...edges.flatMap(e=>(e.assembly??[]).map(p=>({id:p.id,tag:p.label,kind:'fitting',symbolType:p.type,part:p.part})))]} parts={parts} onClose={()=>setShowBOM(false)} />}{showPartSelector&&<PartSelector parts={availableParts} onEdit={p=>{setShowPartSelector(false);setPartDialog({part:p,returnToSelector:true})}} onSelect={(p)=>{if(selected){checkpoint();setNodes(prev=>prev.map(n=>n.id===selected?{...n,part:p.id}:n));setSaved(false)}setShowPartSelector(false)}} onClose={()=>setShowPartSelector(false)} onCreateNew={()=>{setShowPartSelector(false);setPartDialog({part:null,linkNodeId:selected})}} />}</div>
}

function DrawingTools({tool,setTool,bisect,remove,undo,canUndo,redo,canRedo}:{tool:Tool;setTool:(t:Tool)=>void;bisect:()=>void;remove:()=>void;undo:()=>void;canUndo:boolean;redo:()=>void;canRedo:boolean}){const bisecting=tool==='bisect-x'||tool==='bisect-y';return <div className="draw-tools"><button title="Undo (Ctrl+Z)" onClick={undo} disabled={!canUndo}><Undo2 size={15}/></button><button title="Redo (Ctrl+Shift+Z)" onClick={redo} disabled={!canRedo}><RotateCw size={15}/></button><button title="Select" className={tool==='select'?'active':''} onClick={()=>setTool('select')}><MousePointer2 size={15}/> Select</button><button title={bisecting?'Apply bisect (Enter)':'Preview a bisect divider; R rotates it'} className={bisecting?'active':''} onClick={bisect}>{tool==='bisect-y'?<ArrowUpDown size={15}/>:<ArrowLeftRight size={15}/>} {bisecting?'Apply bisect':'Bisect'}</button><button title="Delete selection" onClick={remove}><Trash2 size={15}/></button></div>}
function Simulation({nodes,supplied,sop,index,select,analyze}:{nodes:Node[];supplied:Set<string>;sop:SopDocument;index:number;select:(id:string|null)=>void;analyze:()=>void}){
 return <div className="panel simulation">
  <label>Source connectivity<select value={sop.steps[index]?.id??''} onChange={e=>select(e.target.value||null)}>
   <option value="">Initial SOP state</option>
   {sop.steps.map((step,i)=><option key={step.id} value={step.id}>{i+1}. {step.title}</option>)}
  </select></label>
  <p>Colors show paths from a source through the selected step. Isolated sections can retain pressure. A connected path does not imply sustained flow.</p>
  <table><thead><tr><th>TAG</th><th>SUPPLY PATH</th></tr></thead><tbody>
   {nodes.filter(isPressureInstrument).map(n=><tr key={n.id}><td>{n.tag}</td><td><i className={supplied.has(n.id)?'':'off'}/>{supplied.has(n.id)?'CONNECTED':'ISOLATED'}</td></tr>)}
  </tbody></table>
  <button className="full" onClick={analyze}>Open pressure ladder</button>
 </div>
}

function PipeEndpoints({edge,nodes,join}:{edge?:Edge;nodes:Node[];join:(junction:Node)=>void}){
 if(!edge)return null
 const junction=looseJunction(edge,nodes)
 const name=(id?:string,port?:string)=>{
  const node=nodes.find(n=>n.id===id)
  return node?(node.tag||'Junction')+(port?' / '+port:''):'Unconnected'
 }
 return <div className="panel">
  <h3>Pipe endpoints</h3>
  <p>{name(edge.from,edge.fromPort)} &harr; {name(edge.to,edge.toPort)}</p>
  {(!edge.from||!edge.to)&&<p>Open end. Drag the endpoint to a port to include this pipe in simulation.</p>}
  {junction&&<button className="full" onClick={()=>join(junction)}>Connect to overlapping junction</button>}
 </div>
}

function SegmentFields({item,inventory,change}:{item:EdgePart;inventory:Part[];change:(spec:LineSpec)=>void}){
 const v=segment(item,inventory),line=item.line??{}
 const field=(key:'lengthM'|'idIn'|'roughnessMm',label:string,placeholder?:number)=>
  <label>{label}<input type="number" step="any" min={key==='idIn'?0.000001:0} value={line[key]??''} placeholder={placeholder===undefined?'Required':String(placeholder)}
   onChange={e=>change({...line,[key]:e.target.value===''?undefined:Math.max(key==='idIn'?0.000001:0,+e.target.value)})}/></label>
 return <>
  {field('lengthM','Length (m)',v.length)}
  <label>Material<select value={line.material??''} onChange={e=>change({...line,material:e.target.value as LineSpec['material']||undefined,roughnessMm:undefined})}>
   <option value="">{v.stock||'Select material'}</option><option value="stainless">Stainless steel</option><option value="copper">Copper</option>
  </select></label>
  {v.id===undefined?field('idIn','Inside diameter (in)'):<p>Inventory ID · {v.id.toFixed(3)} in</p>}
  {v.roughnessMm===undefined||line.roughnessMm!==undefined?field('roughnessMm','Roughness (mm)'):<p>Roughness · {v.roughnessMm} mm ({!line.material&&v.rough!==undefined?'inventory':'material estimate'})</p>}
 </>
}
function LineAssembly({edge,update:save,inventory,onCreatePart,reverse,orientations,nodes,changeDirection}:{reverse:boolean;orientations:Map<string,string>;nodes:Node[];changeDirection:()=>void;edge:Edge|undefined;update:(parts:EdgePart[])=>void;inventory:Part[];onCreatePart:(itemId:string)=>void}){const [dragged,setDragged]=useState('');if(!edge)return null;const parts=downstreamOrder(edge.assembly??[],reverse)
 const update=(items:EdgePart[])=>save(downstreamOrder(items,reverse))
 const endpoints=downstreamOrder([edge.from,edge.to],reverse).map(id=>nodes.find(n=>n.id===id)?.tag||(id?'Junction':'Open'))
 const add=(type:EdgePart['type'])=>{const prefix=type==='adapter'?'ADP':type==='tube'?'TUBE':'FH',count=parts.filter(p=>p.type===type).length+1;update([...parts,{id:uid(),type,label:`${prefix}-${count}`}])};return <div className="panel"><div className="component-head"><span><Waypoints size={21}/></span><div><small>LINE ASSEMBLY</small><b>Physical build sequence</b></div><em>{parts.length} parts</em></div><p className="assembly-note">Upstream → downstream · {endpoints.join(' → ')}. New parts go last.</p>
 <button type="button" className="full" onClick={changeDirection}>Reverse build direction</button>
 {parts.length>0&&<p className="assembly-note">Diagram lines uses individual segments. Adapter losses excluded.</p>}<div className="seg"><button onClick={()=>add('adapter')}>+ Adapter</button><button onClick={()=>add('tube')}>+ Hard line</button><button onClick={()=>add('flex-hose')}>+ Flex hose</button></div>{parts.map((part,index)=><div className="assembly-part" key={part.id}
 onDragOver={e=>{if(dragged){e.preventDefault();e.dataTransfer.dropEffect='move'}}}
 onDrop={e=>{e.preventDefault();const from=parts.findIndex(p=>p.id===dragged);if(from<0||from===index){setDragged('');return}const next=[...parts];const [moving]=next.splice(from,1);next.splice(index,0,moving);update(next);setDragged('')}}
 onDragEnd={()=>setDragged('')}><span><button type="button" draggable aria-label={`Drag ${part.label} to reorder`} title="Drag to reorder. Use arrow keys to move."
 style={{cursor:'grab',width:22,padding:0,border:0,background:'transparent',color:'inherit'}}
 onDragStart={e=>{setDragged(part.id);e.dataTransfer.effectAllowed='move';e.dataTransfer.setData('text/plain',part.id)}}
 onKeyDown={e=>{if(e.key!=='ArrowUp'&&e.key!=='ArrowDown')return;e.preventDefault();e.stopPropagation();const target=index+(e.key==='ArrowUp'?-1:1);if(target<0||target>=parts.length)return;const next=[...parts];[next[index],next[target]]=[next[target],next[index]];update(next)}}>⠿</button>{index+1}</span><select value={part.type} onChange={e=>update(parts.map(p=>p.id===part.id?{...p,type:e.target.value as EdgePart['type'],part:undefined,line:undefined}:p))}><option value="adapter">Adapter</option><option value="tube">Hard line</option><option value="flex-hose">Flex hose</option></select><input value={part.label} onChange={e=>update(parts.map(p=>p.id===part.id?{...p,label:e.target.value}:p))}/><AssemblyInventory label={part.label} value={part.part} inventory={inventory}
 onChange={id=>update(parts.map(p=>p.id===part.id?{...p,part:id,line:{lengthM:p.line?.lengthM}}:p))}/><div style={{gridColumn:'2 / 4',fontSize:11}}>
 {part.type==='adapter'?(reverse?orientations.get(part.id)?.split(' → ').reverse().join(' → '):orientations.get(part.id)):
 <SegmentFields item={part} inventory={inventory} change={line=>update(parts.map(p=>p.id===part.id?{...p,line}:p))}/>}</div>
 <button type="button" className="assembly-create" onClick={()=>onCreatePart(part.id)}>+ New catalog part</button><button type="button" className="assembly-remove" aria-label={`Remove ${part.label}`} onClick={()=>update(parts.filter(p=>p.id!==part.id))}><Trash2 size={13}/></button></div>)}</div>}
function actuatorSolenoids(valve:Node,nodes:Node[],edges:Edge[]){
 return actuatorPaths(valve,nodes,edges).map(p=>p.node);
}
function solenoidFor(valve:Node,nodes:Node[],edges:Edge[]){return linkedSolenoid(valve,nodes,edges)}
function pneumaticErrors(nodes:Node[],edges:Edge[],actions:{type:string;target:string}[]){
 const errors:string[]=[],pressures=roughSopPressures(nodes,edges),commands=new Set(actions.filter(a=>a.type==='open'||a.type==='close').map(a=>a.target));
 for(const valve of nodes.filter(n=>n.symbolType==='pneumatic-ball')){const solenoid=solenoidFor(valve,nodes,edges);if(!commands.has(valve.id)&&!(solenoid&&commands.has(solenoid.id)))continue;if(!solenoid){errors.push(`${valve.tag}: no connected solenoid. Connect its actuator port or choose a solenoid.`);continue}if(!(pressures.get(solenoid.id)!>0))errors.push(`${valve.tag} [${solenoid.tag}]: no pressurized actuation fluid reaches the solenoid. Check its supply valves and regulator setpoint.`)}
 return errors;
}
function ActuatorMarkers({nodes,edges}:{nodes:Node[];edges:Edge[]}){
 const valves=nodes.filter(n=>n.symbolType==='pneumatic-ball'),controlEdges=actuatorEdges(nodes,edges);const counts=new Map<string,number>();
 return <g pointerEvents="none">{valves.filter(valve=>{const solenoid=solenoidFor(valve,nodes,edges);return solenoid&&!actuatorSolenoids(valve,nodes,edges).some(n=>n.id===solenoid.id)}).map((valve,index)=>{const solenoid=solenoidFor(valve,nodes,edges)!,slot=counts.get(solenoid.id)??0;counts.set(solenoid.id,slot+1);const feed=edges.find(e=>(e.from===solenoid.id||e.to===solenoid.id)&&!controlEdges.has(e.id)),other=nodes.find(n=>n.id===(feed?.from===solenoid.id?feed.to:feed?.from)),inlet=feed?inferredPort(solenoid,other,feed.from===solenoid.id?feed.fromPort:feed.toPort):'left',outlet:PortName=inlet==='right'?'left':inlet==='top'?'bottom':inlet==='bottom'?'top':'right';return [{node:valve,p:portPoint(valve,'actuator')},{node:solenoid,p:portPoint(solenoid,outlet)}].map(({node,p},i)=>{const length=Math.hypot(p.x-node.x,p.y-node.y)||1,dx=(p.x-node.x)/length,dy=(p.y-node.y)/length,c={x:p.x+dx*(28+(i?slot*26:0)),y:p.y+dy*(28+(i?slot*26:0))};return <g key={`${valve.id}-${i}`}><path d={`M${p.x} ${p.y}L${c.x} ${c.y}`} stroke="#b3dfa5" strokeWidth="2" strokeDasharray="10 4 2 4"/><circle cx={c.x} cy={c.y} r="10" fill="var(--symbol-bg)" stroke="#b3dfa5" strokeWidth="2"/><text x={c.x} y={c.y+3} textAnchor="middle" fill="var(--symbol-text)" fontSize="8" fontWeight="800">{index+1}</text><title>{`${valve.tag} actuator supplied by ${solenoid.tag}`}</title></g>})})}</g>
}
function Inspector({active,pressureLabel,update,edges,networkFluid,nodes,onLinkPart,custom,parts,onEditPart}:{parts:Part[];onEditPart:(part:Part)=>void;custom?:CustomSymbol;active:Node|undefined;pressureLabel:PressureLabelUnit;update:(p:Partial<Node>)=>void;edges:Edge[];networkFluid?:string;nodes:Node[];onLinkPart:()=>void}){
 if(!active)return <div className="panel empty-panel"><MousePointer2/><b>Select a component</b><small>Choose a symbol to edit its engineering data.</small></div>
 const pressureLabelUnit=pressureLabelFor(active,pressureLabel);
 const hasPressureLabel=isPressureInstrument(active)||active.symbolType==='relief-valve'||active.pressure!==undefined;
 const updateCrackingPressure=(input:HTMLInputElement)=>{
  if(input.value===''){update({crackingPressure:undefined});return}
  const crackingPressure=input.valueAsNumber;
  if(!Number.isFinite(crackingPressure)||crackingPressure<=0)return;
  const hasOutlet=edges.some(edge=>{
   if(edge.from===active.id)return inferredPort(active,nodes.find(n=>n.id===edge.to),edge.fromPort)==='right';
   if(edge.to===active.id)return inferredPort(active,nodes.find(n=>n.id===edge.from),edge.toPort)==='right';
   return false;
  });
  update({crackingPressure,ventsToAmbient:active.ventsToAmbient??!hasOutlet});
 };
 if(active.kind==='junction'||active.symbolType==='tee'||active.symbolType==='cross'){
 const count=edges.filter(e=>e.from===active.id||e.to===active.id).length+Number(!!active.ventsToAmbient)
 const linked=parts.find(p=>p.id===active.part)
 const regulators=nodes.filter(n=>n.kind==='regulator'&&edges.some(e=>(e.from===active.id&&e.to===n.id)||(e.to===active.id&&e.from===n.id)));return <div className="panel"><h3>Pipe junction</h3>
 {!active.pressureTap&&<>
  <label>Fitting<select aria-label="Fitting" value={junctionType(active,edges)} onChange={e=>update({kind:'junction',symbolType:e.target.value as 'tee'|'cross'})}>
   <option value="tee" disabled={count>3}>T fitting</option><option value="cross">Cross fitting</option>
  </select></label>
  {count>=4&&<p>{count===4?'Four connections require a cross.':'More than four connections. Split this junction.'}</p>}
  <label>Tag<input value={active.tag} onChange={e=>update({tag:e.target.value})}/></label>
  <label>Catalog fitting<select aria-label="Catalog fitting" value={active.part??''} onChange={e=>update({part:e.target.value||undefined,kind:'junction'})}>
   <option value="">No catalog part</option>
   {parts.filter(p=>!p.archived||p.id===active.part).map(p=><option key={p.id} value={p.id}>{p.name}</option>)}
  </select></label>
  {linked&&<><PartDetails part={linked} sidebar/><button className="full" disabled={linked.archived} onClick={()=>onEditPart(linked)}>Edit catalog part</button></>}
  <button className="full" onClick={onLinkPart}>Link catalog part</button>
  <FittingVent n={active} edges={edges} update={update}/>
  <label>Fitting orientation<select value={active.rotation??0} onChange={e=>update({rotation:+e.target.value})}>{[0,90,180,270].map(a=><option key={a} value={a}>{a}°</option>)}</select></label>
 </>}
 {(regulators.length>0||active.pressureTap)&&<><label>Built-in regulator pressure port<select aria-label="Regulator pressure port" value={active.pressureTap?`${active.pressureTap.regulatorId}:${active.pressureTap.side}`:''} onChange={e=>{const [regulatorId,side]=e.target.value.split(':');update({kind:'junction',part:regulatorId?undefined:active.part,ventsToAmbient:regulatorId?false:active.ventsToAmbient,pressureTap:regulatorId?{regulatorId,side:side as 'left'|'right'}:undefined})}}><option value="">Ordinary pipe junction</option>{regulators.flatMap(n=>{const edge=edges.find(e=>(e.from===active.id&&e.to===n.id)||(e.to===active.id&&e.from===n.id))!,raw=edge.from===n.id?edge.fromPort:edge.toPort,side=inferredPort(n,active,raw?.startsWith('border:')?undefined:raw);return side==='left'||side==='right'?[<option key={`${n.id}:${side}`} value={`${n.id}:${side}`}>{n.tag} · {side} pressure port</option>]:[]})}</select></label><p>Choose a directly connected regulator and the side this junction represents. Set pressure-port fittings on the regulator’s inventory part.</p>{active.pressureTap&&!regulators.some(n=>n.id===active.pressureTap!.regulatorId)&&<p>The linked regulator is no longer directly connected; select a valid connection.</p>}</>}</div>}
 return <div className="panel"><div className="component-head"><span><FlaskConical size={21}/></span><div><small>{active.kind}</small><b>{active.tag}</b></div><em>{edges.filter(e=>e.from&&e.to&&(e.from===active.id||e.to===active.id)).length} links{edges.some(e=>e.from===active.id&&!e.to||e.to===active.id&&!e.from)&&' / open end'}</em></div>{custom?.description&&<p className="component-description">{custom.description}</p>}{active.kind==='sensor'&&custom&&<p>Measures {active.measurement??'pressure'} · {sopMeasurementUnit(active,pressureLabel)}</p>}{active.kind==='electrical'&&<label>Power state<div className="seg"><button aria-label="Turn component on" className={active.state==='open'?'on':''} onClick={()=>update({state:'open'})}>ON</button><button aria-label="Turn component off" className={active.state==='closed'?'on':''} onClick={()=>update({state:'closed'})}>OFF</button></div></label>}<label>{active.symbolType==='continuation'?'Connection number':'Tag'}<input value={active.tag} onChange={e=>update({tag:e.target.value})}/></label>
 <div style={{display:'flex',gap:10}}>
 {(['left','right'] as const).map(side=>{
  if(side==='right'&&active.symbolType==='ambient')return null
  const used=(port?:PortName)=>port===`${side}:3`?3:port===`${side}:2`?2:1
  const minimum=edges.reduce((min,e)=>Math.max(min,e.from===active.id?used(e.fromPort):1,e.to===active.id?used(e.toPort):1),1)
  return <label key={side} style={{flex:1}}>{side==='left'?'Left inlets':'Right inlets'}
   <select value={inletCount(active,side)} onChange={e=>update({inlets:{...active.inlets,[side]:Number(e.target.value)}})}>
    {[1,2,3].map(count=><option key={count} disabled={count<minimum}>{count}</option>)}
   </select>
   {minimum>1&&<small>Inlet {minimum} connected</small>}
  </label>
 })}
 </div>
 <label>Fluid<select value={networkFluid??active.fluid??'GN2'} onChange={e=>update({fluid:e.target.value,fluidLocked:true})}>{Object.keys(colors).map(x=><option key={x}>{x}</option>)}</select></label>{active.symbolType==='pneumatic-ball'&&<label>Connected solenoid<select value={solenoidFor(active,nodes,edges)?.id??''} onChange={e=>update({connectedSolenoidId:e.target.value||undefined})}><option value="">Select solenoid…</option>{nodes.filter(n=>n.symbolType==='solenoid').map(n=><option key={n.id} value={n.id}>{n.tag}</option>)}</select><small>Connect the actuator port to this solenoid, or use the matching numbered markers.</small></label>}<label>Orientation <small className="shortcut-hint">R to rotate</small><div className="rotation-seg">{[0,90,180,270].map(angle=><button key={angle} className={(active.rotation??0)===angle?'on':''} onClick={()=>update({rotation:angle})}>{angle}°</button>)}</div></label>{active.kind!=='tank'&&<div className="field-grid"><label>Label X<input type="number" step="5" value={Math.round(active.labelX??0)} onChange={e=>update({labelX:+e.target.value})}/></label><label>Label Y<input type="number" step="5" value={Math.round(-(active.labelY??0))} onChange={e=>update({labelY:-Number(e.target.value)})}/></label><button className="full" onClick={()=>update({labelX:0,labelY:0})}>Auto-position label</button></div>}{hasPressureLabel&&<label>Pressure label<select value={active.pressureLabelUnit??''} onChange={e=>update({pressureLabelUnit:(e.target.value||undefined) as PressureLabelUnit|undefined})}><option value="">Use default ({pressureLabel})</option><option value="psig">psig</option><option value="psia">psia</option></select><small>Label only. Pressure calculations use psig.</small></label>}{active.kind==='tank'&&<div className="field-grid tank-fields"><label className="wide">Tank role<select value={active.tankRole??(active.boundary==='supply'?'source':'receiver')} onChange={e=>update({tankRole:e.target.value as 'source'|'receiver',boundary:e.target.value==='source'?'supply':undefined})}><option value="source">Filled / source tank</option><option value="receiver">Run / receiver tank</option></select></label><label>Volume (L)<input type="number" value={active.volume??0} onChange={e=>update({volume:+e.target.value})}/></label><label>Pressure ({pressureLabelUnit})<input type="number" value={active.pressure??0} onChange={e=>update({pressure:+e.target.value})}/></label><label>MEOP ({pressureLabelUnit})<input type="number" value={active.meop??0} onChange={e=>update({meop:+e.target.value})}/></label><label>MAWP ({pressureLabelUnit})<input type="number" value={active.mawp??0} onChange={e=>update({mawp:+e.target.value})}/></label><label>Tank width<input type="number" min="130" step="10" value={active.tankWidth??140} onChange={e=>update({tankWidth:Math.max(130,+e.target.value)})}/></label><label>Tank height<input type="number" min="120" step="10" value={active.tankHeight??150} onChange={e=>update({tankHeight:Math.max(120,+e.target.value)})}/></label></div>}{active.symbolType==='relief-valve'&&<label>Cracking pressure ({pressureLabelUnit})<input type="number" min="0" step="any" placeholder="Unset" value={active.crackingPressure??''} onChange={e=>updateCrackingPressure(e.currentTarget)}/><small>Positive inlet pressure at which the valve starts to open.</small></label>}{active.kind==='fitting'&&active.symbolType!=='continuation'&&<FittingVent n={active} edges={edges} update={update}/>}{((active.customId?custom?.behavior?.canVentToAmbient:active.kind==='valve')||active.symbolType==='relief-valve'||active.symbolType==='check-valve'||active.symbolType==='tca')&&<label style={{display:'flex',alignItems:'center',gap:8}}><input type="checkbox" style={{width:16,height:16,margin:0}} checked={active.ventsToAmbient??false} onChange={e=>update({ventsToAmbient:e.target.checked})}/>Vents to ambient</label>}{active.kind==='valve'&&<><label>Default state<div className="seg"><button className={active.state==='open'?'on':''} onClick={()=>update({state:'open'})}>OPEN</button><button className={active.state==='closed'?'on':''} onClick={()=>update({state:'closed'})}>CLOSED</button></div></label><label>Flow coefficient (Cv)<input type="number" step=".05" value={active.cv??0} onChange={e=>update({cv:+e.target.value})}/></label></>}<label>Linked physical part<div className="part"><Box size={18}/><div><b>{parts.find(p=>p.id===active.part)?.name??(active.part?'Linked part not found':'No part linked')}</b><small>{parts.find(p=>p.id===active.part)?.archived?'Archived catalog part':parts.find(p=>p.id===active.part)?.partNumber||'Catalog part'}</small></div></div></label>{parts.find(p=>p.id===active.part)&&(()=>{const part=parts.find(p=>p.id===active.part)!;return <div style={{margin:"10px 0"}}><PartDetails part={part} sidebar/><button className="full" type="button" disabled={part.archived} style={{marginTop:8}} onClick={()=>onEditPart(part)}>Edit catalog part</button></div>})()}<button className="full" onClick={onLinkPart}><Database size={15}/>Link catalog part</button></div>
}
function FeedbackModal({onClose,userEmail,userName,projectId,view}:{onClose:()=>void;userEmail:string|null;userName:string;projectId:string;view:string}){
 const [category,setCategory]=useState<FeedbackCategory>('general'),[message,setMessage]=useState(''),[sending,setSending]=useState(false),[sent,setSent]=useState(false),[error,setError]=useState('')
 const send=async()=>{if(!message.trim()||sending)return;setSending(true);setError('');try{await submitFeedback({userEmail,userName,projectId,view,category,message:message.trim()});setSent(true);window.setTimeout(onClose,1400)}catch(e){console.error('Feedback submit failed',e);setError('Could not send feedback. Please try again.')}finally{setSending(false)}}
 return <div className="feedback-shade" onClick={onClose}><section className="feedback" onClick={e=>e.stopPropagation()}>
  <button className="close" onClick={onClose} aria-label="Close feedback"><X size={16}/></button>
  <div className="feedback-kicker"><MessageSquare size={15}/>FEEDBACK</div>
  <h1>Send feedback</h1>
  <p>Bugs, feature requests, and ideas go straight to the PropFlow team for review.</p>
  {sent
   ?<div className="feedback-sent"><Check size={18}/> Thanks for the feedback!</div>
   :<>
    <div className="seg feedback-cats">{(['bug','feature','general'] as FeedbackCategory[]).map(c=><button key={c} className={category===c?'on':''} onClick={()=>setCategory(c)}>{c==='bug'?'Bug':c==='feature'?'Feature request':'Other'}</button>)}</div>
    <textarea value={message} onChange={e=>setMessage(e.target.value)} placeholder="Describe the bug or feature…" rows={5}/>
    {error&&<div className="feedback-error">{error}</div>}
    <footer><small>Sending as <b>{userEmail?.split('@')[0]??'anonymous'}</b></small><div><button className="back" onClick={onClose}>Cancel</button><button onClick={send} disabled={!message.trim()||sending}>{sending?'Sending…':'Send feedback'}</button></div></footer>
   </>}
 </section></div>
}


function ImportProjectModal({draft,busy,error,canServer,canCurrent,onConfirm,onClose}:{draft:{doc:ProjectDoc;name:string;warnings:string[]};busy:boolean;error:string;canServer:boolean;canCurrent:boolean;onConfirm:(d:'server'|'local'|'current')=>void;onClose:()=>void}){
 const [destination,setDestination]=useState<'server'|'local'|'current'>(canCurrent?'current':canServer?'server':'local')
 const nodeCount=(draft.doc.nodes??[]).length,edgeCount=(draft.doc.edges??[]).length,partCount=(draft.doc.parts??[]).length
 return <div className="feedback-shade" onClick={busy?undefined:onClose}><section className="feedback" onClick={e=>e.stopPropagation()}>
  <button className="close" onClick={onClose} disabled={busy} aria-label="Cancel import"><X size={16}/></button>
  <div className="feedback-kicker"><Upload size={15}/>IMPORT PROJECT</div>
  <h1>Import “{draft.name}”</h1>
  <p>{nodeCount} components · {edgeCount} pipes{partCount?` · ${partCount} parts`:''}. Import into the open project as new test configurations, or create a separate project copy. Existing diagrams are preserved.</p>
  {draft.warnings.length>0&&<div className="feedback-error">{draft.warnings.map((w,i)=><div key={i}>{w}</div>)}</div>}
  <div className="seg feedback-cats">
   {canCurrent&&<button className={destination==='current'?'on':''} disabled={busy} onClick={()=>setDestination('current')}>Add to this project</button>}
   <button className={destination==='server'?'on':''} disabled={!canServer||busy} onClick={()=>setDestination('server')}>New PropFlow project</button>
   <button className={destination==='local'?'on':''} disabled={busy} onClick={()=>setDestination('local')}>Open locally only</button>
  </div>
  {destination==='current'&&<p><small>Adds diagrams, SOP sequences, and failure trees as new test configurations. Uses this project’s shared symbol overrides.</small></p>}
  {!canServer&&destination!=='current'&&<p><small>Sign in to save imports to PropFlow.</small></p>}
  {destination==='local'&&<p><small>Local projects stay off the server. After refreshing, use Local backups to reopen a copy in this browser. Download JSON to keep a file.</small></p>}
  {error&&<div className="feedback-error">{error}</div>}
  <footer><small>New copy of <b>{draft.name}</b></small><div><button className="back" onClick={onClose} disabled={busy}>Cancel</button><button onClick={()=>onConfirm(destination)} disabled={busy}>{busy?'Importing…':'Import copy'}</button></div></footer>
 </section></div>
}
