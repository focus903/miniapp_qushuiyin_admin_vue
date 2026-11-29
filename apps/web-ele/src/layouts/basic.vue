<script lang="ts" setup>
import type { NotificationItem } from '@vben/layouts';

import { computed, ref, watch } from 'vue';
import { useRouter } from 'vue-router';

import { AuthenticationLoginExpiredModal } from '@vben/common-ui';
import { ElButton, ElDialog, ElMessage, ElMessageBox } from 'element-plus';
import { useWatermark } from '@vben/hooks';
import {
  BasicLayout,
  LockScreen,
  Notification,
  UserDropdown,
} from '@vben/layouts';
import { preferences, usePreferences } from '@vben/preferences';
import { useAccessStore, useUserStore } from '@vben/stores';

import { useAuthStore } from '#/store';
import { requestClient } from '#/api/request';
import { useAdminRealtime } from '#/services/admin-realtime';
import LoginForm from '#/views/_core/authentication/login.vue';

useAdminRealtime();
const notifications = ref<NotificationItem[]>([]);

const router = useRouter();
const userStore = useUserStore();
const authStore = useAuthStore();
const accessStore = useAccessStore();
const { destroyWatermark, updateWatermark } = useWatermark();
const { isDark } = usePreferences();
const showDot = computed(() =>
  notifications.value.some((item) => !item.isRead),
);
const restarting = ref(false);
const updateOpen = ref(false);
const updateDragging = ref(false);
const updateUploading = ref(false);
const updateFile = ref<File | null>(null);
const fileInput = ref<HTMLInputElement | null>(null);
const updateUploaded = ref(false);
const updatePublishing = ref(false);
const updateSize = ref('');
async function restartSystem() {
  if (restarting.value) return;
  try {
    await ElMessageBox.confirm(
      '将检查是否有运行中的任务；没有任务才会重启 Python 服务，期间 admin 后台会短暂中断。确定继续？',
      '重启系统',
      { type: 'warning', confirmButtonText: '确认重启' },
    );
  } catch {
    return;
  }
  restarting.value = true;
  try {
    await requestClient.post('/system/restart');
    ElMessage.success('服务正在重启，请稍候刷新页面');
  } catch {
    // 请求拦截器已展示后端错误（含“有任务运行中”提示），此处不重复弹窗。
  } finally {
    restarting.value = false;
  }
}

function openUpdate() {
  updateFile.value = null;
  updateUploaded.value = false;
  updateSize.value = '';
  updateDragging.value = false;
  updateOpen.value = true;
}

function formatSize(bytes: number) {
  return bytes >= 1024 * 1024
    ? `${(bytes / 1024 / 1024).toFixed(1)} MB`
    : `${(bytes / 1024).toFixed(0)} KB`;
}

function pickUpdateFile(event: Event) {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = '';
  if (file) chooseUpdateFile(file);
}

function chooseUpdateFile(file: File) {
  if (!file.name.toLowerCase().endsWith('.zip')) {
    ElMessage.error('请选择 dist.zip 压缩包');
    return;
  }
  updateFile.value = file;
  updateUploaded.value = false;
  updateSize.value = formatSize(file.size);
}

function onUpdateDrop(event: DragEvent) {
  updateDragging.value = false;
  const file = event.dataTransfer?.files?.[0];
  if (file) chooseUpdateFile(file);
}

async function uploadUpdateFile() {
  if (!updateFile.value || updateUploading.value) return;
  updateUploading.value = true;
  try {
    const form = new FormData();
    form.append('file', updateFile.value);
    const result = await requestClient.post<{ size: number }>(
      '/system/publish-upload',
      form,
      { headers: { 'Content-Type': 'multipart/form-data' } },
    );
    updateUploaded.value = true;
    updateSize.value = formatSize(result.size);
    ElMessage.success('上传成功，可以确认发布');
  } catch {
    // 请求拦截器已展示后端错误。
  } finally {
    updateUploading.value = false;
  }
}

