<script setup lang="ts">
import type { TableInstance } from 'element-plus';

import { computed, onMounted, ref, watch } from 'vue';
import { useRoute } from 'vue-router';

import { Page } from '@vben/common-ui';
import { useAccessStore } from '@vben/stores';

import {
  ElAlert,
  ElButton,
  ElCard,
  ElDatePicker,
  ElInput,
  ElMessage,
  ElMessageBox,
  ElOption,
  ElPagination,
  ElSelect,
  ElTable,
  ElTableColumn,
} from 'element-plus';

import { requestClient } from '#/api/request';
import CopyValue from '#/components/copy-value.vue';
import { ACCOUNT_TYPES } from '#/utils/account-type';

interface TtsRecord {
  id: string;
  openid: string;
  text: string;
  text_count: number;
  created: number;
  expires: number;
  audioUrl: string;
}
interface ListResult {
  items: TtsRecord[];
  total: number;
}

const route = useRoute();
const access = useAccessStore();
const canDelete = computed(() =>
  access.accessCodes.includes('tts-records:delete'),
);
const table = ref<TableInstance>();
const checkedIds = ref<string[]>([]);
const deleting = ref(false);
const rows = ref<TtsRecord[]>([]);
const total = ref(0);
const page = ref(1);
const pageSize = ref(20);
const openid = ref('');
const development = ref('');
const keyword = ref('');
const dates = ref<[Date, Date]>();
const busy = ref(false);
const error = ref('');

const formattedTime = (value: number) =>
  value ? new Date(value * 1000).toLocaleString() : '—';

function clearSelection() {
  checkedIds.value = [];
  table.value?.clearSelection();
}

function selectionChanged(entries: TtsRecord[]) {
  checkedIds.value = entries.map((entry) => entry.id);
}

const canSelect = () => !busy.value && !deleting.value;

watch([page, pageSize, openid, development, keyword, dates], clearSelection, {
  deep: true,
  flush: 'sync',
});

