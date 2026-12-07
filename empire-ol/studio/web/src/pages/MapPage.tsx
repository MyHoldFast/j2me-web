import { useMemo, useState } from 'react';
import {
  Alert, App, Button, Col, Empty, Form, Input, InputNumber, List, Row, Select,
  Space, Switch, Tag, Tooltip,
} from 'antd';
import {
  CopyOutlined, DeleteOutlined, PlusOutlined, StopOutlined,
} from '@ant-design/icons';
import type { GameMap, PlaceKind } from '@empire/studio-shared';
import { createBaObject, createMob, createProp, nextId } from '@empire/studio-shared';
import { Panel } from '@/components/Panel';
import { InlineHint } from '@/components/cells';
import { MapCanvas } from '@/components/MapCanvas';
import { useCurrentMap, useMapList, useWorldStore } from '@/store/worldStore';
import { TILE_KIND_COLORS } from '@/theme/tokens';

const PLACE_LABEL: Record<PlaceKind, string> = { npc: 'NPC', mob: '怪物', prop: '装饰' };

function resizeMap(map: GameMap, key: 'width' | 'height', value: number): void {
  const size = Math.max(5, Math.min(64, Math.round(value)));
  map[key] = size;
  map.grid = Array.from({ length: map.height }, (_, y) =>
    Array.from({ length: map.width }, (_, x) => map.grid[y]?.[x] ?? 0));
  map.bas = map.bas.filter(b => b.x < map.width && b.y < map.height);
  map.mobs = map.mobs.filter(m => m.x < map.width && m.y < map.height);
  map.props = map.props.filter(p => p.gx < map.width && p.gy < map.height);
}

