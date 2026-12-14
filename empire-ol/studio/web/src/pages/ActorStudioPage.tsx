import { Button, Space, Tag } from 'antd';
import { PictureOutlined, TeamOutlined } from '@ant-design/icons';
import { useWorldStore } from '@/store/worldStore';
import type { PageKey } from '@/navigation';
import { ActorPage } from './ActorPage';

interface Props {
  onNavigate: (page: PageKey) => void;
}

export function ActorStudioPage({ onNavigate }: Props) {
  const catalog = useWorldStore(s => s.world?.catalogs);
  const actors = catalog?.actors ?? [];
  const counts = actors.reduce((acc, a) => {
    acc[a.kind] = (acc[a.kind] ?? 0) + 1;
    return acc;
  }, {} as Record<string, number>);

  const openParts = () => {
    try { sessionStorage.setItem('studio.sprite.tab', 'parts'); } catch { /* ignore */ }
    onNavigate('sprite');
  };

  return (
    <div className="s2-view">
      <header className="s2-view-head">
        <div>
          <div className="s2-eyebrow">角色层 / Actor Core</div>
          <h1>角色合成</h1>
          <p>NPC / 怪物 / 宠物的统一作者源；外观只维护 descId / face / partCode，预览与 /ani 同源。</p>
        </div>
        <div className="s2-actions">
          <Space wrap>
            <Tag color="blue">NPC {counts.npc ?? 0}</Tag>
            <Tag color="volcano">怪物 {counts.monster ?? 0}</Tag>
            <Tag color="purple">宠物 {counts.pet ?? 0}</Tag>
            <Tag>{actors.length} 个 actor</Tag>
          </Space>
          <Button icon={<TeamOutlined />} onClick={() => onNavigate('content')}>去实体库</Button>
          <Button type="primary" icon={<PictureOutlined />} onClick={openParts}>部件换装</Button>
        </div>
      </header>
      <div className="s2-view-body">
        <ActorPage />
      </div>
    </div>
  );
}
