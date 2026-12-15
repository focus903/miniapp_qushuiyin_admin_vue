<script setup lang="ts">
import type { TableInstance } from 'element-plus';

import { computed, onMounted, ref, watch } from 'vue';

import { Page } from '@vben/common-ui';
import { useAccessStore } from '@vben/stores';

import {
  ElAlert,
  ElButton,
  ElCard,
  ElDatePicker,
  ElDialog,
  ElInput,
  ElInputNumber,
  ElMessage,
  ElMessageBox,
  ElOption,
  ElOptionGroup,
  ElPagination,
  ElSelect,
  ElTable,
  ElTableColumn,
  ElTabPane,
  ElTabs,
  ElTag,
} from 'element-plus';

import { requestClient } from '#/api/request';

interface ErrorEntry {
  id: string;
  created: number;
  request_id: string;
  source: string;
  method: string;
  path: string;
  status: number;
  exception_type: string;
  message: string;
  traceback?: string;
  task_id: string;
  node: string;
  level?: string;
  openid?: null | string;
  admin_user?: null | string;
  request_context?: null | {
    request_url?: string;
    user_id?: null | string;
    admin_user?: null | string;
    admin_id?: null | string;
    platform?: string;
    duration_ms?: number;
    stage?: string;
    body?: unknown;
    query?: unknown;
    order_id?: string;
    payment_env?: number;
  };
}
interface Health {
  directory: string;
  retentionDays: number;
  databaseFailures: number;
  fileFailures: number;
  queueDrops: number;
  fileOnly: number;
  pending: number;
  suppressed?: number;
}
interface FileEntry {
  name: string;
  size: number;
  mtime: number;
  active: boolean;
}
interface FileContent {
  name: string;
  items: ErrorEntry[];
  limit: number;
  truncated: boolean;
}
const access = useAccessStore();
const canDelete = computed(() =>
  access.accessCodes.includes('error-logs:delete'),
);
const table = ref<TableInstance>();
const checkedIds = ref<string[]>([]);
const deleting = ref(false);
const detailId = ref('');
const rows = ref<ErrorEntry[]>([]);
const total = ref(0);
const page = ref(1);
const keyword = ref('');
const openid = ref('');
const path = ref('');
// 路径下拉的数据源：后端按最近 7 天真实数据聚合，避免手记接口字符串。
const pathOptions = ref<{ count: number; path: string; source: string }[]>([]);
const status = ref<number>();
const level = ref('');const dates = ref<[Date, Date]>();
const busy = ref(false);
const error = ref('');
const health = ref<Health>();
const selected = ref<ErrorEntry>();
const dialog = ref(false);
const detailBusy = ref(false);
const detailError = ref('');
const activeTab = ref('database');
const files = ref<FileEntry[]>([]);
const fileTable = ref<TableInstance>();
const checkedFiles = ref<string[]>([]);
const filesDeleting = ref(false);
const filesBusy = ref(false);
const fileError = ref('');
const fileDialog = ref(false);
const fileDetail = ref<FileContent>();
const currentFileRow = ref<FileEntry>();
const fileDetailBusy = ref(false);
const fileDetailError = ref('');
const fileKeyword = ref('');
const fileLimit = ref(200);
let generation = 0;
let detailGeneration = 0;
let fileGeneration = 0;
const filteredFiles = computed(() => {
  const keyword = fileKeyword.value.trim().toLowerCase();
  return keyword
    ? files.value.filter((item) => item.name.toLowerCase().includes(keyword))
    : files.value;
});
function clearFileSelection() {
  checkedFiles.value = [];
  fileTable.value?.clearSelection();
}
function fileSelectionChanged(entries: FileEntry[]) {
  checkedFiles.value = entries.map((item) => item.name);
}
const canSelectFile = (row: FileEntry) =>
  !row.active && !filesBusy.value && !filesDeleting.value;
const degraded = computed(
  () =>
    health.value &&
    (health.value.databaseFailures ||
      health.value.fileFailures ||
      health.value.queueDrops),
);
const formattedTime = (value: number) =>
  new Date(value * 1000).toLocaleString();
