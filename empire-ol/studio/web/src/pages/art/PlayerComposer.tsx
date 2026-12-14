import { useEffect, useMemo, useState } from 'react';
import {
  Alert, Button, Card, Col, Empty, Radio, Row, Select, Slider, Space, Switch, Table, Tag, Typography,
} from 'antd';
import { PauseCircleOutlined, PlayCircleOutlined } from '@ant-design/icons';
import { artUrls } from '@/api/client';
import { useArtDescMetaQuery, useArtPlayerBasesQuery } from '@/hooks/queries';
import { Panel } from '@/components/Panel';

// A：用包内现有素材做「人物合成」预览。
// 基础体 200/300/500/600 + face(2 bit) + partCode(8 bit)；装备→partCode 由服务端 P3 写入 bz。
export function PlayerComposer() {
  const bases = useArtPlayerBasesQuery();
  const [desc, setDesc] = useState(200);
  const [face, setFace] = useState(1);
  const [partCode, setPartCode] = useState(0);
  const [frame, setFrame] = useState(0);
  const [scale, setScale] = useState(3);
  const [playing, setPlaying] = useState(false);
  const [tick, setTick] = useState(Date.now());

  const current = bases.data?.bases.find(b => b.descId === desc);
  const meta = useArtDescMetaQuery({ desc, face, partCode, frame });

  useEffect(() => { setFrame(0); setPlaying(false); }, [desc, face, partCode]);
  useEffect(() => {
    if (!playing || !meta.data) return;
    const timer = setInterval(() => {
      setFrame(f => (f + 1) % Math.max(1, meta.data!.frameCount));
      setTick(Date.now());
    }, 150);
    return () => clearInterval(timer);
  }, [playing, meta.data]);
  useEffect(() => { setTick(Date.now()); }, [frame, face, partCode, desc, scale]);

  const faceInfo = useMemo(
    () => current?.faceAvailability.find(f => f.face === face),
    [current, face],
  );
  const frameCount = meta.data?.frameCount ?? current?.frames ?? 1;

  return (
    <div className="studio-page-grid">
      <Alert
        type="info"
        showIcon
        message="人物合成（用包内现有素材）"
        description={bases.data?.note ?? '200/300/500/600 是客户端 bx.a() 的玩家基础描述；face 是 2 bit，部分变体在 JAR 里缺 /ani/2k 记录。'}
      />

      <Row gutter={[12, 12]}>
        <Col xs={24} xl={14}>
          <Panel
            title={(
              <Space wrap>
                <span>角色预览</span>
                <Tag color="gold">desc {desc}</Tag>
                <Tag>face {face}</Tag>
                <Tag>partCode {partCode}</Tag>
                <Tag>{frameCount} 帧</Tag>
              </Space>
            )}
            extra={(
              <Space>
                <Button size="small" icon={playing ? <PauseCircleOutlined /> : <PlayCircleOutlined />} onClick={() => setPlaying(p => !p)}>
                  {playing ? '暂停' : '播放'}
                </Button>
                <Radio.Group size="small" value={scale} onChange={e => setScale(e.target.value as number)} options={[2, 3, 4].map(v => ({ label: `${v}×`, value: v }))} />
              </Space>
            )}
          >
            <Space wrap style={{ marginBottom: 10 }}>
              <Select
                style={{ width: 220 }}
                value={desc}
                onChange={setDesc}
                options={(bases.data?.bases ?? []).map(b => ({
                  value: b.descId,
                  label: `基础体 ${b.descId} · ${b.frames} 帧 · ${b.layers.length} 层`,
                }))}
              />
              <span className="inline-hint">face</span>
              <Radio.Group
                value={face}
                onChange={e => setFace(e.target.value as number)}
                options={[0, 1, 2, 3].map(f => ({
                  value: f,
                  label: `${f}`,
                }))}
              />
              <span className="inline-hint">partCode</span>
              <Select
                style={{ width: 160 }}
                value={partCode}
                onChange={setPartCode}
                options={Array.from({ length: 16 }, (_, i) => ({
                  value: i,
                  label: `${i} · v${i & 3} g${(i >> 2) & 3}`,
                }))}
              />
              <Switch size="small" checked={playing} onChange={setPlaying} /> <span className="inline-hint">播放</span>
            </Space>

            <div className="art-actor-stage">
              <img
                className="art-actor-img"
                src={artUrls.desc({ desc, face, partCode, frame, scale, tick })}
                alt={`desc ${desc}`}
              />
            </div>

            <Space wrap style={{ marginTop: 10 }}>
              <span className="inline-hint">帧</span>
              <Slider
                style={{ width: 260 }}
                min={0}
                max={Math.max(0, frameCount - 1)}
                value={Math.min(frame, Math.max(0, frameCount - 1))}
                onChange={v => { setFrame(v); setPlaying(false); }}
              />
              <span className="mono">{frame} / {Math.max(0, frameCount - 1)}</span>
              <Tag>draw calls {meta.data?.drawCalls ?? 0}</Tag>
            </Space>

            {faceInfo && !faceInfo.usable && (
              <Alert
                style={{ marginTop: 10 }}
                type="warning"
                showIcon
                message={`face ${face} 在 JAR 里没有可用素材`}
                description={`需要 sprite ${faceInfo.spriteId} 的 /ani/2k 帧记录。当前 records=${faceInfo.records}、image=${faceInfo.image ? '有' : '无'}；要新增脸型必须走 P2 的新 sprite/描述注入。`}
              />
            )}
          </Panel>
        </Col>

        <Col xs={24} xl={10}>
          <Panel title="脸部变体（2 bit）" size="small">
            <div className="art-matrix" style={{ gridTemplateColumns: 'repeat(4, minmax(0, 1fr))' }}>
              {[0, 1, 2, 3].map(f => {
                const info = current?.faceAvailability.find(x => x.face === f);
                return (
                  <button
                    type="button"
                    key={f}
                    className={`art-matrix-cell${face === f ? ' selected' : ''}`}
                    onClick={() => setFace(f)}
                  >
                    <img src={artUrls.desc({ desc, face: f, partCode, frame: 0, scale: 2 })} alt="" loading="lazy" />
                    <span className="mono">face {f}</span>
                    <span className="art-matrix-sub">{info?.usable ? `sprite ${info.spriteId}` : '缺记录'}</span>
                  </button>
                );
              })}
            </div>
            <div className="inline-hint" style={{ marginTop: 8 }}>
              face 在客户端是 `bx.i()` 的 2 bit（0–3）；face=0 在 18 参 `ar.a()` 里会隐藏 0 段图层。
            </div>
          </Panel>

          <Panel title="partCode 16 格（同 P3）" size="small" style={{ marginTop: 12 }}>
            <div className="art-matrix">
              {Array.from({ length: 16 }, (_, i) => (
                <button
                  type="button"
                  key={i}
                  className={`art-matrix-cell${partCode === i ? ' selected' : ''}`}
                  onClick={() => setPartCode(i)}
                >
                  <img src={artUrls.desc({ desc, face, partCode: i, frame: 0, scale: 2 })} alt="" loading="lazy" />
                  <span className="mono">{String(i).padStart(2, '0')}</span>
                  <span className="art-matrix-sub">v{i & 3} g{(i >> 2) & 3}</span>
                </button>
              ))}
            </div>
          </Panel>
        </Col>
      </Row>

      <Row gutter={[12, 12]}>
        <Col xs={24} xl={14}>
          <Panel title="图层替换明细" size="small">
            <Table
              size="small"
              rowKey="key"
              pagination={false}
              dataSource={meta.data?.layers ?? []}
              columns={[
                { title: 'layer', dataIndex: 'key', width: 80, render: (v: number) => <span className="mono">{v}</span> },
                { title: '原 sprite', dataIndex: 'spriteId', width: 110, render: (v: number) => <span className="mono">{v}</span> },
                { title: '段', dataIndex: 'segment', width: 90, render: (v: number) => <Tag>{v}</Tag> },
                { title: '替换为', dataIndex: 'replacedTo', width: 110, render: (v: number, r) => r.hidden ? <Tag color="red">隐藏</Tag> : <span className="mono">{v}</span> },
                { title: '说明', render: (_v, r) => <span className="inline-hint">{r.segment === 0 ? 'face 选择段' : r.segment === 7000 ? 'variant 换款' : r.segment === 8000 ? 'group 显隐' : '不参与换装'}</span> },
              ]}
            />
          </Panel>
        </Col>
        <Col xs={24} xl={10}>
          <Panel title="和游戏服务端怎么接" size="small">
            <Typography.Paragraph style={{ fontSize: 12 }}>
              P3 已把「已穿戴装备的 partCode」写进 bz 高字节：`bz = (partCode &lt;&lt; 8) | baseModel`。
              这个页面用同一套 `ar.a()` 规则预览；游戏内实际用哪个基础体/face，由 r=60 / r=13 的外观字段决定。
            </Typography.Paragraph>
            <Card size="small">
              <div className="mono" style={{ lineHeight: 1.8 }}>
                <div>desc: {desc}（{current?.layers.length ?? 0} 层）</div>
                <div>face: {face}（sprite {face * 4}）</div>
                <div>partCode: {partCode}（v{partCode & 3} g{(partCode >> 2) & 3}）</div>
                <div>segments: {(meta.data?.segments ?? []).join(' / ') || '—'}</div>
              </div>
            </Card>
          </Panel>
        </Col>
      </Row>

      {bases.isLoading && <Empty description="加载基础体…" />}
    </div>
  );
}