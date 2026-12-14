import { useMemo } from 'react';
import { Alert, Button, Spin, Tag } from 'antd';
import {
  AppstoreOutlined, ArrowRightOutlined, CheckCircleOutlined, DashboardOutlined,
  FileImageOutlined, RocketOutlined, SyncOutlined, TeamOutlined, WarningOutlined,
} from '@ant-design/icons';
import {
  useActivityQuery, useArtRegistryQuery, useResourcesQuery, useStatusQuery, useStateQuery,
} from '@/hooks/queries';
import { useWorldStore } from '@/store/worldStore';
import type { PageKey } from '@/navigation';

interface Props {
  onNavigate: (page: PageKey) => void;
}

const PIPELINE = [
  { key: 'unpack', label: '解包', sub: 'APK / JAR 资源快照' },
  { key: 'register', label: '资产登记', sub: '规格 / 调色板 / 血缘' },
  { key: 'author', label: '创作', sub: '场景 · 角色 · 内容表' },
  { key: 'validate', label: '校验', sub: '引用 / 规格 / 协议' },
  { key: 'build', label: '构建', sub: '产物 / revision' },
  { key: 'release', label: '发布', sub: 'reload / 冒烟 / 回滚' },
] as const;

function when(iso?: string | null): string {
  if (!iso) return '—';
  return iso.replace('T', ' ').slice(5, 16);
}

