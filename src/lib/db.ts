import { requireSupabase, requireShareResolver } from './supabase';
import { mergeCustomSymbols } from './customLibrary';
import { applyInventoryChange, isInventoryPart, type InventoryChange } from './inventory';
import type {Sequence, TestPlan, FailureAnalysis} from '../testModel';

/**
 * Data-access layer over the Supabase collaboration schema.
 * Phase 2 runs on the interim anonymous RLS policies (anon can read/write
 * projects, project_documents, global_library, project_updates). When
 * Touchstone/MIT auth lands, these same calls run as the signed-in user and
 * the anonymous policies get dropped.
 */

export interface Part {
  id: string;
  name: string;
  category: string;
  manufacturer?: string;
  partNumber?: string;
  description?: string;
  specs?: Record<string, string>;
  supplier?: string;
  unitCost?: number;
  refillCost?: number;
  links?: { label: string; url: string }[];
  fittings?: Partial<Record<'left' | 'right' | 'top' | 'bottom' | 'actuator' | 'pressureLeft' | 'pressureRight', { standard: string; size: string; end: 'male' | 'female' | 'other' }>>;
  createdAt: string;
  archived?: boolean;
}

export interface ProjectDoc {
  /** Internal durable Yjs history. Never included in portable JSON exports. */
  _collab?: { version: 1; state: string };
  nodes: unknown[];
  edges: unknown[];
  shapes: unknown[];
  canvasSize: { w: number; h: number };
  sop: unknown;
  projectName?: string;
  parts?: Part[];
  customSymbols?: unknown[];
  symbolOverrides?: Record<string, unknown>;
  sequences?: Sequence[];
  testPlans?: TestPlan[];
  failureAnalysis?: FailureAnalysis;
}

export interface LibraryDoc {
  customSymbols: unknown[];
  symbolOverrides: Record<string, unknown>;
  tourReference?: { nodes: unknown[]; edges: unknown[] };
}

export interface ShareLink {
  url: string;
  expiresAt: number;
}

export function emptyProjectDoc(): ProjectDoc {
  return { nodes: [], edges: [], shapes: [], canvasSize: { w: 850, h: 580 }, sop: null };
}

// ---------------------------------------------------------------- projects

export async function listProjects(): Promise<string[]> {
  const sb = requireSupabase();
  const { data, error } = await sb.from('projects').select('id').order('id');
  if (error) throw error;
  return (data ?? []).map((row) => row.id as string);
}

export async function listProjectNames(): Promise<Record<string,string>> {
  const {data,error}=await requireSupabase().from('projects').select('id,name').order('id');
  if(error)throw error;
  return Object.fromEntries((data??[]).map(row=>[row.id,row.name||row.id]));
}

export async function renameProject(id:string,name:string):Promise<void> {
  const {error}=await requireSupabase().from('projects').update({name}).eq('id',id);
  if(error)throw error;
}

export async function ensureProject(id: string, name?: string): Promise<void> {
  const sb = requireSupabase();
  const { error } = await sb
    .from('projects')
    .upsert({ id, name: name ?? id }, { onConflict: 'id', ignoreDuplicates: true });
  if (error) throw error;
}

// ---------------------------------------------------------------- documents

export async function loadProjectDoc(id: string): Promise<ProjectDoc | null> {
  return (await loadProjectSnapshot(id))?.doc ?? null;
}

export interface ProjectSnapshot {
  doc: ProjectDoc;
  updatedAt: string | null;
}

/** Read the content and its revision together; separate reads race with saves. */
export async function loadProjectSnapshot(id: string): Promise<ProjectSnapshot | null> {
  const sb = requireSupabase();
  const { data, error } = await sb
    .from('project_documents')
    .select('doc,updated_at')
    .abortSignal(AbortSignal.timeout(15000))
    .eq('project_id', id)
    .maybeSingle();
  if (error) throw error;
  return data ? { doc: data.doc as ProjectDoc, updatedAt: data.updated_at } : null;
}

/** Atomic conditional write. A lost race must reload/merge, never upsert. */
export async function compareAndSwapProjectDoc(id: string, doc: ProjectDoc, previous: ProjectSnapshot | null): Promise<ProjectSnapshot | null> {
  const sb = requireSupabase();
  const updatedAt = new Date(Math.max(Date.now(), (Date.parse(previous?.updatedAt ?? '') || 0) + 1)).toISOString();
  const row = { project_id: id, doc, updated_at: updatedAt };
  if (!previous) {
    const { error } = await sb.from('project_documents').insert(row).abortSignal(AbortSignal.timeout(15000));
    if (error?.code === '23505') return null;
    if (error) throw error;
  } else {
    let query = sb.from('project_documents').update(row).eq('project_id', id);
    query = previous.updatedAt == null ? query.is('updated_at', null) : query.eq('updated_at', previous.updatedAt);
    const { data, error } = await query.select('project_id').abortSignal(AbortSignal.timeout(15000));
    if (error) throw error;
    if (!data?.length) return null;
  }
  return { doc, updatedAt };
}

