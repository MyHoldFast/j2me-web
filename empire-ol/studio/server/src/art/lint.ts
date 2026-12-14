import type { ArtLintIssue, ArtLintResult, ArtPaletteColor, ArtSpriteRecord } from '@empire/studio-shared';

export interface LintTemplate {
  id: string;
  width: number;
  height: number;
  bitDepth: number;
  palette: ArtPaletteColor[];
  trns: number[];
  records?: ArtSpriteRecord[];
}

export interface LintDraft {
  width: number;
  height: number;
  bitDepth: number;
  palette: ArtPaletteColor[];
  trns: number[];
  indices: Uint8Array;
}

// 硬 linter：ART-SYSTEM 第 2 节全部规则 + 帧记录越界。
// 只允许在「模板锁定的调色板 / 尺寸 / 位深 / 透明索引」里改像素。

export function lintDraft(template: LintTemplate, draft: LintDraft): ArtLintResult {
  const issues: ArtLintIssue[] = [];
  const error = (rule: string, msg: string, path?: string) => issues.push({ severity: 'error', rule, msg, path });
  const warn = (rule: string, msg: string, path?: string) => issues.push({ severity: 'warning', rule, msg, path });

  if (draft.width !== template.width || draft.height !== template.height) {
    error('canvas-size', `画布必须是 ${template.width}×${template.height}，当前 ${draft.width}×${draft.height}`);
  }
  if (draft.bitDepth !== template.bitDepth) {
    error('bit-depth', `位深必须沿用模板的 ${template.bitDepth} bit，当前 ${draft.bitDepth} bit`);
  }
  if (draft.palette.length !== template.palette.length) {
    error('palette-size', `调色板必须是模板的 ${template.palette.length} 项，当前 ${draft.palette.length} 项`);
  } else {
    for (let i = 0; i < template.palette.length; i++) {
      const a = template.palette[i];
      const b = draft.palette[i];
      if (a.r !== b.r || a.g !== b.g || a.b !== b.b) {
        error('palette-lock', `调色板第 ${i} 项被改动（模板 ${a.hex}，当前 ${b.hex}）`, `palette[${i}]`);
        break;
      }
    }
  }
  const trnsSet = (arr: number[]) => [...new Set(arr.map((v, i) => v !== 255 ? i : -1).filter(i => i >= 0))].sort((a, b) => a - b);
  const tSet = trnsSet(template.trns);
  const dSet = trnsSet(draft.trns);
  if (tSet.join(',') !== dSet.join(',')) {
    error('trns-lock', `透明索引集合必须保持为 [${tSet.join(', ')}]，当前 [${dSet.join(', ')}]`);
  }
  if (draft.indices.length !== template.width * template.height) {
    error('pixel-length', `像素数量 ${draft.indices.length} ≠ ${template.width}×${template.height}`);
  }
  const maxIndex = Math.min(draft.palette.length, 1 << draft.bitDepth) - 1;
  let used = new Set<number>();
  let opaque = 0;
  let transparent = 0;
  if (draft.indices.length === template.width * template.height) {
    for (let i = 0; i < draft.indices.length; i++) {
      const v = draft.indices[i];
      if (v > maxIndex) {
        error('palette-range', `像素 ${i} 的索引 ${v} 超出调色板范围 0..${maxIndex}`, `pixel[${i}]`);
        break;
      }
      used.add(v);
      if ((draft.trns[v] ?? 255) === 0) transparent++;
      else opaque++;
    }
  }
  for (const r of template.records ?? []) {
    if (r.sw <= 0 || r.sh <= 0) error('record-size', `帧记录 key=${r.key} 的宽高必须 > 0`);
    if (r.sx < 0 || r.sy < 0 || r.sx + r.sw > template.width || r.sy + r.sh > template.height) {
      error('record-bounds', `帧记录 key=${r.key} 的裁切矩形超出画布 ${template.width}×${template.height}`, `record[${r.key}]`);
    }
  }
  if (opaque === 0) warn('empty-art', '整张图都是透明的，检查是否误擦了所有像素');
  if (template.trns.length > 0) {
    const transparentIndexes = trnsSet(template.trns);
    if (transparentIndexes.length > 1) {
      warn('trns-multi', `模板有 ${transparentIndexes.length} 个透明索引；擦除时固定使用第一个，避免破坏帧底。`);
    }
  }
  return {
    ok: issues.every(i => i.severity !== 'error'),
    errors: issues.filter(i => i.severity === 'error'),
    warnings: issues.filter(i => i.severity === 'warning'),
    stats: {
      pixels: draft.indices.length,
      opaque,
      transparent,
      usedColors: used.size,
    },
  };
}

/** 模板的透明索引：优先第一个 alpha=0 的索引。 */
export function transparentIndexOf(trns: number[]): number | null {
  for (let i = 0; i < trns.length; i++) if (trns[i] === 0) return i;
  return null;
}