import crypto from 'node:crypto';
import type { ArtDraft, ArtLintResult } from '@empire/studio-shared';
import { encodeIndexedPng } from './png.js';
import { lintDraft } from './lint.js';
import type { ArtRegistryService } from './registry.js';
import { segmentOf } from './ani.js';
import { createZip, type ZipEntry } from './zip.js';

// 导出「美术资产包」（ART-SYSTEM 5.6）：
// assets/ani/<spriteId>      索引色 PNG，尺寸/位深/调色板与模板一致
// assets/anim/<descId>.bin   受影响的动画描述二进制（原样带出）
// assets/manifest.json       给下游打包/发布消费的契约
// assets/README.txt          约束与安装说明

export interface ArtExportResult {
  filename: string;
  buffer: Buffer;
  draftCount: number;
  errors: Array<{ id: string; name: string; issues: ArtLintResult['errors'] }>;
  artifacts: Array<{ spriteId: number; png: Buffer; draftId: string; templateId: string }>;
  warnings: string[];
}

export function buildExport(reg: ArtRegistryService, drafts: ArtDraft[]): ArtExportResult {
  const entries: ZipEntry[] = [];
  const assets: Array<Record<string, unknown>> = [];
  const animations = new Map<number, { descId: number; model: number; gender: 0 | 1; bytes: Buffer }>();
  const errors: ArtExportResult['errors'] = [];
  const installWarnings: string[] = [];
  const artifacts: ArtExportResult['artifacts'] = [];

  for (const draft of drafts) {
    const spriteId = Number(draft.templateId.replace(/^sprite:/, ''));
    if (!Number.isInteger(spriteId) || spriteId <= 0) {
      errors.push({ id: draft.id, name: draft.name, issues: [{ severity: 'error', rule: 'template-bad', msg: `templateId 不是 sprite 模板：${draft.templateId}` }] });
      continue;
    }
    const template = reg.detail(draft.templateId);
    if (!template) {
      errors.push({ id: draft.id, name: draft.name, issues: [{ severity: 'error', rule: 'template-missing', msg: `模板 ${draft.templateId} 不存在` }] });
      continue;
    }
    const lint = lintDraft(
      {
        id: template.id, width: template.width ?? 0, height: template.height ?? 0,
        bitDepth: template.bitDepth ?? 8, palette: template.palette, trns: template.trns, records: template.records,
      },
      {
        width: draft.width, height: draft.height, bitDepth: draft.bitDepth,
        palette: draft.palette, trns: draft.trns,
        indices: Buffer.from(draft.indicesBase64, 'base64'),
      },
    );
    if (!lint.ok) {
      errors.push({ id: draft.id, name: draft.name, issues: lint.errors });
      continue;
    }
    const indices = Buffer.from(draft.indicesBase64, 'base64');
    const png = encodeIndexedPng({
      width: draft.width, height: draft.height, bitDepth: draft.bitDepth,
      palette: draft.palette.map(p => [p.r, p.g, p.b] as [number, number, number]),
      trns: draft.trns, indices: new Uint8Array(indices),
    });
    const fileName = `ani/${spriteId}`;
    entries.push({ name: fileName, data: png });
    artifacts.push({ spriteId, png, draftId: draft.id, templateId: draft.templateId });
    const original = reg.lib.slice(0, spriteId);
    const lengthChanged = !!original && original.length !== png.length;
    assets.push({
      id: spriteId,
      draft: { id: draft.id, name: draft.name, updatedAt: draft.updatedAt },
      template: draft.templateId,
      file: fileName,
      width: draft.width,
      height: draft.height,
      bitDepth: draft.bitDepth,
      colorType: 3,
      paletteSize: draft.palette.length,
      trnsSize: draft.trns.length,
      segment: segmentOf(spriteId),
      records: template.records ?? [],
      sha256: crypto.createHash('sha256').update(png).digest('hex'),
      source: template.source,
      sourceSha256: reg.sourceHash(draft.templateId),
      install: original ? {
        container: original.container,
        offset: original.offset,
        originalBytes: original.length,
        newBytes: png.length,
        byteLengthStable: !lengthChanged,
        note: lengthChanged
          ? 'PNG 重编码后长度变化：进 JAR 必须重建 ani/99 偏移表与后续 sprite 偏移，不能原地覆盖。'
          : '长度一致，可原地替换 ani/<container> 的 [offset, offset+length) 字节。',
      } : null,
    });
    if (lengthChanged && original) {
      installWarnings.push(`sprite ${spriteId}：${original.length} → ${png.length} 字节，进 JAR 需重建偏移表。`);
    }
    // 找出引用该 sprite 的描述模板，原样带出二进制，避免下游重新拼。
    for (const descId of reg.lib.descriptionIds()) {
      if (animations.has(descId)) continue;
      const d = reg.lib.description(descId);
      if (!d || !d.layers.some(l => l.spriteId === spriteId)) continue;
      const model = descId >= 700 ? descId - 700 : descId - 400;
      const gender = descId >= 700 ? 1 : 0;
      const slice = reg.lib.slice(1, descId);
      if (slice) animations.set(descId, { descId, model, gender, bytes: Buffer.from(slice.buffer) });
    }
  }

  for (const [descId, a] of animations) {
    entries.push({ name: `anim/${descId}.bin`, data: a.bytes });
  }

  const manifest = {
    format: 'empire-ol-art/v1',
    generatedAt: new Date().toISOString(),
    note: '创作台只产出引擎能直接渲染的美术；进包/发布/回滚不在此包内（见 ART-SYSTEM.md 第 7 节）。',
    constraints: {
      colorType: 3,
      transparency: 'tRNS，透明索引必须沿用模板',
      palette: '锁定模板 PLTE，不允许新增颜色',
      frameSplitting: '由动画描述决定，导出不改描述',
    },
    assets,
    animations: [...animations.values()].map(a => ({
      descId: a.descId, model: a.model, gender: a.gender,
      file: `anim/${a.descId}.bin`, bytes: a.bytes.length,
      sha256: crypto.createHash('sha256').update(a.bytes).digest('hex'),
    })),
    warnings: installWarnings,
    rejected: errors,
  };
  entries.push({ name: 'manifest.json', data: JSON.stringify(manifest, null, 2) });
  entries.push({ name: 'README.txt', data: readme(assets) });
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15);
  return {
    filename: `empire-art-${stamp}.zip`,
    buffer: createZip(entries),
    draftCount: assets.length,
    errors,
    artifacts,
    warnings: installWarnings,
  };
}