const filtered = computed(() =>
  Boolean(
    keyword.value ||
      openid.value ||
      path.value ||
      status.value !== undefined ||
      level.value ||
      dates.value?.[0],
  ),
);
const stages: Record<string, string> = {
  request_validation: '请求参数校验',
  share_link_validation: '分享链接校验',
  benefit_check: '权益检查',
  parse_and_output: '平台解析及媒体输出',
  parse_and_transcribe: '链接解析及音频转文字',
  transcript_record: '文案记录保存',
  parse_request: '解析请求',
  request_context_unavailable: '请求上下文采集失败',
  payment_query: '微信支付查单',
  admin_parse_test: '后台测试解析',
};
function clearSelection() {
  checkedIds.value = [];
  table.value?.clearSelection();
}
function selectionChanged(entries: ErrorEntry[]) {
  checkedIds.value = entries.map((entry) => entry.id);
}
const canSelect = () => !busy.value && !deleting.value;
watch([page, keyword, openid, path, status, level, dates], clearSelection, {
  deep: true,
  flush: 'sync',
});
async function deleteLogs(values: string[]) {
  if (!canDelete.value || deleting.value || busy.value) return;
  const ids = [...new Set(values)];
  if (ids.length === 0) return;
  deleting.value = true;
  try {
    try {
      await ElMessageBox.confirm(
        `确定删除选中的 ${ids.length} 条错误日志？数据库记录删除后无法恢复，本地日志文件仍按保留规则清理。`,
        '删除错误日志',
        {
          type: 'warning',
          confirmButtonText: '确认删除',
          cancelButtonText: '取消',
        },
      );
    } catch {
      return;
    }
    const result =
      ids.length === 1
        ? await requestClient.delete<{ deleted: number; requested: number }>(
            `/system/error-logs/${ids[0]}`,
          )
        : await requestClient.post<{ deleted: number; requested: number }>(
            '/system/error-logs/delete',
            { ids },
          );
    if (ids.includes(detailId.value)) {
      detailGeneration++;
      dialog.value = false;
      selected.value = undefined;
      detailBusy.value = false;
    }
    clearSelection();
    ElMessage.success(`已删除 ${result.deleted} 条日志`);
    await load();
  } catch (error) {
    ElMessage.error(
      error instanceof Error ? error.message : '删除失败，请稍后重试',
    );
  } finally {
    deleting.value = false;
  }
}
async function clearLogs() {
  if (!canDelete.value || deleting.value || busy.value) return;
  const scoped = filtered.value;
  deleting.value = true;
  try {
    try {
      await ElMessageBox.confirm(
        scoped
          ? `将按当前筛选条件删除全部错误日志，数据库记录删除后无法恢复；本地日志文件仍按保留规则自动清理。`
          : `将删除数据库中的全部错误日志，删除后无法恢复；本地日志文件仍按保留规则自动清理。`,
        scoped ? '清空筛选结果' : '清空全部错误日志',
        {
          type: 'warning',
          confirmButtonText: '确认删除',
          cancelButtonText: '取消',
        },
      );
    } catch {
      return;
    }
    const result = await requestClient.post<{
      deleted: number;
    }>('/system/error-logs/clear', {
      confirm: true,
      keyword: keyword.value || '',
      openid: openid.value || '',
      path: path.value || '',
      status: status.value ?? null,
      level: level.value || null,
      start: dates.value?.[0]
        ? Math.floor(dates.value[0].getTime() / 1000)
        : null,
      end: dates.value?.[1] ? Math.floor(dates.value[1].getTime() / 1000) : null,
    });
    if (dialog.value) {
      detailGeneration++;
      dialog.value = false;
      selected.value = undefined;
      detailBusy.value = false;
    }
    clearSelection();
    page.value = 1;
    ElMessage.success(
      result.deleted > 0 ? `已删除 ${result.deleted} 条日志` : '没有可删除的日志',
    );
    await load();
  } catch (error) {
    ElMessage.error(
      error instanceof Error ? error.message : '删除失败，请稍后重试',
    );
  } finally {
    deleting.value = false;
  }
}
const PATH_SOURCE_LABELS: Record<string, string> = {
  http: '接口请求',
  parse: '解析失败',
  task: '后台任务',
};
const pathGroups = computed(() => {
  const groups: { items: typeof pathOptions.value; label: string }[] = [];
  for (const [source, label] of Object.entries(PATH_SOURCE_LABELS)) {
    const items = pathOptions.value.filter((item) => item.source === source);
    if (items.length > 0) groups.push({ label, items });
  }
  const rest = pathOptions.value.filter(
    (item) => !(item.source in PATH_SOURCE_LABELS),
  );
  if (rest.length > 0) groups.push({ label: '其他', items: rest });
  return groups;
});

async function loadPaths() {
  try {
    const result = await requestClient.get<{
      items: { count: number; path: string; source: string }[];
    }>('/system/error-logs/paths', { params: { days: 7 } });
    pathOptions.value = result.items ?? [];
  } catch {
    // 下拉数据源失败不影响列表本身：allow-create 让用户仍能手输路径。
    pathOptions.value = [];
  }
}