async function publishUpdate() {
  if (updatePublishing.value) return;
  try {
    await ElMessageBox.confirm(
      '将把已上传的 dist.zip 发布为新的后台站点，期间界面会短暂中断。确定发布？',
      '确认发布',
      { type: 'warning', confirmButtonText: '确认发布' },
    );
  } catch {
    return;
  }
  updatePublishing.value = true;
  try {
    await requestClient.post('/system/publish-release');
    ElMessage.success('发布成功，请刷新页面');
    updateOpen.value = false;
  } catch {
    // 请求拦截器已展示后端错误。
  } finally {
    updatePublishing.value = false;
  }
}

const menus = computed(() => []);

const avatar = computed(() => {
  return userStore.userInfo?.avatar || preferences.app.defaultAvatar;
});

async function handleLogout() {
  await authStore.logout(false);
}

function handleNoticeClear() {
  notifications.value = [];
}

function markRead(id: number | string) {
  const item = notifications.value.find((item) => item.id === id);
  if (item) {
    item.isRead = true;
  }
}

function remove(id: number | string) {
  notifications.value = notifications.value.filter((item) => item.id !== id);
}

function handleMakeAll() {
  notifications.value.forEach((item) => (item.isRead = true));
}

const viewAll = () => {};

const handleClick = (item: NotificationItem) => {
  // 如果通知项有链接，点击时跳转
  if (item.link) {
    navigateTo(item.link, item.query, item.state);
  }
};

function navigateTo(
  link: string,
  query?: Record<string, any>,
  state?: Record<string, any>,
) {
  if (link.startsWith('http://') || link.startsWith('https://')) {
    // 外部链接，在新标签页打开
    window.open(link, '_blank');
  } else {
    // 内部路由链接，支持 query 参数和 state
    router.push({
      path: link,
      query: query || {},
      state,
    });
  }
}

watch(
  () => ({
    enable: preferences.app.watermark,
    content: preferences.app.watermarkContent,
    isDark: isDark.value,
  }),
  async ({ enable, content, isDark: isDarkValue }) => {
    if (enable) {
      const watermarkColor = isDarkValue
        ? 'rgba(255, 255, 255, 0.12)'
        : 'rgba(0, 0, 0, 0.12)';

      await updateWatermark({
        advancedStyle: {
          colorStops: [
            {
              color: watermarkColor,
              offset: 0,
            },
            {
              color: watermarkColor,
              offset: 1,
            },
          ],
          type: 'linear',
        },
        content:
          content ||
          `${userStore.userInfo?.username} - ${userStore.userInfo?.realName}`,
      });
    } else {
      destroyWatermark();
    }
  },
  {
    immediate: true,
  },
);
</script>

