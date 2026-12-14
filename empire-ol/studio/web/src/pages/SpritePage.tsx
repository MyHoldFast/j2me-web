import { useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Empty, Space, Tabs, Tag, Typography } from 'antd';
import {
  BgColorsOutlined, CloudUploadOutlined, CodeOutlined,
  PictureOutlined, TeamOutlined, UserOutlined,
} from '@ant-design/icons';
import { artUrls } from '@/api/client';
import { useArtRegistryQuery } from '@/hooks/queries';
import { ArtTemplates } from './art/ArtTemplates';
import { SpriteEditor } from './art/SpriteEditor';
import { PlayerComposer } from './art/PlayerComposer';
import { PartPreview } from './art/PartPreview';
import { JarPublisher } from './art/JarPublisher';

type TabKey = 'editor' | 'templates' | 'player' | 'parts' | 'jar' | 'guide';

const TAB_ICONS: Record<TabKey, React.ReactNode> = {
  editor: <BgColorsOutlined />,
  templates: <PictureOutlined />,
  player: <TeamOutlined />,
  parts: <UserOutlined />,
  jar: <CloudUploadOutlined />,
  guide: <CodeOutlined />,
};

function readInitialTab(): TabKey {
  try {
    const stored = sessionStorage.getItem('studio.sprite.tab');
    if (stored) {
      sessionStorage.removeItem('studio.sprite.tab');
      if (['editor', 'templates', 'player', 'parts', 'jar', 'guide'].includes(stored)) return stored as TabKey;
    }
  } catch { /* ignore */ }
  return 'editor';
}