async function load() {
  clearSelection();
  const current = ++generation;
  busy.value = true;
  error.value = '';
  try {
    const result = await requestClient.get<{
      items: ErrorEntry[];
      total: number;
      health: Health | null;
    }>('/system/error-logs', {
      params: {
        page: page.value,
        page_size: 20,
        keyword: keyword.value,
        openid: openid.value,
        path: path.value,
        status: status.value ?? undefined,
        level: level.value || undefined,
        start: dates.value?.[0]
          ? Math.floor(dates.value[0].getTime() / 1000)
          : undefined,
        end: dates.value?.[1]
          ? Math.floor(dates.value[1].getTime() / 1000)
          : undefined,
      },
    });
    if (current !== generation) return;
    const lastPage = Math.max(1, Math.ceil(result.total / 20));
    if (page.value > lastPage) {
      page.value = lastPage;
      await load();
      return;
    }
    rows.value = result.items;
    total.value = result.total;
    health.value = result.health ?? undefined;
  } catch (caughtError) {
    if (current !== generation) return;
    error.value =
      caughtError instanceof Error
        ? caughtError.message
        : '读取错误日志失败，请检查数据库连接及迁移。';
    rows.value = [];
    total.value = 0;
  } finally {
    if (current === generation) busy.value = false;
  }
}
function search() {
  page.value = 1;
  load();
}
function reset() {
  keyword.value = '';
  openid.value = '';
  path.value = '';
  status.value = undefined;
  level.value = '';
  dates.value = undefined;
  search();
}
async function details(row: ErrorEntry) {
  const current = ++detailGeneration;
  detailId.value = row.id;
  selected.value = undefined;
  dialog.value = true;
  detailBusy.value = true;
  detailError.value = '';
  try {
    const result = await requestClient.get<ErrorEntry>(
      `/system/error-logs/${row.id}`,
    );
    if (current === detailGeneration) selected.value = result;
  } catch (error) {
    if (current === detailGeneration)
      detailError.value =
        error instanceof Error ? error.message : '详情读取失败';
  } finally {
    if (current === detailGeneration) detailBusy.value = false;
  }
}
async function copyText(value: string) {
  try {
    await navigator.clipboard.writeText(value);
    ElMessage.success('已复制');
  } catch {
    ElMessage.warning('复制失败，请手动选择详情文字复制');
  }
}
function requestParameters(entry: ErrorEntry) {
  const ctx = entry.request_context;
  if (!ctx) return '{}';
  const hasQuery = ctx.query !== null && ctx.query !== undefined;
  const hasBody = ctx.body !== null && ctx.body !== undefined;
  if (hasQuery && hasBody)
    return JSON.stringify({ query: ctx.query, body: ctx.body }, null, 2);
  if (hasBody) return JSON.stringify(ctx.body, null, 2);
  if (hasQuery) return JSON.stringify(ctx.query, null, 2);
  return '{}';
}
async function copy() {
  if (!selected.value) return;
  try {
    await navigator.clipboard.writeText(
      JSON.stringify(selected.value, null, 2),
    );
    ElMessage.success('已复制脱敏日志');
  } catch {
    ElMessage.warning('复制失败，请手动选择详情文字复制');
  }
}
const formattedSize = (value: number) => {
  if (value < 1024) return `${value} B`;
  if (value < 1024 * 1024) return `${(value / 1024).toFixed(1)} KB`;
  return `${(value / 1024 / 1024).toFixed(1)} MB`;
};
async function loadFiles() {
  clearFileSelection();
  const current = ++fileGeneration;
  filesBusy.value = true;
  fileError.value = '';
  try {
    const result = await requestClient.get<{
      directory: string;
      items: FileEntry[];
    }>('/system/error-logs/files');
    if (current !== fileGeneration) return;
    files.value = result.items;
    if (health.value) health.value.directory = result.directory;
  } catch (caughtError) {
    if (current !== fileGeneration) return;
    fileError.value =
      caughtError instanceof Error
        ? caughtError.message
        : '读取文件日志列表失败。';
    files.value = [];
  } finally {
    if (current === fileGeneration) filesBusy.value = false;
  }
}
async function openFile(row: FileEntry) {
  const current = ++detailGeneration;
  currentFileRow.value = row;
  fileDetail.value = undefined;
  fileDialog.value = true;
  fileDetailBusy.value = true;
  fileDetailError.value = '';
  try {
    const result = await requestClient.get<FileContent>(
      `/system/error-logs/files/${encodeURIComponent(row.name)}`,
      { params: { limit: fileLimit.value } },
    );
    if (current === detailGeneration) fileDetail.value = result;
  } catch (caughtError) {
    if (current === detailGeneration)
      fileDetailError.value =
        caughtError instanceof Error ? caughtError.message : '文件内容读取失败';
  } finally {
    if (current === detailGeneration) fileDetailBusy.value = false;
  }
}
async function deleteFile(row: FileEntry) {
  if (!canDelete.value || row.active || filesBusy.value) return;
  try {
    await ElMessageBox.confirm(
      `确定删除日志文件 ${row.name}？删除后无法恢复，正在写入的文件不可删除。`,
      '删除文件错误日志',
      {
        type: 'warning',
        confirmButtonText: '确认删除',
        cancelButtonText: '取消',
      },
    );
  } catch {
    return;
  }
  filesBusy.value = true;
  try {
    await requestClient.delete(
      `/system/error-logs/files/${encodeURIComponent(row.name)}`,
    );
    if (fileDialog.value && fileDetail.value?.name === row.name) {
      detailGeneration++;
      fileDialog.value = false;
      fileDetail.value = undefined;
    }
    ElMessage.success('已删除日志文件');
    await loadFiles();
  } catch (caughtError) {
    ElMessage.error(
      caughtError instanceof Error ? caughtError.message : '删除失败，请稍后重试',
    );
  } finally {
    filesBusy.value = false;
  }
}
async function deleteSelectedFiles() {
  if (!canDelete.value || filesDeleting.value || filesBusy.value) return;
  const names = [...new Set(checkedFiles.value)];
  if (!names.length) return;
  try {
    await ElMessageBox.confirm(
      `确定删除选中的 ${names.length} 个日志文件？删除后无法恢复，正在写入的文件会自动跳过。`,
      '批量删除文件错误日志',
      {
        type: 'warning',
        confirmButtonText: '确认删除',
        cancelButtonText: '取消',
      },
    );
  } catch {
    return;
  }
  filesDeleting.value = true;
  try {
    const result = await requestClient.post<{
      deleted: number;
      skipped: number;
    }>('/system/error-logs/files/delete', { names });
    closeDeletedFileDialog(names);
    ElMessage.success(
      `已删除 ${result.deleted} 个日志文件${result.skipped ? `，跳过 ${result.skipped} 个` : ''}`,
    );
    await loadFiles();
  } catch (caughtError) {
    ElMessage.error(
      caughtError instanceof Error ? caughtError.message : '删除失败，请稍后重试',
    );
  } finally {
    filesDeleting.value = false;
  }
}
async function clearAllFiles() {
  if (!canDelete.value || filesDeleting.value || filesBusy.value) return;
  try {
    await ElMessageBox.confirm(
      '将删除当前节点所有已归档的错误日志文件，正在写入的文件保留。删除后无法恢复。',
      '清空文件错误日志',
      {
        type: 'warning',
        confirmButtonText: '确认删除',
        cancelButtonText: '取消',
      },
    );
  } catch {
    return;
  }
  filesDeleting.value = true;
  try {
    const result = await requestClient.post<{
      deleted: number;
    }>('/system/error-logs/files/clear', { confirm: true });
    closeDeletedFileDialog(files.value.map((item) => item.name));
    ElMessage.success(
      result.deleted > 0 ? `已删除 ${result.deleted} 个日志文件` : '没有可删除的日志文件',
    );
    await loadFiles();
  } catch (caughtError) {
    ElMessage.error(
      caughtError instanceof Error ? caughtError.message : '删除失败，请稍后重试',
    );
  } finally {
    filesDeleting.value = false;
  }
}
function closeDeletedFileDialog(names: string[]) {
  if (fileDialog.value && fileDetail.value && names.includes(fileDetail.value.name)) {
    detailGeneration++;
    fileDialog.value = false;
    fileDetail.value = undefined;
  }
}
async function copyFileContent() {
  if (!fileDetail.value) return;
  try {
    await navigator.clipboard.writeText(
      fileDetail.value.items.map((item) => JSON.stringify(item)).join('\n'),
    );
    ElMessage.success('已复制文件内容');
  } catch {
    ElMessage.warning('复制失败，请手动选择内容复制');
  }
}
watch(fileKeyword, clearFileSelection);
watch(activeTab, (value) => {
  if (value === 'files' && !files.value.length && !fileError.value) loadFiles();
});
onMounted(() => {
  load();
  loadPaths();
});
</script>

