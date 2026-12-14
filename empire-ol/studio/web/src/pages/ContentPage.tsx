import { useEffect, useMemo, useState } from 'react';
import { Space, Tabs, Tag } from 'antd';
import {
  ApartmentOutlined, BranchesOutlined, CheckCircleOutlined, ExperimentOutlined,
  LineChartOutlined, ThunderboltOutlined,
} from '@ant-design/icons';
import { useWorldStore } from '@/store/worldStore';
import type { PageKey } from '@/navigation';
import { EntityPage } from './EntityPage';
import { BattlePage } from './BattlePage';
import { QuestPage } from './QuestPage';
import { LevelPage } from './LevelPage';
import { ItemPage } from './ItemPage';
import { SkillPage } from './SkillPage';
import { SelectorPage } from './SelectorPage';

interface Props {
  onNavigate: (page: PageKey) => void;
}

const CONTENT_TABS = ['entity', 'battle', 'quest', 'level', 'item', 'skill', 'selector'] as const;

function contentTabFromHash(): string | null {
  const parts = window.location.hash.replace(/^#\/?/, '').split('/');
  const key = parts[1]?.split('?')[0];
  return key && (CONTENT_TABS as readonly string[]).includes(key) ? key : null;
}

export function ContentPage({ onNavigate }: Props) {
  const world = useWorldStore(s => s.world);
  const [tab, setTab] = useState(() => contentTabFromHash() ?? 'entity');

  useEffect(() => {
    const onHash = () => {
      const next = contentTabFromHash();
      if (next) setTab(next);
    };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  const changeTab = (next: string) => {
    setTab(next);
    const hash = `#/content/${next}`;
    if (window.location.hash !== hash) window.history.replaceState(null, '', hash);
  };

  const counts = useMemo(() => {
    const c = world?.catalogs;
    if (!c) return { npcs: 0, objects: 0, monsters: 0, groups: 0, items: 0, skills: 0, quests: 0, shops: 0, portals: 0 };
    return {
      npcs: c.npcs?.length ?? 0,
      objects: c.objects?.length ?? 0,
      monsters: c.monsters?.length ?? 0,
      groups: c.monsterGroups?.length ?? 0,
      items: c.items?.length ?? 0,
      skills: c.skills?.length ?? 0,
      quests: c.quests?.length ?? 0,
      shops: c.shops?.length ?? 0,
      portals: c.portals?.length ?? 0,
    };
  }, [world]);

  const placements = useMemo(() => {
    const p = { npcs: 0, mobs: 0, props: 0, portals: 0 };
    for (const m of world?.maps ?? []) {
      p.npcs += m.placements?.npcs?.length ?? 0;
      p.mobs += m.placements?.mobs?.length ?? 0;
      p.props += m.placements?.props?.length ?? 0;
      p.portals += m.placements?.portals?.length ?? 0;
    }
    return p;
  }, [world]);

  return (
    <div className="s2-view">
      <header className="s2-view-head">
        <div>
          <div className="s2-eyebrow">内容层 / Catalogs &amp; References</div>
          <h1>内容图谱</h1>
          <p>实体只定义一次，场景只放引用；改一个定义，保存校验会拦住断链。</p>
        </div>
        <div className="s2-actions">
          <Space wrap>
            <Tag color="blue">NPC {counts.npcs}</Tag>
            <Tag color="volcano">怪物 {counts.monsters}</Tag>
            <Tag color="gold">物品 {counts.items}</Tag>
            <Tag color="green">技能 {counts.skills}</Tag>
            <Tag>任务 {counts.quests}</Tag>
          </Space>
        </div>
      </header>

      <div className="s2-view-body s2-view-fill s2-content-body">
        <div className="content-summary">
          <div><b>{world?.maps.length ?? 0}</b><span>场景</span></div>
          <div><b>{placements.npcs + placements.mobs + placements.props + placements.portals}</b><span>场景实例</span></div>
          <div><b>{counts.groups}</b><span>怪物组</span></div>
          <div><b>{counts.shops}</b><span>商店</span></div>
          <div><b>{counts.portals}</b><span>传送门定义</span></div>
          <div><b>{counts.objects}</b><span>可交互物件</span></div>
        </div>

        <Tabs
          activeKey={tab}
          onChange={changeTab}
          className="content-tabs"
          items={[
            {
              key: 'entity',
              label: <span><ApartmentOutlined /> 实体库</span>,
              children: <EntityPage onNavigate={onNavigate} />,
            },
            {
              key: 'battle',
              label: <span><ThunderboltOutlined /> 战斗</span>,
              children: <BattlePage />,
            },
            {
              key: 'quest',
              label: <span><BranchesOutlined /> 任务</span>,
              children: <QuestPage />,
            },
            {
              key: 'level',
              label: <span><LineChartOutlined /> 等级</span>,
              children: <LevelPage />,
            },
            {
              key: 'item',
              label: <span><ExperimentOutlined /> 物品 / 商店</span>,
              children: <ItemPage />,
            },
            {
              key: 'skill',
              label: <span><CheckCircleOutlined /> 技能</span>,
              children: <SkillPage />,
            },
            {
              key: 'selector',
              label: <span><BranchesOutlined /> 选择器 / 引用</span>,
              children: <SelectorPage />,
            },
          ]}
        />
      </div>
    </div>
  );
}
