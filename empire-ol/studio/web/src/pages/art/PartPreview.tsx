import { useEffect, useMemo, useState } from 'react';
import {
  Alert, App, Button, Card, Col, Divider, Empty, InputNumber, Radio, Row, Segmented,
  Select, Slider, Space, Table, Tag, Tooltip, Typography,
} from 'antd';
import {
  CopyOutlined, DownloadOutlined, PauseCircleOutlined, PlayCircleOutlined,
} from '@ant-design/icons';
import type { ArtActorLayerInfo } from '@empire/studio-shared';
import { artUrls } from '@/api/client';
import {
  useArtActorMetaQuery, useArtPartsQuery, useArtRegistryQuery,
} from '@/hooks/queries';
import { Panel } from '@/components/Panel';

interface Props {
  model: number;
  onModelChange: (model: number) => void;
}

export function PartPreview({ model, onModelChange }: Props) {
  const { message } = App.useApp();
  const registry = useArtRegistryQuery();
  const [gender, setGender] = useState<0 | 1>(0);
  const [partCode, setPartCode] = useState(0);
  const [frame, setFrame] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [scale, setScale] = useState(3);
  const [tick, setTick] = useState(Date.now());

  const meta = useArtActorMetaQuery({ model, gender, partCode, frame });
  const parts = useArtPartsQuery(model, gender);

  useEffect(() => { setFrame(0); }, [model, gender, partCode]);
  useEffect(() => {
    if (!playing || !meta.data) return;
    const timer = setInterval(() => {
      setFrame(f => (f + 1) % Math.max(1, meta.data!.frameCount));
      setTick(Date.now());
    }, 150);
    return () => clearInterval(timer);
  }, [playing, meta.data]);
  useEffect(() => { setTick(Date.now()); }, [frame, partCode, gender, model, scale]);

  const info = meta.data;
  const models = registry.data?.models ?? [];
  const variant = partCode & 3;
  const group = (partCode >> 2) & 3;

  const layerRows = useMemo<ArtActorLayerInfo[]>(() => info?.layers ?? [], [info]);
  const previewSrc = artUrls.actorTick({ model, gender, partCode, frame, scale }, tick);

  const copyCode = async () => {
    try {
      await navigator.clipboard.writeText(String(partCode));
      message.success(`已复制 partCode=${partCode}`);
    } catch {
      message.warning(`partCode=${partCode}（复制失败，可手动选中）`);
    }
  };

  const downloadManifest = () => {
    if (!parts.data) return;
    const data = {
      format: 'empire-ol-parts/v1',
      generatedAt: new Date().toISOString(),
      model,
      gender,
      descId: (gender ? 700 : 400) + model,
      budget: parts.data.budget,
      note: 'partCode 写进 bz 高 8 位：bz = (partCode << 8) | baseModel。',
      segments: parts.data.segments,
      variants: parts.data.variants.map(v => ({
        partCode: v.partCode, variant: v.variant, group: v.group,
        width: v.meta?.width, height: v.meta?.height,
        layers: v.meta?.layers,
      })),
    };
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `parts-model-${model}-${gender ? 'f' : 'm'}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return (
    <div className="studio-page-grid">
      <Alert
        type="info"
        showIcon
        message="部件换装所见即协议"
        description="预览直接按 ar.a(byte model, int partCode, boolean gender) 的 sprite 索引替换规则渲染；partCode = (group << 2) | variant，只有 8 bit / 16 种组合。"
      />

      <Row gutter={[12, 12]}>
        <Col xs={24} xl={14}>
          <Panel
            title={(
              <Space wrap>
                <span>角色预览</span>
                <Tag color="gold">desc {(gender ? 700 : 400) + model}</Tag>
                <Tag>{info?.frameCount ?? 0} 帧</Tag>
                <Tag>{info?.width ?? 0}×{info?.height ?? 0}</Tag>
              </Space>
            )}
            extra={(
              <Space wrap>
                <Button size="small" icon={playing ? <PauseCircleOutlined /> : <PlayCircleOutlined />} onClick={() => setPlaying(p => !p)}>
                  {playing ? '暂停' : '播放'}
                </Button>
                <Radio.Group
                  size="small"
                  value={scale}
                  onChange={e => setScale(e.target.value as number)}
                  options={[2, 3, 4].map(v => ({ label: `${v}×`, value: v }))}
                />
              </Space>
            )}
          >
            <Space wrap style={{ marginBottom: 10 }}>
              <Select
                showSearch
                value={model}
                style={{ width: 160 }}
                optionFilterProp="label"
                onChange={onModelChange}
                options={models.map(m => ({ value: m.model, label: `model ${m.model}` }))}
              />
              <Segmented
                value={gender}
                onChange={v => setGender(Number(v) as 0 | 1)}
                options={[{ label: '男性', value: 0 }, { label: '女性', value: 1 }]}
              />
              <span className="inline-hint">partCode</span>
              <InputNumber min={0} max={255} value={partCode} onChange={v => setPartCode(Number(v ?? 0))} style={{ width: 84 }} />
              <Tag>variant {variant} / group {group}</Tag>
              <Button size="small" icon={<CopyOutlined />} onClick={() => void copyCode()} />
            </Space>

            <div className="art-actor-stage">
              <img className="art-actor-img" src={previewSrc} alt={`model ${model}`} />
            </div>

            <Space wrap style={{ marginTop: 10 }}>
              <span className="inline-hint">帧</span>
              <Slider
                style={{ width: 260 }}
                min={0}
                max={Math.max(0, (info?.frameCount ?? 1) - 1)}
                value={Math.min(frame, Math.max(0, (info?.frameCount ?? 1) - 1))}
                onChange={v => { setFrame(v); setPlaying(false); }}
              />
              <span className="mono">{frame} / {Math.max(0, (info?.frameCount ?? 1) - 1)}</span>
              <Tag>draw calls {info?.drawCalls ?? 0}</Tag>
            </Space>

            <Divider style={{ margin: '10px 0' }} />
            <Space wrap>
              <Button size="small" icon={<DownloadOutlined />} onClick={downloadManifest} disabled={!parts.data}>
                导出部件清单
              </Button>
              <span className="inline-hint">
                占用段：{(info?.segments ?? []).join(' / ') || '—'}
              </span>
            </Space>
          </Panel>
        </Col>

        <Col xs={24} xl={10}>
          <Panel title="4×4 组合矩阵（partCode 0–15）" size="small">
            {parts.isLoading && <Empty description="渲染中…" />}
            <div className="art-matrix">
              {(parts.data?.variants ?? []).map(v => (
                <button
                  type="button"
                  key={v.partCode}
                  className={`art-matrix-cell${partCode === v.partCode ? ' selected' : ''}`}
                  onClick={() => setPartCode(v.partCode)}
                  title={`partCode=${v.partCode} · variant=${v.variant} · group=${v.group}`}
                >
                  <img src={v.preview} alt="" loading="lazy" />
                  <span className="mono">{String(v.partCode).padStart(2, '0')}</span>
                  <span className="art-matrix-sub">v{v.variant} g{v.group}</span>
                </button>
              ))}
            </div>
            <div className="inline-hint" style={{ marginTop: 8 }}>
              variant 走 7000 段换款；group 走 8000 段显隐（8044 恒显）。model 6/7 的 3000 段在 group&gt;0 时切到 8400+。
            </div>
          </Panel>
        </Col>
      </Row>

      <Row gutter={[12, 12]}>
        <Col xs={24} xl={14}>
          <Panel title="图层替换明细（ar.a() 规则）" size="small">
            <Table<ArtActorLayerInfo>
              size="small"
              rowKey="key"
              pagination={false}
              dataSource={layerRows}
              columns={[
                { title: 'layer key', dataIndex: 'key', width: 90, render: (v: number) => <span className="mono">{v}</span> },
                { title: '原 sprite', dataIndex: 'spriteId', width: 110, render: (v: number) => <span className="mono">{v}</span> },
                { title: '段', dataIndex: 'segment', width: 90, render: (v: number) => <Tag>{v}</Tag> },
                {
                  title: '替换为', dataIndex: 'replacedTo', width: 110,
                  render: (v: number, r) => r.hidden ? <Tag color="red">隐藏</Tag> : <span className="mono">{v}</span>,
                },
                {
                  title: '规则', render: (_v, r) => <span className="inline-hint">{ruleText(r.segment)}</span>,
                },
              ]}
            />
          </Panel>
        </Col>
        <Col xs={24} xl={10}>
          <Panel title="编码约定" size="small">
            <div className="mono" style={{ lineHeight: 1.8 }}>
              <div>partCode = (group &lt;&lt; 2) | variant</div>
              <div>bz = (partCode &lt;&lt; 8) | baseModel</div>
              <div>variant = partCode &amp; 3 → 7000 段 +variant</div>
              <div>group = (partCode &gt;&gt; 2) &amp; 3 → 8000 段显隐</div>
              <div>脱下部件：partCode = 0</div>
            </div>
            <Divider style={{ margin: '10px 0' }} />
            <Typography.Paragraph type="secondary" style={{ marginBottom: 0, fontSize: 12 }}>
              引擎只给 8 bit：同一时刻最多 4×4=16 种组合。超出的款式必须扩充 ani 的 sprite 索引段，
              不能靠「多加几层」糊弄。这里显示的段位就是实际会参与替换的段。
            </Typography.Paragraph>
            <div style={{ marginTop: 10 }}>
              <Space wrap>
                <Tooltip title="partCode 0 时 8000 段除 8044 外全部隐藏">
                  <Tag color="purple">8000 段</Tag>
                </Tooltip>
                <Tooltip title="partCode 低 2 位选择 7000 段的 4 个款">
                  <Tag color="gold">7000 段</Tag>
                </Tooltip>
                <Tooltip title="仅 model 6/7，group>0 时切到 8400+">
                  <Tag color="cyan">3000 段</Tag>
                </Tooltip>
                <Tag>其他段不换装</Tag>
              </Space>
            </div>
          </Panel>
        </Col>
      </Row>

      {parts.isError && (
        <Alert type="error" showIcon message="部件矩阵加载失败" description={(parts.error as Error).message} />
      )}
      {info && (
        <Card size="small">
          <div className="inline-hint">
            当前 partCode {partCode} 的预览与图层替换由服务端按 ar.a() 实时渲染；换模型/性别/partCode 会重新计算描述层与 sprite 段。
          </div>
        </Card>
      )}
    </div>
  );
}

function ruleText(segment: number): string {
  if (segment === 7000) return 'sprite + variant（4 档换款）';
  if (segment === 8000) return 'group=0 隐藏（8044 恒显）；group>0 时 8400+group-1';
  if (segment === 3000) return 'model 6/7 且 group>0 → 8400 + model×4 + group-1';
  return '不参与换装';
}