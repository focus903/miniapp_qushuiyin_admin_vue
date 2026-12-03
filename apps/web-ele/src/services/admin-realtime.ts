import { onUnmounted, readonly, ref, watch } from 'vue';
import { useAppConfig } from '@vben/hooks';
import { useAccessStore } from '@vben/stores';
import { requestClient } from '#/api/request';
import { AdminSocket, adminSocketUrl, type ConnectionStatus } from './admin-socket';

const state = ref<ConnectionStatus>('disconnected');
const listeners = new Set<(event: string) => void>();
// 页面按需订阅事件：同一事件多页面订阅时只在最后一个退订后才停。
const eventCounts = new Map<string, number>();
let client: AdminSocket | undefined;
export const adminRealtimeState = readonly(state);

function syncEvents() {
  client?.setEvents([...eventCounts.keys()]);
}
/** 声明订阅一组事件，返回退订函数；未连接时先记录，连接就绪后自动补发。 */
export function requestAdminEvents(events: string[]) {
  for (const event of events) eventCounts.set(event, (eventCounts.get(event) || 0) + 1);
  syncEvents();
  return () => {
    for (const event of events) {
      const left = (eventCounts.get(event) || 0) - 1;
      if (left <= 0) eventCounts.delete(event); else eventCounts.set(event, left);
    }
    syncEvents();
  };
}
export function subscribeAdminEvents(listener: (event: string) => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
/** 仅在后台主布局调用；页面订阅消息而不创建连接。 */
export function useAdminRealtime() {
  const access = useAccessStore();
  const { apiURL } = useAppConfig(import.meta.env, import.meta.env.PROD);
  const current = new AdminSocket({
    url: () => adminSocketUrl(apiURL, window.location.origin),
    token: () => access.accessToken,
    verify: async () => {
      // 只验证会话，避免旧请求覆盖切换账户后的权限。
      await requestClient.get<string[]>('/auth/codes');
    },
    status: (value) => { state.value = value; },
    event: (event) => { for (const listener of [...listeners]) listener(event); },
  });
  client = current;
  // 布局晚于页面挂载时，把此前已声明的订阅灌入新建连接。
  current.setEvents([...eventCounts.keys()]);
  const unwatch = watch(() => access.accessToken, (token) => {
    current.stop();
    if (token) current.start();
  }, { immediate: true, flush: 'sync' });
  onUnmounted(() => { unwatch(); current.stop(); if (client === current) client = undefined; eventCounts.clear(); });
}