function readme(assets: Array<Record<string, unknown>>): string {
  return [
    'Empire OL 美术资产包',
    '',
    `导出 ${assets.length} 个索引色精灵。`,
    '',
    '目录：',
    '  ani/<spriteId>       索引色 PNG（无扩展名，尺寸/位深/PLTE/tRNS 与模板一致）',
    '  anim/<descId>.bin    引用这些精灵的动画描述（未修改，原样带出）',
    '  manifest.json        资产契约：id、尺寸、调色板、帧记录、段位、校验和',
    '',
    '硬约束（manifest.constraints）：',
    '  1. 必须是 color type 3 索引色 PNG；',
    '  2. 尺寸/位深/PLTE/tRNS 与目标模板一致；',
    '  3. 帧切分由动画描述决定，本包不改描述；',
    '  4. 7000/8000/3000 段之外的内容引擎不会用于换装。',
    '',
    '安装提示：manifest.assets[].install 给出原 JAR 的容器/offset/长度。',
    '若 byteLengthStable=true 可原地替换；否则必须重建 ani/99 偏移表与后续 sprite 偏移，',
    '不能直接覆盖（PNG 重编码后压缩长度会变）。',
    '',
    '如何进 JAR / 走 HTTP / 发布回滚：不属于美术资产包职责，交给发布层。',
    '',
  ].join('\n');
}