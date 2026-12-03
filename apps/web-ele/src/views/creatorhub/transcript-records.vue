<script setup lang="ts">
import {
  computed,
  onActivated,
  onDeactivated,
  onMounted,
  onUnmounted,
  ref,
  watch,
} from 'vue';

import { useRoute } from 'vue-router';

import { usePersistedTab } from '#/utils/persisted-tab';
import {
  clearListFilterState,
  loadListFilterState,
  saveListFilterState,
} from '#/utils/list-filter-state';

import { Page } from '@vben/common-ui';
import { useAccessStore } from '@vben/stores';

import {
  ElAlert,
  ElAvatar,
  ElButton,
  ElCard,
  ElDescriptions,
  ElDescriptionsItem,
  ElDialog,
  ElInput,
  ElOption,
  ElPagination,
  ElSelect,
  ElTable,
  ElTableColumn,
  ElTabPane,
  ElTabs,
  ElTag,
} from 'element-plus';

import { requestClient } from '#/api/request';
import AppDatePicker from '#/components/app-date-picker.vue';
import CopyValue from '#/components/copy-value.vue';
import { useBusinessRecordDeletion } from '#/utils/business-record-deletion';

import BusinessVideoPreview from './business-video-preview.vue';

type Row = {
  id: number | string;
  openid: string;
  nickname?: string;
  avatar_url?: string;
  source: string;
  status?: string;
  error?: string;
  created: number;
  updated?: number;
  finished?: number;
  text?: string;
  share_text?: string;
  platform?: string;
};
type Result = { items: Row[]; total: number };
const access = useAccessStore();
const allowed = computed(() => access.accessCodes.includes('transcripts:read'));
const route = useRoute();
const kind = usePersistedTab('transcript-records', 'transcripts');
const page = ref(1);
const size = ref(20);
const total = ref(0);
const busy = ref(false);
const error = ref('');
const rows = ref<Row[]>([]);
const openid = ref('');
const source = ref('');
const status = ref('');
const platform = ref('');
const dates = ref<[Date, Date] | null>(null);
type TranscriptListState = {
  openid: string;
  source: string;
  platform: string;
  status: string;
  dates: [Date, Date] | null;
  page: number;
};
function transcriptStateKey(name: string) {
  return `transcript-records:${name}`;
}
function transcriptDateRange(value: unknown): [Date, Date] | null {
  return Array.isArray(value) &&
    value.length === 2 &&
    value[0] instanceof Date &&
    value[1] instanceof Date
    ? [new Date(value[0].getTime()), new Date(value[1].getTime())]
    : null;
}
function captureTranscriptState(name = kind.value) {
  saveListFilterState(transcriptStateKey(name), {
    openid: openid.value,
    source: source.value,
    platform: platform.value,
    status: status.value,
    dates: dates.value,
    page: page.value,
  });
}
function restoreTranscriptState(name = kind.value) {
  const saved = loadListFilterState<TranscriptListState>(
    transcriptStateKey(name),
  );
  openid.value = saved?.openid ?? '';
  source.value = saved?.source ?? '';
  platform.value = saved?.platform ?? '';
  status.value = saved?.status ?? '';
  dates.value = transcriptDateRange(saved?.dates);
  page.value = saved?.page ?? 1;
}
/** 从用户列表「功能统计」跳转过来时，URL 查询参数优先于已保存状态。 */
function applyStatsRouteQuery() {
  const fromStats =
    typeof route.query.openid === 'string' ||
    typeof route.query.source === 'string';
  if (!fromStats) return;
  if (typeof route.query.openid === 'string')
    openid.value = route.query.openid;
  const sourceQuery = route.query.source;
  if (
    typeof sourceQuery === 'string' &&
    ['url', 'upload'].includes(sourceQuery)
  )
    source.value = sourceQuery;
  applyStatsDateRange();
}
/** 功能统计跳转带来的时间范围写入列表日期筛选。 */
function applyStatsDateRange() {
  const start = Number(route.query.start);
  const end = Number(route.query.end);
  if (!Number.isFinite(start) || !Number.isFinite(end)) return;
  if (!start && !end) {
    dates.value = null;
    return;
  }
  dates.value = [
    new Date((start || 0) * 1000),
    new Date((end || Math.floor(Date.now() / 1000)) * 1000),
  ];
}
function statsSourceQuery(): string {
  const sourceQuery = route.query.source;
  return typeof sourceQuery === 'string' &&
    ['url', 'upload'].includes(sourceQuery)
    ? sourceQuery
    : '';
}
/** 跳转进入或 URL 查询变化时：必要时切到「提取结果」tab，应用筛选并刷新。 */
function loadFromRoute() {
  const sourceQuery = statsSourceQuery();
  if (sourceQuery && kind.value !== 'transcripts') {
    // watch(kind) 会负责 restore + apply + load。
    kind.value = 'transcripts';
    return;
  }
  restoreTranscriptState();
  applyStatsRouteQuery();
  void load();
}
function resetTranscriptFilters() {
  clearListFilterState(transcriptStateKey(kind.value));
  openid.value = '';
  source.value = '';
  platform.value = '';
  status.value = '';
  dates.value = null;
  search();
}
const detail = ref<null | Row>(null);
const detailBusy = ref(false);
const detailError = ref('');
const dialog = ref(false);
const states: Record<string, string> = {
  queued: '排队中',
  preparing: '准备中',
  running: '处理中',
  succeeded: '成功',
  failed: '失败',
  cancelled: '已取消',
};
let active = true;
let detailVersion = 0;
let listVersion = 0;
const platformNames: Record<string, string> = {
  douyin: '抖音',
  doubao: '豆包',
  jimeng: '即梦',
  xiaohongshu: '小红书',
  bilibili: 'B站',
  kuaishou: '快手',
  xigua: '西瓜视频',
  toutiao: '今日头条',
  weibo: '微博',
  dongchedi: '懂车帝',
  pipixia: '皮皮虾',
  youtube: 'YouTube',
};
const platformName = (row: Row) => {
  if (row.source !== 'url') return '—';
  if (!row.platform) return '未记录';
  return platformNames[row.platform] || row.platform;
};
const sourceName = (value: string) => {
  if (value === 'upload') return '上传视频';
  if (value === 'url') return '分享链接';
  return value;
};
const sourceType = (value: string) => {
  if (value === 'upload') return 'success';
  if (value === 'url') return 'primary';
  return 'info';
};
const time = (value?: number) =>
  value ? new Date(value * 1000).toLocaleString('zh-CN') : '—';
