import { Button, Space, Tag } from 'antd';
import { ReloadOutlined, RocketOutlined } from '@ant-design/icons';
import { useRevisionsQuery } from '@/hooks/queries';
import { useWorldStore } from '@/store/worldStore';
import { PublishPage } from './PublishPage';

export function BuildPage() {
  const revisions = useRevisionsQuery();
  const world = useWorldStore(s => s.world);
  const dirty = useWorldStore(s => s.dirty);
  const active = revisions.data?.active;

  return (
    <div className="s2-view">
      <header className="s2-view-head">
        <div>
          <div className="s2-eyebrow">发布层 / Build &amp; Release</div>
          <h1>构建与发布</h1>
          <p>校验 → 保存 → revision → reload → 冒烟 → 回滚；每次发布都可审计。</p>
        </div>
        <div className="s2-actions">
          <Space wrap>
            <Tag color={dirty ? 'gold' : 'green'}>{dirty ? '有未保存改动' : '已同步'}</Tag>
            <Tag>{world?.maps.length ?? 0} 场景</Tag>
            <Tag>{revisions.data?.revisions.length ?? 0} revisions</Tag>
            {active && <Tag color="green">active {active.id}</Tag>}
          </Space>
          <Button icon={<ReloadOutlined />} loading={revisions.isFetching} onClick={() => void revisions.refetch()}>刷新</Button>
        </div>
      </header>

      <div className="s2-view-body s2-build-body">
        <div className="s2-build-banner">
          <div>
            <RocketOutlined />
            <b>发布不是「保存文件」</b>
            <span>保存只写 world.json；发布才会写 revision、reload 游戏端并跑 r13/r90 golden 冒烟。下面的失败会带回滚。</span>
          </div>
          {active && <span className="s2-muted">当前激活：{active.id} · {active.activatedAt.replace('T', ' ').slice(0, 19)}</span>}
        </div>
        <PublishPage />
      </div>
    </div>
  );
}
