import { useEffect, useMemo, useState } from 'react';
import { Alert, Button, Space, Table, Tag, Typography } from 'antd';
import { ReloadOutlined, SaveOutlined, ThunderboltOutlined } from '@ant-design/icons';
import type { LevelCurveEntry } from '@empire/studio-shared';
import { Panel } from '@/components/Panel';
import { InlineHint, NumCell } from '@/components/cells';
import { LevelCurveChart } from '@/components/LevelCurveChart';
import { useLevelCurveQuery } from '@/hooks/queries';
import { useWorldStore } from '@/store/worldStore';

export function LevelPage() {
  const curve = useLevelCurveQuery();
  const catalogs = useWorldStore(s => s.world?.catalogs);
  const updateCatalog = useWorldStore(s => s.updateCatalog);
  const [rows, setRows] = useState<LevelCurveEntry[]>([]);

  const override = catalogs?.levelCurve;
  const source = override?.length ? '内容覆盖 catalogs.levelCurve' : '服务端内置 exp-table.json';

  useEffect(() => {
    const next = override?.length ? override : curve.data?.table ?? [];
    setRows(next.map(x => ({ level: Number(x.level), exp: Number(x.exp) })));
  }, [override, curve.data?.table]);

  const stats = useMemo(() => {
    let total = 0;
    let maxLevel = 1;
    for (const r of rows) {
      total += Math.max(0, Number(r.exp) || 0);
      maxLevel = Math.max(maxLevel, Number(r.level) || 0);
    }
    return { total, maxLevel, count: rows.length };
  }, [rows]);

  const applyOverride = () => {
    updateCatalog(c => {
      c.levelCurve = rows
        .map(r => ({ level: Math.trunc(Number(r.level) || 0), exp: Math.trunc(Number(r.exp) || 0) }))
        .filter(r => r.level > 0 && r.exp > 0)
        .sort((a, b) => a.level - b.level);
    });
  };

  const clearOverride = () => {
    updateCatalog(c => { delete c.levelCurve; });
    setRows((curve.data?.table ?? []).map(x => ({ level: x.level, exp: x.exp })));
  };

  const loadBuiltin = () => {
    setRows((curve.data?.table ?? []).map(x => ({ level: x.level, exp: x.exp })));
  };

  const addLevel = () => {
    const nextLevel = Math.max(0, ...rows.map(r => Number(r.level) || 0)) + 1;
    const last = rows[rows.length - 1]?.exp ?? 100;
    setRows([...rows, { level: nextLevel, exp: Math.round(last * 1.2) }]);
  };

  return (
    <div className="studio-page-grid">
      <Alert
        type="info"
        showIcon
        message="等级 / 经验曲线（关卡节奏）"
        description="服务端升级用 level.js 的 expToNext(level)；这里覆盖 catalogs.levelCurve，发布后 /__admin/reload 立即生效。未覆盖的等级继续用内置 exp-table.json。"
      />

      <Panel
        title={(
          <Space wrap>
            <span>经验表</span>
            <Tag color={override?.length ? 'gold' : 'default'}>{source}</Tag>
            <Tag>{stats.count} 级</Tag>
            <Tag>总经验 {stats.total.toLocaleString()}</Tag>
          </Space>
        )}
        extra={(
          <Space wrap>
            <Button size="small" icon={<ReloadOutlined />} onClick={loadBuiltin}>载入内置表</Button>
            <Button size="small" icon={<ThunderboltOutlined />} onClick={addLevel}>新增等级</Button>
            <Button size="small" type="primary" icon={<SaveOutlined />} onClick={applyOverride}>应用到内容</Button>
            <Button size="small" danger disabled={!override?.length} onClick={clearOverride}>清除覆盖</Button>
          </Space>
        )}
      >
        <InlineHint>
          左列是当前等级，右列是「升到下一级所需经验」。修改后先「应用到内容」，再用顶部保存；
          要让游戏端立即生效走「校验 / 发布 → 发布并 reload」。
        </InlineHint>
        <LevelCurveChart
          rows={rows}
          onChange={(i, exp) => setRows(rows.map((r, j) => j === i ? { ...r, exp } : r))}
        />
        <Table
          size="small"
          rowKey="level"
          style={{ marginTop: 10 }}
          pagination={{ pageSize: 20, showSizeChanger: true }}
          dataSource={rows}
          columns={[
            {
              title: '等级', dataIndex: 'level', width: 110,
              render: (v: number, _r, i) => <NumCell value={v} onChange={x => setRows(rows.map((r, j) => j === i ? { ...r, level: Math.max(1, Math.min(255, Math.trunc(x))) } : r))} />,
            },
            {
              title: '升到下一级需要', dataIndex: 'exp', width: 200,
              render: (v: number, _r, i) => <NumCell value={v} onChange={x => setRows(rows.map((r, j) => j === i ? { ...r, exp: Math.max(1, Math.trunc(x)) } : r))} />,
            },
            {
              title: '较上一级', width: 140,
              render: (_v, r, i) => {
                const prev = rows[i - 1]?.exp;
                if (!prev) return '—';
                const delta = r.exp - prev;
                return <span className="mono" style={{ color: delta >= 0 ? '#4cc38a' : '#ef6b6b' }}>{delta >= 0 ? '+' : ''}{delta}</span>;
              },
            },
            {
              title: '节奏条', render: (_v, r) => {
                const max = Math.max(...rows.map(x => x.exp), 1);
                return (
                  <div style={{ background: '#1b1512', borderRadius: 4, height: 10, overflow: 'hidden' }}>
                    <div style={{ width: `${Math.min(100, (r.exp / max) * 100)}%`, height: '100%', background: '#d2602e' }} />
                  </div>
                );
              },
            },
            {
              title: '', width: 70,
              render: (_v, _r, i) => (
                <Button size="small" type="link" danger onClick={() => setRows(rows.filter((_x, j) => j !== i))}>删除</Button>
              ),
            },
          ]}
        />
        <Typography.Paragraph type="secondary" style={{ fontSize: 12, marginTop: 10, marginBottom: 0 }}>
          当前最高 {stats.maxLevel} 级。服务端表只到 65 级，表外按最后一档 1.2 倍外推；要延长关卡节奏就在这里补等级。
        </Typography.Paragraph>
      </Panel>
    </div>
  );
}