<template>
  <Page title="错误日志">
    <ElAlert
      title="记录解析接口的 422、HTTP 500～599 和后台任务异常，默认保留30天。解析失败详情包含脱敏请求完整地址和参数；令牌、Cookie、密码等隐藏，超长内容截断。"
      type="info"
      :closable="false"
      class="mb-4"
    />
    <ElTabs v-model="activeTab">
      <ElTabPane label="数据库日志" name="database">
    <ElAlert
      v-if="error"
      :title="error"
      type="error"
      show-icon
      :closable="false"
      class="mb-4"
    />
    <ElAlert
      v-if="degraded"
      :title="`当前进程累计：数据库写入/清理失败 ${health?.databaseFailures} 次，文件操作失败 ${health?.fileFailures} 次，入库队列溢出 ${health?.queueDrops} 条。数据库列表可能不完整，请检查文件日志。`"
      type="warning"
      :closable="false"
      class="mb-4"
    />
    <ElCard>
      <div class="filters">
        <ElInput
          v-model="keyword"
          placeholder="错误原因 / 异常类型 / 请求或任务编号"
          clearable
          aria-label="关键词"
          @keyup.enter="search"
        />
        <ElInput
          v-model="openid"
          placeholder="OpenID"
          clearable
          aria-label="OpenID"
          @keyup.enter="search"
        />
        <ElSelect
          v-model="path"
          placeholder="接口路径或任务类型"
          clearable
          filterable
          allow-create
          default-first-option
          :reserve-keyword="false"
          aria-label="接口路径"
          class="path-select"
          @change="search"
        >
          <ElOptionGroup
            v-for="group in pathGroups"
            :key="group.label"
            :label="group.label"
          >
            <ElOption
              v-for="item in group.items"
              :key="`${item.source}:${item.path}`"
              :label="item.path"
              :value="item.path"
            >
              <span class="path-option">
                <span class="path-name">{{ item.path }}</span>
                <span class="path-count">{{
                  item.count > 0 ? `${item.count} 条` : '无记录'
                }}</span>
              </span>
            </ElOption>
          </ElOptionGroup>
        </ElSelect>
        <ElInputNumber
          v-model="status"
          :min="400"
          :max="599"
          :precision="0"
          :controls="false"
          placeholder="422 / 500"
          aria-label="状态码"
        />
        <ElSelect
          v-model="level"
          placeholder="全部级别"
          clearable
          aria-label="日志级别"
          @change="search"
        >
          <ElOption label="通知（NOTICE）" value="NOTICE" />
          <ElOption label="警告（WARNING）" value="WARNING" />
          <ElOption label="错误（ERROR）" value="ERROR" />
        </ElSelect>
        <ElDatePicker
          v-model="dates"
          type="datetimerange"
          start-placeholder="开始时间"
          end-placeholder="结束时间"
        />
        <ElButton type="primary" :loading="busy" @click="search">查询</ElButton>
        <ElButton @click="reset">重置</ElButton>
        <ElButton :disabled="busy" @click="load">刷新</ElButton>
      </div>
      <div v-if="canDelete" class="delete-toolbar">
        <ElButton
          type="danger"
          :disabled="busy || deleting || !checkedIds.length"
          :loading="deleting"
          @click="deleteLogs(checkedIds)"
        >
          批量删除
        </ElButton>
        <ElButton
          type="danger"
          plain
          :disabled="busy || deleting || total === 0"
          :loading="deleting"
          @click="clearLogs"
        >
          {{ filtered ? '删除筛选结果' : '全部删除' }}
        </ElButton>
        <span>已选择 {{ checkedIds.length }} 条</span>
      </div>
      <ElTable
        ref="table"
        v-loading="busy"
        :data="rows"
        row-key="id"
        empty-text="暂无符合条件的错误日志"
        @selection-change="selectionChanged"
      >
        <ElTableColumn
          v-if="canDelete"
          type="selection"
          width="48"
          :selectable="canSelect"
        />
        <ElTableColumn label="发生时间" width="180">
          <template #default="{ row }">
            {{ formattedTime(row.created) }}
          </template>
        </ElTableColumn>
        <ElTableColumn label="状态" width="90">
          <template #default="{ row }">
            <ElTag
              :type="
                row.level === 'NOTICE'
                  ? 'success'
                  : row.level === 'WARNING'
                    ? 'warning'
                    : 'danger'
              "
            >
              {{ row.status }}
            </ElTag>
          </template>
        </ElTableColumn>
        <ElTableColumn label="级别" width="105">
          <template #default="{ row }">
            <ElTag
              :type="
                (row.level || 'ERROR') === 'NOTICE'
                  ? 'info'
                  : (row.level || 'ERROR') === 'WARNING'
                    ? 'warning'
                    : 'danger'
              "
              size="small"
              effect="light"
            >
              {{ row.level || 'ERROR' }}
            </ElTag>
          </template>
        </ElTableColumn>
        <ElTableColumn label="来源" width="100">
          <template #default="{ row }">
            {{
              row.source === 'parse'
                ? '解析失败'
                : row.source === 'task'
                  ? '后台任务'
                  : row.source === 'cache'
                    ? '缓存降级'
                    : row.method
            }}
          </template>
        </ElTableColumn>
        <ElTableColumn prop="openid" label="OpenID" min-width="220">
          <template #default="{ row }">
            <div class="message-cell">
              <span class="message-text" :title="row.openid || ''">{{
                row.openid || '—'
              }}</span><ElButton
                v-if="row.openid"
                link
                type="primary"
                @click.stop="copyText(row.openid)"
              >
                复制
              </ElButton>
            </div>
          </template>
        </ElTableColumn>
        <ElTableColumn label="操作管理员" min-width="150">
          <template #default="{ row }">
            <div class="message-cell">
              <span class="message-text" :title="row.admin_user || ''">{{
                row.admin_user || '—'
              }}</span><ElButton
                v-if="row.admin_user"
                link
                type="primary"
                @click.stop="copyText(row.admin_user)"
              >
                复制
              </ElButton>
            </div>
          </template>
        </ElTableColumn>
        <ElTableColumn
          prop="path"
          label="接口 / 任务"
          min-width="180"
          show-overflow-tooltip
        />
        <ElTableColumn prop="message" label="错误原因" min-width="240">
          <template #default="{ row }">
            <div class="message-cell">
              <span class="message-text" :title="row.message">{{
                row.message || '—'
              }}</span><ElButton
                v-if="row.message"
                link
                type="primary"
                @click.stop="copyText(row.message)"
              >
                复制
              </ElButton>
            </div>
          </template>
        </ElTableColumn>
        <ElTableColumn
          prop="exception_type"
          label="异常类型"
          width="160"
          show-overflow-tooltip
        />
        <ElTableColumn label="操作" :width="canDelete ? 130 : 80" fixed="right">
          <template #default="{ row }">
            <ElButton link type="primary" @click="details(row as ErrorEntry)">
              详情
