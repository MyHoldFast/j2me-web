import { Alert, Collapse, Empty, Image, Spin, Tabs, Tag } from 'antd';
import { Panel } from '@/components/Panel';
import { useAssetsQuery } from '@/hooks/queries';

export function AssetPage() {
  const { data, isLoading, error } = useAssetsQuery();

  if (isLoading) return <Spin />;
  if (error) return <Alert type="error" showIcon message="资源列表加载失败" description={(error as Error).message} />;
  if (!data) return <Empty />;

  return (
    <Panel title="静态资源" extra={<Tag>{data.server.length} 张素材 · {data.frames.containers.length} 组动画</Tag>}>
      <Tabs
        items={[
          {
            key: 'server',
            label: '服务端素材',
            children: data.server.length === 0 ? <Empty description="server/assets 为空" /> : (
              <div className="asset-grid">
                {data.server.map(f => (
                  <div className="asset-cell" key={f.name}>
                    <Image src={f.url} alt={f.name} preview={{ src: f.url }} />
                    <span title={f.name}>{f.name}</span>
                  </div>
                ))}
              </div>
            ),
          },
          {
            key: 'frames',
            label: 'APK 动画帧',
            children: (
              <>
                <Alert
                  type="info"
                  showIcon
                  style={{ marginBottom: 12 }}
                  message="来自官方 APK 的 ani 容器帧（已解包为 PNG）"
                  description={data.frames.apk ? `源包：${data.frames.apk}` : '未找到 manifest.json'}
                />
                <Collapse
                  items={data.frames.containers.map(c => ({
                    key: c.id,
                    label: `ani/${c.id} · ${c.count} 帧`,
                    children: (
                      <div className="asset-grid">
                        {c.frames.map(f => (
                          <div className="asset-cell" key={f.url}>
                            <Image src={f.url} alt={f.name} preview={{ src: f.url }} />
                            <span title={f.name}>{f.name}</span>
                          </div>
                        ))}
                      </div>
                    ),
                  }))}
                />
              </>
            ),
          },
        ]}
      />
    </Panel>
  );
}
