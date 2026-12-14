import { useEffect, useMemo, useRef, useState } from 'react';
import { Alert, App as AntApp, Button, Input, Modal, Spin, Tag, Tooltip } from 'antd';
import {
  ApartmentOutlined, AppstoreOutlined, EnvironmentOutlined, DashboardOutlined,
  KeyOutlined, PictureOutlined, QuestionCircleOutlined, RedoOutlined, ReloadOutlined,
  RocketOutlined, SaveOutlined, SearchOutlined, SettingOutlined, TeamOutlined, UndoOutlined,
} from '@ant-design/icons';
import type { ValidationResult, WorldV2 } from '@empire/studio-shared';
import { ErrorBoundary } from '@/components/ErrorBoundary';
import { OverviewPage } from '@/pages/OverviewPage';
import { AssetsPage } from '@/pages/AssetsPage';
import { SceneEditorPage } from '@/pages/SceneEditorPage';
import { SpritePage } from '@/pages/SpritePage';
import { ActorStudioPage } from '@/pages/ActorStudioPage';
import { ContentPage } from '@/pages/ContentPage';
import { BuildPage } from '@/pages/BuildPage';
import {
  useBrandingQuery, useMetaQuery, useSaveMutation, useStateQuery, useStatusQuery,
} from '@/hooks/queries';
import { useWorldStore } from '@/store/worldStore';
import { PAGE_DESC, PAGE_KEYS, PAGE_MENU, PAGE_TITLES, type PageKey } from '@/navigation';
import { ApiError, setStudioAuthor, setStudioToken, studioAuthor, studioToken } from '@/api/client';
import { clearDraft, loadDraft, sameWorld, saveDraft, type DraftSnapshot } from '@/lib/persistence';

const PAGE_ICONS: Record<PageKey, React.ReactNode> = {
  overview: <DashboardOutlined />,
  assets: <AppstoreOutlined />,
  scene: <EnvironmentOutlined />,
  sprite: <PictureOutlined />,
  actor: <TeamOutlined />,
  content: <ApartmentOutlined />,
  build: <RocketOutlined />,
};

const WORLD_PAGES: PageKey[] = ['scene', 'actor', 'content', 'build'];