<template>
  <BasicLayout
    :avatar
    :text="userStore.userInfo?.realName"
    @clear-preferences-and-logout="handleLogout"
    @logout="handleLogout"
  >
    <template #header-left-1>
      <button
        v-if="accessStore.accessCodes.includes('system-info:read')"
        type="button"
        class="restart-system-btn"
        :disabled="restarting"
        :title="restarting ? '正在重启' : '检查任务后重启 Python 服务'"
        @click="restartSystem"
      >
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true">
          <path d="M20 11a8 8 0 1 0-2.3 5.7" />
          <path d="M20 4v7h-7" />
        </svg>
        重启系统
      </button>
      <button
        v-if="accessStore.accessCodes.includes('system-info:read')"
        type="button"
        class="restart-system-btn"
        title="上传后台 dist.zip 并发布"
        @click="openUpdate"
      >
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true">
          <path d="M12 3v12" />
          <path d="m7 10 5 5 5-5" />
          <path d="M4 17v3h16v-3" />
        </svg>
        更新后端界面
      </button>
    </template>
    <template #user-dropdown>
      <UserDropdown
        :avatar
        :menus
        :text="userStore.userInfo?.realName"
        description="CreatorHub 管理员"
        tag-text="管理端"
        @clear-preferences-and-logout="handleLogout"
        @logout="handleLogout"
      />
    </template>
    <template #notification>
      <Notification
        :dot="showDot"
        :notifications="notifications"
        @clear="handleNoticeClear"
        @read="(item) => item.id && markRead(item.id)"
        @remove="(item) => item.id && remove(item.id)"
        @make-all="handleMakeAll"
        @on-click="handleClick"
        @view-all="viewAll"
      />
    </template>
    <template #extra>
      <AuthenticationLoginExpiredModal
        v-model:open="accessStore.loginExpired"
        :avatar
      >
        <LoginForm />
      </AuthenticationLoginExpiredModal>
    </template>
    <template #lock-screen>
      <LockScreen :avatar @to-login="handleLogout" />
    </template>
  </BasicLayout>
  <ElDialog
    v-model="updateOpen"
    title="更新后端界面"
    width="520px"
    :close-on-click-modal="!updateUploading && !updatePublishing"
    :close-on-press-escape="!updateUploading && !updatePublishing"
  >
    <div
      class="update-dropzone"
      :class="{ dragging: updateDragging }"
      @dragover.prevent="updateDragging = true"
      @dragleave.prevent="updateDragging = false"
      @drop.prevent="onUpdateDrop"
      @click="fileInput?.click()"
    >
      <input
        ref="fileInput"
        type="file"
        accept=".zip"
        class="update-file-input"
        @change="pickUpdateFile"
      />
      <svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true">
        <path d="M12 16V4" />
        <path d="m7 9 5-5 5 5" />
        <path d="M4 16v3a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-3" />
      </svg>
      <div class="update-drop-title">拖拽 dist.zip 到此处，或点击选择文件</div>
      <div class="update-drop-hint">在本地执行 pnpm build 后，选择生成的 dist.zip</div>
    </div>
    <div v-if="updateFile" class="update-picked">
      <span class="update-file-name">{{ updateFile.name }}</span>
      <span class="update-file-size">{{ updateSize }}</span>
      <span v-if="updateUploaded" class="update-uploaded">已上传</span>
      <ElButton
        v-if="!updateUploaded"
        type="primary"
        size="small"
        :loading="updateUploading"
        @click="uploadUpdateFile"
      >
        上传
      </ElButton>
    </div>
    <template #footer>
      <ElButton
        v-if="updateUploaded"
        type="primary"
        :loading="updatePublishing"
        @click="publishUpdate"
      >
        确认发布
      </ElButton>
      <ElButton
        :disabled="updateUploading || updatePublishing"
        @click="updateOpen = false"
      >
        取消
      </ElButton>
    </template>
  </ElDialog>
</template>

<style scoped>
.restart-system-btn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 32px;
  padding: 0 10px;
  font-size: 13px;
  font-weight: 500;
  color: var(--el-text-color-primary);
  cursor: pointer;
  background: transparent;
  border: 1px solid var(--el-border-color);
  border-radius: 6px;
  white-space: nowrap;
}
.restart-system-btn:hover:not(:disabled) {
  color: var(--el-color-primary);
  border-color: var(--el-color-primary);
}
.restart-system-btn:disabled {
  cursor: wait;
  opacity: 0.6;
}
.update-dropzone {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 8px;
  min-height: 170px;
  color: var(--el-text-color-regular);
  cursor: pointer;
  background: var(--el-fill-color-lighter);
  border: 1px dashed var(--el-border-color);
  border-radius: 8px;
  transition: all 0.2s;
}
.update-dropzone:hover,
.update-dropzone.dragging {
  color: var(--el-color-primary);
  background: var(--el-color-primary-light-9);
  border-color: var(--el-color-primary);
}
.update-file-input { display: none; }
.update-drop-title { font-size: 14px; font-weight: 500; }
.update-drop-hint { font-size: 12px; opacity: 0.7; }
.update-picked {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-top: 14px;
}
.update-file-name { font-size: 13px; font-weight: 500; }
.update-file-size { font-size: 12px; opacity: 0.65; }
.update-uploaded { font-size: 12px; color: var(--el-color-success); }
</style>