export function OverviewPage({ onNavigate }: Props) {
  const stateQuery = useStateQuery();
  const statusQuery = useStatusQuery();
  const activity = useActivityQuery();
  const resources = useResourcesQuery();
  const art = useArtRegistryQuery();
  const world = useWorldStore(s => s.world);
  const dirty = useWorldStore(s => s.dirty);
  const conflict = useWorldStore(s => s.conflict);

  const packs = resources.data?.packs ?? [];
  const packTotal = useMemo(() => packs.reduce((n, p) => n + Number(p.count || 0), 0), [packs]);
  const catalog = world?.catalogs;
  const counts = useMemo(() => ({
    maps: world?.maps.length ?? 0,
    npcs: catalog?.npcs?.length ?? 0,
    monsters: catalog?.monsters?.length ?? 0,
    items: catalog?.items?.length ?? 0,
    skills: catalog?.skills?.length ?? 0,
    quests: catalog?.quests?.length ?? 0,
    shops: catalog?.shops?.length ?? 0,
  }), [world, catalog]);
  const entityTotal = counts.npcs + counts.monsters + counts.items + counts.skills + counts.quests + counts.shops;
  const artCounts = art.data?.counts;
  const status = statusQuery.data;
  const validation = status?.validation;
  const todo = (validation?.errors ?? 0) + (validation?.warnings ?? 0);
  const activityList = activity.data?.activity ?? [];

  if (stateQuery.isLoading && !world) {
    return <div style={{ padding: 60, textAlign: 'center' }}><Spin size="large" tip="加载世界数据…" /></div>;
  }
  if (stateQuery.isError && !world) {
    return (
      <Alert
        type="error"
        showIcon
        style={{ margin: 24 }}
        message="无法加载世界数据"
        description={(stateQuery.error as Error).message}
        action={<Button size="small" onClick={() => void stateQuery.refetch()}>重试</Button>}
      />
    );
  }

  const pipeValue: Record<string, string> = {
    unpack: `${packTotal.toLocaleString()} 项`,
    register: `${(artCounts?.imageSprites ?? 0) + (artCounts?.assets ?? 0) + (artCounts?.tiles ?? 0)} 模板`,
    author: `${counts.maps} 场景 · ${entityTotal} 实体`,
    validate: validation ? (validation.ok ? '通过' : `${validation.errors} 个错误`) : '加载中',
    build: `${status?.revisions.count ?? 0} 个 revision`,
    release: status?.revisions.active ?? '未发布',
  };
  const pipeDone: Record<string, boolean> = {
    unpack: packTotal > 0,
    register: (artCounts?.assets ?? 0) + (artCounts?.tiles ?? 0) > 0,
    author: counts.maps > 0,
    validate: !!validation?.ok,
    build: (status?.revisions.count ?? 0) > 0,
    release: !!status?.revisions.active,
  };

  return (
    <div className="s2-view">
      <header className="s2-view-head">
        <div>
          <div className="s2-eyebrow">工作台 / {status?.project.name ?? '项目'}</div>
          <h1>总览</h1>
          <p>从 APK / JAR 解包资源，到可发布内容，一条流水线看清；所有数字来自当前服务端状态。</p>
        </div>
        <div className="s2-actions">
          <Button icon={<FileImageOutlined />} onClick={() => onNavigate('assets')}>导入资源包</Button>
          <Button type="primary" icon={<AppstoreOutlined />} onClick={() => onNavigate('scene')}>继续编辑场景</Button>
        </div>
      </header>

      <div className="s2-view-body">
        {(conflict || dirty || status?.data.loadError) && (
          <Alert
            type={status?.data.loadError ? 'error' : conflict ? 'error' : 'warning'}
            showIcon
            style={{ marginBottom: 12 }}
            message={status?.data.loadError ? 'world.json 加载失败' : conflict ? '与其他会话冲突' : '有未保存改动'}
            description={status?.data.loadError ?? (conflict ? '服务端文件已被其他会话修改，保存前请先刷新或确认覆盖。' : `本地草稿尚未写回 world.json；服务端文件时间 ${when(status?.data.stamp?.mtime)}。`)}
          />
        )}
        {status && !status.game.reachable && (
          <Alert
            type="warning"
            showIcon
            icon={<SyncOutlined />}
            style={{ marginBottom: 12 }}
            message="游戏服务端未连通"
            description={`发布仍会写入 revision，但 reload 与 r13/r90 冒烟会失败。检查 ${status.game.url}（${status.game.error ?? '离线'}）。`}
          />
        )}

        <div className="s2-pipeline">
          {PIPELINE.map((step) => {
            const done = pipeDone[step.key];
            const active = step.key === 'author';
            return (
              <div key={step.key} className={`s2-pipe ${done ? 'done' : ''} ${active ? 'active' : ''}`}>
                <div className="s2-pipe-top">
                  <span className="s2-pipe-index">{done ? <CheckCircleOutlined /> : '·'}</span>
                  <span className="s2-pipe-label">{step.label}</span>
                </div>
                <div className="s2-pipe-sub">{step.sub}</div>
                <div className="s2-pipe-count">{pipeValue[step.key]}</div>
              </div>
            );
          })}
        </div>

        <div className="s2-kpis">
          <div className="s2-kpi">
            <div className="s2-kpi-label"><AppstoreOutlined /> 已登记资源</div>
            <div className="s2-kpi-value">{(packTotal + (artCounts?.imageSprites ?? 0) + (artCounts?.assets ?? 0)).toLocaleString()}<small>项</small></div>
            <div className="s2-kpi-meta">{packs.length} 个 APK 包 · {artCounts?.aniFiles ?? 0} 个 JAR ani · {artCounts?.assets ?? 0} 个服务端素材</div>
          </div>
          <div className="s2-kpi">
            <div className="s2-kpi-label"><DashboardOutlined /> 场景</div>
            <div className="s2-kpi-value">{counts.maps}<small>张</small></div>
            <div className="s2-kpi-meta">{world?.maps.slice(0, 3).map(m => `#${m.id} ${m.name}`).join(' · ') || '尚未创建场景'}</div>
          </div>
          <div className="s2-kpi">
            <div className="s2-kpi-label"><TeamOutlined /> 内容实体</div>
            <div className="s2-kpi-value">{entityTotal}<small>个</small></div>
            <div className="s2-kpi-meta">{counts.npcs} NPC · {counts.monsters} 怪物 · {counts.items} 物品 · {counts.skills} 技能</div>
          </div>
          <div className="s2-kpi">
            <div className={`s2-kpi-label ${todo ? 'is-warn' : ''}`}>{todo ? <WarningOutlined /> : <CheckCircleOutlined />} 待处理</div>
            <div className="s2-kpi-value">{todo}<small>项</small></div>
            <div className="s2-kpi-meta">{validation?.first ?? (validation?.ok ? `校验通过 · ${validation.warnings} 条提醒` : '状态加载中')}</div>
          </div>
        </div>

        <div className="s2-grid-2">
          <div className="s2-panel">
            <div className="s2-panel-head"><h3>最近发布</h3><span>revision 审计</span><Button size="small" type="text" onClick={() => onNavigate('build')}>查看全部 <ArrowRightOutlined /></Button></div>
            <table className="s2-mini-table">
              <thead><tr><th>revision</th><th>作者</th><th>备注</th><th>时间</th></tr></thead>
              <tbody>
                {activityList.slice(0, 6).map(r => (
                  <tr key={r.id}>
                    <td className="mono">{status?.revisions.active === r.id ? <Tag color="green">{r.id}</Tag> : r.id}</td>
                    <td>{r.author}</td>
                    <td className="s2-ellipsis">{r.note || '—'}</td>
                    <td className="s2-muted mono">{when(r.createdAt)}</td>
                  </tr>
                ))}
                {!activityList.length && (
                  <tr><td colSpan={4} className="s2-muted">还没有 revision。先保存，再到「构建发布」发布一次。</td></tr>
                )}
              </tbody>
            </table>
          </div>

          <div className="s2-panel">
            <div className="s2-panel-head"><h3>项目健康</h3><span>实时状态</span><Button size="small" type="text" loading={statusQuery.isFetching} onClick={() => void statusQuery.refetch()}>刷新</Button></div>
            <div className="s2-health">
              <div>
                {validation?.ok ? <CheckCircleOutlined /> : <WarningOutlined />} 内容校验
                <b>{validation ? (validation.ok ? `通过 · ${validation.warnings} 条提醒` : `${validation.errors} 错误 / ${validation.warnings} 提醒`) : '加载中'}</b>
              </div>
              <div>
                {status?.game.reachable ? <CheckCircleOutlined /> : <WarningOutlined />} 游戏服务端
                <b>{status ? (status.game.reachable ? `在线 ${status.game.latencyMs ?? '?'}ms` : '离线') : '加载中'}</b>
              </div>
              <div>
                {status?.data.stamp ? <CheckCircleOutlined /> : <WarningOutlined />} 数据文件
                <b>{status?.data.stamp ? `${(status.data.stamp.bytes / 1024).toFixed(0)} KB · ${when(status.data.stamp.mtime)}` : '缺失'}</b>
              </div>
              <div>
                {status?.revisions.active ? <CheckCircleOutlined /> : <WarningOutlined />} 线上版本
                <b>{status?.revisions.active ?? `未激活（共 ${status?.revisions.count ?? 0} 个）`}</b>
              </div>
              <div>
                {status?.auth.writeRequired ? <CheckCircleOutlined /> : <WarningOutlined />} 写操作鉴权
                <b>{status ? (status.auth.writeRequired ? '已开启' : '未开启（仅本机建议）') : '加载中'}</b>
              </div>
            </div>
          </div>
        </div>

        <div className="s2-grid-3">
          <div className="s2-panel">
            <div className="s2-panel-head"><h3>资源包</h3><span>只读快照</span></div>
            <div className="s2-panel-body">
              {packs.slice(0, 2).map(p => (
                <div key={p.id} className="s2-pack">
                  <div className="s2-pack-title"><AppstoreOutlined /> {p.name}</div>
                  <div className="s2-pack-path">{p.id} · {p.count} files</div>
                  <div className="s2-pack-tags">
                    {Object.entries(p.categories ?? {}).slice(0, 5).map(([k, v]) => <Tag key={k}>{k} {v}</Tag>)}
                  </div>
                </div>
              ))}
              {!packs.length && <Alert type="info" showIcon message="还没有导入资源包" description="在资源库上传 base.apk 或指向解包目录。" />}
            </div>
          </div>

          <div className="s2-panel">
            <div className="s2-panel-head"><h3>当前文档</h3><span>{dirty ? '草稿' : '已同步'}</span></div>
            <div className="s2-health">
              <div><CheckCircleOutlined /> 场景 <b>{status?.counts.maps ?? counts.maps} 张 · {status?.counts.placements ?? 0} 个摆放</b></div>
              <div><CheckCircleOutlined /> 角色目录 <b>{status?.counts.actors ?? 0} 个 actor</b></div>
              <div><CheckCircleOutlined /> 图块 / 装饰 <b>{status?.counts.tiles ?? 0} / {status?.counts.props ?? 0}</b></div>
              <div><CheckCircleOutlined /> 内容指纹 <b className="mono">{status?.data.stamp?.etag.slice(0, 12) ?? '—'}</b></div>
              <div><CheckCircleOutlined /> 运行环境 <b>{status?.project.env ?? 'local'}</b></div>
            </div>
          </div>

          <div className="s2-panel">
            <div className="s2-panel-head"><h3>快捷入口</h3><span>常用</span></div>
            <div className="s2-panel-body s2-quick">
              <Button block icon={<AppstoreOutlined />} onClick={() => onNavigate('scene')}>场景编辑器</Button>
              <Button block icon={<FileImageOutlined />} onClick={() => onNavigate('sprite')}>精灵工作台</Button>
              <Button block icon={<TeamOutlined />} onClick={() => onNavigate('actor')}>角色合成</Button>
              <Button block icon={<RocketOutlined />} onClick={() => onNavigate('build')}>构建与发布</Button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}