function parsePage(): PageKey {
  const key = window.location.hash.replace(/^#\/?/, '').split(/[/?]/)[0] as PageKey;
  return PAGE_KEYS.includes(key) ? key : 'overview';
}

interface CmdItem {
  key: string;
  group: '跳转' | '动作' | '场景' | '角色' | '内容';
  label: string;
  desc: string;
  icon: React.ReactNode;
  run: () => void;
}

export default function App() {
  const { message, notification, modal } = AntApp.useApp();
  const stateQuery = useStateQuery();
  const statusQuery = useStatusQuery();
  const brandingQuery = useBrandingQuery();
  const brand = brandingQuery.data;
  useMetaQuery();

  const world = useWorldStore(s => s.world);
  const dirty = useWorldStore(s => s.dirty);
  const conflict = useWorldStore(s => s.conflict);
  const baseEtag = useWorldStore(s => s.baseEtag);
  const savedAt = useWorldStore(s => s.savedAt);
  const init = useWorldStore(s => s.init);
  const replaceWorld = useWorldStore(s => s.replaceWorld);
  const restoreDraft = useWorldStore(s => s.restoreDraft);
  const markSaved = useWorldStore(s => s.markSaved);
  const markConflict = useWorldStore(s => s.markConflict);
  const save = useSaveMutation();
  const undo = useWorldStore(s => s.undo);
  const redo = useWorldStore(s => s.redo);
  const canUndo = useWorldStore(s => s.past.length > 0);
  const canRedo = useWorldStore(s => s.future.length > 0);

  const [page, setPage] = useState<PageKey>(() => parsePage());
  const [cmdOpen, setCmdOpen] = useState(false);
  const [cmdQuery, setCmdQuery] = useState('');
  const [cmdIndex, setCmdIndex] = useState(0);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [authOpen, setAuthOpen] = useState(false);
  const [tokenInput, setTokenInput] = useState(() => studioToken());
  const [authorInput, setAuthorInput] = useState(() => studioAuthor());
  const [draft, setDraft] = useState<DraftSnapshot | null>(null);
  const draftChecked = useRef(false);
  const status = statusQuery.data;

  const go = (key: PageKey) => {
    setPage(key);
    if (window.location.hash !== `#/${key}`) window.location.hash = `/${key}`;
  };

  /** 带深链接跳转：场景按 map id 选中，角色按 kind:id 选中，内容按 tab。 */
  const goWithHash = (key: PageKey, hash: string) => {
    setPage(key);
    if (window.location.hash !== hash) window.location.hash = hash.replace(/^#/, '');
  };

  useEffect(() => {
    const onHash = () => {
      const key = parsePage();
      setPage(key);
    };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  useEffect(() => {
    if (stateQuery.data && !useWorldStore.getState().world) {
      init(stateQuery.data.state, stateQuery.data.stamp ?? null);
    }
  }, [stateQuery.data, init]);

  // 启动时检查本地草稿：和服务端一致就静默清理，不一致才询问是否恢复。
  useEffect(() => {
    if (!stateQuery.data || !useWorldStore.getState().world || draftChecked.current) return;
    draftChecked.current = true;
    const snapshot = loadDraft();
    if (!snapshot) return;
    if (sameWorld(snapshot.world, stateQuery.data.state)) { clearDraft(); return; }
    setDraft(snapshot);
  }, [stateQuery.data]);

  // 自动落本地草稿：崩溃/误刷新后可恢复；保存成功才清。
  useEffect(() => {
    if (!world || !dirty) return;
    const timer = window.setTimeout(() => {
      saveDraft(world, baseEtag, statusQuery.data?.data.file);
    }, 800);
    return () => window.clearTimeout(timer);
  }, [world, dirty, baseEtag, statusQuery.data?.data.file]);

  // 写操作被 401 拒绝：打开令牌弹窗，而不是只弹一条看不懂的错误。
  useEffect(() => {
    const onUnauthorized = () => {
      setTokenInput(studioToken());
      setAuthOpen(true);
    };
    window.addEventListener('studio:unauthorized', onUnauthorized);
    return () => window.removeEventListener('studio:unauthorized', onUnauthorized);
  }, []);

  useEffect(() => {
    if (!dirty) return;
    const handler = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, [dirty]);

  // 品牌配置 → CSS 变量 / 标题 / favicon。
  useEffect(() => {
    if (!brand?.theme) return;
    const root = document.documentElement;
    const map: Record<string, string | undefined> = {
      '--brand-primary': brand.theme.primary,
      '--brand-accent': brand.theme.accent,
      '--brand-bg': brand.theme.background,
      '--brand-surface': brand.theme.surface,
      '--brand-text': brand.theme.text,
      '--brand-muted': brand.theme.muted,
    };
    for (const [key, value] of Object.entries(map)) if (value) root.style.setProperty(key, value);
  }, [brand]);

  useEffect(() => {
    if (!brand) return;
    document.title = `${brand.studio.name} · ${brand.product.fullName}`;
    const href = brand.assets.favicon;
    if (!href) return;
    let link = document.querySelector<HTMLLinkElement>('link[rel="icon"]');
    if (!link) {
      link = document.createElement('link');
      link.rel = 'icon';
      document.head.appendChild(link);
    }
    link.href = href;
  }, [brand]);

  const showValidation = (r: ValidationResult) => {
    notification.warning({
      message: `保存被拒绝：${r.errors.length} 个错误`,
      description: (
        <div>
          {r.errors.slice(0, 6).map(e => <div key={`${e.path}-${e.msg}`}>{e.path} — {e.msg}</div>)}
          {r.errors.length > 6 && <div>…共 {r.errors.length} 条，去「构建发布」查看全部</div>}
        </div>
      ),
      duration: 8,
    });
  };

  const refreshFromServer = async (force = false, silent = false): Promise<boolean> => {
    if (!force && dirty) {
      modal.confirm({
        title: '刷新会丢弃当前未保存改动',
        content: '当前编辑还没写回 world.json。刷新会载入服务端版本；如需保留请先取消并保存。',
        okText: '丢弃并刷新',
        okButtonProps: { danger: true },
        cancelText: '取消',
        onOk: () => { void refreshFromServer(true, silent); },
      });
      return false;
    }
    const fresh = await stateQuery.refetch();
    if (fresh.data) {
      replaceWorld(fresh.data.state, fresh.data.stamp ?? null);
      clearDraft();
      if (!silent) message.success('已重新载入服务端最新数据');
      return true;
    }
    return false;
  };

  const handleConflict = (e: unknown): boolean => {
    const data = e instanceof ApiError ? e.data as { conflict?: boolean; current?: { etag: string } | null; error?: string } : null;
    if (!data?.conflict) return false;
    const current = data.current ?? null;
    markConflict(current);
    modal.confirm({
      title: 'world.json 已被其他会话修改',
      width: 520,
      content: (
        <div>
          <p>你打开页面之后，服务端文件被另一个会话改过。直接保存会覆盖对方的改动。</p>
          <p className="s2-muted">建议先刷新并对比；确认以当前草稿为准时再选择「覆盖服务端」。</p>
        </div>
      ),
      okText: '覆盖服务端',
      okButtonProps: { danger: true },
      cancelText: '先刷新（推荐）',
      onCancel: () => { void refreshFromServer(true); },
      onOk: async () => {
        if (!world) return;
        try {
          const r = await save.mutateAsync({ state: world, baseEtag: current?.etag });
          if (r.saved) {
            markSaved(r.stamp);
            clearDraft();
            message.success('已覆盖服务端并保存');
          } else showValidation(r);
        } catch (err) {
          message.error(`覆盖保存失败：${(err as Error).message}`);
        }
      },
    });
    return true;
  };

  const onSave = async () => {
    if (!world) { message.warning('世界数据还没加载'); return; }
    try {
      const r = await save.mutateAsync({ state: world as WorldV2, baseEtag });
      if (r.saved) {
        markSaved(r.stamp);
        clearDraft();
        message.success(`已保存${r.backup ? `，备份 ${r.backup}` : ''}`);
      } else {
        showValidation(r);
      }
    } catch (e) {
      if (handleConflict(e)) return;
      const data = e instanceof ApiError ? (e.data as ValidationResult | undefined) : undefined;
      if (data?.errors) showValidation(data);
      else message.error(`保存失败：${(e as Error).message}`);
    }
  };

  const saveSettings = () => {
    setStudioToken(tokenInput.trim());
    setStudioAuthor(authorInput.trim() || 'studio');
    setSettingsOpen(false);
    void statusQuery.refetch();
    message.success('工作区设置已保存');
  };

  const cmdItems = useMemo<CmdItem[]>(() => {
    const jumps: CmdItem[] = PAGE_KEYS.map(k => ({
      key: `go:${k}`,
      group: '跳转',
      label: PAGE_TITLES[k],
      desc: PAGE_DESC[k],
      icon: PAGE_ICONS[k],
      run: () => go(k),
    }));
    const actions: CmdItem[] = [
      {
        key: 'act:save', group: '动作', label: '保存世界数据', desc: '校验 → 备份 → 原子写入 world.json',
        icon: <SaveOutlined />, run: () => void onSave(),
      },
      {
        key: 'act:refresh', group: '动作', label: '刷新世界数据', desc: '重新读取 world.json 与迁移结果',
        icon: <ReloadOutlined />, run: () => { void refreshFromServer(); },
      },
      {
        key: 'act:build', group: '动作', label: '打开构建发布', desc: 'revision / reload / 冒烟 / 回滚',
        icon: <RocketOutlined />, run: () => go('build'),
      },
      {
        key: 'act:settings', group: '动作', label: '工作区设置', desc: '写操作令牌 / 作者署名 / 数据文件',
        icon: <SettingOutlined />, run: () => { setTokenInput(studioToken()); setAuthorInput(studioAuthor()); setSettingsOpen(true); },
      },
      {
        key: 'act:help', group: '动作', label: '快捷键与编辑器帮助', desc: '场景工具、撤销、复制粘贴、发布流程',
        icon: <QuestionCircleOutlined />, run: () => setHelpOpen(true),
      },
    ];
    const scenes: CmdItem[] = (world?.maps ?? []).map(m => ({
      key: `scene:${m.id}`,
      group: '场景',
      label: m.name || `场景 #${m.id}`,
      desc: `#${m.id} · ${m.width}×${m.height} · ${m.placements?.npcs?.length ?? 0} NPC · ${m.placements?.mobs?.length ?? 0} 怪`,
      icon: <EnvironmentOutlined />,
      run: () => goWithHash('scene', `#/scene?map=${m.id}`),
    }));
    const actorKindLabel: Record<string, string> = { npc: 'NPC', monster: '怪物', pet: '宠物' };
    const actors: CmdItem[] = (world?.catalogs.actors ?? []).map(a => ({
      key: `actor:${a.kind}:${a.id}`,
      group: '角色',
      label: a.name || `${actorKindLabel[a.kind] ?? a.kind} #${a.id}`,
      desc: `${actorKindLabel[a.kind] ?? a.kind} #${a.id} · desc ${a.appearance?.descId ?? a.monster?.bz ?? a.npc?.sprite ?? '—'}`,
      icon: <TeamOutlined />,
      run: () => goWithHash('actor', `#/actor?select=${a.kind}:${a.id}`),
    }));
    const content: CmdItem[] = [
      ['entity', '实体库', 'NPC / 物件 / 传送门定义与引用'],
      ['battle', '战斗与怪物组', '刷怪组、属性、掉落'],
      ['quest', '任务 / 关卡', '任务链、目标、奖励与 NPC 绑定'],
      ['level', '等级 / 经验', '经验曲线与节奏'],
      ['item', '物品 / 商店', '物品模板、装备、商店'],
      ['skill', '技能', '技能定义与蓝耗'],
      ['selector', '选择器 / 引用', 'Actor → 投影 → 地图 → 协议字段自检'],
    ].map(([tab, label, desc]) => ({
      key: `content:${tab}`,
      group: '内容' as const,
      label,
      desc,
      icon: <ApartmentOutlined />,
      run: () => goWithHash('content', `#/content/${tab}`),
    }));
    return [...jumps, ...scenes, ...actors, ...content, ...actions];
  }, [stateQuery, world, baseEtag, dirty]); // eslint-disable-line react-hooks/exhaustive-deps

  const filteredCmd = useMemo(() => {
    const q = cmdQuery.trim().toLowerCase();
    if (!q) return cmdItems;
    return cmdItems.filter(i => `${i.label} ${i.desc}`.toLowerCase().includes(q));
  }, [cmdItems, cmdQuery]);

  const openCmd = () => {
    setCmdQuery('');
    setCmdIndex(0);
    setCmdOpen(true);
  };
  const runCmd = (item?: CmdItem) => {
    if (!item) return;
    setCmdOpen(false);
    item.run();
  };

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const typing = target?.tagName === 'INPUT' || target?.tagName === 'TEXTAREA' || target?.tagName === 'SELECT' || target?.isContentEditable;
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCmdOpen(open => !open);
        return;
      }
      if (cmdOpen) return;
      if (e.key === 'Escape') { setHelpOpen(false); setAuthOpen(false); return; }
      if (e.key.toLowerCase() === 's' && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        void onSave();
        return;
      }
      if (typing) return;
      if (e.key === '?') { e.preventDefault(); setHelpOpen(true); return; }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) redo(); else undo();
        return;
      }
      if (/^[1-7]$/.test(e.key)) go(PAGE_KEYS[Number(e.key) - 1]);
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [cmdOpen, undo, redo, baseEtag, world]); // eslint-disable-line react-hooks/exhaustive-deps

  const needsWorld = WORLD_PAGES.includes(page);
  const worldLoading = needsWorld && (stateQuery.isLoading || !world);
  const worldError = needsWorld && stateQuery.isError && !world;

  const content = () => {
    if (worldError) {
      return (
        <div className="s2-center-state">
          <Tag color="red">世界数据加载失败</Tag>
          <p>{(stateQuery.error as Error).message}</p>
          <Button onClick={() => void stateQuery.refetch()}>重试</Button>
        </div>
      );
    }
    if (worldLoading) {
      return <div className="s2-center-state"><Spin size="large" /><p>加载 world.json…</p></div>;
    }
    switch (page) {
      case 'overview': return <OverviewPage onNavigate={go} />;
      case 'assets': return <AssetsPage onNavigate={go} />;
      case 'scene': return <SceneEditorPage onNavigate={go} />;
      case 'sprite': return <SpritePage />;
      case 'actor': return <ActorStudioPage onNavigate={go} />;
      case 'content': return <ContentPage onNavigate={go} />;
      case 'build': return <BuildPage />;
      default: return null;
    }
  };

  const remoteChanged = !!status?.data.stamp && !!baseEtag
    && status.data.stamp.etag !== baseEtag && !dirty && !statusQuery.isFetching;
  const pageHint = conflict
    ? '与其他会话冲突'
    : page === 'sprite'
      ? '美术草稿在页内保存'
      : dirty
        ? '有未保存改动'
        : remoteChanged
          ? '服务端有新版本'
          : '数据已同步';
  const envLabel = !status?.project.env || status.project.env === 'local'
    ? '本地 DEV'
    : status.project.env.toUpperCase();
  const tokenMissing = !!status?.auth.writeRequired && !studioToken();

  return (
    <div className="s2-app">
      <header className="s2-topbar">
        <button className="s2-brand" onClick={() => go('overview')} title="创作台首页">
          <img src={brand?.assets.logoMark ?? '/studio/branding/logo-mark.svg'} alt="" />
          <span className="s2-brand-name">{brand?.product.name ?? '王者帝国'}</span>
          <span className="s2-brand-sub">创作台</span>
        </button>

        <button className="s2-project" onClick={openCmd} title={`${status?.project.fullName ?? ''} · ${status?.data.file ?? '命令面板'}`}>
          <span>{status?.project.name ?? brand?.product.name ?? '创作台'}</span>
          <span className="s2-mono">{status?.revisions.active ?? `${status?.revisions.count ?? 0} rev`}</span>
        </button>
        <span className={`s2-env env-${(status?.project.env ?? 'local').toLowerCase()}`}>{envLabel}</span>

        <button className="s2-search" onClick={openCmd}>
          <SearchOutlined />
          <span className="s2-search-text">搜索资源、场景、命令…</span>
          <kbd>⌘K</kbd>
        </button>

        <div className="s2-top-right">
          {tokenMissing && (
            <Tooltip title="服务端已开启写操作鉴权；点击设置令牌">
              <Button size="small" danger icon={<KeyOutlined />} onClick={() => setAuthOpen(true)}>需要令牌</Button>
            </Tooltip>
          )}
          <Tooltip title={remoteChanged ? '服务端文件已被更新：⌘K → 刷新世界数据' : savedAt ? `上次保存 ${savedAt.replace('T', ' ').slice(0, 19)}` : '尚未保存'}>
            <span className={`s2-sync ${conflict ? 'bad' : dirty || remoteChanged ? 'warn' : 'ok'}`}><i />{pageHint}</span>
          </Tooltip>
          <Tooltip title="撤销 (⌘Z)">
            <Button size="small" type="text" icon={<UndoOutlined />} disabled={!canUndo} onClick={undo} />
          </Tooltip>
          <Tooltip title="重做 (⇧⌘Z)">
            <Button size="small" type="text" icon={<RedoOutlined />} disabled={!canRedo} onClick={redo} />
          </Tooltip>
          <Tooltip title="快捷键与帮助 (?)">
            <Button size="small" type="text" icon={<QuestionCircleOutlined />} onClick={() => setHelpOpen(true)} />
          </Tooltip>
          <Button size="small" type="primary" icon={<SaveOutlined />} loading={save.isPending} onClick={() => void onSave()}>
            保存
          </Button>
          <button className="s2-avatar" title={`${studioAuthor()} · 点击设置`} onClick={() => { setAuthorInput(studioAuthor()); setTokenInput(studioToken()); setSettingsOpen(true); }}>
            {studioAuthor().slice(0, 1).toUpperCase()}
          </button>
        </div>
      </header>

      <div className="s2-shell">
        <nav className="s2-rail">
          {PAGE_KEYS.map(k => (
            <button
              key={k}
              className={`s2-rail-btn ${page === k ? 'active' : ''}`}
              onClick={() => go(k)}
              title={PAGE_TITLES[k]}
            >
              {PAGE_ICONS[k]}
              <span>{PAGE_MENU[k]}</span>
            </button>
          ))}
          <div className="s2-rail-spacer" />
          <button className="s2-rail-btn" title="工作区设置" onClick={() => { setTokenInput(studioToken()); setAuthorInput(studioAuthor()); setSettingsOpen(true); }}>
            <SettingOutlined />
            <span>设置</span>
          </button>
        </nav>

        <main className="s2-main">
          <ErrorBoundary key={page}>{content()}</ErrorBoundary>
        </main>
      </div>

      <Modal
        open={cmdOpen}
        onCancel={() => setCmdOpen(false)}
        footer={null}
        width={640}
        closable={false}
        destroyOnClose
        className="s2-cmd-modal"
        styles={{ body: { padding: 0 } }}
      >
        <div className="s2-cmd-input">
          <SearchOutlined />
          <Input
            variant="borderless"
            autoFocus
            placeholder="输入命令、场景或资源…"
            value={cmdQuery}
            onChange={e => { setCmdQuery(e.target.value); setCmdIndex(0); }}
            onKeyDown={e => {
              if (e.key === 'ArrowDown') { e.preventDefault(); setCmdIndex(i => Math.min(filteredCmd.length - 1, i + 1)); }
              if (e.key === 'ArrowUp') { e.preventDefault(); setCmdIndex(i => Math.max(0, i - 1)); }
              if (e.key === 'Enter') { e.preventDefault(); runCmd(filteredCmd[cmdIndex]); }
              if (e.key === 'Escape') setCmdOpen(false);
            }}
          />
          <kbd>ESC</kbd>
        </div>
        <div className="s2-cmd-list">
          {filteredCmd.map((item, i) => (
            <button
              key={item.key}
              className={`s2-cmd-item ${i === cmdIndex ? 'active' : ''}`}
              onMouseEnter={() => setCmdIndex(i)}
              onClick={() => runCmd(item)}
            >
              <span className="s2-cmd-icon">{item.icon}</span>
              <span className="s2-cmd-main">
                <span className="s2-cmd-label">{item.label}</span>
                <span className="s2-cmd-desc">{item.desc}</span>
              </span>
              <span className="s2-cmd-group">{item.group}</span>
            </button>
          ))}
          {!filteredCmd.length && <div className="s2-cmd-empty">没有匹配的命令</div>}
        </div>
        <div className="s2-cmd-foot">
          <span>↑↓ 选择</span><span>↵ 执行</span><span>ESC 关闭</span>
          <span className="s2-mono">当前 {PAGE_TITLES[page]}</span>
        </div>
      </Modal>

      <Modal
        title="发现未保存的本地草稿"
        open={!!draft}
        closable={false}
        maskClosable={false}
        footer={[
          <Button key="discard" onClick={() => { clearDraft(); setDraft(null); }}>丢弃草稿</Button>,
          <Button key="restore" type="primary" onClick={() => {
            if (!draft) return;
            restoreDraft(draft.world, draft.baseEtag ?? stateQuery.data?.stamp?.etag ?? null);
            setDraft(null);
            message.success('已恢复本地草稿，确认后请保存');
          }}>恢复草稿</Button>,
        ]}
      >
        <p>浏览器里有一份比服务端更新的编辑草稿，可能是上次异常退出留下的。</p>
        <div className="s2-draft-meta">
          <span>保存于 <b className="mono">{draft?.savedAt.replace('T', ' ').slice(0, 19)}</b></span>
          <span>基线 <b className="mono">{draft?.baseEtag?.slice(0, 10) ?? '未知'}</b></span>
          <span>当前服务端 <b className="mono">{status?.data.stamp?.etag.slice(0, 10) ?? '未知'}</b></span>
        </div>
        <Alert
          type={draft?.baseEtag && draft.baseEtag !== status?.data.stamp?.etag ? 'warning' : 'info'}
          showIcon
          style={{ marginTop: 10 }}
          message={draft?.baseEtag && draft.baseEtag !== status?.data.stamp?.etag
            ? '草稿基线已过期：恢复后保存会被并发保护拦下，可对比后再决定覆盖。'
            : '草稿基线仍是当前服务端版本，可以直接恢复。'}
        />
      </Modal>

      <Modal
        title="工作区设置"
        open={settingsOpen}
        onCancel={() => setSettingsOpen(false)}
        onOk={saveSettings}
        okText="保存设置"
        width={560}
      >
        <div className="s2-settings-form">
          <label>作者署名</label>
          <Input value={authorInput} onChange={e => setAuthorInput(e.target.value)} placeholder="studio" maxLength={40} />
          <span className="s2-field-hint">写进 revision 的 author，回滚时能看出是谁发布的。</span>

          <label>写操作令牌 <Tag color={status?.auth.writeRequired ? 'gold' : 'default'}>{status?.auth.writeRequired ? '服务端已开启鉴权' : '服务端未要求'}</Tag></label>
          <Input.Password value={tokenInput} onChange={e => setTokenInput(e.target.value)} placeholder="STUDIO_TOKEN（留空表示不发送）" />
          <span className="s2-field-hint">只保存在本机 localStorage；不会写进 world.json 或提交到仓库。</span>

          <label>数据文件</label>
          <div className="s2-mono s2-settings-value">{status?.data.file ?? '加载中…'}</div>
          <label>内容指纹</label>
          <div className="s2-mono s2-settings-value">{status?.data.stamp ? `${status.data.stamp.etag} · ${status.data.stamp.bytes}B · ${status.data.stamp.mtime.replace('T', ' ').slice(0, 19)}` : '—'}</div>
          <label>游戏服务端</label>
          <div className="s2-settings-value">
            <Tag color={status?.game.reachable ? 'green' : 'red'}>{status?.game.reachable ? `在线 ${status.game.latencyMs ?? '?'}ms` : '离线'}</Tag>
            <span className="s2-mono">{status?.game.url ?? '—'}</span>
          </div>
          <label>运行环境</label>
          <div className="s2-settings-value"><Tag>{envLabel}</Tag><span>校验 {status?.validation.ok ? '通过' : `${status?.validation.errors ?? 0} 个错误`} · {status?.revisions.count ?? 0} revisions</span></div>
        </div>
      </Modal>

      <Modal
        title="写操作需要令牌"
        open={authOpen}
        onCancel={() => setAuthOpen(false)}
        okText="保存并重试"
        onOk={() => {
          setStudioToken(tokenInput.trim());
          setAuthOpen(false);
          setSettingsOpen(false);
          void statusQuery.refetch();
          message.success(tokenInput.trim() ? '令牌已保存，正在重试保存' : '已清除令牌');
          if (tokenInput.trim()) setTimeout(() => void onSave(), 60);
        }}
        width={520}
      >
        <p>服务端设置了 <span className="mono">STUDIO_TOKEN</span>，保存 / 发布 / 导入等写操作必须带同一个令牌。</p>
        <Input.Password
          autoFocus
          value={tokenInput}
          onChange={e => setTokenInput(e.target.value)}
          placeholder="粘贴 STUDIO_TOKEN 的值"
          onPressEnter={() => {
            setStudioToken(tokenInput.trim());
            setAuthOpen(false);
            void statusQuery.refetch();
            if (tokenInput.trim()) setTimeout(() => void onSave(), 60);
          }}
        />
        <p className="s2-muted" style={{ marginTop: 10 }}>令牌只存在本机浏览器，不进入 world.json，也不会被导出。</p>
      </Modal>

      <Modal title="快捷键与编辑器帮助" open={helpOpen} onCancel={() => setHelpOpen(false)} footer={null} width={720}>
        <div className="s2-help-grid">
          <div>
            <h4>全局</h4>
            <dl>
              <dt><kbd>⌘K</kbd></dt><dd>命令面板：跳转页面 / 保存 / 设置</dd>
              <dt><kbd>⌘S</kbd></dt><dd>保存世界数据（带并发保护）</dd>
              <dt><kbd>⌘Z</kbd> / <kbd>⇧⌘Z</kbd></dt><dd>撤销 / 重做</dd>
              <dt><kbd>1</kbd>–<kbd>7</kbd></dt><dd>切换工作区</dd>
              <dt><kbd>?</kbd></dt><dd>打开本帮助</dd>
            </dl>
          </div>
          <div>
            <h4>场景编辑器</h4>
            <dl>
              <dt><kbd>V</kbd> / <kbd>M</kbd></dt><dd>选择 / 框选</dd>
              <dt><kbd>B</kbd> / <kbd>C</kbd></dt><dd>地形笔刷 / 碰撞笔刷</dd>
              <dt><kbd>空格</kbd> / 中键</dt><dd>平移画布</dd>
              <dt><kbd>0</kbd> / 滚轮</dt><dd>适应窗口 / 缩放</dd>
              <dt><kbd>⌘C</kbd> <kbd>⌘V</kbd> <kbd>⌘D</kbd></dt><dd>复制 / 粘贴 / 原位复制选中对象</dd>
              <dt><kbd>方向键</kbd></dt><dd>微调选中对象（Shift 加速）</dd>
              <dt><kbd>Delete</kbd></dt><dd>删除选中对象</dd>
            </dl>
          </div>
          <div>
            <h4>发布流程</h4>
            <ol>
              <li>编辑 → 保存（校验 + 备份 + 原子写入）。</li>
              <li>构建发布页运行校验，确认 errors 为 0。</li>
              <li>发布并 reload：写 revision → 游戏端热重载 → r13/r90 冒烟。</li>
              <li>严格门禁失败会回滚 world.json；任何 revision 都可一键回滚。</li>
            </ol>
          </div>
        </div>
      </Modal>
    </div>
  );
}
