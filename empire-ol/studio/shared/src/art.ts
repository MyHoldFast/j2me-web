// 美术创作台（ART-SYSTEM.md）的共享类型。
// 约束：这里只描述「引擎能消费的美术」，不含发布/JAR/协议字段。

/** ar.a(short) 的 sprite 索引段。段外像素引擎不会用于换装。 */
export type ArtSegment =
  | 0 | 1000 | 2000 | 3000 | 5000 | 6000 | 7000 | 8000
  | 9000 | 10000 | 11000 | 13000 | 23000 | 28000 | 29000 | 30000;

/** 模板种类：ani 精灵 / ani 描述 / 参考图 / 地图瓦片 / 服务端素材。 */
export type ArtTemplateKind = 'sprite' | 'description' | 'file' | 'tile' | 'asset';

/** 一条帧记录：key 是动画帧引用它时用的字节；其余是精灵图内的裁切矩形。 */
export interface ArtSpriteRecord {
  key: number;
  sx: number;
  sy: number;
  sw: number;
  sh: number;
}

export interface ArtPaletteColor {
  index: number;
  r: number;
  g: number;
  b: number;
  a: number;
  hex: string;
}

/** 模板摘要：列表页只读这个，不下发像素。 */
export interface ArtTemplateSummary {
  id: string;
  kind: ArtTemplateKind;
  name: string;
  /** 引擎侧 id：sprite=精灵 id，description=400/700+model，file=JAR 文件号。 */
  engineId?: number;
  width?: number;
  height?: number;
  bitDepth?: number;
  colorType?: number;
  paletteSize?: number;
  trnsSize?: number;
  segment?: ArtSegment;
  records?: ArtSpriteRecord[];
  /** 描述模板的帧数 / 图层数。 */
  frameCount?: number;
  layerCount?: number;
  /** 所在容器文件（ani/20 等）。 */
  container?: number;
  /** 源路径（仓库相对或 JAR 内路径）。 */
  source: string;
  /** 是否允许在索引色编辑器里修改。 */
  editable: boolean;
  /** 不能编辑时的原因。 */
  readonlyReason?: string;
  note?: string;
}

export interface ArtModelInfo {
  model: number;
  /** 男性描述 id = 400 + model；女性 = 700 + model。 */
  maleDesc: number;
  femaleDesc: number;
  maleFrames: number;
  femaleFrames: number;
  maleLayers: number;
  femaleLayers: number;
}

export interface ArtRegistry {
  ok: boolean;
  generatedAt: string;
  root: string;
  aniAvailable: boolean;
  counts: {
    aniFiles: number;
    imageSprites: number;
    descriptions: number;
    models: number;
    assets: number;
    tiles: number;
  };
  models: ArtModelInfo[];
  templates: ArtTemplateSummary[];
  warnings: string[];
}

/** 模板详情：带调色板与像素索引（base64，1 字节/像素）。 */
export interface ArtTemplateDetail extends ArtTemplateSummary {
  palette: ArtPaletteColor[];
  trns: number[];
  /** Uint8Array 的 base64；长度 = width * height。 */
  indicesBase64: string;
  previewUrl: string;
  /** 描述模板的图层/帧，供只读预览。 */
  layers?: Array<{ key: number; spriteId: number; segment: ArtSegment }>;
  frames?: Array<Array<{ layerKey: number; recordKey: number; x: number; y: number }>>;
}

export interface ArtLintIssue {
  severity: 'error' | 'warning';
  rule: string;
  path?: string;
  msg: string;
}

export interface ArtLintStats {
  pixels: number;
  opaque: number;
  transparent: number;
  usedColors: number;
}

export interface ArtLintResult {
  ok: boolean;
  errors: ArtLintIssue[];
  warnings: ArtLintIssue[];
  stats: ArtLintStats;
}

export interface ArtDraftMeta {
  id: string;
  name: string;
  templateId: string;
  width: number;
  height: number;
  bitDepth: number;
  createdAt: string;
  updatedAt: string;
  note?: string;
  /** 是否通过当前 linter。 */
  lintOk?: boolean;
}

export interface ArtDraft extends ArtDraftMeta {
  palette: ArtPaletteColor[];
  trns: number[];
  indicesBase64: string;
}

export interface ArtActorLayerInfo {
  key: number;
  spriteId: number;
  segment: ArtSegment;
  replacedTo: number;
  hidden: boolean;
}

export interface ArtActorPreviewMeta {
  model: number;
  gender: 0 | 1;
  partCode: number;
  frameIndex: number;
  frameCount: number;
  width: number;
  height: number;
  descId: number;
  layers: ArtActorLayerInfo[];
  /** 当前 partCode 实际占用的 sprite 段。 */
  segments: ArtSegment[];
  /** 当前帧引用的 sprite 数量。 */
  drawCalls: number;
}

/** 导出 zip 的入口：草稿 id 列表。 */
export interface ArtExportRequest {
  ids: string[];
}