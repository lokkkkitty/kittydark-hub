/*!
 * KittyDark Hub · config.js
 * 仅存放：Supabase 公开连接配置（Publishable / anon key，受 RLS 保护） + 默认兜底数据
 * ⚠️ 严禁在任何前端文件中写入管理员密码或 service_role / Secret 密钥！
 */

window.APP_CONFIG = {
  SUPABASE_URL: "https://tvttwvskijcgzelpwxwi.supabase.co",
  SUPABASE_ANON_KEY: "sb_publishable_eFEw6s0t850tw68_00DpiA_Tsw6vw7-"
};

/**
 * 默认兜底数据：
 * - 云端无法连接（离线 / CDN 加载失败 / 接口超时）时使用；
 * - 云端连接正常但表为空时，书签区展示空状态，不会混入演示数据；
 * - quotes 为空时 Kitty 使用这里的内置语录；
 * - presetAudios 永远与数据库 audios 合并展示。
 */
window.APP_DEFAULTS = {
  settings: {
    id: 1,
    site_name: "KittyDark Hub",
    slogan: "暗黑甜酷 · 只收藏让心跳加速的小宇宙",
    avatar_url: "",
    favicon_url: "",
    announcement: "",
    announcement_enabled: false
  },

  categories: [
    { id: "demo-cat-1", name: "日常常用", icon: "🎀", sort_order: 10 },
    { id: "demo-cat-2", name: "灵感设计", icon: "🖤", sort_order: 20 },
    { id: "demo-cat-3", name: "影音追番", icon: "🎧", sort_order: 30 },
    { id: "demo-cat-4", name: "效率工具", icon: "✨", sort_order: 40 }
  ],

  bookmarks: [
    { id: "demo-bm-1", category_id: "demo-cat-1", title: "哔哩哔哩", url: "https://www.bilibili.com", description: "干杯 (゜-゜)つロ 追番看片的快乐老家", icon_url: "", sort_order: 10, click_count: 0 },
    { id: "demo-bm-2", category_id: "demo-cat-1", title: "小红书", url: "https://www.xiaohongshu.com", description: "标记我的甜酷生活", icon_url: "", sort_order: 20, click_count: 0 },
    { id: "demo-bm-3", category_id: "demo-cat-1", title: "微博", url: "https://weibo.com", description: "随时随地吃瓜冲浪", icon_url: "", sort_order: 30, click_count: 0 },
    { id: "demo-bm-4", category_id: "demo-cat-1", title: "知乎", url: "https://www.zhihu.com", description: "有问题，就会有答案", icon_url: "", sort_order: 40, click_count: 0 },
    { id: "demo-bm-5", category_id: "demo-cat-2", title: "Pinterest", url: "https://www.pinterest.com", description: "无限灵感瀑布流", icon_url: "", sort_order: 10, click_count: 0 },
    { id: "demo-bm-6", category_id: "demo-cat-2", title: "Dribbble", url: "https://dribbble.com", description: "顶级设计师作品集", icon_url: "", sort_order: 20, click_count: 0 },
    { id: "demo-bm-7", category_id: "demo-cat-2", title: "Behance", url: "https://www.behance.net", description: "创意项目展示平台", icon_url: "", sort_order: 30, click_count: 0 },
    { id: "demo-bm-8", category_id: "demo-cat-2", title: "花瓣网", url: "https://huaban.com", description: "收集喜欢的美好图片", icon_url: "", sort_order: 40, click_count: 0 },
    { id: "demo-bm-9", category_id: "demo-cat-2", title: "Figma", url: "https://www.figma.com", description: "在线协作设计工具", icon_url: "", sort_order: 50, click_count: 0 },
    { id: "demo-bm-10", category_id: "demo-cat-3", title: "网易云音乐", url: "https://music.163.com", description: "听见好时光", icon_url: "", sort_order: 10, click_count: 0 },
    { id: "demo-bm-11", category_id: "demo-cat-3", title: "YouTube", url: "https://www.youtube.com", description: "全世界的视频宇宙", icon_url: "", sort_order: 20, click_count: 0 },
    { id: "demo-bm-12", category_id: "demo-cat-3", title: "Spotify", url: "https://open.spotify.com", description: "专属你的音乐电台", icon_url: "", sort_order: 30, click_count: 0 },
    { id: "demo-bm-13", category_id: "demo-cat-4", title: "GitHub", url: "https://github.com", description: "全球最大的代码托管社区", icon_url: "", sort_order: 10, click_count: 0 },
    { id: "demo-bm-14", category_id: "demo-cat-4", title: "Notion", url: "https://www.notion.so", description: "笔记 · 知识库 · 待办一站式", icon_url: "", sort_order: 20, click_count: 0 },
    { id: "demo-bm-15", category_id: "demo-cat-4", title: "DeepL 翻译", url: "https://www.deepl.com/translator", description: "又准又优雅的翻译", icon_url: "", sort_order: 30, click_count: 0 },
    { id: "demo-bm-16", category_id: "demo-cat-4", title: "TinyPNG", url: "https://tinypng.com", description: "图片无损压缩小熊猫", icon_url: "", sort_order: 40, click_count: 0 }
  ],

  quotes: [
    "你今天也是闪闪发光的甜酷本酷！🎀",
    "可爱是天生的，酷是自己选的 🖤",
    "别怕，喵会一直在右下角陪着你～",
    "今天的你，比蝴蝶结还要精致。",
    "累了就抱抱自己，你已经超棒了 ✨",
    "粉色是温柔，黑色是底气，你两样都有。",
    "世界那么吵，你只要负责可爱就好。",
    "喵喵认证：你是本站最靓的崽！",
    "小小的进步，也值得撒一把爱心 💗",
    "保持甜度，也保持锋芒。",
    "今天也请对自己温柔一点点。",
    "你的笑容，是午夜里最亮的霓虹灯。"
  ],

  /**
   * 预置音频：
   * kind = "noise" → 由 Web Audio API 在本地实时生成，零网络依赖，永不失效；
   * kind = "url"   → 外链音频（SoundHelix 公开示例曲目，长期稳定可用）。
   */
  presetAudios: [
    { id: "preset-pink", title: "细雨呢喃 · 粉红噪音", kind: "noise", noise: "pink" },
    { id: "preset-waves", title: "午夜海浪 · 潮汐呼吸", kind: "noise", noise: "waves" },
    { id: "preset-brown", title: "深眠绒毯 · 棕噪音", kind: "noise", noise: "brown" },
    { id: "preset-white", title: "专注结界 · 白噪音", kind: "noise", noise: "white" },
    { id: "preset-helix-1", title: "Neon Drift · 轻电子", kind: "url", audio_url: "https://www.soundhelix.com/examples/mp3/SoundHelix-Song-1.mp3" },
    { id: "preset-helix-8", title: "Starry Walk · 夜行轻音", kind: "url", audio_url: "https://www.soundhelix.com/examples/mp3/SoundHelix-Song-8.mp3" }
  ],

  /* IP 定位失败时的默认天气城市 */
  weatherFallback: { city: "上海", latitude: 31.2304, longitude: 121.4737 }
};