async function deleteRecords(values: string[]) {
  if (!canDelete.value || deleting.value || busy.value) return;
  const ids = [...new Set(values)];
  if (ids.length === 0) return;
  deleting.value = true;
  try {
    try {
      await ElMessageBox.confirm(
        `确定删除选中的 ${ids.length} 条配音记录？关联的云端音频会一并删除，删除后无法恢复。`,
        '删除配音记录',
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
        ? await requestClient.delete<{ deleted: number }>(
            `/tts-records/${encodeURIComponent(ids[0])}`,
          )
        : await requestClient.post<{ deleted: number }>('/tts-records/delete', {
            ids,
            confirm: true,
          });
    clearSelection();
    ElMessage.success(`已删除 ${result.deleted} 条配音记录`);
    await load();
  } catch (caughtError) {
    ElMessage.error(
      caughtError instanceof Error ? caughtError.message : '删除失败，请稍后重试',
    );
  } finally {
    deleting.value = false;
  }
}

function queryParams(): Record<string, number | string | undefined> {
  return {
    page: page.value,
    page_size: pageSize.value,
    openid: openid.value.trim() || undefined,
    development: development.value || undefined,
    keyword: keyword.value.trim() || undefined,
    start: dates.value?.[0]
      ? Math.floor(dates.value[0].getTime() / 1000)
      : undefined,
    end: dates.value?.[1]
      ? Math.floor(dates.value[1].getTime() / 1000)
      : undefined,
  };
}

async function load() {
  busy.value = true;
  error.value = '';
  try {
    const result = await requestClient.get<ListResult>('/tts-records', {
      params: queryParams(),
    });
    rows.value = result.items ?? [];
    total.value = result.total ?? 0;
  } catch (caughtError) {
    error.value =
      caughtError instanceof Error
        ? caughtError.message
        : '读取配音记录失败，请检查数据库迁移。';
  } finally {
    busy.value = false;
  }
}

async function search() {
  page.value = 1;
  await load();
}

function reset() {
  openid.value = '';
  development.value = '';
  keyword.value = '';
  dates.value = undefined;
  void search();
}

/** 从用户列表「功能统计」跳转过来时，URL 的 openid/时间范围优先。 */
function applyStatsRouteQuery() {
  if (typeof route.query.openid === 'string')
    openid.value = route.query.openid;
  const start = Number(route.query.start);
  const end = Number(route.query.end);
  if (Number.isFinite(start) && Number.isFinite(end) && (start || end)) {
    dates.value = [new Date(start * 1000), new Date(end * 1000)];
  }
}

onMounted(() => {
  applyStatsRouteQuery();
  void load();
});
</script>

<template>
  <Page title="配音记录">
    <ElCard>
      <div class="filters">
        <ElInput
          v-model="openid"
          placeholder="用户 openid"
          clearable
          aria-label="用户标识"
          @keyup.enter="search"
        />
        <ElSelect
          v-model="development"
          placeholder="账号类型"
          clearable
          aria-label="账号类型"
          @change="search"
        >
          <ElOption
            v-for="t in ACCOUNT_TYPES"
            :key="t.value"
            :label="t.label"
            :value="t.value"
          />
        </ElSelect>
        <ElInput
          v-model="keyword"
          placeholder="文案关键词"
          clearable
          aria-label="关键词"
          @keyup.enter="search"
        />
        <ElDatePicker
          v-model="dates"
          type="datetimerange"
          start-placeholder="开始时间"
          end-placeholder="结束时间"
        />
        <ElButton type="primary" :loading="busy" @click="search">查询</ElButton>
        <ElButton @click="reset">重置</ElButton>
        <ElButton :loading="busy" @click="load">刷新</ElButton>
      </div>
      <ElAlert
        v-if="error"
        :title="error"
        type="error"
        :closable="false"
        class="mb-4"
      />
      <div v-if="canDelete" class="delete-toolbar">
        <ElButton
          type="danger"
          :disabled="busy || deleting || !checkedIds.length"
          :loading="deleting"
          @click="deleteRecords(checkedIds)"
        >
          批量删除
        </ElButton>
        <span>已选择 {{ checkedIds.length }} 条</span>
      </div>
      <ElTable
        ref="table"
        v-loading="busy"
        :data="rows"
        row-key="id"
        empty-text="暂无符合条件的配音记录"
        @selection-change="selectionChanged"
      >
        <ElTableColumn
          v-if="canDelete"
          type="selection"
          width="48"
          :selectable="canSelect"
        />
        <ElTableColumn label="生成时间" width="180">
          <template #default="{ row }">
            {{ formattedTime(row.created) }}
          </template>
        </ElTableColumn>
        <ElTableColumn label="用户 openid" width="220">
          <template #default="{ row }">
            <CopyValue :value="row.openid" label="复制 openid">
              <span class="block truncate" :title="row.openid">{{
                row.openid
              }}</span>
            </CopyValue>
          </template>
        </ElTableColumn>
        <ElTableColumn label="文案" min-width="300">
          <template #default="{ row }">
            <span class="block truncate" :title="row.text">{{ row.text }}</span>
          </template>
        </ElTableColumn>
        <ElTableColumn label="字数" width="80">
          <template #default="{ row }">{{ row.text_count }}</template>
        </ElTableColumn>
        <ElTableColumn label="音频" width="160" fixed="right">
          <template #default="{ row }">
            <div v-if="row.audioUrl" class="audio-cell">
              <audio :src="row.audioUrl" controls preload="none"></audio>
              <CopyValue
                :value="row.audioUrl"
                label="复制音频链接"
                icon-only
              />
            </div>
            <span v-else>—</span>
          </template>
        </ElTableColumn>
        <ElTableColumn
          v-if="canDelete"
          label="操作"
          width="80"
          fixed="right"
        >
          <template #default="{ row }">
            <ElButton
              link
              type="danger"
              :disabled="busy || deleting"
              @click="deleteRecords([row.id])"
            >
              删除
            </ElButton>
          </template>
        </ElTableColumn>
      </ElTable>
      <ElPagination
        v-model:current-page="page"
        v-model:page-size="pageSize"
        :total="total"
        :page-sizes="[20, 50, 100]"
        layout="total, sizes, prev, pager, next"
        class="mt-4"
        @current-change="load"
        @size-change="search"
      />
    </ElCard>
  </Page>
</template>

<style scoped>
.delete-toolbar {
  display: flex;
  align-items: center;
  gap: 12px;
  margin-bottom: 12px;
  color: var(--el-text-color-regular);
  font-size: 13px;
}

.audio-cell {
  display: flex;
  align-items: center;
  gap: 4px;
}

.audio-cell audio {
  width: 100px;
}

.filters {
  display: flex;
  flex-wrap: wrap;
  gap: 12px;
  align-items: center;
  margin-bottom: 16px;
}

.filters .el-input {
  width: 180px;
  min-width: 130px;
}

.filters .el-select {
  width: 130px;
  min-width: 110px;
}

.filters .el-date-editor.el-date-editor--datetimerange {
  width: 340px;
  min-width: 260px;
}
</style>