async function load() {
  const version = ++listVersion;
  rows.value = [];
  total.value = 0;
  error.value = '';
  if (!allowed.value || !active) {
    busy.value = false;
    return;
  }
  busy.value = true;
  try {
    const result = await requestClient.get<Result>(
      `/operations/records/${kind.value}`,
      {
        params: {
          page: page.value,
          page_size: size.value,
          openid: openid.value,
          source: source.value,
          platform: platform.value,
          ...(kind.value === 'text-tasks' ? { status: status.value } : {}),
          start: dates.value ? Math.floor(dates.value[0].getTime() / 1000) : 0,
          end: dates.value ? Math.floor(dates.value[1].getTime() / 1000) : 0,
        },
      },
    );
    if (version === listVersion && active && allowed.value) {
      rows.value = result.items;
      total.value = result.total;
    }
  } catch (error) {
    if (version === listVersion)
      error.value = error instanceof Error ? error.message : '记录加载失败';
  } finally {
    if (version === listVersion) busy.value = false;
  }
}
function search() {
  page.value = 1;
  void load();
}
const deletion = useBusinessRecordDeletion(
  () => kind.value,
  async () => {
    clearDetail();
    await load();
    if (page.value > 1 && rows.value.length === 0) {
      page.value--;
      await load();
    }
  },
);
const {
  allowed: canDelete,
  selected: deleteSelection,
  busy: deleteBusy,
  error: deleteError,
} = deletion;
async function openDetail(row: Row) {
  if (!allowed.value || !active) return;
  const resource = kind.value;
  const version = ++detailVersion;
  dialog.value = true;
  detail.value = null;
  detailError.value = '';
  detailBusy.value = true;
  try {
    const result = await requestClient.get<Row>(
      `/operations/records/${resource}/${encodeURIComponent(String(row.id))}`,
    );
    if (version === detailVersion && dialog.value && active && allowed.value)
      detail.value = result;
  } catch (error) {
    if (version === detailVersion)
      detailError.value =
        error instanceof Error ? error.message : '详情加载失败';
  } finally {
    if (version === detailVersion) detailBusy.value = false;
  }
}
function clearDetail() {
  detailVersion++;
  dialog.value = false;
  detail.value = null;
  detailError.value = '';
  detailBusy.value = false;
}
watch(dialog, (value) => {
  if (!value) clearDetail();
});
watch(kind, (value, previous) => {
  if (previous) captureTranscriptState(previous);
  restoreTranscriptState(value);
  applyStatsRouteQuery();
  clearDetail();
  void load();
});
watch(
  () => [route.query.openid, route.query.source, route.query.start, route.query.end],
  () => loadFromRoute(),
);
watch(allowed, (value) => {
  if (value) void load();
  else {
    listVersion++;
    rows.value = [];
    total.value = 0;
    busy.value = false;
    clearDetail();
  }
});
function stop() {
  captureTranscriptState();
  active = false;
  listVersion++;
  busy.value = false;
  rows.value = [];
  clearDetail();
  deletion.reset();
}
onMounted(() => {
  if (
    typeof route.query.openid === 'string' ||
    statsSourceQuery() ||
    typeof route.query.start === 'string'
  )
    loadFromRoute();
  else {
    restoreTranscriptState();
    void load();
  }
});
onDeactivated(stop);
onUnmounted(stop);
onActivated(() => {
  if (!active) {
    active = true;
    void load();
  }
});
</script>

