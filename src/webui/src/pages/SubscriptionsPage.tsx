import { useState, useEffect, useCallback } from 'react'
import { noAuthFetch } from '../utils/api'
import { showToast } from '../hooks/useToast'
import type { BiliSubscription, GroupInfo } from '../types'
import { IconSearch, IconRefresh, IconPlus, IconX, IconCheck, IconTrash } from '../components/icons'

const DYNAMIC_TYPES = [
    { key: 'opus', label: '图文' },
    { key: 'video', label: '视频' },
    { key: 'article', label: '专栏' },
    { key: 'live', label: '直播' },
]

export default function SubscriptionsPage() {
    const [subscriptions, setSubscriptions] = useState<BiliSubscription[]>([])
    const [groups, setGroups] = useState<GroupInfo[]>([])
    const [loading, setLoading] = useState(true)
    const [selectedGroup, setSelectedGroup] = useState<string>('all')
    const [searchQuery, setSearchQuery] = useState('')

    // Add subscription modal/form state
    const [showAddForm, setShowAddForm] = useState(false)
    const [newTargetGroup, setNewTargetGroup] = useState('')
    const [newQuery, setNewQuery] = useState('')
    const [newEnabledTypes, setNewEnabledTypes] = useState<string[]>(['opus', 'video', 'article', 'live'])
    const [submitting, setSubmitting] = useState(false)

    const fetchData = useCallback(async () => {
        setLoading(true)
        try {
            const [statusRes, groupsRes] = await Promise.all([
                noAuthFetch<{ subscriptions: BiliSubscription[] }>('/status'),
                noAuthFetch<GroupInfo[]>('/groups'),
            ])
            if (statusRes.code === 0 && statusRes.data?.subscriptions) {
                setSubscriptions(statusRes.data.subscriptions)
            }
            if (groupsRes.code === 0 && groupsRes.data) {
                setGroups(groupsRes.data)
                if (groupsRes.data.length > 0 && !newTargetGroup) {
                    setNewTargetGroup(String(groupsRes.data[0].group_id))
                }
            }
        } catch {
            showToast('获取数据失败', 'error')
        } finally {
            setLoading(false)
        }
    }, [newTargetGroup])

    useEffect(() => {
        fetchData()
    }, [fetchData])

    const handleDelete = async (groupId: string, uid: string, name: string) => {
        try {
            const res = await noAuthFetch<{ removed: boolean }>('/subscriptions/delete', {
                method: 'POST',
                body: JSON.stringify({ groupId, uid }),
            })
            if (res.code === 0 && res.data?.removed) {
                showToast(`已为群 ${groupId} 取消订阅 ${name}`, 'success')
                setSubscriptions((prev) => prev.filter((item) => !(item.groupId === groupId && item.uid === uid)))
            } else {
                showToast(res.message || '删除失败', 'error')
            }
        } catch {
            showToast('删除失败', 'error')
        }
    }

    const handleToggleType = async (sub: BiliSubscription, typeKey: string) => {
        const currentTypes = sub.enabledTypes ?? ['opus', 'video', 'article', 'live']
        const hasType = currentTypes.includes(typeKey)
        let nextTypes: string[]

        if (hasType) {
            nextTypes = currentTypes.filter((t) => t !== typeKey)
        } else {
            nextTypes = [...currentTypes, typeKey]
        }

        try {
            const res = await noAuthFetch<BiliSubscription>('/subscriptions/update-types', {
                method: 'POST',
                body: JSON.stringify({
                    groupId: sub.groupId,
                    uid: sub.uid,
                    enabledTypes: nextTypes,
                }),
            })

            if (res.code === 0) {
                setSubscriptions((prev) =>
                    prev.map((item) =>
                        item.groupId === sub.groupId && item.uid === sub.uid
                            ? { ...item, enabledTypes: nextTypes }
                            : item
                    )
                )
                showToast('已更新推送类型', 'success')
            } else {
                showToast(res.message || '更新类型失败', 'error')
            }
        } catch {
            showToast('更新类型失败', 'error')
        }
    }

    const handleAddSubscription = async (e: React.FormEvent) => {
        e.preventDefault()
        const targetGroup = newTargetGroup.trim()
        const query = newQuery.trim()

        if (!targetGroup || !query) {
            showToast('请输入目标群号和 UP 主 UID/名称', 'error')
            return
        }

        setSubmitting(true)
        try {
            const res = await noAuthFetch<BiliSubscription>('/subscriptions', {
                method: 'POST',
                body: JSON.stringify({
                    groupId: targetGroup,
                    query,
                }),
            })

            if (res.code === 0 && res.data) {
                const sub = res.data
                // If custom types selected, update them
                if (newEnabledTypes.length < 4) {
                    await noAuthFetch('/subscriptions/update-types', {
                        method: 'POST',
                        body: JSON.stringify({
                            groupId: targetGroup,
                            uid: sub.uid,
                            enabledTypes: newEnabledTypes,
                        }),
                    })
                    sub.enabledTypes = newEnabledTypes
                }

                showToast(`成功订阅 UP 主：${sub.name}`, 'success')
                setNewQuery('')
                setShowAddForm(false)
                fetchData()
            } else {
                showToast(res.message || '订阅失败', 'error')
            }
        } catch (err) {
            showToast(err instanceof Error ? err.message : '订阅失败', 'error')
        } finally {
            setSubmitting(false)
        }
    }

    const filtered = subscriptions.filter((sub) => {
        if (selectedGroup !== 'all' && sub.groupId !== selectedGroup) return false
        if (!searchQuery) return true
        const q = searchQuery.toLowerCase()
        return sub.name.toLowerCase().includes(q) || sub.uid.includes(q) || sub.groupId.includes(q)
    })

    if (loading) {
        return (
            <div className="flex items-center justify-center h-64 empty-state">
                <div className="flex flex-col items-center gap-3">
                    <div className="loading-spinner text-primary" />
                    <div className="text-gray-400 text-sm">加载订阅列表中...</div>
                </div>
            </div>
        )
    }

    return (
        <div className="space-y-6 stagger-children">
            {/* 顶栏操作区 */}
            <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 card p-4">
                <div className="flex flex-wrap items-center gap-3 w-full sm:w-auto">
                    <div className="relative flex-1 sm:w-64">
                        <IconSearch size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
                        <input
                            className="input-field pl-9 !py-1.5 text-xs"
                            placeholder="搜索 UP 主名称、UID 或群号..."
                            value={searchQuery}
                            onChange={(e) => setSearchQuery(e.target.value)}
                        />
                    </div>

                    <select
                        className="input-field cursor-pointer !w-40 !py-1.5 text-xs"
                        value={selectedGroup}
                        onChange={(e) => setSelectedGroup(e.target.value)}
                    >
                        <option value="all">全部群聊 ({subscriptions.length})</option>
                        {groups.map((g) => {
                            const count = subscriptions.filter((s) => s.groupId === String(g.group_id)).length
                            return (
                                <option key={g.group_id} value={String(g.group_id)}>
                                    {g.group_name ? `${g.group_name} (${g.group_id})` : `群 ${g.group_id}`} (${count})
                                </option>
                            )
                        })}
                    </select>
                </div>

                <div className="flex items-center gap-2">
                    <button className="btn btn-ghost text-xs py-1.5" onClick={fetchData}>
                        <IconRefresh size={14} />
                        刷新
                    </button>
                    <button className="btn btn-primary text-xs py-1.5" onClick={() => setShowAddForm(true)}>
                        <IconPlus size={14} />
                        添加订阅
                    </button>
                </div>
            </div>

            {/* 新增订阅表单卡片 */}
            {showAddForm && (
                <div className="card p-5 animate-fade-in-down border-primary/30">
                    <div className="flex items-center justify-between mb-4 border-b border-gray-100 dark:border-gray-800 pb-3">
                        <h3 className="text-sm font-semibold text-gray-900 dark:text-white flex items-center gap-2">
                            <IconPlus size={16} className="text-primary" />
                            添加新订阅
                        </h3>
                        <button
                            type="button"
                            className="text-gray-400 hover:text-gray-600 dark:hover:text-gray-200"
                            onClick={() => setShowAddForm(false)}
                        >
                            <IconX size={16} />
                        </button>
                    </div>

                    <form onSubmit={handleAddSubscription} className="space-y-4">
                        <div className="grid gap-4 sm:grid-cols-2">
                            <div>
                                <label className="text-xs font-medium text-gray-700 dark:text-gray-300 block mb-1">
                                    目标群聊
                                </label>
                                {groups.length > 0 ? (
                                    <select
                                        className="input-field text-xs cursor-pointer"
                                        value={newTargetGroup}
                                        onChange={(e) => setNewTargetGroup(e.target.value)}
                                    >
                                        {groups.map((g) => (
                                            <option key={g.group_id} value={String(g.group_id)}>
                                                {g.group_name ? `${g.group_name} (${g.group_id})` : `群 ${g.group_id}`}
                                            </option>
                                        ))}
                                    </select>
                                ) : (
                                    <input
                                        className="input-field text-xs"
                                        placeholder="输入群号..."
                                        value={newTargetGroup}
                                        onChange={(e) => setNewTargetGroup(e.target.value)}
                                    />
                                )}
                            </div>

                            <div>
                                <label className="text-xs font-medium text-gray-700 dark:text-gray-300 block mb-1">
                                    UP 主 (UID 或名称)
                                </label>
                                <input
                                    className="input-field text-xs"
                                    placeholder="例如: 335566363 或 哔哩哔哩弹幕网"
                                    value={newQuery}
                                    onChange={(e) => setNewQuery(e.target.value)}
                                />
                            </div>
                        </div>

                        <div>
                            <label className="text-xs font-medium text-gray-700 dark:text-gray-300 block mb-2">
                                允许推送的动态类型
                            </label>
                            <div className="flex items-center gap-4 flex-wrap">
                                {DYNAMIC_TYPES.map((t) => {
                                    const isChecked = newEnabledTypes.includes(t.key)
                                    return (
                                        <label
                                            key={t.key}
                                            className="flex items-center gap-2 cursor-pointer text-xs text-gray-700 dark:text-gray-300 select-none"
                                        >
                                            <input
                                                type="checkbox"
                                                checked={isChecked}
                                                onChange={(e) => {
                                                    if (e.target.checked) {
                                                        setNewEnabledTypes([...newEnabledTypes, t.key])
                                                    } else {
                                                        setNewEnabledTypes(newEnabledTypes.filter((x) => x !== t.key))
                                                    }
                                                }}
                                                className="rounded border-gray-300 dark:border-gray-600 text-primary focus:ring-primary"
                                            />
                                            <span>{t.label}</span>
                                        </label>
                                    )
                                })}
                            </div>
                        </div>

                        <div className="flex items-center justify-end gap-2 pt-2 border-t border-gray-100 dark:border-gray-800">
                            <button
                                type="button"
                                className="btn btn-ghost text-xs"
                                onClick={() => setShowAddForm(false)}
                            >
                                取消
                            </button>
                            <button type="submit" className="btn btn-primary text-xs" disabled={submitting}>
                                {submitting ? '订阅中...' : '提交订阅'}
                            </button>
                        </div>
                    </form>
                </div>
            )}

            {/* 订阅列表卡片集合 */}
            <div className="space-y-3">
                <div className="flex items-center justify-between text-xs text-gray-400 px-1">
                    <span>共订阅 {filtered.length} 条</span>
                    {selectedGroup !== 'all' && (
                        <span>当前查看群号：{selectedGroup}</span>
                    )}
                </div>

                <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                    {filtered.map((sub) => {
                        const enabledTypes = sub.enabledTypes ?? ['opus', 'video', 'article', 'live']
                        const createdDate = new Date(sub.createdAt).toLocaleDateString()
                        const groupInfo = groups.find((g) => String(g.group_id) === sub.groupId)

                        return (
                            <div
                                key={`${sub.groupId}-${sub.uid}`}
                                className="card p-4 flex flex-col justify-between hover-lift relative group overflow-hidden"
                            >
                                <div className="space-y-3">
                                    {/* UP 头部信息 */}
                                    <div className="flex items-start gap-3">
                                        {sub.face ? (
                                            <img
                                                src={sub.face}
                                                alt={sub.name}
                                                className="w-10 h-10 rounded-full object-cover border border-gray-100 dark:border-gray-700 flex-shrink-0"
                                            />
                                        ) : (
                                            <div className="w-10 h-10 rounded-full bg-brand-500/10 text-primary font-bold flex items-center justify-center flex-shrink-0 text-sm">
                                                {sub.name.slice(0, 1).toUpperCase()}
                                            </div>
                                        )}
                                        <div className="flex-1 min-w-0">
                                            <div className="font-semibold text-sm text-gray-900 dark:text-white truncate">
                                                {sub.name}
                                            </div>
                                            <div className="text-[11px] text-gray-400 flex items-center gap-2 mt-0.5">
                                                <span>UID: {sub.uid}</span>
                                                <span>•</span>
                                                <span>{createdDate} 订阅</span>
                                            </div>
                                        </div>
                                    </div>

                                    {/* 绑定的群组 */}
                                    <div className="bg-gray-50 dark:bg-gray-800/50 rounded-lg p-2 flex items-center justify-between text-xs">
                                        <span className="text-gray-500 dark:text-gray-400">推送目标群：</span>
                                        <span className="font-medium text-gray-800 dark:text-gray-200">
                                            {groupInfo?.group_name ? `${groupInfo.group_name} (${sub.groupId})` : sub.groupId}
                                        </span>
                                    </div>

                                    {/* 动态类型选框控制 */}
                                    <div>
                                        <div className="text-[11px] text-gray-400 mb-1.5">推启动态类型：</div>
                                        <div className="grid grid-cols-4 gap-1">
                                            {DYNAMIC_TYPES.map((t) => {
                                                const isEnabled = enabledTypes.includes(t.key)
                                                return (
                                                    <button
                                                        key={t.key}
                                                        type="button"
                                                        onClick={() => handleToggleType(sub, t.key)}
                                                        className={`py-1 px-1.5 text-[11px] rounded font-medium transition-all flex items-center justify-center gap-1 border ${
                                                            isEnabled
                                                                ? 'bg-primary/10 text-primary border-primary/30 dark:bg-primary/20'
                                                                : 'bg-gray-100 dark:bg-gray-800 text-gray-400 border-transparent hover:text-gray-600 dark:hover:text-gray-300'
                                                        }`}
                                                    >
                                                        {isEnabled && <IconCheck size={10} />}
                                                        {t.label}
                                                    </button>
                                                )
                                            })}
                                        </div>
                                    </div>
                                </div>

                                {/* 底部删除操作 */}
                                <div className="mt-4 pt-3 border-t border-gray-100 dark:border-gray-800 flex items-center justify-end">
                                    <button
                                        type="button"
                                        className="text-xs text-red-500 hover:text-red-600 flex items-center gap-1 px-2 py-1 rounded hover:bg-red-50 dark:hover:bg-red-950/30 transition-colors"
                                        onClick={() => handleDelete(sub.groupId, sub.uid, sub.name)}
                                    >
                                        <IconTrash size={13} />
                                        取消订阅
                                    </button>
                                </div>
                            </div>
                        )
                    })}
                </div>

                {filtered.length === 0 && (
                    <div className="card py-12 text-center empty-state">
                        <p className="text-gray-400 text-sm">
                            {searchQuery || selectedGroup !== 'all' ? '没有找到符合条件的订阅' : '暂无任何订阅，点击右上角“添加订阅”'}
                        </p>
                    </div>
                )}
            </div>
        </div>
    )
}
