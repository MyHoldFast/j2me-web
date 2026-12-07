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
import { useMetaQuery, useSaveMutation, useStateQuery } from '@/hooks/queries';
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
      <Layout.Sider width={tokens.layout.siderWidth} theme="dark">
        <div className="studio-sider-brand">
          Empire OL <small>创作台</small>
        </div>
        <Menu
          mode="inline"
          selectedKeys={[page]}
          items={menuItems}
          onClick={e => go(e.key as PageKey)}
          style={{ borderInlineEnd: 'none', paddingTop: 8 }}
        />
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