<template>
  <Page title="视频文案提取记录">
    <ElAlert
      v-if="!allowed"
      title="没有文案记录查看权限"
      type="warning"
      :closable="false"
    />
    <ElCard v-else>
      <ElTabs v-model="kind">
        <ElTabPane label="提取结果" name="transcripts" />
        <ElTabPane label="异步任务" name="text-tasks" />
      </ElTabs>
      <ElAlert
        class="mb-4"
        type="info"
        :closable="false"
        :title="
          kind === 'transcripts'
            ? '这里汇总分享链接和上传视频提取成功的文案，包括同步提取与异步提取结果。'
            : '这里展示异步模式的排队、处理中、成功、失败及取消任务；同步提取不会生成此类任务记录。'
        "
      />
      <div class="mb-4 flex flex-wrap items-center gap-3">
        <ElInput
          v-model="openid"
          placeholder="完整 OpenId"
          clearable
          style="width: 240px"
          @keyup.enter="search"
        />
        <ElSelect
          v-model="source"
          placeholder="全部来源"
          clearable
          style="width: 150px"
        >
          <ElOption label="分享链接" value="url" /><ElOption
            label="上传视频"
            value="upload"
          />
        </ElSelect>
        <ElSelect
          v-model="platform"
          placeholder="全部平台"
          filterable
          clearable
          style="width: 160px"
        >
          <ElOption
            v-for="(label, value) in platformNames"
            :key="value"
            :label="label"
            :value="value"
          />
        </ElSelect>
        <ElSelect
          v-if="kind === 'text-tasks'"
          v-model="status"
          placeholder="全部状态"
          clearable
          style="width: 150px"
        >
          <ElOption
            v-for="(label, value) in states"
            :key="value"
            :label="label"
            :value="value"
          />
        </ElSelect>
        <AppDatePicker
          v-model="dates"
          type="datetimerange"
          start-placeholder="创建开始时间"
          end-placeholder="创建结束时间"
        />
        <ElButton type="primary" :loading="busy" @click="search">查询</ElButton>
        <ElButton :loading="busy" @click="resetTranscriptFilters">重置</ElButton>
        <ElButton
          v-if="canDelete"
          type="danger"
          plain
          :disabled="!deleteSelection.length || busy || deleteBusy"
          @click="deletion.remove(deleteSelection.map((row) => String(row.id)))"
        >
          删除所选（{{ deleteSelection.length }}）
        </ElButton>
      </div>
      <ElAlert
        v-if="error"
        :title="error"
        type="error"
        class="mb-3"
        :closable="false"
      />
      <ElAlert
        v-if="deleteError"
        :title="deleteError"
        type="warning"
        class="mb-3 whitespace-pre-wrap"
        :closable="false"
      />
      <ElTable
        v-loading="busy"
        :data="rows"
        row-key="id"
        stripe
        border
        empty-text="暂无记录"
        @selection-change="deleteSelection = $event"
      >
        <ElTableColumn v-if="canDelete" type="selection" width="48" />
        <ElTableColumn label="头像" width="80">
          <template #default="{ row }">
            <ElAvatar :size="44" :src="row.avatar_url || ''"> 用户 </ElAvatar>
          </template>
        </ElTableColumn>
        <ElTableColumn label="用户 OpenId" min-width="250">
          <template #default="{ row }">
            <CopyValue :value="row.openid" label="复制用户 OpenId" />
          </template>
        </ElTableColumn>
        <ElTableColumn label="昵称" width="130" show-overflow-tooltip>
          <template #default="{ row }">
            {{ row.nickname || '未设置' }}
          </template>
        </ElTableColumn>
        <ElTableColumn label="来源" width="110">
          <template #default="{ row }">
            <ElTag :type="sourceType(row.source)" effect="light">
              {{ sourceName(row.source) }}
            </ElTag>
          </template>
        </ElTableColumn>
        <ElTableColumn label="平台" width="110">
          <template #default="{ row }">
            {{ platformName(row as Row) }}
          </template>
        </ElTableColumn>
        <ElTableColumn label="原始分享内容" min-width="280">
          <template #default="{ row }">
            <CopyValue
              v-if="row.source === 'url' && row.share_text"
              :value="row.share_text"
              label="复制原始分享内容"
            >
              <span class="share-preview" :title="row.share_text">{{
                row.share_text
              }}</span>
