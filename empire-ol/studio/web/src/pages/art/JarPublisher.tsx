import { useMemo, useState } from 'react';
import {
  Alert, App, Button, Descriptions, Empty, Space, Table, Tag, Typography,
} from 'antd';
import {
  CloudUploadOutlined, DownloadOutlined, PlayCircleOutlined, StopOutlined,
} from '@ant-design/icons';
import { api } from '@/api/client';
import {
  useArtDraftsQuery, useArtJarActivateMutation, useArtJarBuildMutation, useArtJarStatusQuery,
} from '@/hooks/queries';
import { Panel } from '@/components/Panel';

interface JarReport {
  ok: boolean;
  baseJar: string;
  baseJarBytes: number;
  outputJar: string;
  outputBytes: number;
  sha256: string;
  artifacts: Array<{ spriteId: number; bytes: number; sha256: string }>;
  containers: Array<{ container: number; beforeBytes: number; afterBytes: number; replaced: number[]; offsetChanges: Array<{ id: number; before: number; after: number }> }>;
  table0Entries: number;
  table0Updated: number;
  verification: {
    ok: boolean; sprites: number; descriptions: number; warnings: string[];
    affectedSpritesVerified: number; errors: string[];
  };
  warnings: string[];
}

export function JarPublisher() {
  const { message, notification } = App.useApp();
  const status = useArtJarStatusQuery();
  const drafts = useArtDraftsQuery();
  const build = useArtJarBuildMutation();
  const activate = useArtJarActivateMutation();
  const [selected, setSelected] = useState<string[]>([]);
  const [report, setReport] = useState<JarReport | null>(null);

  const draftList = drafts.data?.drafts ?? [];
  const builds = status.data?.builds ?? [];
  const baseMissing = !status.data?.baseJar;

  const selectAll = useMemo(
    () => draftList.length > 0 && draftList.every(d => selected.includes(d.id)),
    [draftList, selected],
  );

  const doBuild = async () => {
    if (!selected.length) { message.warning('先选择至少一份草稿'); return; }
    try {
      const r = await build.mutateAsync(selected);
      setReport(r.report as JarReport);
      if (r.built) message.success('JAR 构建完成，读回校验通过');
      else notification.error({ message: 'JAR 构建完成但校验未通过', description: <pre className="mono">{JSON.stringify((r.report as JarReport).verification?.errors, null, 2)}</pre>, duration: 8 });
    } catch (e) {
      notification.error({ message: 'JAR 构建失败', description: (e as Error).message, duration: 8 });
    }
  };

  const doActivate = async (name: string) => {
    try {
      const r = await activate.mutateAsync(name);
      message.success(`已启用 ${name}（${(r.bytes / 1024).toFixed(1)} KB）`);
    } catch (e) {
      notification.error({ message: '启用失败', description: (e as Error).message });
    }
  };

  return (
    <div className="studio-page-grid">
      <Alert
        type="info"
        showIcon
        message="P2：导出包 → 重建 ani 容器与 /ani/99 偏移 → 输出新 JAR"
        description="启用后游戏服务端 /empire.jar 直接返回这份 JAR；客户端重新下载/清缓存后生效。不会覆盖原始 JAR，可随时停用回到常规 patch 流程。"
      />

      {baseMissing && (
        <Alert
          type="error"
          showIcon
          message="找不到基础 JAR"
          description="需要一份已 patch 过服务器地址的 JAR。先启动游戏服务端生成 server/.cache/*.jar，或用 EMPIRE_BASE_JAR 指定。"
        />
      )}

      <Panel
        title="1. 选择草稿"
        extra={<Tag>{selected.length} / {draftList.length}</Tag>}
      >
        {draftList.length === 0 && <Empty description="还没有美术草稿：先去「精灵编辑」保存一份" />}
        {draftList.length > 0 && (
          <Space direction="vertical" style={{ width: '100%' }}>
            <Space wrap>
              <Button size="small" onClick={() => setSelected(selectAll ? [] : draftList.map(d => d.id))}>
                {selectAll ? '取消全选' : '全选'}
              </Button>
              <span className="inline-hint">只有 lint 全绿的草稿能进 JAR；构建时服务端会再校验一次。</span>
            </Space>
            <Table
              size="small"
              rowKey="id"
              pagination={false}
              dataSource={draftList}
              rowSelection={{
                selectedRowKeys: selected,
                onChange: keys => setSelected(keys as string[]),
              }}
              columns={[
                { title: '草稿', dataIndex: 'name' },
                { title: '模板', dataIndex: 'templateId', width: 160, render: (v: string) => <span className="mono">{v}</span> },
                {
                  title: 'lint', dataIndex: 'lintOk', width: 90,
                  render: (v: boolean | undefined) => v === false ? <Tag color="red">未通过</Tag> : <Tag color="green">通过</Tag>,
                },
                { title: '更新时间', dataIndex: 'updatedAt', width: 170, render: (v: string) => <span className="mono">{v.replace('T', ' ').slice(0, 19)}</span> },
              ]}
            />
            <Space>
              <Button type="primary" icon={<CloudUploadOutlined />} loading={build.isPending} disabled={baseMissing} onClick={() => void doBuild()}>
                构建 JAR
              </Button>
            </Space>
          </Space>
        )}
      </Panel>

      {report && (
        <Panel title="2. 构建报告与客户端校验" extra={<Tag color={report.ok ? 'green' : 'red'}>{report.ok ? '结构校验通过' : '校验失败'}</Tag>}>
          <Descriptions size="small" column={2} bordered>
            <Descriptions.Item label="基础 JAR" span={2}><span className="mono">{report.baseJar}</span></Descriptions.Item>
            <Descriptions.Item label="输出 JAR" span={2}><span className="mono">{report.outputJar}</span></Descriptions.Item>
            <Descriptions.Item label="大小">{report.baseJarBytes} → {report.outputBytes} B</Descriptions.Item>
            <Descriptions.Item label="sha256"><span className="mono">{report.sha256.slice(0, 16)}…</span></Descriptions.Item>
            <Descriptions.Item label="ani/99 条目">{report.table0Entries}</Descriptions.Item>
            <Descriptions.Item label="更新偏移">{report.table0Updated}</Descriptions.Item>
            <Descriptions.Item label="读回精灵">{report.verification.sprites}</Descriptions.Item>
            <Descriptions.Item label="读回描述">{report.verification.descriptions}</Descriptions.Item>
            <Descriptions.Item label="替换校验">{report.verification.affectedSpritesVerified} / {report.artifacts.length}</Descriptions.Item>
            <Descriptions.Item label="校验结果">{report.verification.ok ? '通过' : '失败'}</Descriptions.Item>
          </Descriptions>

          {!!report.verification.errors.length && (
            <Alert style={{ marginTop: 10 }} type="error" showIcon message="读回校验错误" description={<pre className="mono">{report.verification.errors.join('\n')}</pre>} />
          )}
          {!!report.warnings.length && (
            <Alert style={{ marginTop: 10 }} type="warning" showIcon message="提示" description={<pre className="mono">{report.warnings.join('\n')}</pre>} />
          )}

          <Table
            style={{ marginTop: 10 }}
            size="small"
            rowKey="container"
            pagination={false}
            dataSource={report.containers}
            columns={[
              { title: '容器', dataIndex: 'container', width: 100, render: (v: number) => <span className="mono">ani/{v}</span> },
              { title: '大小', width: 150, render: (_v, r) => <span className="mono">{r.beforeBytes} → {r.afterBytes}</span> },
              { title: '替换 sprite', dataIndex: 'replaced', render: (v: number[]) => <span className="mono">{v.join(', ')}</span> },
              { title: '偏移变更', render: (_v, r) => <span className="mono">{r.offsetChanges.length} 条</span> },
            ]}
          />

          <Space wrap style={{ marginTop: 12 }}>
            <Button
              type="primary"
              icon={<PlayCircleOutlined />}
              loading={activate.isPending}
              disabled={!report.ok}
              onClick={() => void doActivate(report.outputJar.split('/').pop() ?? '')}
            >
              启用这份 JAR
            </Button>
            <Button icon={<DownloadOutlined />} href={`/studio/api/art/jar/download?name=${encodeURIComponent(report.outputJar.split('/').pop() ?? '')}`}>
              下载 JAR
            </Button>
            <Typography.Text type="secondary" style={{ fontSize: 12 }}>
              启用后客户端访问 /empire.jar 会拿到新包；停用后恢复常规构建。
            </Typography.Text>
          </Space>
        </Panel>
      )}

      <Panel
        title="当前启用状态"
        extra={(
          <Space>
            <Tag color={status.data?.activeExists ? 'green' : 'default'}>{status.data?.activeExists ? '已启用' : '未启用'}</Tag>
            {status.data?.activeExists && (
              <Button size="small" danger icon={<StopOutlined />} onClick={async () => {
                await api.artJarDeactivate();
                message.success('已停用 art.jar');
                void status.refetch();
              }}>停用</Button>
            )}
          </Space>
        )}
      >
        <div className="mono">
          <div>active: {status.data?.activeJar ?? '—'}</div>
          <div>bytes: {status.data?.activeBytes ?? 0}</div>
        </div>
      </Panel>

      <Panel title="构建历史" size="small">
        <Table
          size="small"
          rowKey="name"
          pagination={{ pageSize: 8 }}
          dataSource={builds}
          columns={[
            { title: 'JAR', dataIndex: 'name', render: (v: string) => <span className="mono">{v}</span> },
            { title: '大小', dataIndex: 'bytes', width: 110, render: (v: number) => `${(v / 1024).toFixed(1)} KB` },
            { title: '校验', dataIndex: 'verification', width: 120, render: (v) => v ? <Tag color={v.ok ? 'green' : 'red'}>{v.ok ? '通过' : '失败'}</Tag> : '—' },
            { title: '精灵', width: 90, render: (_v, r) => <span className="mono">{r.verification?.affectedSpritesVerified ?? 0}</span> },
            { title: '时间', dataIndex: 'createdAt', width: 180, render: (v: string) => <span className="mono">{v.replace('T', ' ').slice(0, 19)}</span> },
            {
              title: '操作', width: 200,
              render: (_v, r) => (
                <Space size={4}>
                  <Button size="small" type="link" disabled={!r.verification?.ok} onClick={() => void doActivate(r.name)}>启用</Button>
                  <Button size="small" type="link" icon={<DownloadOutlined />} href={api.artJarDownloadUrl(r.name)}>下载</Button>
                </Space>
              ),
            },
          ]}
        />
      </Panel>
    </div>
  );
}