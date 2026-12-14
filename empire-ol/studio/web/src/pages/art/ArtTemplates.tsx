import { useMemo, useState } from 'react';
import {
  Alert, Button, Card, Col, Empty, Input, Row, Segmented, Space, Statistic,
  Table, Tag, Tooltip, Typography,
} from 'antd';
import {
  AppstoreOutlined, EditOutlined, EyeOutlined, PictureOutlined, UserOutlined,
} from '@ant-design/icons';
import type { ArtTemplateSummary } from '@empire/studio-shared';
import { artUrls } from '@/api/client';
import { useArtRegistryQuery } from '@/hooks/queries';
import { Panel } from '@/components/Panel';
import { tokens } from '@/theme/tokens';

interface Props {
  onEdit: (templateId: string) => void;
  onOpenParts: (model: number) => void;
}

type View = 'models' | 'sprites' | 'reference';

const KIND_LABEL: Record<string, string> = {
  sprite: '精灵',
  description: '动画描述',
  file: 'JAR 文件',
  asset: '服务端素材',
  tile: '地图瓦片',
};

const SEGMENT_OPTIONS = [
  { label: '全部段', value: 0 },
  { label: '7000 换款段', value: 7000 },
  { label: '8000 显隐段', value: 8000 },
  { label: '3000 专用段', value: 3000 },
  { label: '其他段', value: -1 },
];