</CopyValue><span v-else>{{ row.source === 'url' ? '未记录' : '—' }}</span>
          </template>
        </ElTableColumn>
        <ElTableColumn label="状态" width="100">
          <template #default="{ row }">
            <ElTag
              :type="
                row.status === 'failed'
                  ? 'danger'
                  : row.status === 'cancelled'
                    ? 'info'
                    : !row.status || row.status === 'succeeded'
                      ? 'success'
                      : 'warning'
              "
            >
              {{
                kind === 'transcripts'
                  ? '成功'
                  : states[row.status] || row.status
              }}
            </ElTag>
          </template>
        </ElTableColumn>
        <ElTableColumn
          v-if="kind === 'text-tasks'"
          prop="error"
          label="错误原因"
          min-width="200"
          show-overflow-tooltip
        />
        <ElTableColumn label="创建时间" width="180">
          <template #default="{ row }">
            {{ time(row.created) }}
          </template>
        </ElTableColumn>
        <ElTableColumn
          v-if="kind === 'text-tasks'"
          label="完成时间"
          width="180"
        >
          <template #default="{ row }">
            {{ time(row.finished) }}
          </template>
        </ElTableColumn>
        <ElTableColumn label="操作" width="170" fixed="right">
          <template #default="{ row }">
            <ElButton link type="primary" @click="openDetail(row as Row)">
              详情 / 视频