</ElButton><ElButton
              v-if="canDelete"
              link
              type="danger"
              :disabled="busy || deleting"
              @click="deleteLogs([row.id])"
            >
              删除
            </ElButton>
          </template>
        </ElTableColumn>
      </ElTable>
      <ElPagination
        v-model:current-page="page"
        :total="total"
        :page-size="20"
        layout="total, prev, pager, next, jumper"
        class="mt-4"
        @current-change="load"
      />
      <p v-if="health" class="storage-hint">
        当前节点文件目录：{{ health.directory }} · 保留
        {{ health.retentionDays }} 天 · 待入库 {{ health.pending }} 条 ·
        维护期间仅写文件 {{ health.fileOnly }} 条 · 重复抑制
        {{ health.suppressed ?? 0 }} 条
      </p>
    </ElCard>
      </ElTabPane>
      <ElTabPane label="文件错误日志" name="files">
        <ElAlert
          v-if="fileError"
          :title="fileError"
          type="error"
          show-icon
          :closable="false"
          class="mb-4"
        />
        <ElCard>
          <div class="filters">
            <ElInput
              v-model="fileKeyword"
              placeholder="按文件名筛选"
              clearable
              aria-label="文件名筛选"
            />
            <ElSelect
              v-model="fileLimit"
              aria-label="读取行数"
              @change="fileDialog && currentFileRow && openFile(currentFileRow)"
            >
              <ElOption label="读取最近 100 行" :value="100" />
              <ElOption label="读取最近 200 行" :value="200" />
              <ElOption label="读取最近 500 行" :value="500" />
              <ElOption label="读取最近 1000 行" :value="1000" />
            </ElSelect>
            <ElButton
              v-if="fileDialog && currentFileRow"
              :loading="fileDetailBusy"
              @click="openFile(currentFileRow)"
            >
              重载内容
            </ElButton>
            <ElButton :loading="filesBusy" @click="loadFiles">刷新</ElButton>
          </div>
          <div v-if="canDelete" class="delete-toolbar">
            <ElButton
              type="danger"
              :disabled="filesBusy || filesDeleting || !checkedFiles.length"
              :loading="filesDeleting"
              @click="deleteSelectedFiles"
            >
              批量删除
            </ElButton>
            <ElButton
              type="danger"
              plain
              :disabled="filesBusy || filesDeleting || files.length === 0"
              :loading="filesDeleting"
              @click="clearAllFiles"
            >
              全部删除
            </ElButton>
            <span>已选择 {{ checkedFiles.length }} 个文件</span>
          </div>
          <ElTable
            ref="fileTable"
            v-loading="filesBusy"
            :data="filteredFiles"
            row-key="name"
            empty-text="暂无日志文件"
            @selection-change="fileSelectionChanged"
          >
            <ElTableColumn
              v-if="canDelete"
              type="selection"
              width="48"
              :selectable="canSelectFile"
            />
            <ElTableColumn prop="name" label="文件名" min-width="280" show-overflow-tooltip />
            <ElTableColumn label="状态" width="110">
              <template #default="{ row }">
                <ElTag :type="row.active ? 'success' : 'info'">
                  {{ row.active ? '写入中' : '已归档' }}
                </ElTag>
              </template>
            </ElTableColumn>
            <ElTableColumn label="大小" width="120">
              <template #default="{ row }">{{ formattedSize(row.size) }}</template>
            </ElTableColumn>
            <ElTableColumn label="修改时间" width="180">
              <template #default="{ row }">{{ formattedTime(row.mtime) }}</template>
            </ElTableColumn>
            <ElTableColumn label="操作" :width="canDelete ? 160 : 80" fixed="right">
              <template #default="{ row }">
                <ElButton link type="primary" @click="openFile(row as FileEntry)">
                  查看
                </ElButton><ElButton
                  v-if="canDelete"
                  link
                  type="danger"
                  :disabled="row.active || filesBusy"
                  @click="deleteFile(row as FileEntry)"
                >
                  删除
                </ElButton>
              </template>
            </ElTableColumn>
          </ElTable>
          <p class="storage-hint">
            仅展示符合命名规则的日志文件，默认读取文件末尾 200 行；写入中的文件不可删除，文件超期由系统按保留天数自动清理。
          </p>
        </ElCard>
      </ElTabPane>
    </ElTabs>
    <ElDialog v-model="dialog" title="错误详情" width="min(900px, 94vw)">
      <div v-loading="detailBusy" class="detail-content">
        <ElAlert
          v-if="detailError"
          :title="detailError"
          type="error"
          :closable="false"
        />
        <template v-if="selected">
          <p>
            时间：{{ formattedTime(selected.created) }} · 状态：{{
              selected.status
            }}
          </p>
          <p>请求编号：{{ selected.request_id }}</p>
          <p>接口 / 任务：{{ selected.method }} {{ selected.path }}</p>
          <p v-if="selected.task_id">任务编号：{{ selected.task_id }}</p>
          <p>节点：{{ selected.node }}</p>
          <p>异常类型：{{ selected.exception_type || '未提供异常对象' }}</p>
          <div v-if="selected.message" class="detail-heading">
            <h3>错误结果</h3>
            <ElButton link type="primary" @click="copyText(selected.message)">
              复制结果
            </ElButton>
          </div>
          <pre v-if="selected.message">{{ selected.message }}</pre>
          <template v-if="selected.request_context">
            <div class="detail-heading">
              <h3>请求完整地址（已脱敏）</h3>
              <ElButton
                v-if="selected.request_context.request_url"
                link
                type="primary"
                @click="copyText(selected.request_context.request_url)"
              >
                复制地址
              </ElButton>
            </div>
            <pre>{{ selected.request_context.request_url || '未记录' }}</pre>
            <p v-if="selected.request_context.stage === 'payment_query'">
              用户 openid：{{ selected.request_context.user_id || '未取得' }}
            </p>
            <p v-else-if="selected.request_context.admin_user">
              操作管理员：{{ selected.request_context.admin_user }}
            </p>
            <p v-else>
              平台：{{ selected.request_context.platform || '未识别' }} · 用户
              ID：{{ selected.request_context.user_id || '未取得' }} · 耗时：{{
                selected.request_context.duration_ms ?? '未知'
              }}
              ms
            </p>
            <p v-if="selected.request_context.order_id">
              订单号：{{ selected.request_context.order_id }} · 支付环境：{{
                selected.request_context.payment_env === 0
                  ? '现网'
                  : selected.request_context.payment_env === 1
                    ? '沙箱'
                    : '未取得'
              }}
            </p>
            <p>
              失败阶段：{{
                stages[selected.request_context.stage || ''] ||
                selected.request_context.stage ||
                '未知'
              }}
            </p>
            <div class="detail-heading">
              <h3>请求参数（已脱敏）</h3>
              <ElButton
                v-if="
                  selected.request_context.body != null ||
                  selected.request_context.query != null
                "
                link
                type="primary"
                @click="copyText(requestParameters(selected))"
              >
                复制参数
              </ElButton>
            </div>
            <pre>{{ requestParameters(selected) }}</pre>
          </template>
          <div class="detail-heading">
            <h3>异常堆栈</h3>
            <ElButton
              v-if="selected.traceback"
              link
              type="primary"
              @click="copyText(selected.traceback)"
            >
              复制堆栈
            </ElButton>
          </div>
          <pre>{{ selected.traceback || '该响应未附带异常堆栈。' }}</pre>
        </template>
      </div>
      <template #footer>
        <ElButton :disabled="!selected || detailBusy" @click="copy">
          复制脱敏日志
