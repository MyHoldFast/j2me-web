import { useEffect, useRef } from 'react';
import { Button, Card, Popconfirm, Space, Tag } from 'antd';
import { CopyOutlined, DeleteOutlined, EditOutlined } from '@ant-design/icons';
import type { ContentCatalog, GameMapV2 } from '@empire/studio-shared';
import { MapCanvas } from './MapCanvas';
import { tokens } from '@/theme/tokens';

interface MapOverviewProps {
  maps: GameMapV2[];
  catalog: ContentCatalog;
  currentIndex: number;
  onEdit: (index: number) => void;
  onDuplicate?: (index: number) => void;
  onDelete?: (index: number) => void;
}

/** 世界总览：所有地图按 world 坐标摆位，画传送门连线；下面是每张地图的缩略预览。 */
export function MapOverview({ maps, catalog, currentIndex, onEdit, onDuplicate, onDelete }: MapOverviewProps) {
  const ref = useRef<HTMLCanvasElement>(null);
  const layout = useRef<Array<{ map: GameMapV2; x: number; y: number; w: number; h: number }>>([]);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const W = 960, H = 420;
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = '#0b0e14';
    ctx.fillRect(0, 0, W, H);

    const xs = maps.map(m => Number(m.world?.x ?? 0));
    const ys = maps.map(m => Number(m.world?.y ?? 0));
    const minX = Math.min(...xs), maxX = Math.max(...xs);
    const minY = Math.min(...ys), maxY = Math.max(...ys);
    const spanX = Math.max(1, maxX - minX), spanY = Math.max(1, maxY - minY);
    const rectW = Math.min(150, Math.max(90, W / Math.max(2, maps.length) - 30));
    const rectH = Math.min(110, Math.max(70, rectW * 0.72));
    const scaleX = (W - rectW - 80) / spanX;
    const scaleY = (H - rectH - 80) / spanY;
    const scale = Math.min(scaleX, scaleY, 2.2);

    layout.current = maps.map((m, i) => ({
      map: m,
      x: 40 + (xs[i] - minX) * scale,
      y: 40 + (ys[i] - minY) * scale,
      w: rectW,
      h: rectH,
    }));
    // 整体居中
    if (layout.current.length) {
      const lx = Math.min(...layout.current.map(l => l.x));
      const ly = Math.min(...layout.current.map(l => l.y));
      const rx = Math.max(...layout.current.map(l => l.x + l.w));
      const by = Math.max(...layout.current.map(l => l.y + l.h));
      const dx = (W - (rx - lx)) / 2 - lx;
      const dy = (H - (by - ly)) / 2 - ly;
      for (const l of layout.current) { l.x += dx; l.y += dy; }
    }

    // 传送门连线
    for (const item of layout.current) {
      for (const portal of item.map.placements.portals) {
        const target = layout.current.find(l => l.map.id === portal.targetMapId);
        if (!target) continue;
        ctx.strokeStyle = 'rgba(255,209,102,.55)';
        ctx.lineWidth = 1.5;
        ctx.setLineDash([5, 4]);
        ctx.beginPath();
        ctx.moveTo(item.x + item.w / 2, item.y + item.h / 2);
        ctx.lineTo(target.x + target.w / 2, target.y + target.h / 2);
        ctx.stroke();
        ctx.setLineDash([]);
      }
    }

    for (const [i, item] of layout.current.entries()) {
      const m = item.map;
      ctx.fillStyle = i === currentIndex ? '#243049' : '#161b25';
      ctx.strokeStyle = i === currentIndex ? tokens.color.accent : '#2a3140';
      ctx.lineWidth = i === currentIndex ? 2 : 1;
      ctx.beginPath();
      ctx.roundRect(item.x, item.y, item.w, item.h, 8);
      ctx.fill();
      ctx.stroke();

      // 地形缩略（按 world 矩形内铺格子）
      const cell = Math.min(item.w / m.width, (item.h - 34) / m.height);
      const ox = item.x + (item.w - cell * m.width) / 2;
      const oy = item.y + 8;
      for (let y = 0; y < m.height; y++) {
        for (let x = 0; x < m.width; x++) {
          const idx = m.grid[y]?.[x] ?? 0;
          let base = 0, color = '#66775a';
          for (const t of m.tiles) {
            const n = Math.max(1, (t.cols || 1) * (t.rows || 1));
            if (idx >= base && idx < base + n) {
              color = t.walk === false ? '#345f92' : t.kind === 'road' ? '#8b8271' : '#5f8c45';
              break;
            }
            base += n;
          }
          ctx.fillStyle = color;
          ctx.fillRect(ox + x * cell, oy + y * cell, Math.max(1, cell - 0.4), Math.max(1, cell - 0.4));
        }
      }

      // 传送门点
      for (const p of m.placements.portals) {
        ctx.fillStyle = '#ffd166';
        ctx.beginPath();
        ctx.arc(ox + (p.x + 0.5) * cell, oy + (p.y + 0.5) * cell, 3, 0, Math.PI * 2);
        ctx.fill();
      }

      ctx.fillStyle = '#e2e6ee';
      ctx.font = '12px sans-serif';
      ctx.fillText(`#${m.id} ${m.name}`.slice(0, 14), item.x + 8, item.y + item.h - 18);
      ctx.fillStyle = '#8892a6';
      ctx.font = '10px sans-serif';
      ctx.fillText(`${m.width}×${m.height} · 怪 ${m.placements.mobs.length} · 门 ${m.placements.portals.length}`, item.x + 8, item.y + item.h - 5);
    }
  }, [maps, currentIndex]);

  const onClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const canvas = ref.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const sx = canvas.width / rect.width;
    const sy = canvas.height / rect.height;
    const x = (e.clientX - rect.left) * sx;
    const y = (e.clientY - rect.top) * sy;
    const hit = layout.current.findIndex(l => x >= l.x && x <= l.x + l.w && y >= l.y && y <= l.y + l.h);
    if (hit >= 0) onEdit(hit);
  };

  return (
    <>
      <Card size="small" title="世界总览（按 world 坐标；虚线 = 传送门）" style={{ marginBottom: 12 }}>
        <canvas
          ref={ref}
          onClick={onClick}
          style={{ width: '100%', height: 'auto', display: 'block', cursor: 'pointer', borderRadius: 8 }}
        />
      </Card>

      <div className="map-overview-grid">
        {maps.map((m, i) => (
          <Card
            key={m.id}
            size="small"
            title={<Space>#{m.id} {m.name} {i === currentIndex && <Tag color="blue">当前</Tag>}</Space>}
            extra={(
              <Space size={2}>
                <Button size="small" icon={<EditOutlined />} onClick={() => onEdit(i)}>编辑</Button>
                {onDuplicate && <Button size="small" icon={<CopyOutlined />} onClick={() => onDuplicate(i)} />}
                {onDelete && (
                  <Popconfirm title="删除这张地图？" onConfirm={() => onDelete(i)}>
                    <Button size="small" danger icon={<DeleteOutlined />} />
                  </Popconfirm>
                )}
              </Space>
            )}
            style={{ borderColor: i === currentIndex ? tokens.color.accent : undefined }}
          >
            <div style={{ display: 'flex', gap: 10 }}>
              <div style={{ background: '#0a0c10', borderRadius: 6, padding: 4, lineHeight: 0 }}>
                <MapCanvas map={m} catalog={catalog} zoom={0.45} tool="select" place={null} mini />
              </div>
              <div style={{ fontSize: 12, color: tokens.color.textMuted, lineHeight: 1.9 }}>
                <div>尺寸：{m.width}×{m.height}</div>
                <div>NPC/物件：{m.placements.objects.length}</div>
                <div>怪物：{m.placements.mobs.length}</div>
                <div>装饰：{m.placements.props.length}</div>
                <div>传送门：{m.placements.portals.length}</div>
                <div>世界坐标：{m.world.x}, {m.world.y}</div>
              </div>
            </div>
          </Card>
        ))}
      </div>
    </>
  );
}
