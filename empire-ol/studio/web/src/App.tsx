import { useEffect, useMemo, useState } from 'react';
import {
  App as AntApp, Badge, Button, Layout, Menu, Result, Space, Spin, Tag, Typography,
} from 'antd';
import {
  ApartmentOutlined, AppstoreOutlined, CheckCircleOutlined, ExperimentOutlined,
  FileImageOutlined, SaveOutlined, ThunderboltOutlined,
} from '@ant-design/icons';
import type { ValidationResult, WorldV2 } from '@empire/studio-shared';
import { ErrorBoundary } from '@/components/ErrorBoundary';
import { MapPage } from '@/pages/MapPage';
import { EntityPage } from '@/pages/EntityPage';
import { BattlePage } from '@/pages/BattlePage';
import { ItemPage } from '@/pages/ItemPage';
import { SkillPage } from '@/pages/SkillPage';
import { AssetPage } from '@/pages/AssetPage';
import { PublishPage } from '@/pages/PublishPage';
import { useBrandingQuery, useMetaQuery, useSaveMutation, useStateQuery } from '@/hooks/queries';
import { useWorldStore } from '@/store/worldStore';
import { PAGE_KEYS, PAGE_MENU, PAGE_TITLES, type PageKey } from '@/navigation';
import { tokens } from '@/theme/tokens';

const PAGE_ICONS: Record<PageKey, React.ReactNode> = {
  map: <AppstoreOutlined />,
  entity: <ApartmentOutlined />,
  battle: <ThunderboltOutlined />,
  item: <ExperimentOutlined />,
  skill: <CheckCircleOutlined />,
  asset: <FileImageOutlined />,
  publish: <SaveOutlined />,
};

export default function App() {
  const { message, notification } = AntApp.useApp();
  const stateQuery = useStateQuery();
  const brandingQuery = useBrandingQuery();
  const brand = brandingQuery.data;
  useMetaQuery();
  const world = useWorldStore(s => s.world);
  const dirty = useWorldStore(s => s.dirty);
  const init = useWorldStore(s => s.init);
  const markSaved = useWorldStore(s => s.markSaved);
  const save = useSaveMutation();
  const [page, setPage] = useState<PageKey>(() => {
    const key = window.location.hash.replace(/^#\/?/, '') as PageKey;
    return PAGE_KEYS.includes(key) ? key : 'map';
  });

  useEffect(() => {
    const onHash = () => {
      const key = window.location.hash.replace(/^#\/?/, '') as PageKey;
      if (PAGE_KEYS.includes(key)) setPage(key);
    };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  const go = (key: PageKey) => {
    setPage(key);
    window.location.hash = `/${key}`;
  };

  useEffect(() => {
    if (stateQuery.data && !useWorldStore.getState().world) init(stateQuery.data.state);
  }, [stateQuery.data, init]);

  useEffect(() => {
    if (!dirty) return;
    const handler = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, [dirty]);

  // 主题色以 CSS 变量下发，组件里的 var(--brand-*) 会即时跟随配置。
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

  // 浏览器标签页标题 / favicon 也由品牌配置驱动；API 不可用时保留 index.html 的中性标题。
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

  const menuItems = useMemo(() => PAGE_KEYS.map(k => ({
    key: k,
    icon: PAGE_ICONS[k],
    label: PAGE_MENU[k],
  })), []);

  if (stateQuery.isError) {
    return (
      <Result
        status="error"
        title="无法加载世界数据"
        subTitle={(stateQuery.error as Error).message}
        extra={<Button onClick={() => void stateQuery.refetch()}>重试</Button>}
      />
    );
  }
  if (stateQuery.isLoading || !world) {
    return <div style={{ padding: 48, textAlign: 'center' }}><Spin size="large" tip="加载 world.json…" /></div>;
  }

  const onSave = async () => {
    try {
      const r = await save.mutateAsync(world as WorldV2);
      if (r.saved) {
        markSaved();
        message.success(`已保存${r.backup ? `，备份 ${r.backup}` : ''}`);
      } else {
        showValidation(r);
      }
    } catch (e) {
      const data = (e as { data?: ValidationResult }).data;
      if (data?.errors) showValidation(data);
      else message.error(`保存失败：${(e as Error).message}`);
    }
  };

  const showValidation = (r: ValidationResult) => {
    notification.warning({
      message: `保存被拒绝：${r.errors.length} 个错误`,
      description: (
        <div>
          {r.errors.slice(0, 6).map(e => <div key={`${e.path}-${e.msg}`}>{e.path} — {e.msg}</div>)}
          {r.errors.length > 6 && <div>…共 {r.errors.length} 条，去「校验 / 发布」查看全部</div>}
        </div>
      ),
      duration: 8,
    });
  };

  const content = () => {
    switch (page) {
      case 'map': return <MapPage />;
      case 'entity': return <EntityPage onNavigate={go} />;
      case 'battle': return <BattlePage />;
      case 'item': return <ItemPage />;
      case 'skill': return <SkillPage />;
      case 'asset': return <AssetPage />;
      case 'publish': return <PublishPage />;
      default: return null;
    }
  };

  return (
    <Layout className="studio-shell" style={{ minHeight: '100vh' }}>
      <Layout.Sider width={tokens.layout.siderWidth} theme="dark" className="studio-sider">
        <div className="studio-sider-brand">
          <img
            className="studio-sider-logo"
            src={brand?.assets.logoMark ?? '/studio/branding/logo-mark.svg'}
            alt=""
          />
          <span className="studio-sider-name">{brand?.product.name ?? '烬野'}</span>
          <small>创作台</small>
        </div>
        <Menu
          mode="inline"
          selectedKeys={[page]}
          items={menuItems}
          onClick={e => go(e.key as PageKey)}
          style={{ borderInlineEnd: 'none', paddingTop: 8 }}
        />
        <div className="studio-sider-foot" title={brand?.legal.disclaimer}>
          <div>{brand?.legal.copyright ?? '©2026 烬野工坊'}</div>
          {brand?.product.website && (
            <a href={brand.product.website} target="_blank" rel="noreferrer">
              {brand.product.website.replace(/^https?:\/\//, '')}
            </a>
          )}
        </div>
      </Layout.Sider>
      <Layout>
        <Layout.Header className="studio-header" style={{ height: tokens.layout.headerHeight, lineHeight: 'normal' }}>
          <Space size={10}>
            <span className="studio-header-title">{PAGE_TITLES[page]}</span>
            {dirty ? <Tag color="gold">未保存</Tag> : <Tag color="green">已同步</Tag>}
            <Typography.Text type="secondary" style={{ fontSize: 12 }}>
              {world.maps.length} 张地图
            </Typography.Text>
          </Space>
          <Space>
            <Badge status={dirty ? 'warning' : 'success'} text={dirty ? '草稿有改动' : '数据已落盘'} />
            <Button onClick={() => go('publish')}>校验 / 发布</Button>
            <Button type="primary" icon={<SaveOutlined />} loading={save.isPending} onClick={onSave}>
              保存
            </Button>
          </Space>
        </Layout.Header>
        <Layout.Content className="studio-content">
          <ErrorBoundary key={page}>{content()}</ErrorBoundary>
        </Layout.Content>
      </Layout>
    </Layout>
  );
}
