import type { NapCatPluginContext, PluginConfigSchema } from 'napcat-types/napcat-onebot/network/plugin/types';
import type { PluginConfig } from './types';

// 默认配置尽量贴近可直接运行的安全值，避免首次启动就进入高频请求。
export const DEFAULT_CONFIG: PluginConfig = {
    enabled: true,
    debug: false,
    commandPrefix: '#bili',
    cooldownSeconds: 10,
    pollingIntervalSeconds: 60,
    requestIntervalSeconds: 0.8,
    replayWindowMinutes: 0,
    liveDetectionEnabled: true,
    liveStatusBatchSize: 30,
    maxDynamicPerPoll: 5,
    maxPushPerPoll: 20,
    shortUrlResolveTimeoutSeconds: 3,
    requestBlockCooldownMinutes: 30,
    dynamicMessageIncludeTitle: true,
    dynamicMessageIncludeContent: true,
    dynamicMessageIncludeType: true,
    dynamicMessageIncludeLink: true,
    dynamicMessageIncludeImage: true,
    cookie: '',
    userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126 Safari/537.36',
    renderAsImage: false,
    imageCardBackgroundColor: '#ffffff',
    imageCardTextColor: '#2e2e30',
    imageCardThemeColor: '#fb7299',
    imageCardOuterColor: '#e0f2fe,#fbcfe8',
    imageCardWidth: 800,
    imageCardFontSize: 20,
    imageCardInfoFontSize: 14,
    imageCardMaxImages: 9,
    imageCardShowAvatar: true,
    imageCardShowUid: true,
    imageCardInfoFont: 'system-ui, sans-serif',
    imageCardContentFont: 'system-ui, sans-serif',
    groupConfigs: {},
};