</ElButton><ElButton
              v-if="canDelete"
              link
              type="danger"
              :disabled="busy || deleteBusy"
              @click="deletion.remove([String(row.id)])"
            >
              删除
            </ElButton>
          </template>
        </ElTableColumn>
      </ElTable>
      <ElPagination
        v-model:current-page="page"
        v-model:page-size="size"
        :total="total"
        :page-sizes="[20, 50, 100]"
        layout="total, sizes, prev, pager, next, jumper"
        class="mt-4 justify-center"
        @current-change="load"
        @size-change="search"
      />
    </ElCard>
    <ElDialog
      v-model="dialog"
      title="文案提取详情"
      width="min(900px,94vw)"
      destroy-on-close
    >
      <div v-loading="detailBusy" style="min-height: 140px">
        <ElAlert
          v-if="detailError"
          :title="detailError"
          type="error"
          :closable="false"
        />
        <template v-if="detail">
          <ElDescriptions :column="2" border>
            <ElDescriptionsItem label="记录编号">
              {{ detail.id }}
            </ElDescriptionsItem>
            <ElDescriptionsItem label="来源">
              <ElTag :type="sourceType(detail.source)" effect="light">
                {{ sourceName(detail.source) }}
              </ElTag>
            </ElDescriptionsItem>
            <ElDescriptionsItem v-if="detail.source === 'url'" label="平台">
              {{ platformName(detail) }}
            </ElDescriptionsItem>
            <ElDescriptionsItem label="用户 OpenId">
              <CopyValue :value="detail.openid" label="复制用户 OpenId" />
            </ElDescriptionsItem>
            <ElDescriptionsItem label="昵称">
              {{ detail.nickname || '未设置' }}
            </ElDescriptionsItem>
            <ElDescriptionsItem label="状态">
              {{
                detail.status ? states[detail.status] || detail.status : '成功'
              }}
            </ElDescriptionsItem>
            <ElDescriptionsItem label="创建时间">
              {{ time(detail.created) }}
            </ElDescriptionsItem>
            <ElDescriptionsItem v-if="detail.status" label="完成时间">
              {{ time(detail.finished) }}
            </ElDescriptionsItem>
            <ElDescriptionsItem v-if="detail.error" label="错误原因">
              {{ detail.error }}
            </ElDescriptionsItem>
          </ElDescriptions>
          <BusinessVideoPreview
            v-if="dialog"
            :resource="kind"
            :record-id="detail.id"
          />
          <template v-if="detail.source === 'url'">
            <div class="my-3 flex items-center justify-between">
              <strong>原始分享内容</strong><CopyValue
                v-if="detail.share_text"
                :value="detail.share_text"
                label="复制原始分享内容"
              >
                复制全文
              </CopyValue>
            </div>
            <pre class="transcript-text share-text">{{
              detail.share_text || '未记录原始分享内容'
            }}</pre>
          </template>
          <div class="my-3 flex items-center justify-between">
            <strong>提取文案</strong><CopyValue
              v-if="detail.text"
              :value="detail.text"
              label="复制文案全文"
            >
              复制全文
            </CopyValue>
          </div>
          <pre class="transcript-text">{{ detail.text || '暂无文案结果' }}</pre>
        </template>
      </div>
    </ElDialog>
  </Page>
</template>

<style scoped>
.transcript-text {
  max-height: 55vh;
  padding: 16px;
  overflow: auto;
  font-family: inherit;
  line-height: 1.8;
  overflow-wrap: anywhere;
  white-space: pre-wrap;
  background: var(--el-fill-color-light);
  border-radius: 6px;
}

.share-preview {
  display: -webkit-box;
  overflow: hidden;
  -webkit-line-clamp: 2;
  overflow-wrap: anywhere;
  white-space: pre-wrap;
  -webkit-box-orient: vertical;
}

.share-text {
  max-height: 24vh;
}
</style>