export async function saveProjectDoc(id: string, doc: ProjectDoc): Promise<string> {
  // This path creates imports/new projects only. Existing collaborative
  // documents must go through the merge + conditional persistence controller.
  const saved = await compareAndSwapProjectDoc(id, doc, null);
  if (!saved) throw new Error('A project with this name already exists. Open it or choose a different name.');
  return saved.updatedAt!;
}

// ---------------------------------------------------------------- library

export async function loadLibrary(): Promise<LibraryDoc | null> {
  const sb = requireSupabase();
  const { data, error } = await sb.from('global_library').select('data').eq('id', 1).maybeSingle();
  if (error) throw error;
  return (data?.data as LibraryDoc | undefined) ?? null;
}

export async function saveLibraryDoc(library: LibraryDoc): Promise<void> {
  const sb = requireSupabase();
  // Compare-and-swap prevents two projects saving together from losing additions.
  for (let attempt = 0; attempt < 5; attempt++) {
    const { data, error: readError } = await sb.from('global_library').select('data,updated_at').eq('id', 1).maybeSingle();
    if (readError) throw readError;
    const previous = (data?.data ?? {}) as Partial<LibraryDoc>;
    const merged = { ...previous, ...library, customSymbols: mergeCustomSymbols(
      (previous.customSymbols ?? []) as { id: string }[], library.customSymbols as { id: string }[]
    ) };
    const nextTime = Math.max(Date.now(), Date.parse(data?.updated_at ?? '') + 1 || 0);
    const row = { id: 1, data: merged, updated_at: new Date(nextTime).toISOString() };
    if (!data) {
      const { error } = await sb.from('global_library').insert(row);
      if (!error) return;
      if (error.code === '23505') continue;
      throw error;
    }
    let update = sb.from('global_library').update(row).eq('id', 1);
    update = data.updated_at == null ? update.is('updated_at', null) : update.eq('updated_at', data.updated_at);
    const { data: saved, error } = await update.select('id');
    if (error) throw error;
    if (saved?.length) return;
  }
  throw new Error('The shared symbol library changed while saving. Please save the symbol again.');
}

export async function saveTourReference(tourReference: { nodes: unknown[]; edges: unknown[] }): Promise<void> {
  const sb = requireSupabase();
  const { data } = await sb.from('global_library').select('data').eq('id', 1).maybeSingle();
  const merged = { ...((data?.data as Record<string, unknown> | undefined) ?? {}), tourReference };
  const { error } = await sb
    .from('global_library')
    .upsert({ id: 1, data: merged, updated_at: new Date().toISOString() }, { onConflict: 'id' });
  if (error) throw error;
}

// Row 1 belongs to the symbol library and Training Lab.
const INVENTORY_LIBRARY_ID = 2;
export interface InventorySnapshot {
  parts: Part[];
  updatedAt: string | null;
}

export async function loadSharedInventory(): Promise<InventorySnapshot | null> {
  const { data, error } = await requireSupabase().from('global_library')
    .select('data,updated_at').eq('id', INVENTORY_LIBRARY_ID)
    .abortSignal(AbortSignal.timeout(15000)).maybeSingle();
  if (error) throw error;
  if (!data) return null;
  const parts = (data.data as {parts?: unknown} | null)?.parts;
  if (!Array.isArray(parts)) throw new Error('Invalid shared inventory.');
  return {parts: parts.filter(isInventoryPart), updatedAt: data.updated_at};
}

async function writeSharedInventory(change: InventoryChange): Promise<InventorySnapshot> {
  const sb = requireSupabase();
  for (let attempt = 0; attempt < 5; attempt++) {
    const previous = await loadSharedInventory();
    const current = previous?.parts ?? [];
    const parts = applyInventoryChange(current, change);
    if (previous && parts === current) return previous;
    const updatedAt = new Date(Math.max(Date.now(), (Date.parse(previous?.updatedAt ?? '') || 0) + 1)).toISOString();
    const row = { id: INVENTORY_LIBRARY_ID, data: {parts}, updated_at: updatedAt };
    if (!previous) {
      const { error } = await sb.from('global_library').insert(row).abortSignal(AbortSignal.timeout(15000));
      if (error?.code === '23505') continue;
      if (error) throw error;
    } else {
      let update = sb.from('global_library').update(row).eq('id', INVENTORY_LIBRARY_ID);
      update = previous.updatedAt == null ? update.is('updated_at', null) : update.eq('updated_at', previous.updatedAt);
      const { data, error } = await update.select('id').abortSignal(AbortSignal.timeout(15000));
      if (error) throw error;
      if (!data?.length) continue;
    }
    return {parts, updatedAt};
  }
  throw new Error('The shared inventory changed while saving. Try again.');
}