// 配置 Schema 由 NapCat 配置构建器生成，WebUI 会直接消费这些字段。
export function buildConfigSchema(ctx: NapCatPluginContext): PluginConfigSchema {
    return ctx.NapCatConfig.combine(
        // 顶部说明块，让用户先理解这个插件解决什么问题。
        ctx.NapCatConfig.html(`
            <div style="padding:16px;background:#fb7299;border-radius:10px;color:white;margin-bottom:16px;">
                <h3 style="margin:0 0 6px 0;font-size:18px;">BiliSub</h3>
                <p style="margin:0;font-size:13px;opacity:.9;">Bilibili UP dynamic and live subscription for NapCat.</p>
            </div>
        `),
        ctx.NapCatConfig.boolean('enabled', '启用插件', true, '关闭后不处理命令，也不执行轮询。', true),
        ctx.NapCatConfig.boolean('debug', '调试日志', false, '输出更详细的请求和轮询日志。', true),
        ctx.NapCatConfig.text('commandPrefix', '命令前缀', '/bili', '默认命令前缀，例如 /bili sub 123456。', true),
        ctx.NapCatConfig.number('cooldownSeconds', '命令冷却（秒）', 10, '同一群同一命令的冷却时间，0 表示不限制。', true),
        ctx.NapCatConfig.number('pollingIntervalSeconds', '轮询间隔（秒）', 60, '多久检查一次新动态和直播状态。建议不要低于 30 秒。', true),
        ctx.NapCatConfig.number('requestIntervalSeconds', '接口请求间隔（秒）', 0.8, '连续请求 Bilibili 接口之间的等待时间，用于降低风控概率。', true),
        ctx.NapCatConfig.number('replayWindowMinutes', '启动补发窗口（分钟）', 0, '0 表示启动时只记录当前位置，不补发旧动态。', true),
        ctx.NapCatConfig.boolean('liveDetectionEnabled', '直播检测', true, '推送开播和下播提醒。', true),
        ctx.NapCatConfig.number('liveStatusBatchSize', '直播批量查询数量', 30, '一次最多查询多少个 UP 主直播状态。', true),
        ctx.NapCatConfig.number('maxDynamicPerPoll', '单 UP 单轮动态上限', 5, '每轮每个 UP 最多推送多少条新动态。', true),
        ctx.NapCatConfig.number('maxPushPerPoll', '单轮总推送上限', 20, '一次轮询最多推送多少条消息，避免补发过多。', true),
        ctx.NapCatConfig.number('shortUrlResolveTimeoutSeconds', '短链解析超时（秒）', 3, '解析 b23.tv 等短链接的超时时间。', true),
        ctx.NapCatConfig.number('requestBlockCooldownMinutes', '风控暂停时长（分钟）', 30, '检测到风控或登录失效后暂停轮询多久。', true),
        ctx.NapCatConfig.boolean('dynamicMessageIncludeTitle', '动态消息包含标题', true, '推送动态时附带标题。', true),
        ctx.NapCatConfig.boolean('dynamicMessageIncludeContent', '动态消息包含内容', true, '推送动态时附带正文内容。', true),
        ctx.NapCatConfig.boolean('dynamicMessageIncludeType', '动态消息包含类型', true, '推送动态时附带类型说明。', true),
        ctx.NapCatConfig.boolean('dynamicMessageIncludeLink', '动态消息包含链接', true, '推送动态时附带动态链接。', true),
        ctx.NapCatConfig.boolean('dynamicMessageIncludeImage', '动态消息包含图片', true, '推送动态时附带首图或封面图。', true),
        ctx.NapCatConfig.text('cookie', 'Bilibili Cookie', '', '可选。填写后用于访问动态、直播 and 搜索接口。', true),
        ctx.NapCatConfig.text('userAgent', 'User-Agent', DEFAULT_CONFIG.userAgent, '请求 Bilibili 接口时使用的 User-Agent。', true),
        ctx.NapCatConfig.boolean('renderAsImage', '图片模式推送', false, '开启后动态更新将渲染为图片卡片发送，关闭则使用纯文本。', true),
        ctx.NapCatConfig.text('imageCardBackgroundColor', '图片背景颜色', '#ffffff', '图片卡片的背景颜色，支持十六进制颜色值。', true),
        ctx.NapCatConfig.text('imageCardTextColor', '图片文字颜色', '#2e2e30', '图片卡片的文字颜色，支持十六进制颜色值。', true),
        ctx.NapCatConfig.text('imageCardThemeColor', '图片主题颜色', '#fb7299', '图片卡片的主题颜色（如徽章、链接等），支持十六进制颜色值。', true),
        ctx.NapCatConfig.text('imageCardOuterColor', '图片边框颜色', '#e0f2fe,#fbcfe8', '图片卡片的外边框颜色，支持逗号分隔的渐变色（如 #e0f2fe,#fbcfe8）。', true),
        ctx.NapCatConfig.number('imageCardWidth', '图片卡片宽度', 800, '图片卡片的宽度（像素），建议 600-1000。', true),
        ctx.NapCatConfig.number('imageCardFontSize', '图片字体大小', 20, '图片卡片正文字体大小（像素），建议 16-24。', true),
        ctx.NapCatConfig.number('imageCardInfoFontSize', '用户信息字体大小', 14, '图片卡片头部和底部用户信息的字体大小（像素），建议 12-18。', true),
        ctx.NapCatConfig.number('imageCardMaxImages', '图片最大展示数', 9, '图片卡片内最多展示的动态图片数量，0 表示不展示。', true),
        ctx.NapCatConfig.boolean('imageCardShowAvatar', '图片显示头像', true, '是否在图片卡片中显示 UP 主头像。', true),
        ctx.NapCatConfig.boolean('imageCardShowUid', '图片显示 UID', true, '是否在图片卡片中显示 UP 主 UID。', true),
        ctx.NapCatConfig.text('imageCardInfoFont', '信息部分字体', 'system-ui, sans-serif', '图片卡片头部/底部信息部分的字体名称或字体族。', true),
        ctx.NapCatConfig.text('imageCardContentFont', '正文部分字体', 'system-ui, sans-serif', '图片卡片正文/标题部分的字体名称或字体族。', true),
    );
}
