import { z } from 'zod';
import type { WorldState } from './types';

const vec = z.object({
  x: z.number(),
  y: z.number(),
  dir: z.number(),
}).passthrough();

const tileGroup = z.object({
  id: z.number().int(),
  cols: z.number().int().min(1).max(15),
  rows: z.number().int().min(1).max(15),
  kind: z.string().optional(),
  desc: z.string().optional(),
  walk: z.boolean().optional(),
}).passthrough();

const baObject = z.object({
  id: z.number().int().positive(),
  name: z.string(),
  kind: z.number().int(),
  type: z.number().int().optional(),
  x: z.number().int().nonnegative(),
  y: z.number().int().nonnegative(),
  b: z.number().int(),
  sprite: z.number().int(),
  J: z.boolean().optional(),
  F: z.boolean().optional(),
  d: z.string().optional(),
  e: z.string().optional(),
  f: z.string().optional(),
  g: z.string().optional(),
}).passthrough();

const mob = z.object({
  id: z.number().int().positive(),
  name: z.string(),
  sprite: z.number().int(),
  x: z.number().int().nonnegative(),
  y: z.number().int().nonnegative(),
  range: z.number().int().min(0).max(9),
  level: z.number().int(),
  groupId: z.number().int().positive(),
  w: z.number().int().optional(),
}).passthrough();

const propPlacement = z.object({
  id: z.number().int().positive(),
  gx: z.number().int().nonnegative(),
  gy: z.number().int().nonnegative(),
  frame: z.number().int().optional(),
  anim: z.boolean().optional(),
}).passthrough();

const monsterGroup = z.object({
  id: z.number().int().positive(),
  bC: z.number().int().optional(),
  members: z.array(z.object({
    id: z.number().int().positive(),
    flag: z.number().int().optional(),
  }).passthrough()),
}).passthrough();

const monsterDef = z.object({
  id: z.number().int().positive(),
  name: z.string(),
  bz: z.number().int().nonnegative(),
  bA: z.number().int().optional(),
  look: z.number().int().optional(),
  bt: z.number().int().optional(),
  bv: z.number().int().optional(),
  level: z.number().int().min(1).max(255),
  ax: z.number().int().optional(),
  hp: z.number().int().positive(),
  mp: z.number().int().optional(),
  i: z.number().int().optional(),
  j: z.number().int().optional(),
  shorts: z.array(z.number().int()),
  acts: z.array(z.unknown()).optional(),
  ay: z.number().int().optional(),
  az: z.number().int().optional(),
  C: z.number().int().optional(),
}).passthrough();

const item = z.object({
  id: z.number().int().positive(),
  slot: z.number().int().min(0).max(255),
  name: z.string(),
  desc: z.string().optional(),
  type: z.number().int().optional(),
  n: z.number().int().optional(),
}).passthrough();

const equipmentItem = z.object({
  id: z.number().int().positive(),
  name: z.string(),
  title: z.string().optional(),
  level: z.number().int().optional(),
  gx: z.number().int().optional(),
  gy: z.number().int().optional(),
  face: z.number().int().optional(),
  bM: z.number().int().optional(),
}).passthrough();

const skill = z.object({
  id: z.number().int().positive(),
  name: z.string(),
  value: z.number().int(),
}).passthrough();

export const gameMapSchema = z.object({
  id: z.number().int().positive(),
  name: z.string(),
  width: z.number().int().min(5).max(64),
  height: z.number().int().min(5).max(64),
  layers: z.number().int().min(1).max(4).optional(),
  tiles: z.array(tileGroup).min(1),
  grid: z.array(z.array(z.number().int().nonnegative())),
  entry: vec,
  spawn: vec.optional(),
  npcs: z.array(z.unknown()).optional(),
  bas: z.array(baObject).default([]),
  mobs: z.array(mob).default([]),
  props: z.array(propPlacement).default([]),
  monsterGroups: z.array(monsterGroup).default([]),
  monsterDefs: z.array(monsterDef).default([]),
  inventory: z.array(item).default([]),
  equipment: z.array(equipmentItem).default([]),
  warehouse: z.array(item).default([]),
  shopItems: z.array(item).default([]),
  skills: z.array(skill).default([]),
  mapX: z.number().int().default(0),
  mapY: z.number().int().default(0),
  levelMin: z.number().int().min(1).max(255).default(1),
  levelMax: z.number().int().min(1).max(255).default(10),
}).passthrough();

export const worldSchema = z.object({
  maps: z.array(gameMapSchema).min(1),
}).passthrough();

export type SchemaIssue = { path: string; msg: string };

export function parseWorldSchema(input: unknown):
  | { ok: true; data: WorldState }
  | { ok: false; issues: SchemaIssue[] } {
  const r = worldSchema.safeParse(input);
  if (r.success) return { ok: true, data: r.data as WorldState };
  return {
    ok: false,
    issues: r.error.issues.map(i => ({
      path: i.path.join('.') || '(root)',
      msg: i.message,
    })),
  };
}
