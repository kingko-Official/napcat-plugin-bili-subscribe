import type { NapCatPluginContext } from 'napcat-types/napcat-onebot/network/plugin/types';
import { pluginState } from '../core/state';
import type { BiliLoginState, BiliSubscription, PluginConfig } from '../types';
import {
    fetchLatestDynamics,
    fetchLoginState,
    generateQrCode,
    getQrSessionStatus,
    pollQrCodeStatus,
    resolvePublisher,
    searchPublishers,
} from './bilibili-api';
import { pollSubscriptions } from './subscription-service';
import { renderToPng } from './render-service';

// WebUI 通过这些 no-auth 路由直接读取和操作插件状态。
export function registerApiRoutes(ctx: NapCatPluginContext): void {
    const router = ctx.router;

    // 运行状态接口：用于仪表盘和健康检查。
    router.getNoAuth('/status', (_req, res) => {
        res.json({
            code: 0,
            data: {
                pluginName: ctx.pluginName,
                uptime: pluginState.getUptime(),
                uptimeFormatted: pluginState.getUptimeFormatted(),
                config: pluginState.config,
                stats: pluginState.stats,
                subscriptions: pluginState.subscriptions,
            },
        });
    });

    // 配置读取接口：前端配置页启动时会先拉取一次。
    router.getNoAuth('/config', (_req, res) => {
        res.json({ code: 0, data: pluginState.config });
    });

    // 登录状态接口：用于 WebUI 查看当前 Cookie 是否可用。
    router.getNoAuth('/login/status', async (_req, res) => {
        try {
            const login = await fetchLoginState();
            res.json({ code: 0, data: login });
        } catch (error) {
            res.status(500).json({ code: -1, message: String(error) });
        }
    });

    // Cookie 登录接口：先验证，再保存，避免把无效 Cookie 写进配置。
    router.postNoAuth('/login/cookie', async (req, res) => {
        try {
            const body = (req.body ?? {}) as Record<string, unknown>;
            const cookie = String(body.cookie ?? '').trim();
            if (!cookie) {
                return res.status(400).json({ code: -1, message: 'cookie is required' });
            }

            const login = await fetchLoginState(cookie);
            if (!login.loggedIn) {
                return res.status(401).json({ code: -1, message: login.message, data: login });
            }

            pluginState.updateConfig({ cookie });
            pluginState.markRequestSuccess();
            res.json({ code: 0, message: 'ok', data: { login, config: pluginState.config } });
        } catch (error) {
            res.status(500).json({ code: -1, message: String(error) });
        }
    });

    // 生成二维码：由前端轮询状态并展示图片。
    router.postNoAuth('/login/qrcode/generate', async (_req, res) => {
        try {
            const result = await generateQrCode();
            if (!result) {
                return res.status(500).json({ code: -1, message: '生成二维码失败' });
            }
            res.json({ code: 0, data: result });
        } catch (error) {
            res.status(500).json({ code: -1, message: String(error) });
        }
    });

    // 轮询二维码状态：成功后后端会自动写入 Cookie。
    router.getNoAuth('/login/qrcode/poll', async (req, res) => {
        try {
            const qrcodeKey = typeof req.query?.qrcode_key === 'string' ? req.query.qrcode_key : undefined;
            const result = await pollQrCodeStatus(qrcodeKey);
            res.json({ code: 0, data: result });
        } catch (error) {
            res.status(500).json({ code: -1, message: String(error) });
        }
    });

    // 二维码会话状态：用于前端判断是否需要刷新二维码。
    router.getNoAuth('/login/qrcode/session', (_req, res) => {
        res.json({ code: 0, data: getQrSessionStatus() });
    });

    // 配置写入接口：由 WebUI 表单提交后调用。
    router.postNoAuth('/config', (req, res) => {
        try {
            pluginState.updateConfig((req.body ?? {}) as Partial<PluginConfig>);
            res.json({ code: 0, message: 'ok' });
        } catch (error) {
            res.status(500).json({ code: -1, message: String(error) });
        }
    });

    // 预览渲染接口：用于 WebUI 实时预览图片卡片样式。
    router.postNoAuth('/render-preview', async (req, res) => {
        try {
            const body = (req.body ?? {}) as Record<string, unknown>;
            const previewConfig = (body.config ?? {}) as Partial<PluginConfig>;

            // 临时应用预览配置进行渲染，渲染完后恢复
            const originalConfig = { ...pluginState.config };
            Object.assign(pluginState.config, previewConfig);

            try {
                const mockPayload = {
                    uid: "11017",
                    authorName: "哔哩哔哩弹幕网",
                    avatarUrl: "https://i0.hdslb.com/bfs/face/34c5b30a9d0c9d0ebd2f24f530006d35ae6f9659.jpg",
                    badge: "动态",
                    title: "这是一条测试动态标题",
                    text: "欢迎使用 BiliSub 订阅插件！\n这是一条用于预览图片卡片样式的测试动态。你可以在这里调整背景颜色、文字颜色、主题颜色、边框渐变、字体大小以及卡片宽度等样式，并实时预览效果。\n祝你使用愉快！(｡･ω･｡)",
                    timestamp: Math.floor(Date.now() / 1000),
                    images: [
                        "https://i0.hdslb.com/bfs/archive/8d8b2a2a6b2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a.jpg"
                    ],
                    url: "https://t.bilibili.com/1234567890",
                    ipLocation: "北京"
                };

                const pngBuffer = await renderToPng(mockPayload);
                const base64 = `data:image/png;base64,${pngBuffer.toString('base64')}`;
                res.json({ code: 0, data: base64 });
            } finally {
                // 恢复原配置
                pluginState.config = originalConfig;
            }
        } catch (error) {
            res.status(500).json({ code: -1, message: String(error) });
        }
    });

    // 订阅列表接口：可按群过滤，也可直接取全量。
    router.getNoAuth('/subscriptions', (req, res) => {
        const groupId = typeof req.query?.groupId === 'string' ? req.query.groupId : undefined;
        const data = groupId
            ? pluginState.subscriptions.filter((item) => item.groupId === groupId)
            : pluginState.subscriptions;
        res.json({ code: 0, data });
    });

    // 新增订阅：先解析 UP 主，再记录最新动态作为游标。
    router.postNoAuth('/subscriptions', async (req, res) => {
        try {
            const body = (req.body ?? {}) as Record<string, unknown>;
            const groupId = String(body.groupId ?? '').trim();
            const query = String(body.uid ?? body.query ?? '').trim();
            if (!groupId || !query) {
                return res.status(400).json({ code: -1, message: 'groupId and uid/query are required' });
            }

            const publisher = await resolvePublisher(query);
            if (!publisher) {
                return res.status(404).json({ code: -1, message: 'publisher not found' });
            }

            // 检查是否已经订阅，避免重复订阅重置游标
            const existing = pluginState.subscriptions.find((item) => item.groupId === groupId && item.uid === publisher.uid);
            if (existing) {
                return res.json({ code: 0, message: 'already subscribed', data: existing });
            }

            const dynamics = await fetchLatestDynamics(publisher.uid).catch(() => []);
            const latest = dynamics[0];
            const sub: BiliSubscription = {
                groupId,
                uid: publisher.uid,
                name: publisher.name,
                face: publisher.face,
                createdAt: Date.now(),
                lastDynamicId: latest?.id,
                lastDynamicTimestamp: latest?.timestamp,
            };
            pluginState.upsertSubscription(sub);
            res.json({ code: 0, data: sub });
        } catch (error) {
            pluginState.markRequestFailure(error);
            res.status(500).json({ code: -1, message: String(error) });
        }
    });

    // 删除订阅：按群号 + UID 精确移除。
    router.postNoAuth('/subscriptions/delete', (req, res) => {
        const body = (req.body ?? {}) as Record<string, unknown>;
        const groupId = String(body.groupId ?? '').trim();
        const uid = String(body.uid ?? '').trim();
        if (!groupId || !uid) {
            return res.status(400).json({ code: -1, message: 'groupId and uid are required' });
        }
        const removed = pluginState.removeSubscription(groupId, uid);
        res.json({ code: 0, data: { removed } });
    });

    // 更新订阅的推送类型（图文、视频、专栏、直播）
    router.postNoAuth('/subscriptions/update-types', (req, res) => {
        const body = (req.body ?? {}) as Record<string, unknown>;
        const groupId = String(body.groupId ?? '').trim();
        const uid = String(body.uid ?? '').trim();
        const enabledTypes = Array.isArray(body.enabledTypes)
            ? body.enabledTypes.map((t) => String(t))
            : undefined;

        if (!groupId || !uid) {
            return res.status(400).json({ code: -1, message: 'groupId and uid are required' });
        }

        const sub = pluginState.subscriptions.find((item) => item.groupId === groupId && item.uid === uid);
        if (!sub) {
            return res.status(404).json({ code: -1, message: 'subscription not found' });
        }

        sub.enabledTypes = enabledTypes;
        pluginState.saveSubscriptions();
        res.json({ code: 0, data: sub });
    });

    // 手动触发轮询，方便 UI 上立即验证效果。
    router.postNoAuth('/poll', async (_req, res) => {
        try {
            await pollSubscriptions(ctx, true);
            res.json({ code: 0, message: 'ok' });
        } catch (error) {
            res.status(500).json({ code: -1, message: String(error) });
        }
    });

    // 搜索接口：用于 WebUI 内搜索 B站 UP 主。
    router.getNoAuth('/search', async (req, res) => {
        try {
            const query = String(req.query?.q ?? '').trim();
            if (!query) return res.json({ code: 0, data: [] });
            const data = await searchPublishers(query, 10);
            res.json({ code: 0, data });
        } catch (error) {
            res.status(500).json({ code: -1, message: String(error) });
        }
    });

    // 群列表接口：附带每个群的启用状态和当前订阅数。
    router.getNoAuth('/groups', async (_req, res) => {
        try {
            const groups = await pluginState.callApi<Array<{
                group_id: number;
                group_name: string;
                member_count: number;
                max_member_count: number;
            }>>('get_group_list', {});

            res.json({
                code: 0,
                data: (groups || []).map((group) => {
                    const groupId = String(group.group_id);
                    return {
                        ...group,
                        enabled: pluginState.isGroupEnabled(groupId),
                        subscriptionCount: pluginState.subscriptions.filter((item) => item.groupId === groupId).length,
                    };
                }),
            });
        } catch (error) {
            res.status(500).json({ code: -1, message: String(error) });
        }
    });

    // 单群配置接口：当前只暴露启用/禁用开关。
    router.postNoAuth('/groups/:id/config', (req, res) => {
        const groupId = req.params?.id;
        if (!groupId) return res.status(400).json({ code: -1, message: 'missing group id' });
        const body = (req.body ?? {}) as Record<string, unknown>;
        pluginState.updateGroupConfig(groupId, { enabled: Boolean(body.enabled) });
        res.json({ code: 0, message: 'ok' });
    });
}