</ElButton><ElButton @click="dialog = false">关闭</ElButton>
      </template>
    </ElDialog>
    <ElDialog
      v-model="fileDialog"
      :title="`文件内容：${fileDetail?.name || ''}`"
      width="min(1000px, 96vw)"
    >
      <div v-loading="fileDetailBusy" class="detail-content">
        <ElAlert
          v-if="fileDetailError"
          :title="fileDetailError"
          type="error"
          :closable="false"
        />
        <p v-if="fileDetail?.truncated" class="file-hint">
          仅展示文件末尾 {{ fileDetail.limit }} 行，更早内容可登录服务器查看。
        </p>
        <div
          v-for="(item, index) in fileDetail?.items || []"
          :key="index"
          class="file-entry"
        >
          <div class="detail-heading">
            <h3>#{{ index + 1 }} · {{ formattedTime(item.created) }} · {{ item.level || 'ERROR' }}</h3>
          </div>
          <p v-if="item.path">接口 / 任务：{{ item.method }} {{ item.path }}</p>
          <p v-if="item.message" class="file-message">{{ item.message }}</p>
          <pre v-if="item.traceback">{{ item.traceback }}</pre>
          <pre v-else>{{ JSON.stringify(item, null, 2) }}</pre>
        </div>
        <p v-if="fileDetail && !fileDetail.items.length" class="file-hint">
          该文件暂无可展示内容。
        </p>
      </div>
      <template #footer>
        <ElButton :disabled="!fileDetail?.items?.length" @click="copyFileContent">
          复制文件内容
        </ElButton>
        <ElButton @click="fileDialog = false">关闭</ElButton>
      </template>
    </ElDialog>
  </Page>
