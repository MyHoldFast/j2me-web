import type { WorldV2 } from '@empire/studio-shared';

// 本地草稿：浏览器崩溃 / 误刷新 / 网络断开时不丢工。
// 只存当前编辑中的世界 + 载入时的 etag；恢复时必须让用户确认，避免静默覆盖服务端。
const DRAFT_KEY = 'studioDraft.v1';
const MAX_BYTES = 8 * 1024 * 1024;

export interface DraftSnapshot {
  savedAt: string;
  baseEtag: string | null;
  dataFile?: string;
  world: WorldV2;
}

export function loadDraft(): DraftSnapshot | null {
  try {
    const raw = localStorage.getItem(DRAFT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as DraftSnapshot;
    if (!parsed?.world || parsed.world.version !== 2 || !Array.isArray(parsed.world.maps)) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function saveDraft(world: WorldV2, baseEtag: string | null, dataFile?: string): boolean {
  try {
    const raw = JSON.stringify({ savedAt: new Date().toISOString(), baseEtag, dataFile, world } satisfies DraftSnapshot);
    if (raw.length > MAX_BYTES) return false;
    localStorage.setItem(DRAFT_KEY, raw);
    return true;
  } catch {
    return false;
  }
}

export function clearDraft(): void {
  try { localStorage.removeItem(DRAFT_KEY); } catch { /* ignore */ }
}

/** 粗略比较两份世界是否一致（草稿与服务端同样内容时不必提示恢复）。 */
export function sameWorld(a: WorldV2, b: WorldV2): boolean {
  return stableStringify(a) === stableStringify(b);
}

function stableStringify(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
  const obj = value as Record<string, unknown>;
  return `{${Object.keys(obj).sort().map(k => `${JSON.stringify(k)}:${stableStringify(obj[k])}`).join(',')}}`;
}