export function ArtTemplates({ onEdit, onOpenParts }: Props) {
  const registry = useArtRegistryQuery();
  const [view, setView] = useState<View>('models');
  const [search, setSearch] = useState('');
  const [segment, setSegment] = useState(0);

  const templates = registry.data?.templates ?? [];
  const counts = registry.data?.counts;
  const sprites = useMemo(
    () => templates.filter(t => t.kind === 'sprite' && isSegmentMatch(t, segment)),
    [templates, segment],
  );
  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return templates.filter(t => {
      if (!q) return true;
      return t.id.toLowerCase().includes(q) || t.name.toLowerCase().includes(q) || t.source.toLowerCase().includes(q);
    });
  }, [templates, search]);

  if (registry.isError) {
    return (
      <Alert
        type="error"
        showIcon
        message="美术模板库不可用"
        description={(registry.error as Error).message}
        action={<Button size="small" onClick={() => void registry.refetch()}>重试</Button>}
      />
    );
  }

  return (
    <div className="studio-page-grid">
      <Row gutter={[12, 12]}>
        <Col xs={12} md={4}><Card size="small"><Statistic title="JAR ani 文件" value={counts?.aniFiles ?? 0} prefix={<AppstoreOutlined />} /></Card></Col>
        <Col xs={12} md={4}><Card size="small"><Statistic title="可编辑精灵" value={counts?.imageSprites ?? 0} prefix={<PictureOutlined />} /></Card></Col>
        <Col xs={12} md={4}><Card size="small"><Statistic title="动画描述" value={counts?.descriptions ?? 0} /></Card></Col>
        <Col xs={12} md={4}><Card size="small"><Statistic title="可预览模型" value={counts?.models ?? 0} prefix={<UserOutlined />} /></Card></Col>
        <Col xs={12} md={4}><Card size="small"><Statistic title="服务端素材" value={counts?.assets ?? 0} /></Card></Col>
        <Col xs={12} md={4}><Card size="small"><Statistic title="24×24 瓦片" value={counts?.tiles ?? 0} /></Card></Col>
      </Row>

      {!registry.data?.aniAvailable && (
        <Alert
          type="warning"
          showIcon
          message="找不到 JAR 的 ani 资源"
          description="默认路径是 jar/ani。可用 EMPIRE_ANI_DIR 指向解包后的 ani 目录；没有它只能看服务端素材。"
        />
      )}
      {!!registry.data?.warnings.length && (
        <Alert
          type="info"
          showIcon
          message={`模板库提示（${registry.data.warnings.length}）`}
          description={<div className="mono">{registry.data.warnings.slice(0, 6).map(w => <div key={w}>{w}</div>)}</div>}
        />
      )}

      <Panel
        title="模板库（ART-SYSTEM 5.1）"
        extra={(
          <Space wrap>
            <Segmented
              value={view}
              onChange={v => setView(v as View)}
              options={[
                { label: `角色模型 ${registry.data?.models.length ?? 0}`, value: 'models' },
                { label: `可编辑精灵 ${sprites.length}`, value: 'sprites' },
                { label: '参考资产', value: 'reference' },
              ]}
            />
            <Input.Search allowClear placeholder="id / 名称 / 路径" style={{ width: 220 }} onChange={e => setSearch(e.target.value)} />
          </Space>
        )}
      >
        {registry.isLoading ? <Empty description="加载中…" /> : null}
        {view === 'models' && (
          <ModelGrid onOpenParts={onOpenParts} search={search} />
        )}
        {view === 'sprites' && (
          <SpriteTable
            rows={sprites.filter(t => matches(t, search))}
            segment={segment}
            onSegment={setSegment}
            onEdit={onEdit}
          />
        )}
        {view === 'reference' && (
          <Table<ArtTemplateSummary>
            size="small"
            rowKey="id"
            dataSource={filtered.filter(t => t.kind !== 'sprite')}
            pagination={{ pageSize: 20, showSizeChanger: true }}
            columns={[
              {
                title: '模板', dataIndex: 'id', width: 220,
                render: (v: string, r) => (
                  <Space size={6}>
                    <Tag>{KIND_LABEL[r.kind]}</Tag>
                    <span className="mono">{v}</span>
                  </Space>
                ),
              },
              {
                title: '预览', width: 110,
                render: (_v, r) => (
                  r.kind === 'description'
                    ? <Tag color="purple">{r.frameCount ?? 0} 帧</Tag>
                    : <img className="art-thumb" src={artUrls.preview(r.id)} alt="" loading="lazy" />
                ),
              },
              {
                title: '规格', width: 220,
                render: (_v, r) => (
                  <span className="mono">
                    {r.width ? `${r.width}×${r.height} · ${r.bitDepth}bit · PLTE ${r.paletteSize ?? 0} · tRNS ${r.trnsSize ?? 0}` : `${r.frameCount ?? 0} 帧 / ${r.layerCount ?? 0} 层`}
                  </span>
                ),
              },
              { title: '来源', dataIndex: 'source', ellipsis: true, render: (v: string) => <span className="mono">{v}</span> },
              {
                title: '说明', dataIndex: 'note', width: 200, ellipsis: true,
                render: (v: string | undefined, r) => v ?? r.readonlyReason ?? '',
              },
            ]}
          />
        )}
      </Panel>

      <Alert
        type="info"
        showIcon
        message="模板是创作台的唯一入口"
        description="新美术从模板复制：画布尺寸、位深、PLTE、tRNS 全部锁定。越界、RGBA、调色板外颜色、改透明索引都会在保存与导出门禁被拦下。"
      />
    </div>
  );
}

