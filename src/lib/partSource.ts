import type { Part } from './db';

export function partSource(part: Pick<Part, 'manufacturer' | 'supplier'>): string {
  const values = [part.manufacturer?.trim(), part.supplier?.trim()].filter((value): value is string => Boolean(value));
  return values.filter((value, index) => values.findIndex(other => other.toLowerCase() === value.toLowerCase()) === index).join(' / ');
}

export function normalizeSupplier(value: string) {
  const normalized = value.trim().toLowerCase()
  return /^mcmaster(?:[ -]carr)?$/.test(normalized) ? 'mcmaster-carr' : normalized
}
export const normalizeSku = (value: string) => value.trim().toUpperCase()
export const stockPartKey = (supplier: string, sku: string) => JSON.stringify([normalizeSupplier(supplier), normalizeSku(sku)])