</template>

<style scoped>
.delete-toolbar {
  display: flex;
  gap: 12px;
  align-items: center;
  margin-bottom: 12px;
}

.filters {
  display: flex;
  flex-wrap: wrap;
  gap: 12px;
  margin-bottom: 16px;
}

.filters > :deep(.el-input) {
  width: 260px;
}

.filters > :deep(.el-select) {
  width: 190px;
}

.filters > :deep(.el-select.path-select) {
  width: 320px;
}

.path-option {
  display: flex;
  gap: 12px;
  align-items: center;
  justify-content: space-between;
  width: 100%;
}

.path-name {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.path-count {
  flex-shrink: 0;
  font-size: 12px;
  color: var(--el-text-color-secondary);
}

.filters > :deep(.el-input-number) {
  width: 130px;
}

.filters > :deep(.el-date-editor) {
  max-width: 100%;
}

.message-cell {
  display: flex;
  gap: 8px;
  align-items: center;
  min-width: 0;
}

.message-text {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.message-cell .el-button {
  flex-shrink: 0;
}

.storage-hint {
  margin-top: 16px;
  font-size: 12px;
  color: var(--el-text-color-secondary);
  overflow-wrap: anywhere;
}

.detail-content {
  min-height: 100px;
  overflow-wrap: anywhere;
}

.detail-content p {
  margin-bottom: 8px;
}

.detail-content h3 {
  margin: 16px 0 8px;
  font-weight: 600;
}

.detail-heading {
  display: flex;
  gap: 12px;
  align-items: center;
  justify-content: space-between;
  margin: 16px 0 8px;
}

.detail-heading h3 {
  margin: 0;
}

.detail-content pre {
  max-height: 420px;
  padding: 12px;
  overflow: auto;
  overflow-wrap: anywhere;
  white-space: pre-wrap;
  background: var(--el-fill-color-light);
  border-radius: 6px;
}

.file-hint {
  font-size: 12px;
  color: var(--el-text-color-secondary);
}

.file-entry {
  padding-bottom: 12px;
  margin-bottom: 12px;
  border-bottom: 1px solid var(--el-border-color-lighter);
}

.file-entry:last-child {
  border-bottom: none;
}

.file-message {
  font-weight: 600;
  overflow-wrap: anywhere;
}
</style>
