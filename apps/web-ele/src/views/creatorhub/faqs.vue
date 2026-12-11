<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';

import { Page } from '@vben/common-ui';
import { useAccessStore } from '@vben/stores';

import {
  ElAlert,
  ElButton,
  ElCard,
  ElDialog,
  ElForm,
  ElFormItem,
  ElInput,
  ElInputNumber,
  ElMessageBox,
  ElMessage,
  ElSwitch,
  ElTable,
  ElTableColumn,
  ElTag,
} from 'element-plus';

import { requestClient } from '#/api/request';

type Faq = {
  id: number;
  question: string;
  answer: string;
  sort_order: number;
  enabled: boolean;
};
type Form = { question: string; answer: string; sort_order: number; enabled: boolean };

const access = useAccessStore();
// 沿用小程序配置权限，不新增角色授权项。
const canRead = computed(() => access.accessCodes.includes('app-config:read'));
const canEdit = computed(() => access.accessCodes.includes('app-config:update'));

const rows = ref<Faq[]>([]);
const busy = ref(false);
const dialogOpen = ref(false);
const saving = ref(false);
const editingId = ref<number | null>(null);
const form = ref<Form>({ question: '', answer: '', sort_order: 0, enabled: true });

async function load() {
  busy.value = true;
  try {
    rows.value = await requestClient.get<Faq[]>('/system/faqs');
  } catch {
    // 接口层已统一提示。
  } finally {
    busy.value = false;
  }
}

function openCreate() {
  editingId.value = null;
  form.value = { question: '', answer: '', sort_order: rows.value.length + 1, enabled: true };
  dialogOpen.value = true;
}

function openEdit(row: Faq) {
  editingId.value = row.id;
  form.value = {
    question: row.question,
    answer: row.answer,
    sort_order: row.sort_order,
    enabled: Boolean(row.enabled),
  };
  dialogOpen.value = true;
}

async function save() {
  if (!canEdit.value || saving.value) return;
  const value = form.value;
  if (!value.question.trim() || !value.answer.trim()) {
    ElMessage.warning('问题和解答不能为空');
    return;
  }
  saving.value = true;
  try {
    const body = {
      question: value.question.trim(),
      answer: value.answer.trim(),
      sort_order: value.sort_order,
      enabled: value.enabled,
    };
    const id = editingId.value;
    await requestClient.request(
      id === null ? '/system/faqs' : `/system/faqs/${id}`,
      { method: id === null ? 'POST' : 'PUT', data: body },
    );
    dialogOpen.value = false;
    ElMessage.success(id === null ? '已新增问题' : '已保存修改');
    await load();
  } catch {
    // 接口层已统一提示。
  } finally {
    saving.value = false;
  }
}

async function remove(row: Faq) {
  try {
    await ElMessageBox.confirm(
      `将删除「${row.question}」，小程序常见问题页将不再显示该条。是否继续？`,
      '删除常见问题',
      { type: 'warning', confirmButtonText: '删除', cancelButtonText: '取消' },
    );
  } catch {
    return;
  }
  try {
    await requestClient.delete(`/system/faqs/${row.id}`);
    ElMessage.success('已删除');
    await load();
  } catch {
    // 接口层已统一提示。
  }
}

onMounted(() => {
  if (canRead.value) void load();
});
</script>

<template>
  <Page title="常见问题">
    <ElAlert
      v-if="!canRead"
      title="没有小程序配置查看权限"
      type="warning"
      :closable="false"
    />
    <ElCard v-else>
      <div class="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <div class="text-base font-medium">小程序「常见问题」内容</div>
          <div class="mt-1 text-sm text-gray-500">
            共 {{ rows.length }} 条，展示 {{ rows.filter((row) => row.enabled).length }} 条。
            保存后用户下次进入该页面即可看到最新内容，无需重新发布小程序。
          </div>
        </div>
        <ElButton v-if="canEdit" type="primary" @click="openCreate">新增问题</ElButton>
      </div>
      <ElAlert
        class="mb-4"
        type="info"
        :closable="false"
        title="排序值越小越靠前；停用的问题后台仍可见，但小程序不展示。删除不可恢复，请先确认。"
      />
      <ElTable
        v-loading="busy"
        :data="rows"
        stripe
        border
        empty-text="暂无常见问题，点击右上角新增"
      >
        <ElTableColumn label="排序" prop="sort_order" width="90" />
        <ElTableColumn label="问题" prop="question" min-width="240" />
        <ElTableColumn label="解答" min-width="420">
          <template #default="{ row }">
            <div class="whitespace-pre-wrap break-words">{{ row.answer }}</div>
          </template>
        </ElTableColumn>
        <ElTableColumn label="状态" width="100">
          <template #default="{ row }">
            <ElTag :type="row.enabled ? 'success' : 'info'">
              {{ row.enabled ? '展示' : '停用' }}
            </ElTag>
          </template>
        </ElTableColumn>
        <ElTableColumn v-if="canEdit" label="操作" width="160" fixed="right">
          <template #default="{ row }">
            <ElButton link type="primary" @click="openEdit(row as Faq)">编辑</ElButton>
            <ElButton link type="danger" @click="remove(row as Faq)">删除</ElButton>
          </template>
        </ElTableColumn>
      </ElTable>

      <ElDialog
        v-model="dialogOpen"
        :title="editingId === null ? '新增常见问题' : '编辑常见问题'"
        width="min(760px,94vw)"
        destroy-on-close
      >
        <ElForm label-position="top">
          <ElFormItem label="问题">
            <ElInput
              v-model="form.question"
              maxlength="255"
              show-word-limit
              placeholder="例如：1、暂不支持解析该链接？"
            />
          </ElFormItem>
          <ElFormItem label="解答">
            <ElInput
              v-model="form.answer"
              type="textarea"
              :rows="8"
              maxlength="20000"
              placeholder="填写展示在小程序上的解答内容"
            />
          </ElFormItem>
          <ElFormItem label="排序值">
            <ElInputNumber v-model="form.sort_order" :min="0" :max="999999" />
            <div class="mt-1 text-sm text-gray-500">数值越小越靠前，相同值按创建顺序排列。</div>
          </ElFormItem>
          <ElFormItem label="是否展示">
            <ElSwitch
              v-model="form.enabled"
              active-text="展示"
              inactive-text="停用"
            />
          </ElFormItem>
        </ElForm>
        <template #footer>
          <ElButton @click="dialogOpen = false">取消</ElButton>
          <ElButton type="primary" :loading="saving" @click="save">保存</ElButton>
        </template>
      </ElDialog>
    </ElCard>
  </Page>
</template>