let inventoryBootstrap: Promise<InventorySnapshot> | undefined;
export async function ensureSharedInventory(): Promise<InventorySnapshot> {
  const existing = await loadSharedInventory();
  if (existing) return existing;
  inventoryBootstrap ??= (async () => {
    const parts:Part[] = [], pageSize = 100;
    for (let from = 0; ; from += pageSize) {
      const { data, error } = await requireSupabase().from('project_documents')
        .select('parts:doc->parts').order('project_id').range(from, from + pageSize - 1)
        .abortSignal(AbortSignal.timeout(15000));
      if (error) throw error;
      for (const row of data) {
        if (!Array.isArray(row.parts)) continue;
        for (const part of row.parts) if (isInventoryPart(part)) parts.push(part);
      }
      if (data.length < pageSize) break;
    }
    return writeSharedInventory({type:'include',parts});
  })().finally(() => { inventoryBootstrap = undefined; });
  return inventoryBootstrap;
}

export async function saveSharedInventory(change: InventoryChange): Promise<InventorySnapshot> {
  await ensureSharedInventory();
  return writeSharedInventory(change);
}

// ---------------------------------------------------------------- share links

function randomToken(bytes = 32): string {
  const buf = new Uint8Array(bytes);
  crypto.getRandomValues(buf);
  let s = '';
  for (let i = 0; i < buf.length; i += 0x8000) {
    s += String.fromCharCode(...buf.subarray(i, i + 0x8000));
  }
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** Create an expiring read-only share link. Token is returned once; only its hash is stored. */
export async function createShareLink(projectId: string, daysValid = 30): Promise<ShareLink> {
  const sb = requireSupabase();
  const token = randomToken();
  const tokenHash = await sha256Hex(token);
  const expiresAt = Date.now() + daysValid * 24 * 60 * 60 * 1000;
  const { error } = await sb.from('share_links').insert({
    token_hash: tokenHash,
    project_id: projectId,
    expires_at: new Date(expiresAt).toISOString(),
  });
  if (error) throw error;
  const base = window.location.origin + window.location.pathname;
  return { url: `${base}?share=${token}`, expiresAt };
}

/** Resolve a share token to its project, or null when invalid/expired.
 *
 * Goes through the `resolve_share_token` RPC (SECURITY DEFINER): anonymous
 * clients get no direct SELECT on share_links, so token hashes cannot be
 * enumerated — only a valid, unexpired token reveals its project id. */
export async function resolveShareToken(token: string): Promise<{ projectId: string } | null> {
  const sb = requireShareResolver();
  if (!/^[A-Za-z0-9_-]{40,}$/.test(token)) return null;
  const tokenHash = await sha256Hex(token);
  const { data, error } = await sb.rpc('resolve_share_token', { p_hash: tokenHash });
  if (error) throw error;
  if (!data || !data.length) return null;
  return { projectId: (data[0] as { project_id: string }).project_id };
}

export async function loadProjectUpdatedAt(id: string): Promise<string | null> {
  const sb = requireSupabase();
  const { data, error } = await sb
    .from('project_documents')
    .select('updated_at')
    .eq('project_id', id)
    .maybeSingle();
  if (error) throw error;
  return (data?.updated_at as string | undefined) ?? null;
}

// ---------------------------------------------------------------- feedback

export type FeedbackCategory = 'bug' | 'feature' | 'general';

export interface FeedbackInput {
  userEmail?: string | null;
  userName?: string | null;
  projectId?: string | null;
  view?: string | null;
  category: FeedbackCategory;
  message: string;
}

/** Store user feedback for triage. Routed to Kev/a Codex agent for review. */
export async function submitFeedback(input: FeedbackInput): Promise<void> {
  const sb = requireSupabase();
  const { error } = await sb.from('feedback').insert({
    user_email: input.userEmail ?? null,
    user_name: input.userName ?? null,
    project_id: input.projectId ?? null,
    view: input.view ?? null,
    category: input.category,
    message: input.message,
  });
  if (error) throw error;
}
