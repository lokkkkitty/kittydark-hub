# 🎀 KittyDark Hub

暗黑甜酷风 Hello Kitty 主题个人导航站。纯静态（HTML + CSS + 原生 JS），数据与鉴权由 Supabase 提供（已开启 RLS）。

## 📁 文件树

```
kittydark-hub/
├── index.html        主页面 + 隐藏的登录弹窗 / 后台抽屉容器 + 原创 Kitty SVG
├── css/
│   └── style.css     全部样式；暗黑甜酷 / 奶油日间两套 :root CSS 变量
├── js/
│   ├── config.js     Supabase 公开连接配置 + 默认兜底数据（演示书签、语录、预置音频、默认天气城市）
│   ├── app.js        工具函数、Toast、弹层、数据加载、门面/分类/书签渲染、搜索、主题、访客上报、粒子特效、Kitty 彩蛋与暗门
│   ├── widgets.js    时钟、IP 天气、倒数日、每日好运签、白噪音/轻音乐播放器
│   └── admin.js      Supabase Auth 登录、访客看板（Chart.js）、全模块增删改查
└── README.md
```

脚本使用经典 `<script defer>` 按顺序加载：`supabase-js → chart.js → config.js → app.js → widgets.js → admin.js`。
**可直接双击 `index.html` 本地预览**，也可原样推送到 GitHub Pages。

## 🚀 部署到 GitHub Pages

1. 把整个目录推到仓库根目录（或 `/docs`）。
2. 仓库 **Settings → Pages** → Source 选 `Deploy from a branch`，分支选 `main`，目录选 `/ (root)`。
3. 在 Supabase **Authentication → URL Configuration** 中把 Pages 域名加入 Site URL / Redirect URLs（密码登录本身不依赖它，但建议填写）。

## 🗝️ 隐藏后台入口

前台没有任何可见的后台入口。**3 秒内连续点击右下角 Kitty 头上的蝴蝶结（`#kittyBow`）5 次** → 弹出登录框；已登录则直接打开后台抽屉。
点击 Kitty 身体（`#kittyBody`）= 爱心/蝴蝶结撒花 + 随机夸夸语录。

## 🛡️ 本项目依赖的 RLS 权限（供核对）

| 表 / 函数 | anon（访客） | authenticated（管理员） |
|---|---|---|
| site_settings / categories / bookmarks / countdowns / quotes | SELECT | SELECT / INSERT / UPDATE / DELETE |
| audios | SELECT（至少 `is_active = true`） | SELECT 全部 / INSERT / UPDATE / DELETE |
| visit_logs | INSERT | SELECT（看板统计） |
| `increment_bookmark_click(target_id uuid)` | EXECUTE（建议 `security definer`） | EXECUTE |

> 写操作均附带 `.select()` 校验影响行数：若 RLS 静默拒绝（0 行），后台会提示“权限不足”，不会误报成功。

## 🎨 给 Muse 的 UI 精修提示

- **改配色**：只改 `css/style.css` 顶部的 `:root[data-theme="dark"]` / `:root[data-theme="light"]` 变量即可全局生效（图表颜色也会读取 `--pink` / `--violet` / `--text-2` / `--chart-grid`）。
- **改 Kitty 形象**：`index.html` 中 `#kittySvg`；务必保留 `#kittyBody` 与 `#kittyBow` 两个 ID（JS 依赖它们）。
- **图标兜底**：书签图标按 `icon_url → 站点 /favicon.ico → Google Favicon 服务 → 黑粉蝴蝶结 SVG` 顺序降级，每级 4.5 秒超时，绝不裂图。
- **天气**：`ipwho.is → geojs.io → ipapi.co` 依次定位，再请求 Open-Meteo；全部失败回落 `config.js` 中的 `weatherFallback`，结果缓存 30 分钟。
- **预置音频**：4 种白噪音由 Web Audio API 本地实时生成（零网络依赖），另有 2 首 SoundHelix 外链轻音乐。
- **本地存储键**：`kd_theme`、`kd_engine`、`kd_visitor_hash`、`kd_fortune_v1`、`kd_volume`、`kd_weather_v1`、`kd_cache_v1`。

## ⚠️ 安全约定

- 前端只放 Publishable（anon）Key，**严禁**写入 service_role / Secret Key 或管理员密码。
- 所有数据库文本均经 `esc()` 转义后再渲染；链接经 `normalizeLink()` / `safeUrl()` 过滤 `javascript:` 等危险协议。

---

本站为非营利性个人学习与同好分享项目，Hello Kitty 相关形象版权归三丽鸥（Sanrio）所有，如有侵权请联系删除。

## 🌐 线上地址与保活

- GitHub Pages：https://antoni62622739304847484040-commits.github.io/kittydark-hub/
- 防休眠：`.github/workflows/keep-alive.yml` 每 5 天（cron `0 8 */5 * *`，UTC 08:00）自动只读 ping 一次 Supabase，也可在 Actions 页面手动 `Run workflow`。

## ⚠️ 访客读不到数据时（anon 授权）

若浏览器控制台 / REST 返回 `42501 permission denied for table ...`，说明 RLS 策略之外还缺表级授权。在 Supabase SQL Editor 执行（只给访客只读，不涉及 Secret Key）：

```sql
grant select on public.site_settings, public.categories, public.bookmarks,
  public.countdowns, public.quotes, public.audios to anon;
grant insert on public.visit_logs to anon;
```

执行后访客即可读取前台数据（仍受已有 RLS 策略约束）。