function ModelGrid({ onOpenParts, search }: { onOpenParts: (m: number) => void; search: string }) {
  const registry = useArtRegistryQuery();
  const models = (registry.data?.models ?? []).filter(m => !search || String(m.model).includes(search));
  return (
    <div className="art-model-grid">
      {models.map(m => (
        <Card
          key={m.model}
          size="small"
          className="art-model-card"
          title={`model ${m.model}`}
          extra={<Tag color="gold">400+{m.model} / 700+{m.model}</Tag>}
          actions={[
            <Button key="parts" type="link" size="small" icon={<EyeOutlined />} onClick={() => onOpenParts(m.model)}>
              部件换装
            </Button>,
          ]}
        >
          <div className="art-model-previews">
            <Tooltip title={`男性 desc ${m.maleDesc} · ${m.maleFrames} 帧`}>
              <div>
                <img className="art-model-img" src={artUrls.actor({ model: m.model, gender: 0, partCode: 0, frame: 0, scale: 2 })} alt="" loading="lazy" />
                <span>男 · {m.maleFrames} 帧</span>
              </div>
            </Tooltip>
            <Tooltip title={`女性 desc ${m.femaleDesc} · ${m.femaleFrames} 帧`}>
              <div>
                <img className="art-model-img" src={artUrls.actor({ model: m.model, gender: 1, partCode: 0, frame: 0, scale: 2 })} alt="" loading="lazy" />
                <span>女 · {m.femaleFrames} 帧</span>
              </div>
            </Tooltip>
          </div>
          <div className="inline-hint">
            图层 {m.maleLayers}/{m.femaleLayers} · partCode 8 bit（4×4）
          </div>
        </Card>
      ))}
    </div>
  );
}

function SpriteTable({
  rows, segment, onSegment, onEdit,
}: {
  rows: ArtTemplateSummary[];
  segment: number;
  onSegment: (v: number) => void;
  onEdit: (id: string) => void;
}) {
  return (
    <div>
      <Space wrap style={{ marginBottom: tokens.space.sm }}>
        <Segmented value={segment} onChange={v => onSegment(Number(v))} options={SEGMENT_OPTIONS} />
        <Typography.Text type="secondary" style={{ fontSize: 12 }}>
          段位由 ar.a(short) 决定；只有 7000/8000/3000 段会被 partCode 替换。
        </Typography.Text>
      </Space>
      <Table<ArtTemplateSummary>
        size="small"
        rowKey="id"
        dataSource={rows}
        pagination={{ pageSize: 16, showSizeChanger: true, showTotal: t => `共 ${t} 个精灵` }}
        columns={[
          {
            title: '精灵', dataIndex: 'id', width: 150,
            render: (v: string, r) => (
              <Space size={6}>
                <img className="art-thumb-xs" src={artUrls.preview(r.id)} alt="" loading="lazy" />
                <span className="mono">{v}</span>
              </Space>
            ),
          },
          {
            title: '段位', dataIndex: 'segment', width: 90,
            render: (v: number) => <Tag color={v === 7000 ? 'gold' : v === 8000 ? 'purple' : v === 3000 ? 'cyan' : 'default'}>{v}</Tag>,
          },
          { title: '尺寸', width: 90, render: (_v, r) => <span className="mono">{r.width}×{r.height}</span> },
          { title: '位深', dataIndex: 'bitDepth', width: 62, render: (v: number) => <span className="mono">{v}bit</span> },
          { title: 'PLTE/tRNS', width: 96, render: (_v, r) => <span className="mono">{r.paletteSize}/{r.trnsSize}</span> },
          { title: '帧记录', width: 80, render: (_v, r) => <span className="mono">{(r.records ?? []).length} 条</span> },
          { title: '容器', width: 80, render: (_v, r) => <span className="mono">ani/{r.container}</span> },
          {
            title: '操作', width: 150,
            render: (_v, r) => (
              <Space size={4}>
                <Button size="small" type="link" icon={<EditOutlined />} disabled={!r.editable} onClick={() => onEdit(r.id)}>编辑</Button>
                <Tooltip title={r.note ?? r.readonlyReason}>
                  <span className="inline-hint">?</span>
                </Tooltip>
              </Space>
            ),
          },
        ]}
      />
    </div>
  );
}

function isSegmentMatch(t: ArtTemplateSummary, segment: number): boolean {
  if (segment === 0) return true;
  if (segment === -1) return ![3000, 7000, 8000].includes(t.segment ?? -2);
  return t.segment === segment;
}

function matches(t: ArtTemplateSummary, search: string): boolean {
  const q = search.trim().toLowerCase();
  if (!q) return true;
  return t.id.toLowerCase().includes(q) || t.name.toLowerCase().includes(q) || String(t.container ?? '').includes(q);
}