function tabFromHash(): TabKey | null {
  const parts = window.location.hash.replace(/^#\/?/, '').split('/');
  const key = parts[1] as TabKey;
  return ['editor', 'templates', 'player', 'parts', 'jar', 'guide'].includes(key) ? key : null;
}

function readInitialTemplate(): string {
  try {
    const stored = sessionStorage.getItem('studio.sprite.template');
    if (stored) {
      sessionStorage.removeItem('studio.sprite.template');
      return stored;
    }
  } catch { /* ignore */ }
  return 'sprite:7012';
}

export function SpritePage() {
  const registry = useArtRegistryQuery();
  const [tab, setTab] = useState<TabKey>(() => tabFromHash() ?? readInitialTab());
  const [templateId, setTemplateId] = useState(readInitialTemplate);
  const [model, setModel] = useState(6);

  const templates = registry.data?.templates ?? [];
  const sprites = useMemo(() => templates
    .filter(t => t.kind === 'sprite')
    .sort((a, b) => {
      const na = Number((a.id.split(':')[1] ?? '').replace(/\D/g, '')) || 0;
      const nb = Number((b.id.split(':')[1] ?? '').replace(/\D/g, '')) || 0;
      return na - nb;
    }), [templates]);
  const current = templates.find(t => t.id === templateId) ?? null;
  const sideRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    sideRef.current?.querySelector('.spr-tpl.active')?.scrollIntoView({ block: 'nearest' });
  }, [templateId, sprites.length]);

  useEffect(() => {
    const onHash = () => {
      const next = tabFromHash();
      if (next) setTab(next);
    };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  const changeTab = (next: TabKey) => {
    setTab(next);
    const hash = `#/sprite/${next}`;
    if (window.location.hash !== hash) window.history.replaceState(null, '', hash);
  };

  // 模板在 registry 里不存在时（例如 JAR 路径变了），回退到第一个可编辑精灵。
  useEffect(() => {
    if (!registry.data || !sprites.length) return;
    if (!sprites.some(t => t.id === templateId)) setTemplateId(sprites[0].id);
  }, [registry.data, sprites, templateId]);

  const selectTemplate = (id: string) => {
    setTemplateId(id);
    changeTab('editor');
  };

  const openParts = (m: number) => { setModel(m); changeTab('parts'); };

  return (
    <div className="s2-view">
      <header className="s2-view-head">
        <div>
          <div className="s2-eyebrow">美术层 / Indexed Sprite &amp; Animation</div>
          <h1>精灵工作台</h1>
          <p>索引色精灵、动画描述与 partCode 部件换装；预览直接走 ar.a() 规则。</p>
        </div>
        <div className="s2-actions">
          {current && (
            <Space wrap>
              <Tag color="green">{current.bitDepth ?? 8}-bit 索引色</Tag>
              <Tag>{current.width ?? 0}×{current.height ?? 0}</Tag>
              <Tag>PLTE {current.paletteSize ?? 0}</Tag>
              <Tag>tRNS {current.trnsSize ?? 0}</Tag>
            </Space>
          )}
        </div>
      </header>

      <div className="s2-view-body s2-view-fill s2-sprite-body">
        <div className="spr-layout">
          <aside className="spr-side">
            <div className="spr-side-head">
              <span>精灵模板</span>
              <Tag>{sprites.length}</Tag>
            </div>
            <div className="spr-side-scroll" ref={sideRef}>
              {registry.isLoading && <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="加载模板…" />}
              {sprites.map(t => (
                <button
                  key={t.id}
                  className={`spr-tpl ${templateId === t.id ? 'active' : ''}`}
                  onClick={() => selectTemplate(t.id)}
                  title={t.source}
                >
                  <span className="spr-tpl-thumb">
                    {t.kind === 'description' ? <PictureOutlined /> : <img src={artUrls.preview(t.id)} alt="" loading="lazy" />}
                  </span>
                  <span className="spr-tpl-meta">
                    <span className="spr-tpl-name">{t.id}</span>
                    <span className="spr-tpl-sub">{t.width ? `${t.width}×${t.height} · ${t.bitDepth}bit` : `${t.frameCount ?? 0} 帧`}</span>
                    <span className="spr-tpl-sub">{t.segment ? `段 ${t.segment}` : t.note ?? t.source}</span>
                  </span>
                </button>
              ))}
              {!registry.isLoading && !sprites.length && (
                <Alert type="warning" showIcon message="没有可编辑精灵" description="检查 jar/ani 是否存在，或设置 EMPIRE_ANI_DIR。" />
              )}
            </div>
          </aside>

          <div className="spr-main">
            <Tabs
              activeKey={tab}
              onChange={k => changeTab(k as TabKey)}
              className="spr-tabs"
              items={[
                {
                  key: 'editor',
                  label: <span>{TAB_ICONS.editor} 像素编辑</span>,
                  children: (
                    <div className="spr-tab-body">
                      <Alert
                        type="info"
                        showIcon
                        style={{ marginBottom: 10 }}
                        message="这是索引色编辑，不是「猜帧」"
                        description="画布尺寸、位深、PLTE、tRNS 都锁定在模板；动画帧由 /ani 的 5 字节描述决定，编辑器只改 sprite 本身。保存前会跑硬 linter。"
                      />
                      <SpriteEditor templateId={templateId} onTemplateChange={setTemplateId} />
                    </div>
                  ),
                },
                {
                  key: 'templates',
                  label: <span>{TAB_ICONS.templates} 模板库</span>,
                  children: <div className="spr-tab-body"><ArtTemplates onEdit={selectTemplate} onOpenParts={openParts} /></div>,
                },
                {
                  key: 'player',
                  label: <span>{TAB_ICONS.player} 人物合成</span>,
                  children: <div className="spr-tab-body"><PlayerComposer /></div>,
                },
                {
                  key: 'parts',
                  label: <span>{TAB_ICONS.parts} 部件换装</span>,
                  children: <div className="spr-tab-body"><PartPreview model={model} onModelChange={setModel} /></div>,
                },
                {
                  key: 'jar',
                  label: <span>{TAB_ICONS.jar} JAR 发布</span>,
                  children: <div className="spr-tab-body"><JarPublisher /></div>,
                },
                {
                  key: 'guide',
                  label: <span>{TAB_ICONS.guide} 使用说明</span>,
                  children: <div className="spr-tab-body"><SpriteGuide /></div>,
                },
              ]}
            />
          </div>
        </div>
      </div>
    </div>
  );
}

function SpriteGuide() {
  return (
    <div className="spr-guide">
      <div className="s2-panel">
        <div className="s2-panel-head"><h3>精灵在引擎里到底怎么用</h3><Tag color="gold">先看这个</Tag></div>
        <div className="s2-panel-body spr-guide-body">
          <Typography.Paragraph>
            <b>1. /ani 不是「帧动画图集」。</b>JAR 里的 <code>/ani/&lt;id&gt;</code> 是索引色 PNG + 二进制动画描述；
            描述由首字节条数 + 每条 5 字节帧记录组成，帧切分由描述决定，不能靠看图片猜网格。
          </Typography.Paragraph>
          <Typography.Paragraph>
            <b>2. sprite 索引段才是换装开关。</b>描述里的 sprite id 落在 7000 段受 <code>partCode &amp; 3</code> 控制，
            8000 段受 <code>(partCode &gt;&gt; 2) &amp; 3</code> 控制，3000 段只对 model 6/7 生效。
            <code>partCode</code> 只有 8 bit，所以最多 <b>4×4 = 16</b> 种组合。
          </Typography.Paragraph>
          <Typography.Paragraph>
            <b>3. 预览必须走服务端规则。</b>本工作台的「人物合成 / 部件换装」直接用
            <code>/art/desc.png</code>、<code>/art/actor.png</code>、<code>/art/parts</code> 渲染，
            和客户端 <code>ar.a()</code> 同源；不是把整张 PNG 当立绘贴上去。
          </Typography.Paragraph>
          <Typography.Paragraph>
            <b>4. 产出物。</b>像素编辑保存为草稿 → linter（尺寸/位深/PLTE/tRNS/越界索引）→ 导出资产包 →
            需要新角色帧时注入 JAR → 用 r13/r90 冒烟验证。地图瓦片/装饰走 HTTP，不需要重出 JAR。
          </Typography.Paragraph>
          <Alert
            type="warning"
            showIcon
            message="不要用 RGBA / 缩放 / 新透明通道"
            description="引擎按索引色解码；尺寸、位深、PLTE、tRNS 与模板不一致，或使用模板外色号，保存/导出会被门禁拦下。"
          />
        </div>
      </div>

      <div className="s2-panel">
        <div className="s2-panel-head"><h3>到底在客户端拼，还是服务端拼？</h3><span>运行时口径</span></div>
        <table className="s2-mini-table spr-runtime-table">
          <thead>
            <tr><th>资源</th><th>运行时谁拼</th><th>数据从哪来</th><th>服务端实际下发</th></tr>
          </thead>
          <tbody>
            <tr>
              <td>角色 / NPC / 怪物帧</td>
              <td><b>客户端</b> JAR 内 <code>ar.a()</code></td>
              <td><code>/ani/&lt;id&gt;</code> 索引色 PNG + 5 字节帧描述 + sprite 索引表</td>
              <td>只发选择器：<code>descId</code> / <code>bz</code> / <code>partCode</code> / <code>face</code> / 坐标</td>
            </tr>
            <tr>
              <td>地图地形 / 装饰 PNG</td>
              <td><b>客户端</b>按 r13 场景数据绘制</td>
              <td>服务端 HTTP 下发 PNG + r13 bit19/20 资源段</td>
              <td>PNG 字节 + tile/prop id；不是拼好的整张地图</td>
            </tr>
            <tr>
              <td>Studio 里的角色预览</td>
              <td><b>服务端预览服务</b>（仅给编辑器看）</td>
              <td>服务端读同一份 JAR `/ani`，复刻 <code>ar.a()</code></td>
              <td><code>/art/desc.png</code> / <code>/art/actor.png</code>，游戏客户端不请求它</td>
            </tr>
            <tr>
              <td>新像素 / 新部件段</td>
              <td><b>必须重出 JAR</b></td>
              <td>sprite 模板 → lint → 草稿 → 导出 → 注入 JAR</td>
              <td>客户端下次加载新 JAR 才生效；只改 descId/partCode 不用重出</td>
            </tr>
          </tbody>
        </table>
        <div className="s2-panel-body s2-muted">
          一句话：<b>角色帧的“拼图”在客户端 JAR 里完成；服务端只发“用哪套帧/哪个部件”的选择器。
          地图 PNG 由服务端发，但拼成场景也在客户端。Studio 的服务端渲染只是为了让你所见即协议。</b>
        </div>
      </div>

      <div className="s2-panel">
        <div className="s2-panel-head"><h3>参考的开源项目</h3><span>调研结论</span></div>
        <div className="s2-panel-body spr-refs">
          <div><a href="https://github.com/mapeditor/tiled" target="_blank" rel="noreferrer">Tiled</a><span>地形层 / 图块集 / 对象层 / Wang 自动拼贴；我们已采用 tile group + autotile + placement 的对象层模型。</span></div>
          <div><a href="https://github.com/deepnight/ldtk" target="_blank" rel="noreferrer">LDtk</a><span>实体定义与实例分离、世界/关卡层级、单项目 JSON；对应 catalogs 定义 + placements 引用。</span></div>
          <div><a href="https://github.com/LibreSprite/LibreSprite" target="_blank" rel="noreferrer">LibreSprite</a><span>索引色像素编辑、帧时间线、调色板锁定的成熟交互；我们的像素编辑器按同一约束实现。</span></div>
          <div><a href="https://github.com/piskelapp/piskel" target="_blank" rel="noreferrer">Piskel</a><span>浏览器内帧预览 / 播放 / 洋葱皮；用于人物合成与动画预览的交互参考。</span></div>
          <div><a href="https://github.com/Orama-Interactive/Pixelorama" target="_blank" rel="noreferrer">Pixelorama</a><span>图层 + 动画时间线；后续可把「部件图层」做成可拖拽的合成视图。</span></div>
          <div><a href="https://github.com/FreeTexPacker/FreeTexPacker" target="_blank" rel="noreferrer">Free Texture Packer</a><span>图集打包 / JSON 元数据；对应资源包导入后的切片与 manifest。</span></div>
          <div><a href="https://github.com/libgdx/libgdx" target="_blank" rel="noreferrer">libGDX TexturePacker</a><span>Java 生态的 atlas 输出；参考它的 region 元数据组织方式。</span></div>
          <div><a href="https://github.com/twolfson/spritesmith" target="_blank" rel="noreferrer">Spritesmith</a><span>Node 侧 sprite sheet 生成；后续做批量切片/打包的候选实现。</span></div>
        </div>
        <div className="s2-panel-body s2-muted">
          我们没有直接嵌入这些编辑器的运行时；采用的是它们验证过的数据模型与交互（定义/实例分离、地形规则、索引色约束、帧时间线），
          因为本项目的硬约束是 J2ME 的 <code>/ani</code> 描述与 8-bit partCode，通用编辑器无法直接产出可被客户端消费的格式。
        </div>
      </div>
    </div>
  );
}
