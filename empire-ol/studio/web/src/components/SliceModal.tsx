import { useEffect, useMemo, useRef, useState } from 'react';
import { App, Button, Empty, InputNumber, Modal, Space, Tag } from 'antd';
import { ClearOutlined, ScissorOutlined, SelectOutlined } from '@ant-design/icons';
import type { ResourceEntry } from '@empire/studio-shared';
import { api } from '@/api/client';
import { useSlicePropMutation } from '@/hooks/queries';

interface Props {
  open: boolean;
  packId: string;
  entry: ResourceEntry | null;
  onClose: () => void;
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => {
      const s = String(r.result ?? '');
      resolve(s.slice(s.indexOf(',') + 1));
    };
    r.onerror = () => reject(new Error('读取切片失败'));
    r.readAsDataURL(blob);
  });
}

/**
 * 图集切片器：网格参数 + 点选单元 + 逐格裁成 PNG 上传登记为装饰。
 * 只处理 PNG（引擎装饰最终也是 PNG）；坐标全部来自真实图片尺寸，不猜。
 */
export function SliceModal({ open, packId, entry, onClose }: Props) {
  const { message } = App.useApp();
  const slice = useSlicePropMutation();
  const imgRef = useRef<HTMLImageElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [imageVersion, setImageVersion] = useState(0);
  const [cellW, setCellW] = useState(24);
  const [cellH, setCellH] = useState(24);
  const [marginX, setMarginX] = useState(0);
  const [marginY, setMarginY] = useState(0);
  const [gapX, setGapX] = useState(0);
  const [gapY, setGapY] = useState(0);
  const [scale, setScale] = useState(2);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open || !entry) return;
    setSelected(new Set());
    setImageVersion(0);
    imgRef.current = null;
    const im = new Image();
    im.onload = () => {
      imgRef.current = im;
      const max = Math.max(im.naturalWidth, im.naturalHeight);
      setScale(max <= 80 ? 6 : max <= 160 ? 4 : max <= 320 ? 3 : 2);
      if (im.naturalWidth <= 64 && im.naturalHeight <= 64) {
        setCellW(im.naturalWidth);
        setCellH(im.naturalHeight);
      } else {
        setCellW(24);
        setCellH(24);
      }
      setImageVersion(v => v + 1);
    };
    im.onerror = () => message.error('图片加载失败');
    im.src = api.resourceFileUrl(packId, entry.file);
  }, [open, packId, entry, message]);

  const img = imgRef.current;
  const imgW = img?.naturalWidth || entry?.width || 0;
  const imgH = img?.naturalHeight || entry?.height || 0;
  const cols = imgW && cellW > 0 ? Math.max(0, Math.floor((imgW - marginX * 2 + gapX) / (cellW + gapX))) : 0;
  const rows = imgH && cellH > 0 ? Math.max(0, Math.floor((imgH - marginY * 2 + gapY) / (cellH + gapY))) : 0;
  const total = cols * rows;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    if (!img || !imgW || !imgH) { canvas.width = 1; canvas.height = 1; return; }
    canvas.width = Math.round(imgW * scale);
    canvas.height = Math.round(imgH * scale);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.imageSmoothingEnabled = false;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    for (let row = 0; row < rows; row++) {
      for (let col = 0; col < cols; col++) {
        const x = (marginX + col * (cellW + gapX)) * scale;
        const y = (marginY + row * (cellH + gapY)) * scale;
        const w = cellW * scale;
        const h = cellH * scale;
        const key = `${col},${row}`;
        const on = selected.has(key);
        if (on) {
          ctx.fillStyle = 'rgba(224,106,53,.22)';
          ctx.fillRect(x, y, w, h);
        }
        ctx.strokeStyle = on ? '#f08a4b' : 'rgba(255,255,255,.26)';
        ctx.lineWidth = on ? 2 : 1;
        ctx.strokeRect(x + .5, y + .5, w - 1, h - 1);
      }
    }
  }, [imageVersion, img, imgW, imgH, cols, rows, cellW, cellH, marginX, marginY, gapX, gapY, scale, selected]);

  const toggleCell = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas || !imgW || !imgH) return;
    const rect = canvas.getBoundingClientRect();
    const x = (e.clientX - rect.left) * (imgW / rect.width);
    const y = (e.clientY - rect.top) * (imgH / rect.height);
    const col = Math.floor((x - marginX) / (cellW + gapX));
    const row = Math.floor((y - marginY) / (cellH + gapY));
    const cx = marginX + col * (cellW + gapX);
    const cy = marginY + row * (cellH + gapY);
    if (col < 0 || row < 0 || col >= cols || row >= rows || x < cx || x > cx + cellW || y < cy || y > cy + cellH) return;
    const key = `${col},${row}`;
    setSelected(prev => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key); else next.add(key);
      return next;
    });
  };

  const selectAll = () => {
    const next = new Set<string>();
    for (let row = 0; row < rows; row++) for (let col = 0; col < cols; col++) next.add(`${col},${row}`);
    setSelected(next);
  };

  const resetGrid = () => {
    setCellW(24); setCellH(24); setMarginX(0); setMarginY(0); setGapX(0); setGapY(0);
    setSelected(new Set());
  };

  const doSlice = async () => {
    const im = imgRef.current;
    if (!im || !entry || !selected.size) return;
    setBusy(true);
    let ok = 0;
    const errors: string[] = [];
    const base = entry.file.replace(/^\d+-/, '').replace(/\.png$/i, '') || 'slice';
    for (const key of selected) {
      const [col, row] = key.split(',').map(Number);
      const cv = document.createElement('canvas');
      cv.width = cellW;
      cv.height = cellH;
      const ctx = cv.getContext('2d');
      if (!ctx) { errors.push(key); continue; }
      ctx.imageSmoothingEnabled = false;
      ctx.clearRect(0, 0, cellW, cellH);
      ctx.drawImage(
        im,
        marginX + col * (cellW + gapX), marginY + row * (cellH + gapY), cellW, cellH,
        0, 0, cellW, cellH,
      );
      const blob = await new Promise<Blob | null>(resolve => cv.toBlob(resolve, 'image/png'));
      if (!blob) { errors.push(key); continue; }
      try {
        const pngBase64 = await blobToBase64(blob);
        await slice.mutateAsync({
          pngBase64,
          name: `${base}_${col}_${row}.png`,
          desc: `${entry.path} 切片 ${col},${row}`,
        });
        ok++;
      } catch (e) {
        errors.push(`${key}: ${(e as Error).message}`);
      }
    }
    setBusy(false);
    if (ok) message.success(`已登记 ${ok} 个装饰；场景调色板「装饰」里可以直接拖用`);
    if (errors.length) message.warning(`${errors.length} 个切片失败：${errors[0]}`);
    if (ok) onClose();
  };

  const preview = useMemo(() => (entry ? api.resourceFileUrl(packId, entry.file) : ''), [entry, packId]);

  return (
    <Modal
      open={open && !!entry}
      onCancel={onClose}
      footer={null}
      width={920}
      title={(
        <Space wrap>
          <ScissorOutlined />
          <span>图集切片</span>
          {entry && <Tag className="mono">{entry.file}</Tag>}
          {imgW > 0 && <Tag>{imgW}×{imgH}</Tag>}
          <Tag color="gold">点格子选择</Tag>
        </Space>
      )}
      className="slice-modal"
      transitionName=""
      maskTransitionName=""
    >
      <div className="slice-body">
        <div className="slice-preview">
          {imgW > 0
            ? <canvas ref={canvasRef} onClick={toggleCell} />
            : <Empty description="加载图片…" />}
          {entry && !imgW && <div className="slice-fallback"><img src={preview} alt="" /></div>}
        </div>
        <aside className="slice-controls">
          <div className="slice-section">网格</div>
          <div className="slice-row"><label>单元</label><InputNumber min={1} max={512} value={cellW} onChange={v => setCellW(Number(v ?? 24))} /><span>×</span><InputNumber min={1} max={512} value={cellH} onChange={v => setCellH(Number(v ?? 24))} /></div>
          <div className="slice-row"><label>边距</label><InputNumber min={0} max={512} value={marginX} onChange={v => setMarginX(Number(v ?? 0))} /><span>×</span><InputNumber min={0} max={512} value={marginY} onChange={v => setMarginY(Number(v ?? 0))} /></div>
          <div className="slice-row"><label>间距</label><InputNumber min={0} max={512} value={gapX} onChange={v => setGapX(Number(v ?? 0))} /><span>×</span><InputNumber min={0} max={512} value={gapY} onChange={v => setGapY(Number(v ?? 0))} /></div>
          <div className="slice-row"><label>缩放</label>
            <Space.Compact>
              {[1, 2, 3, 4, 6].map(s => <Button key={s} size="small" type={scale === s ? 'primary' : 'default'} onClick={() => setScale(s)}>{s}×</Button>)}
            </Space.Compact>
          </div>
          <div className="slice-stats">
            <span>{cols} × {rows} 格</span>
            <b>{selected.size}</b>
            <span>已选</span>
          </div>
          <Space wrap>
            <Button size="small" icon={<SelectOutlined />} onClick={selectAll} disabled={!total}>全选</Button>
            <Button size="small" icon={<ClearOutlined />} onClick={() => setSelected(new Set())} disabled={!selected.size}>清空</Button>
            <Button size="small" onClick={resetGrid}>重置 24×24</Button>
          </Space>
          <Button
            type="primary"
            block
            icon={<ScissorOutlined />}
            loading={busy}
            disabled={!selected.size}
            onClick={() => void doSlice()}
            style={{ marginTop: 12 }}
          >
            生成 {selected.size} 个装饰
          </Button>
          <div className="slice-note">
            每个格子裁成独立 PNG，写入 <span className="mono">server/assets</span> 并登记到
            <span className="mono">props.json</span>；场景调色板「装饰」会直接出现，可拖到地图。
          </div>
        </aside>
      </div>
    </Modal>
  );
}