export function MapPage() {
  const { modal } = App.useApp();
  const map = useCurrentMap();
  const maps = useMapList();
  const mapIndex = useWorldStore(s => s.mapIndex);
  const brush = useWorldStore(s => s.brush);
  const erase = useWorldStore(s => s.erase);
  const place = useWorldStore(s => s.place);
  const { selectMap, updateMap, addMap, duplicateMap, deleteMap, setBrush, setErase, setPlace } = useWorldStore();
  const [zoom, setZoom] = useState(1);

  const brushOptions = useMemo(() => {
    if (!map) return [];
    let base = 0;
    return (map.tiles ?? []).flatMap(t => {
      const count = Math.max(1, (t.cols || 1) * (t.rows || 1));
      const options = Array.from({ length: count }, (_, i) => ({
        value: base + i,
        label: `#${base + i} · ${t.desc || t.kind || t.id}`,
      }));
      base += count;
      return options;
    });
  }, [map]);

  if (!map) return <Empty description="还没有地图，请新建一张" />;

  const maxIndex = Math.max(0, (map.tiles ?? []).reduce((n, t) => n + (t.cols || 1) * (t.rows || 1), 0) - 1);

  const paint = (x: number, y: number) => {
    updateMap(m => { m.grid[y][x] = erase ? 0 : Math.min(brush, maxIndex); });
  };

  const placeAt = (x: number, y: number, keep: boolean) => {
    if (!place) return;
    updateMap(m => {
      if (place === 'npc') m.bas.push(createBaObject(nextId(m.bas), x, y));
      else if (place === 'mob') m.mobs.push(createMob(nextId(m.mobs), x, y, m.monsterGroups[0]?.id ?? 1));
      else if (place === 'prop') m.props.push(createProp(x, y, 9001));
    });
    if (!keep) setPlace(null);
  };

  const fill = () => {
    updateMap(m => {
      m.grid = m.grid.map(row => row.map(() => (erase ? 0 : Math.min(brush, maxIndex))));
    });
  };

  const confirmDelete = (index: number) => {
    const target = maps[index];
    modal.confirm({
      title: `删除地图「${target?.name || target?.id}」？`,
      content: '该地图上的 NPC、怪物与战斗配置会一起删除。',
      okButtonProps: { danger: true },
      onOk: () => deleteMap(index),
    });
  };

  return (
    <div className="studio-page-grid map-layout">
      <Panel
        title="地图"
        extra={<Button size="small" icon={<PlusOutlined />} onClick={addMap}>新建</Button>}
        bodyStyle={{ padding: 8 }}
      >
        <List
          size="small"
          dataSource={maps}
          renderItem={(m, i) => (
            <List.Item
              onClick={() => selectMap(i)}
              style={{
                cursor: 'pointer',
                padding: '6px 8px',
                borderRadius: 6,
                background: i === mapIndex ? '#243049' : undefined,
              }}
              actions={[
                <Tooltip key="copy" title="复制">
                  <Button
                    type="text" size="small" icon={<CopyOutlined />}
                    onClick={e => { e.stopPropagation(); selectMap(i); duplicateMap(i); }}
                  />
                </Tooltip>,
                <Tooltip key="del" title="删除">
                  <Button
                    type="text" size="small" danger icon={<DeleteOutlined />}
                    disabled={maps.length <= 1}
                    onClick={e => { e.stopPropagation(); confirmDelete(i); }}
                  />
                </Tooltip>,
              ]}
            >
              <List.Item.Meta
                title={<span style={{ fontSize: 13 }}>{m.name || '未命名'}</span>}
                description={<span style={{ fontSize: 11 }}>#{m.id} · {m.width}×{m.height}</span>}
              />
            </List.Item>
          )}
        />
      </Panel>

      <Panel
        title={<Space>地图画布 <Tag>{map.width}×{map.height}</Tag></Space>}
        extra={(
          <Space wrap>
            <Select
              size="small"
              style={{ width: 220 }}
              value={brush}
              options={brushOptions}
              onChange={setBrush}
              showSearch
              optionFilterProp="label"
            />
            <Tooltip title="擦除为 0 号图块（通常是草地）">
              <Space size={4}>
                <span className="inline-hint">橡皮</span>
                <Switch size="small" checked={erase} onChange={setErase} />
              </Space>
            </Tooltip>
            <Button size="small" onClick={fill}>填充</Button>
            <Select
              size="small"
              value={zoom}
              style={{ width: 72 }}
              options={[1, 2, 3].map(z => ({ value: z, label: `${z}×` }))}
              onChange={setZoom}
            />
          </Space>
        )}
      >
        {place && (
          <Alert
            type="info"
            showIcon
            style={{ marginBottom: 8 }}
            message={`放置${PLACE_LABEL[place]}：点击格子放置，按住 Shift 可连续放置`}
            action={<Button size="small" icon={<StopOutlined />} onClick={() => setPlace(null)}>取消</Button>}
          />
        )}
        <div className="map-canvas-wrap">
          <MapCanvas
            map={map}
            zoom={zoom}
            place={place}
            onPaint={paint}
            onPlace={placeAt}
          />
        </div>
        <div className="tile-legend">
          {Object.entries(TILE_KIND_COLORS).filter(([k]) => ['grass', 'water', 'road', 'sand', 'sandstone', 'brick'].includes(k)).map(([kind, color]) => (
            <span key={kind} className="inline-hint">
              <span className="tile-swatch" style={{ background: color }} />{kind}
            </span>
          ))}
          <InlineHint>绿色框 = 出生点；标签 = NPC/怪物/装饰</InlineHint>
        </div>
      </Panel>

      <Panel title="地图属性">
        <Form layout="vertical" size="small">
          <Form.Item label="名称" style={{ marginBottom: 8 }}>
            <Input value={map.name} onChange={e => updateMap(m => { m.name = e.target.value; })} />
          </Form.Item>
          <Row gutter={8}>
            <Col span={12}>
              <Form.Item label="宽（格）" style={{ marginBottom: 8 }}>
                <InputNumber
                  min={5} max={64} style={{ width: '100%' }} value={map.width}
                  onChange={v => updateMap(m => resizeMap(m, 'width', Number(v ?? 5)))}
                />
              </Form.Item>
            </Col>
            <Col span={12}>
              <Form.Item label="高（格）" style={{ marginBottom: 8 }}>
                <InputNumber
                  min={5} max={64} style={{ width: '100%' }} value={map.height}
                  onChange={v => updateMap(m => resizeMap(m, 'height', Number(v ?? 5)))}
                />
              </Form.Item>
            </Col>
          </Row>
          <Row gutter={8}>
            <Col span={12}>
              <Form.Item label="世界地图 X" style={{ marginBottom: 8 }}>
                <InputNumber style={{ width: '100%' }} value={map.mapX} onChange={v => updateMap(m => { m.mapX = Number(v ?? 0); })} />
              </Form.Item>
            </Col>
            <Col span={12}>
              <Form.Item label="世界地图 Y" style={{ marginBottom: 8 }}>
                <InputNumber style={{ width: '100%' }} value={map.mapY} onChange={v => updateMap(m => { m.mapY = Number(v ?? 0); })} />
              </Form.Item>
            </Col>
          </Row>
          <Row gutter={8}>
            <Col span={12}>
              <Form.Item label="最低等级" style={{ marginBottom: 8 }}>
                <InputNumber min={1} max={255} style={{ width: '100%' }} value={map.levelMin} onChange={v => updateMap(m => { m.levelMin = Number(v ?? 1); })} />
              </Form.Item>
            </Col>
            <Col span={12}>
              <Form.Item label="最高等级" style={{ marginBottom: 8 }}>
                <InputNumber min={1} max={255} style={{ width: '100%' }} value={map.levelMax} onChange={v => updateMap(m => { m.levelMax = Number(v ?? 10); })} />
              </Form.Item>
            </Col>
          </Row>
          <Form.Item label="出生点（像素，1 格 = 24px）" style={{ marginBottom: 8 }}>
            <Space.Compact block>
              <InputNumber
                min={0} style={{ width: '33%' }} value={map.entry.x}
                onChange={v => updateMap(m => { m.entry.x = Number(v ?? 0); m.spawn = { ...m.entry }; })}
              />
              <InputNumber
                min={0} style={{ width: '33%' }} value={map.entry.y}
                onChange={v => updateMap(m => { m.entry.y = Number(v ?? 0); m.spawn = { ...m.entry }; })}
              />
              <InputNumber
                min={0} max={3} style={{ width: '34%' }} value={map.entry.dir}
                onChange={v => updateMap(m => { m.entry.dir = Number(v ?? 0); m.spawn = { ...m.entry }; })}
              />
            </Space.Compact>
          </Form.Item>
        </Form>

        <Panel
          title="图块组"
          extra={<Button size="small" icon={<PlusOutlined />} onClick={() => updateMap(m => m.tiles.push({ id: 399, cols: 7, rows: 2, kind: 'grass', desc: '新图块组' }))}>添加</Button>}
          bodyStyle={{ padding: 0 }}
        >
          <List
            size="small"
            dataSource={map.tiles}
            renderItem={(t, i) => (
              <List.Item style={{ padding: '8px 0', display: 'block' }}>
                <Space size={4} style={{ width: '100%' }}>
                  <InputNumber size="small" style={{ width: 62 }} value={t.id} onChange={v => updateMap(m => { m.tiles[i].id = Number(v ?? 0); })} />
                  <Input size="small" style={{ width: 128 }} value={t.desc ?? ''} placeholder="说明" onChange={e => updateMap(m => { m.tiles[i].desc = e.target.value; })} />
                  <Button
                    type="text" size="small" danger icon={<DeleteOutlined />}
                    onClick={() => updateMap(m => { m.tiles.splice(i, 1); })}
                  />
                </Space>
                <Space size={6} style={{ marginTop: 4 }}>
                  <span className="inline-hint">cols</span>
                  <InputNumber size="small" style={{ width: 56 }} min={1} max={15} value={t.cols} onChange={v => updateMap(m => { m.tiles[i].cols = Number(v ?? 1); })} />
                  <span className="inline-hint">rows</span>
                  <InputNumber size="small" style={{ width: 56 }} min={1} max={15} value={t.rows} onChange={v => updateMap(m => { m.tiles[i].rows = Number(v ?? 1); })} />
                  <Tooltip title="可走">
                    <Space size={4}>
                      <span className="inline-hint">可走</span>
                      <Switch size="small" checked={t.walk !== false} onChange={v => updateMap(m => { m.tiles[i].walk = v; })} />
                    </Space>
                  </Tooltip>
                </Space>
              </List.Item>
            )}
          />
          <InlineHint>索引 = 图块组按顺序展开后的下标；水面等阻挡组请关闭「可走」。</InlineHint>
        </Panel>
      </Panel>
    </div>
  );
}
