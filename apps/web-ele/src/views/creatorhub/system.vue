<script setup lang="ts">
import type {
  ConfigField,
  ConfigSchema,
  ConfigSection,
  ConfigValues,
} from '#/utils/app-config-layout';

import { computed, ref, watch } from 'vue';
import { useRoute } from 'vue-router';

import { Page } from '@vben/common-ui';
import { IconifyIcon } from '@vben/icons';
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
  ElMessage,
  ElMessageBox,
  ElOption,
  ElPagination,
  ElRadio,
  ElRadioGroup,
  ElSelect,
  ElSwitch,
  ElTable,
  ElTableColumn,
  ElTabPane,
  ElTabs,
  ElTag,
  ElTooltip,
} from 'element-plus';

import { requestClient } from '#/api/request';
import AppConfigField from '#/components/app-config-field.vue';
import EffectImageField from '#/components/effect-image-field.vue';
import DoubaoCookie from '#/components/doubao-cookie.vue';
import DouyinCookie from '#/components/douyin-cookie.vue';
import PermissionTree from '#/components/permission-tree.vue';
import WechatCookie from '#/components/wechat-cookie.vue';
import { configTabs } from '#/utils/app-config-layout';
import { usePersistedTab } from '#/utils/persisted-tab';
type Admin = {
  id: string;
  username: string;
  enabled: number;
  roles: string[];
  created: number;
};
type Role = { code: string; name: string; permissions: string[] };
type Config = ConfigValues;
const route = useRoute();
const access = useAccessStore();
const isConfig = computed(() => route.meta.resource === 'app-config');
const canSave = computed(() => {
  if (isConfig.value) return access.accessCodes.includes('app-config:update');
  const permission =
    route.meta.resource === 'roles' ? 'roles:update' : 'admins:update';
  return access.accessCodes.includes(permission);
});
const busy = ref(false);
const saving = ref(false);
const errorMessage = ref('');
const page = ref(1);
const total = ref(0);
const keyword = ref('');
const enabled = ref<number>();
const admins = ref<Admin[]>([]);
const roles = ref<Role[]>([]);
const permissions = ref<{ code: string; name: string }[]>([]);
const config = ref<Config>({});
const videoNotesLearningKeys = new Set([
  'showVideoNotesKnowledgeGraph',
  'showVideoNotesLearningCard',
  'showVideoNotesMindmap',
]);
const videoNotesFieldOrder = new Map(
  [
    'showVideoNotesSubtitles',
    'videoNotesDirectImages',
    ...videoNotesLearningKeys,
    'videoNotesName',
    'videoNotesInputHint',
    'videoNotesPlaceholder',
  ].map((key, index) => [key, index]),
);
function videoNotesChildFields(fields: ConfigField[]) {
  return fields
    .filter((field) => field.key !== 'showVideoNotes' && !slotKeys.has(field.key))
    .toSorted(
      (a, b) =>
        (videoNotesFieldOrder.get(a.key) ?? videoNotesFieldOrder.size) -
        (videoNotesFieldOrder.get(b.key) ?? videoNotesFieldOrder.size),
    );
}
const visibleBusinessField = (key: string) =>
  ![
    'videoSubtitleEngine',
    'videoWatermarkEngine',
    'whisperComputeType',
    'whisperDevice',
    'whisperModel',
  ].includes(key);
const tab = usePersistedTab('system-main', 'admins');
const userDialog = ref(false);
const roleDialog = ref(false);
const editingId = ref('');
const userForm = ref({
  username: '',
  password: '',
  enabled: 1,
  roles: [] as string[],
});
const roleForm = ref<Role>({ code: '', name: '', permissions: [] });
const editingRole = ref(false);
const configTab = usePersistedTab('system-config', '');
const outputIcons: Record<string, { icon: string; color: string }> = {
  videoOutputMode: { icon: 'mdi:video', color: 'var(--el-color-primary)' },
  wechatOutputMode: { icon: 'simple-icons:wechat', color: '#07c160' },
  douyinOutputMode: {
    icon: 'simple-icons:tiktok',
    color: 'var(--el-text-color-primary)',
  },
  xiaohongshuOutputMode: { icon: 'simple-icons:xiaohongshu', color: '#ff2442' },
  bilibiliOutputMode: { icon: 'simple-icons:bilibili', color: '#fb7299' },
  kuaishouOutputMode: { icon: 'simple-icons:kuaishou', color: '#ff4906' },
  xiguaOutputMode: { icon: 'icon-park-outline:xigua', color: '#f5222d' },
  toutiaoOutputMode: {
    icon: 'icon-park-outline:jinritoutiao',
    color: '#ed4040',
  },
  weiboOutputMode: { icon: 'simple-icons:sinaweibo', color: '#e6162d' },
  dongchediOutputMode: {
    icon: 'icon-park-outline:dongchedi',
    color: '#e6a23c',
  },
  pipixiaOutputMode: { icon: 'icon-park-outline:shrimp', color: '#ff7a45' },
  youtubeOutputMode: { icon: 'simple-icons:youtube', color: '#ff0000' },
  doubaoOutputMode: { icon: 'lucide:sparkles', color: '#1664ff' },
  jimengOutputMode: { icon: 'lucide:clapperboard', color: '#7c3aed' },
};
const wechatCookieDialog = ref(false);
const douyinCookieDialog = ref(false);
const doubaoCookieDialog = ref(false);
const configGeneration = ref(0);
/** 视频处理分组左右分栏：左去字幕、右去水印，字段由服务端 section 元数据决定。 */
function videoProcessingSections(group: ConfigSection) {
  const sections = [
    { code: 'subtitle', label: '视频去字幕', fields: [] as ConfigField[] },
    { code: 'watermark', label: '视频去水印', fields: [] as ConfigField[] },
  ];
  for (const field of group.fields) {
    // 修复引擎等字段归 AI 服务配置管理，分栏后仍需沿用原隐藏规则。
    if (!visibleBusinessField(field.key)) continue;
    const code = field.section === 'subtitle' ? 'subtitle' : 'watermark';
    sections.find((item) => item.code === code)?.fields.push(field);
  }
  return sections.filter((section) => section.fields.length > 0);
}
const configLayout = ref<ReturnType<typeof configTabs>>([]);
// 并发槽位作为对应功能开关的子控件显示；链接与上传文案提取共用同一组字段。
const slotChildKeys: Record<string, string[]> = {
  showVideoWatermark: ['videoWatermarkSlots', 'videoWatermarkRejectOnFull', 'videoWatermarkEffectBefore', 'videoWatermarkEffectAfter'],
  showSubtitle: ['videoSubtitleSlots', 'videoSubtitleRejectOnFull', 'videoSubtitleEffectBefore', 'videoSubtitleEffectAfter'],
  showExtractTextUpload: ['videoTextSlots', 'videoTextRejectOnFull'],
  showExtractTextLink: ['videoTextSlots', 'videoTextRejectOnFull'],
  showVideoNotes: ['videoNotesSlots', 'videoNotesRejectOnFull'],
};
const slotKeys = new Set(Object.values(slotChildKeys).flat());
function findConfigField(key: string): ConfigField | undefined {
  for (const group of configLayout.value) {
    for (const section of [group, ...group.children]) {
      const field = section.fields.find((item) => item.key === key);
      if (field) return field;
    }
  }
  return undefined;
}
function slotFieldsFor(key: string): ConfigField[] {
  return (slotChildKeys[key] || [])
    .map((item) => findConfigField(item))
    .filter((field): field is ConfigField => !!field);
}
/** 广告管理：把「广告位 ID + 显示开关」两两配对，每行一组，其余单独成行。 */
/** 广告类型总表，点击「所有广告说明」弹窗查看。 */
const AD_GUIDE_ROWS = [
  { type: '原生模板广告', timing: '自定义位置的横幅，5 种画布、15 种模板', setup: '微信后台新建广告位，代码已接入', status: '已用', tone: 'used' },
  { type: '激励视频广告', timing: '用户主动看完视频换奖励（积分/次数）', setup: '微信后台新建广告位，代码已接入', status: '已用', tone: 'used' },
  { type: '支付订单详情页广告', timing: '支付完成进入订单详情页时底部展示', setup: '微信后台一键开启，无需代码', status: '可加', tone: 'available' },
  { type: '插屏广告', timing: '自定义场景触发时弹出全屏', setup: '微信后台新建广告位，需加代码', status: '不建议', tone: 'warn' },
  { type: '封面广告', timing: '进入小程序时展示，可跳过或 5 秒自动跳过', setup: '微信后台开启开关，无需代码', status: '不建议', tone: 'warn' },
  { type: '视频贴片广告', timing: '视频播放前/中/后插入', setup: '微信后台新建广告位，需加代码', status: '不适用', tone: 'muted' },
];
const adGuideDialog = ref(false);
/** 广告字段说明兜底：数据库旧行的 description 可能为空。 */
const AD_FIELD_HINTS: Record<string, string> = {
  videoAdId:
    '微信流量主后台「广告位管理 → 自主接入」创建的原生模板广告位 ID（adunit- 开头，模板建议 20:7 横幅卡片）；由「显示首页广告」开关控制是否展示，可留空。',
  awardAdId:
    '微信流量主后台「广告位管理 → 自主接入」创建的激励广告广告位 ID（adunit- 开头）。小程序刷新用户信息后生效；留空则不加载激励广告。',
  videoNotesAdId:
    '视频笔记页面底部展示的原生模板广告位 ID（adunit- 开头，模板建议 20:7 横幅卡片）；由「显示视频笔记页广告」开关控制是否展示，可留空。',
};
/** 广告类型标签只显示在广告位 ID 标题旁，开关不再重复。文案与配色同源，新增字段时不会漏配颜色。 */
type AdTone = 'native' | 'interstitial' | 'reward';
const AD_TYPE_LABELS: Record<string, { text: string; tone: AdTone }> = {
  videoAdId: { text: '原生模板广告', tone: 'native' },
  watermarkAdId: { text: '原生模板广告', tone: 'native' },
  subtitleAdId: { text: '原生模板广告', tone: 'native' },
  videoNotesAdId: { text: '原生模板广告', tone: 'native' },
  extractTextAdId: { text: '原生模板广告', tone: 'native' },
  md5AdId: { text: '原生模板广告', tone: 'native' },
  imageWatermarkAdId: { text: '原生模板广告', tone: 'native' },
  largeImageAdId: { text: '原生模板广告', tone: 'native' },
  resultAdId: { text: '插屏广告', tone: 'interstitial' },
  awardAdId: { text: '激励视频广告', tone: 'reward' },
};
const PAYMENT_AD_HINT =
  '需在微信后台加：微信公众平台 → 流量主 → 广告管理 → 支付订单详情页广告位设置，开启开关即可。无需小程序代码，也没有广告位 ID；仅对微信支付普通商户模式的交易订单生效。';
// 每行：广告位 ID、开关，以及可选的第三个字段（如插屏展示间隔，紧跟开关旁）。
const AD_ROW_PAIRS: [string, string, string?][] = [
  ['videoAdId', 'showHomeAd'],
  ['watermarkAdId', 'showWatermarkAd'],
  ['subtitleAdId', 'showSubtitleAd'],
  ['videoNotesAdId', 'showVideoNotesAd'],
  ['extractTextAdId', 'showExtractTextAd'],
  ['md5AdId', 'showMd5Ad'],
  ['imageWatermarkAdId', 'showImageWatermarkAd'],
  ['largeImageAdId', 'showLargeImageAd'],
  ['resultAdId', 'showResultAd', 'resultAdIntervalSeconds'],
];
// 每个广告功能一个块，块左边框按序取色，便于快速区分不同功能。
const AD_BLOCK_COLORS = [
  '#409eff', '#67c23a', '#e6a23c', '#f56c6c', '#909399',
  '#b37feb', '#13c2c2', '#fa8c16', '#eb2f96', '#2f54eb',
];
interface AdBlock { key: string; rows: ConfigField[][] }
function adBlocks(group: ConfigSection): AdBlock[] {
  const byKey = new Map(group.fields.map((field) => [field.key, field]));
  const blocks: AdBlock[] = [];
  for (const [idKey, switchKey, extraKey] of AD_ROW_PAIRS) {
    const pair = [byKey.get(idKey), byKey.get(switchKey), extraKey ? byKey.get(extraKey) : undefined].filter(
      (field): field is ConfigField => !!field,
    );
    if (pair.length) blocks.push({ key: idKey, rows: [pair] });
    byKey.delete(idKey);
    byKey.delete(switchKey);
    if (extraKey) byKey.delete(extraKey);
  }
  // 解析插屏的投放人群/次数门槛并入同一块，视觉上连成一体。
  const resultBlock = blocks.find((block) => block.key === 'resultAdId');
  for (const key of ['resultAdMode', 'resultAdMinParseCount']) {
    const field = byKey.get(key);
    if (field && resultBlock) {
      resultBlock.rows.push([field]);
      byKey.delete(key);
    }
  }
  for (const field of byKey.values()) blocks.push({ key: field.key, rows: [[field]] });
  return blocks;
}
function adBlockColor(index: number): string {
  return AD_BLOCK_COLORS[index % AD_BLOCK_COLORS.length];
}
const invalidFields = ref<Record<string, boolean>>({});
async function load() {
  busy.value = true;
  errorMessage.value = '';
  try {
    if (isConfig.value) {
      const [values, schema] = await Promise.all([
        requestClient.get<Config>('/system/app-config'),
        requestClient.get<ConfigSchema>('/system/app-config/schema'),
      ]);
      const layout = configTabs(schema);
      const outputRank = (key: string) => {
        if (key === 'videoOutputMode') return 0;
        return key === 'wechatOutputMode' ? 1 : 2;
      };
      for (const group of layout.filter(
        (item) => item.code === 'video_output',
      )) {
        for (const section of [group, ...group.children])
          section.fields.sort((a, b) => outputRank(a.key) - outputRank(b.key));
      }
      config.value = values;
      configLayout.value = layout;
      invalidFields.value = {};
      configGeneration.value++;
      if (!layout.some((group) => group.code === configTab.value))
        configTab.value = layout[0]?.code || '';
    } else if (route.meta.resource === 'admins') {
      const users = await requestClient.get<{ items: Admin[]; total: number }>(
        '/system/admins',
        {
          params: {
            page: page.value,
            keyword: keyword.value,
            enabled: enabled.value,
          },
        },
      );
      admins.value = users.items;
      total.value = users.total;
      if (
        access.accessCodes.includes('admins:create') ||
        access.accessCodes.includes('admins:update')
      )
        roles.value = await requestClient.get<Role[]>('/system/roles');
    } else if (route.meta.resource === 'roles') {
      roles.value = await requestClient.get<Role[]>('/system/roles');
      if (access.accessCodes.includes('roles:update'))
        permissions.value = await requestClient.get<
          { code: string; name: string; module: string; page: string }[]
        >('/system/permissions');
    }
  } catch (error) {
    errorMessage.value =
      error instanceof Error ? error.message : '加载失败，请重试';
  } finally {
    busy.value = false;
  }
}
async function toggleAdmin(row: Admin): Promise<boolean> {
  if (saving.value) return false;
  saving.value = true;
  try {
    const value = row.enabled === 1 ? 0 : 1;
    await requestClient.put(`/system/admins/${row.id}`, { enabled: value });
    row.enabled = value;
    ElMessage.success('状态已更新，该管理员已下线');
    return true;
  } catch {
    return false;
  } finally {
    saving.value = false;
  }
}
function editUser(row?: Admin) {
  editingId.value = row?.id || '';
  userForm.value = {
    username: row?.username || '',
    password: '',
    enabled: row?.enabled ?? 1,
    roles: [...(row?.roles || [])],
  };
  userDialog.value = true;
}
async function saveUser() {
  if (!editingId.value && !userForm.value.password) {
    ElMessage.error('请填写至少6位密码');
    return;
  }
  if (userForm.value.password && userForm.value.password.length < 6) {
    ElMessage.error('密码至少6位');
    return;
  }
  saving.value = true;
  try {
    const body = {
      username: userForm.value.username,
      enabled: userForm.value.enabled,
      roles: userForm.value.roles,
      ...(userForm.value.password ? { password: userForm.value.password } : {}),
    };
    await (editingId.value
      ? requestClient.put(`/system/admins/${editingId.value}`, body)
      : requestClient.post('/system/admins', body));
    userDialog.value = false;
    userForm.value.password = '';
    ElMessage.success('已保存，该管理员已下线');
    await load();
  } finally {
    saving.value = false;
  }
}
async function revoke(row: Admin) {
  try {
    await ElMessageBox.confirm(
      `确定将 ${row.username} 踢下线？该账号所有已登录设备都需要重新登录。`,
      '确认踢下线',
      { type: 'warning' },
    );
  } catch {
    return;
  }
  saving.value = true;
  try {
    await requestClient.post(`/system/admins/${row.id}/revoke`);
    ElMessage.success('已踢下线');
  } finally {
    saving.value = false;
  }
}
function editRole(row?: Role) {
  editingRole.value = !!row;
  roleForm.value = row
    ? { ...row, permissions: [...row.permissions] }
    : { code: '', name: '', permissions: [] };
  roleDialog.value = true;
}
async function saveRole() {
  saving.value = true;
  try {
    await requestClient.put('/system/roles', roleForm.value);
    roleDialog.value = false;
    ElMessage.success('角色已保存，关联管理员需重新登录');
    await load();
  } finally {
    saving.value = false;
  }
}
async function saveConfig() {
  if (Object.values(invalidFields.value).some(Boolean)) {
    ElMessage.error('请先修正配置项中的错误');
    return;
  }
  saving.value = true;
  try {
    await requestClient.put('/system/app-config', {
      values: Object.fromEntries(
        Object.entries(config.value).filter(([key]) =>
          visibleBusinessField(key),
        ),
      ),
    });
    ElMessage.success('已保存，下次请求生效');
    await load();
  } finally {
    saving.value = false;
  }
}
watch(
  () => route.path,
  () => {
    page.value = 1;
    tab.value = String(route.meta.resource);
    userDialog.value = false;
    roleDialog.value = false;
    load();
  },
  { immediate: true },
);
</script>
<template>
  <Page :title="isConfig ? '小程序配置' : '系统管理'">
    <ElAlert
      v-if="errorMessage"
      :title="errorMessage"
      type="error"
      show-icon
      :closable="false"
      class="mb-4"
    />
    <ElCard v-loading="busy">
      <template v-if="isConfig">
        <ElAlert
          title="保存后新处理请求立即受开关控制，小程序入口需刷新用户信息后更新；历史记录及处理结果保留。功能开关与积分计费独立。配音关闭后首页入口隐藏，底部原生配音页显示暂停开放。"
          type="info"
          :closable="false"
          class="mb-4"
        />
        <ElForm
          class="miniapp-config-form"
          label-position="top"
          :disabled="!canSave || saving"
        >
          <ElTabs v-model="configTab">
            <ElTabPane
              v-for="group in configLayout"
              :key="group.id"
              :label="group.label"
              :name="group.code"
            >
              <ElAlert
                v-if="group.code === 'notifications'"
                title="关闭固定版本：匹配用户授权时的小程序版本。开启：统一使用指定版本。旧任务或缺少有效版本时使用指定版本兜底；修改不会改变已发送的通知。"
                type="info"
                :closable="false"
                class="mb-4"
              />
              <p v-if="group.code === 'video_processing'" class="mb-4 text-sm">
                本地修复引擎、执行位置和云端凭据请前往
                <RouterLink
                  to="/creatorhub/ai-config?tab=video"
                  class="text-primary"
                >
                  AI 服务配置 → 视频处理
                </RouterLink>
                设置。下方保留上传方式和视频上传限制。
              </p>
              <p v-if="group.code === 'image_processing'" class="mb-4 text-sm">
                图片处理方式与运行环境请前往
                <RouterLink
                  to="/creatorhub/ai-config?tab=image"
                  class="text-primary"
                >
                  AI 服务配置 → 图片处理
                </RouterLink>
                设置。
              </p>
              <div
                v-if="group.code === 'video_processing'"
                class="grid gap-4 md:grid-cols-2"
              >
                <ElCard
                  v-for="section in videoProcessingSections(group)"
                  :key="section.code"
                  class="config-section"
                  :data-config-group="section.code"
                  shadow="never"
                  :header="section.label"
                >
                  <div class="config-grid">
                    <AppConfigField
                      v-for="field in section.fields"
                      :key="`${configGeneration}-${field.key}`"
                      :field="field"
                      :model-value="config[field.key]"
                      @update:model-value="
                        (value) => (config[field.key] = value)
                      "
                      @validity-change="
                        (valid) => (invalidFields[field.key] = !valid)
                      "
                    />
                  </div>
                </ElCard>
              </div>
              <template v-else-if="group.code === 'ads' && group.fields.length">
                <div class="ad-guide-actions">
                  <ElButton link type="primary" @click="adGuideDialog = true">
                    所有广告说明
                  </ElButton>
                </div>
                <div class="ad-config-rows">
                <div
                  v-for="(block, blockIndex) in adBlocks(group)"
                  :key="`ad-block-${configGeneration}-${block.key}`"
                  class="ad-config-block"
                  :style="{ borderLeftColor: adBlockColor(blockIndex) }"
                >
                <div
                  v-for="(row, rowIndex) in block.rows"
                  :key="`ad-row-${configGeneration}-${rowIndex}`"
                  class="ad-config-row"
                  :class="{ 'ad-config-row--single': row.length === 1, 'ad-config-row--triple': row.length === 3 }"
                >
                  <AppConfigField
                    v-for="field in row"
                    :key="`${configGeneration}-${field.key}`"
                    class="ad-config-field"
                    :field="field"
                    :model-value="config[field.key]"
                    @update:model-value="
                      (value) => (config[field.key] = value)
                    "
                    @validity-change="
                      (valid) => (invalidFields[field.key] = !valid)
                    "
                  >
                    <template #label>
                      <span class="inline-flex items-center gap-1">
                        {{ field.label }}
                        <span
                          v-if="AD_TYPE_LABELS[field.key]"
                          class="ad-type-tag"
                          :class="`ad-type-tag--${AD_TYPE_LABELS[field.key].tone}`"
                        >
                          {{ AD_TYPE_LABELS[field.key].text }}
                        </span>
                        <ElTooltip
                          v-if="field.description || AD_FIELD_HINTS[field.key]"
                          placement="top"
                          :show-after="120"
                        >
                          <span class="hint-icon" aria-label="配置说明">?</span>
                          <template #content>
                            <div
                              style="
                                max-width: 320px;
                                line-height: 1.7;
                                white-space: normal;
                              "
                            >
                              {{ field.description || AD_FIELD_HINTS[field.key] }}
                            </div>
                          </template>
                        </ElTooltip>
                      </span>
                    </template>
                  </AppConfigField>
                </div>
                </div>
                </div>
                <div class="ad-config-row ad-config-row--single ad-payment-row">
                  <span class="ad-payment-label">
                    支付订单详情页广告
                    <span class="ad-type-tag">支付订单详情页广告</span>
                    <ElTooltip placement="top" :show-after="120">
                      <span class="hint-icon" aria-label="配置说明">?</span>
                      <template #content>
                        <div
                          style="
                            max-width: 320px;
                            line-height: 1.7;
                            white-space: normal;
                          "
                        >
                          {{ PAYMENT_AD_HINT }}
                        </div>
                      </template>
                    </ElTooltip>
                  </span>
                </div>
              </template>
              <div v-else-if="group.fields.length" class="config-grid">
                <AppConfigField
                  v-for="field in group.fields.filter(
                    (item) =>
                      item.key !== 'wxTaskMessageStateFixed' &&
                      item.key !== 'maintenanceNotice' &&
                      item.key !== 'homeNotice' &&
                      visibleBusinessField(item.key),
                  )"
                  :key="`${configGeneration}-${field.key}`"
                  :field="field"
                  :model-value="config[field.key]"
                  @update:model-value="(value) => (config[field.key] = value)"
                  @validity-change="
                    (valid) => (invalidFields[field.key] = !valid)
                  "
                >
                  <template #label>
                    <span class="inline-flex items-center gap-2"><IconifyIcon
                        v-if="outputIcons[field.key]"
                        :icon="outputIcons[field.key]!.icon"
                        :style="{ color: outputIcons[field.key]!.color }"
                        class="size-5 shrink-0"
                        aria-hidden="true"
                      />{{ field.label
                      }}<ElTag
                        v-if="field.key === 'wechatOutputMode'"
                        size="small"
                        type="success"
                        effect="plain"
                        >公众号图文</ElTag><ElTooltip
                        v-if="field.key === 'wxTaskMessageState'"
                        placement="top"
                        :show-after="120"
                        popper-class="subscribe-env-tooltip"
                      >
                        <span class="hint-icon" aria-label="小程序环境说明">?</span>
                        <template #content>
                          <div
                            style="
                              max-width: 340px;
                              line-height: 1.7;
                              white-space: normal;
                            "
                          >
                            <p style="margin: 0 0 6px; font-weight: 600">
                              只管「点开通知跳到哪个版本」，不影响通知能否发送
                            </p>
                            <p style="margin: 0 0 6px">
                              ·
                              <b>关闭「固定使用此版本」（默认）</b
                              >：按用户当时授权并提交任务的版本跳转——在开发版授权就跳开发版，体验版跳体验版，正式版跳正式版。
                            </p>
                            <p style="margin: 0 0 6px">
                              ·
                              <b>开启「固定使用此版本」</b
                              >：所有通知统一跳到上面选中的版本，忽略用户授权时的版本。
                            </p>
                            <p style="margin: 0 0 6px">
                              ·
                              <b>关闭时下拉不是无效的</b
                              >：关闭后按用户授权版本跳转，这个下拉作为<b>兜底版本</b>，用于旧任务或任务没记录版本的通知。
                            </p>
                            <p style="margin: 0 0 6px">
                              ·
                              <b>注意</b
                              >：开发版／体验版只有开发者、体验成员能打开，普通用户点了会提示无法打开。正式上线前请选「正式版」，否则老任务的通知会把用户带到打不开的页面。
                            </p>
                            <p style="margin: 0">
                              ·
                              <b>生效范围</b
                              >：只影响尚未发送的通知，已发送的不变。
                            </p>
                          </div>
                        </template>
                      </ElTooltip></span>
                    <span
                      v-if="field.key === 'wxTaskMessageState'"
                      class="ml-3 inline-flex items-center gap-2 text-sm"
                      ><ElSwitch
                        :model-value="config.wxTaskMessageStateFixed === true"
                        @update:model-value="
                          (value) =>
                            (config.wxTaskMessageStateFixed = Boolean(value))
                        "
                      />固定使用此版本</span>
                    <ElButton
                      v-if="field.key === 'wechatOutputMode'"
                      class="ml-2"
                      size="small"
                      type="primary"
                      plain
                      :disabled="false"
                      @click="wechatCookieDialog = true"
                    >
                      Cookie 配置
                    </ElButton>
                    <ElButton
                      v-if="field.key === 'douyinOutputMode'"
                      class="ml-2"
                      size="small"
                      type="primary"
                      plain
                      :disabled="false"
                      @click="douyinCookieDialog = true"
                    >
                      登录态配置
                    </ElButton>
                    <ElButton
                      v-if="field.key === 'doubaoOutputMode'"
                      class="ml-2"
                      size="small"
                      type="primary"
                      plain
                      :disabled="false"
                      @click="doubaoCookieDialog = true"
                    >
                      Cookie 配置
                    </ElButton>
                  </template>
                  <template
                    v-if="
                      field.key === 'maintenanceMode' ||
                      field.key === 'showHomeNotice' ||
                      field.key === 'wxTaskMessageState'
                    "
                    #extra
                  >
                    <div
                      v-if="field.key === 'wxTaskMessageState'"
                      class="config-role-hint"
                    >
                      {{
                        config.wxTaskMessageStateFixed === true
                          ? '当前：所有通知统一跳到上面选中的版本。'
                          : '当前：跟随用户授权版本；上面选中的版本只作兜底（旧任务或任务没记录版本时使用），所以关闭时仍需选择。'
                      }}
                    </div>
                    <div v-else class="config-inline-notice">
                      <ElInput
                        :model-value="
                          String(
                            config[
                              field.key === 'maintenanceMode'
                                ? 'maintenanceNotice'
                                : 'homeNotice'
                            ] ?? '',
                          )
                        "
                        type="textarea"
                        :rows="2"
                        :maxlength="
                          field.key === 'maintenanceMode' ? 200 : 2000
                        "
                        :placeholder="
                          field.key === 'maintenanceMode'
                            ? '维护模式开启时展示给用户的公告，例如“系统升级中，预计 30 分钟后恢复”'
                            : '显示在小程序首页的公告文字，留空则不显示'
                        "
                        @update:model-value="
                          (value) =>
                            (config[
                              field.key === 'maintenanceMode'
                                ? 'maintenanceNotice'
                                : 'homeNotice'
                            ] = value)
                        "
                      />
                    </div>
                  </template>
                </AppConfigField>
              </div>
              <div
                v-if="group.children.length"
                class="grid gap-4 md:grid-cols-2"
              >
                <ElCard
                  v-for="child in group.children"
                  :key="child.id"
                  class="config-section"
                  :data-config-group="child.code"
                  shadow="never"
                  :header="child.label"
                >
                  <p v-if="child.code === 'audio_to_text'" class="mb-4 text-sm">
                    语音识别方式、模型与 API Key 请前往
                    <RouterLink
                      to="/creatorhub/ai-config?tab=asr"
                      class="text-primary"
                    >
                      AI 服务配置 → ASR
                    </RouterLink>
                    设置。
                  </p>
                  <p v-if="child.code === 'image'" class="mb-4 text-sm">
                    图片处理方式与运行环境请前往
                    <RouterLink
                      to="/creatorhub/ai-config?tab=image"
                      class="text-primary"
                    >
                      AI 服务配置 → 图片处理
                    </RouterLink>
                    设置。
                  </p>
                  <div
                    v-if="child.code === 'video_notes'"
                    class="notes-settings"
                  >
                    <AppConfigField
                      v-for="field in child.fields.filter(
                        (item) => item.key === 'showVideoNotes',
                      )"
                      :key="`${configGeneration}-${field.key}`"
                      class="notes-master-switch"
                      :field="field"
                      :model-value="config[field.key]"
                      @update:model-value="
                        (value) => (config[field.key] = value)
                      "
                    >
                      <template #extra>
                        <div
                          v-if="slotFieldsFor(field.key).length"
                          class="slot-children"
                        >
                          <div
                            v-for="childField in slotFieldsFor(field.key)"
                            :key="`${configGeneration}-slot-${field.key}-${childField.key}`"
                            class="slot-child-row"
                          >
                            <span class="slot-child-head">
                              {{ childField.label }}
                              <ElTooltip
                                placement="top"
                                :show-after="120"
                              >
                                <span
                                  class="hint-icon"
                                  :aria-label="`${childField.label}说明`"
                                  >?</span
                                >
                                <template #content>
                                  <div class="slot-hint-content">
                                    {{ childField.description }}
                                  </div>
                                </template>
                              </ElTooltip>
                            </span>
                            <ElInputNumber
                              v-if="childField.control === 'number'"
                              :model-value="
                                typeof config[childField.key] === 'number'
                                  ? config[childField.key]
                                  : undefined
                              "
                              :min="childField.min ?? 1"
                              :max="childField.max"
                              @update:model-value="
                                (value) =>
                                  (config[childField.key] = value ?? 0)
                              "
                            />
                            <EffectImageField
                              v-else-if="childField.control === 'input'"
                              :field="childField"
                              :model-value="
                                typeof config[childField.key] === 'string'
                                  ? config[childField.key]
                                  : ''
                              "
                              @update:model-value="
                                (value) =>
                                  (config[childField.key] = value)
                              "
                              @validity-change="
                                (valid) =>
                                  (invalidFields[childField.key] = !valid)
                              "
                            />
                            <ElSwitch
                              v-else
                              :model-value="config[childField.key] === true"
                              @update:model-value="
                                (value) =>
                                  (config[childField.key] = Boolean(value))
                              "
                            />
                          </div>
                        </div>
                      </template>
                      <template #label>显示视频笔记（总开关）</template>
                    </AppConfigField>
                    <fieldset
                      class="notes-config-grid"
                      :disabled="config.showVideoNotes === false"
                      :inert="config.showVideoNotes === false || undefined"
                      aria-label="视频笔记子功能与文案"
                    >
                      <AppConfigField
                        v-for="field in videoNotesChildFields(child.fields)"
                        :key="`${configGeneration}-${field.key}`"
                        :class="{
                          'notes-learning-switch': videoNotesLearningKeys.has(
                            field.key,
                          ),
                        }"
                        :field="field"
                        :model-value="config[field.key]"
                        @update:model-value="
                          (value) => (config[field.key] = value)
                        "
                        @validity-change="
                          (valid) => (invalidFields[field.key] = !valid)
                        "
                      />
                    </fieldset>
                  </div>
                  <div v-else class="config-grid">
                    <div
                      v-if="
                        child.fields.some(
                          (item) => item.key === 'videoTextUploadMode',
                        )
                      "
                      class="upload-mode-split"
                    >
                      <div class="upload-mode-block">
                        <div class="upload-mode-title">本地视频上传方式</div>
                        <ElRadioGroup
                          :model-value="String(config.videoTextUploadMode ?? 'server')"
                          @update:model-value="
                            (value) =>
                              (config.videoTextUploadMode = String(value))
                          "
                        >
                          <ElRadio value="server">上传到服务</ElRadio>
                          <ElRadio value="cloud">上传到云存储</ElRadio>
                        </ElRadioGroup>
                        <p class="upload-mode-desc">
                          上传到服务=视频经小程序接口传到本机服务器处理：服务器把视频本地解码成 16k 单声道音频，云端 ASR 走 WebSocket 流式推送、本地 ASR 用本机模型识别；同一视频（内容相同、识别配置相同）会复用已识别文案，不重复识别。
                          <br />上传到云存储=小程序直传七牛云存储，服务器只接收文件地址并把公网地址交给云端 ASR（当前支持阿里云百炼），省掉中转流量与本地解码；该方式没有本地文件算内容指纹，不复用文案缓存。非百炼云端 ASR 仍按原有链路（服务器下载、本地解码后识别）。保存后新任务生效。
                        </p>
                      </div>
                      <div class="upload-mode-vertical-line"></div>
                      <div class="upload-mode-block">
                        <div class="upload-mode-title">分享链接方式</div>
                        <p class="upload-mode-desc">
                          无需配置。用户在小程序粘贴分享链接，服务器解析后带平台请求头下载视频到缓存（平台视频有防盗链，只有服务器能带头拉取，下载这一步省不掉）。
                          <br />阿里云百炼：把缓存的公网地址交给百炼异步转写，服务器不再把视频解码成音频流、也不再走 WebSocket 推流，省掉本地解码开销。
                          <br />原有链路（非百炼云端 ASR、本地 ASR）：服务器先把视频本地解码成 16k 单声道音频，云端 ASR 通过 WebSocket 流式推送识别、本地 ASR 用本机模型识别；同一视频识别过会优先复用文案缓存，不重复下载。
                        </p>
                      </div>
                    </div>
                    <AppConfigField
                      v-for="field in child.fields.filter(
                        (item) =>
                          visibleBusinessField(item.key) &&
                          !slotKeys.has(item.key) &&
                          item.key !== 'videoTextUploadMode',
                      )"
                      :key="`${configGeneration}-${field.key}`"
                      :field="field"
                      :model-value="config[field.key]"
                      @update:model-value="
                        (value) => (config[field.key] = value)
                      "
                      @validity-change="
                        (valid) => (invalidFields[field.key] = !valid)
                      "
                    >
                      <template #extra>
                        <div
                          v-if="slotFieldsFor(field.key).length"
                          class="slot-children"
                        >
                          <div
                            v-for="childField in slotFieldsFor(field.key)"
                            :key="`${configGeneration}-slot-${field.key}-${childField.key}`"
                            class="slot-child-row"
                          >
                            <span class="slot-child-head">
                              {{ childField.label }}
                              <ElTooltip
                                placement="top"
                                :show-after="120"
                              >
                                <span
                                  class="hint-icon"
                                  :aria-label="`${childField.label}说明`"
                                  >?</span
                                >
                                <template #content>
                                  <div class="slot-hint-content">
                                    {{ childField.description }}
                                  </div>
                                </template>
                              </ElTooltip>
                            </span>
                            <ElInputNumber
                              v-if="childField.control === 'number'"
                              :model-value="
                                typeof config[childField.key] === 'number'
                                  ? config[childField.key]
                                  : undefined
                              "
                              :min="childField.min ?? 1"
                              :max="childField.max"
                              @update:model-value="
                                (value) =>
                                  (config[childField.key] = value ?? 0)
                              "
                            />
                            <EffectImageField
                              v-else-if="childField.control === 'input'"
                              :field="childField"
                              :model-value="
                                typeof config[childField.key] === 'string'
                                  ? config[childField.key]
                                  : ''
                              "
                              @update:model-value="
                                (value) =>
                                  (config[childField.key] = value)
                              "
                              @validity-change="
                                (valid) =>
                                  (invalidFields[childField.key] = !valid)
                              "
                            />
                            <ElSwitch
                              v-else
                              :model-value="config[childField.key] === true"
                              @update:model-value="
                                (value) =>
                                  (config[childField.key] = Boolean(value))
                              "
                            />
                          </div>
                        </div>
                      </template>
                      <template #label>
                        <span class="inline-flex items-center gap-2"><IconifyIcon
                            v-if="outputIcons[field.key]"
                            :icon="outputIcons[field.key]!.icon"
                            :style="{ color: outputIcons[field.key]!.color }"
                            class="size-5 shrink-0"
                            aria-hidden="true"
                          />{{ field.label
                          }}<ElTag
                            v-if="field.key === 'wechatOutputMode'"
                            size="small"
                            type="success"
                            effect="plain"
                            >公众号图文</ElTag></span
                        >
                        <span
                          v-if="field.key === 'wxTaskMessageState'"
                          class="ml-3 inline-flex items-center gap-2 text-sm"
                          ><ElSwitch
                            :model-value="
                              config.wxTaskMessageStateFixed === true
                            "
                            @update:model-value="
                              (value) =>
                                (config.wxTaskMessageStateFixed =
                                  Boolean(value))
                            "
                          />固定使用此版本</span>
                        <ElButton
                          v-if="field.key === 'wechatOutputMode'"
                          class="ml-2"
                          size="small"
                          type="primary"
                          plain
                          :disabled="false"
                          @click="wechatCookieDialog = true"
                        >
                          Cookie 配置
                        </ElButton>
                        <ElButton
                          v-if="field.key === 'douyinOutputMode'"
                          class="ml-2"
                          size="small"
                          type="primary"
                          plain
                          :disabled="false"
                          @click="douyinCookieDialog = true"
                        >
                          登录态配置
                        </ElButton>
                        <ElButton
                          v-if="field.key === 'doubaoOutputMode'"
                          class="ml-2"
                          size="small"
                          type="primary"
                          plain
                          :disabled="false"
                          @click="doubaoCookieDialog = true"
                        >
                          Cookie 配置
                        </ElButton>
                      </template>
                    </AppConfigField>
                  </div>
                </ElCard>
              </div>
            </ElTabPane>
          </ElTabs>
          <ElFormItem class="mt-4">
            <ElButton
              v-if="canSave"
              type="primary"
              :loading="saving"
              :disabled="busy || !!errorMessage || !configLayout.length"
              @click="saveConfig"
            >
              保存配置
</ElButton><ElButton @click="load">重新加载</ElButton>
          </ElFormItem>
        </ElForm>
      </template>
      <ElTabs v-else v-model="tab">
        <ElTabPane
          v-if="route.meta.resource === 'admins'"
          label="管理员"
          name="admins"
        >
          <div class="mb-4 flex flex-wrap gap-2">
            <ElInput
              v-model="keyword"
              placeholder="搜索账号"
              style="width: 220px"
              clearable
              @keyup.enter="
                page = 1;
                load();
              "
            /><ElSelect
              v-model="enabled"
              clearable
              placeholder="全部状态"
              style="width: 140px"
            >
              <ElOption label="启用" :value="1" /><ElOption
                label="禁用"
                :value="0"
              />
</ElSelect><ElButton
              @click="
                page = 1;
                load();
              "
            >
              查询
</ElButton><ElButton
              v-if="access.accessCodes.includes('admins:create')"
              type="primary"
              @click="editUser()"
            >
              新增管理员
            </ElButton>
          </div>
          <ElTable :data="admins" empty-text="暂无管理员">
            <ElTableColumn prop="username" label="账号" /><ElTableColumn
              label="状态"
            >
              <template #default="{ row }">
                <ElSwitch
                  :model-value="row.enabled"
                  :active-value="1"
                  :inactive-value="0"
                  active-text="启用"
                  inactive-text="禁用"
                  inline-prompt
                  aria-label="管理员启用状态"
                  :disabled="!canSave"
                  :loading="saving"
                  :before-change="() => toggleAdmin(row as Admin)"
                />
              </template>
</ElTableColumn><ElTableColumn label="角色">
              <template #default="{ row }">
                {{
                  row.roles
                    .map(
                      (code: string) =>
                        roles.find((r) => r.code === code)?.name || code,
                    )
                    .join('、') || '无'
                }}
              </template>
</ElTableColumn><ElTableColumn label="创建时间">
              <template #default="{ row }">
                {{ new Date(row.created * 1000).toLocaleString() }}
              </template>
</ElTableColumn><ElTableColumn
              v-if="canSave || access.accessCodes.includes('admins:revoke')"
              label="操作"
              width="240"
            >
              <template #default="{ row }">
                <ElButton v-if="canSave" link @click="editUser(row as Admin)">
                  编辑 / 重置密码
</ElButton><ElButton
                  v-if="access.accessCodes.includes('admins:revoke')"
                  link
                  :disabled="saving"
                  @click="revoke(row as Admin)"
                >
                  踢下线
                </ElButton>
              </template>
            </ElTableColumn>
          </ElTable>
          <ElPagination
            v-model:current-page="page"
            :page-size="20"
            :total="total"
            layout="total, prev, pager, next, jumper, slot"
            class="mt-4"
            @current-change="load"
            style="flex-wrap: wrap; row-gap: 8px; justify-content: center"
          >
            <ElButton
              size="small"
              :disabled="page <= 1"
              @click="
                page = 1;
                load();
              "
            >
              首页
</ElButton><ElButton
              size="small"
              :disabled="page >= Math.max(1, Math.ceil(total / 20))"
              @click="
                page = Math.max(1, Math.ceil(total / 20));
                load();
              "
            >
              末页
            </ElButton>
          </ElPagination>
        </ElTabPane>
        <ElTabPane
          v-if="route.meta.resource === 'roles'"
          label="角色权限"
          name="roles"
        >
          <ElButton
            v-if="canSave"
            type="primary"
            class="mb-4"
            @click="editRole()"
          >
            新增角色
</ElButton><ElTable :data="roles" empty-text="暂无角色">
            <ElTableColumn prop="name" label="角色" /><ElTableColumn
              prop="code"
              label="代码"
            /><ElTableColumn label="权限数量">
              <template #default="{ row }">
                {{ row.permissions.length }}
              </template>
</ElTableColumn><ElTableColumn label="操作">
              <template #default="{ row }">
                <ElButton
                  v-if="canSave"
                  link
                  :disabled="row.code === 'superadmin'"
                  @click="editRole(row as Role)"
                >
                  {{ row.code === 'superadmin' ? '内置角色' : '编辑权限' }}
                </ElButton>
              </template>
            </ElTableColumn>
          </ElTable>
        </ElTabPane>
      </ElTabs>
    </ElCard>
    <ElDialog
      v-if="isConfig"
      v-model="wechatCookieDialog"
      title="微信视频号 Cookie 配置"
      width="min(1100px, 94vw)"
      top="5vh"
      destroy-on-close
    >
      <WechatCookie v-if="wechatCookieDialog" :can-save="canSave" />
    </ElDialog>
    <ElDialog
      v-if="isConfig"
      v-model="douyinCookieDialog"
      title="抖音登录态配置"
      width="min(900px, 94vw)"
      top="5vh"
      destroy-on-close
    >
      <DouyinCookie v-if="douyinCookieDialog" :can-save="canSave" />
    </ElDialog>
    <ElDialog
      v-if="isConfig"
      v-model="doubaoCookieDialog"
      title="豆包登录态配置"
      width="min(760px, 94vw)"
      top="5vh"
      destroy-on-close
    >
      <DoubaoCookie v-if="doubaoCookieDialog" :can-save="canSave" />
    </ElDialog>
    <ElDialog
      v-if="isConfig"
      v-model="adGuideDialog"
      title="所有广告说明"
      width="min(900px, 94vw)"
      top="8vh"
      destroy-on-close
    >
      <ElTable :data="AD_GUIDE_ROWS" border style="width: 100%">
        <ElTableColumn prop="type" label="广告类型" min-width="140" />
        <ElTableColumn prop="timing" label="出现时机" min-width="240" />
        <ElTableColumn prop="setup" label="微信后台操作" min-width="220" />
        <ElTableColumn label="你项目" width="90">
          <template #default="{ row }">
            <span :class="`ad-guide-status ad-guide-status--${row.tone}`">
              {{ row.status }}
            </span>
          </template>
        </ElTableColumn>
      </ElTable>
      <p class="ad-guide-note">
        「微信后台操作」说明是否需要在微信公众平台后台开启或新建广告位。支付订单详情页广告需在微信后台一键开启，无需小程序代码；仅对微信支付普通商户模式的交易订单生效。
      </p>
    </ElDialog>
    <ElDialog
      v-model="userDialog"
      :title="editingId ? '编辑管理员' : '新增管理员'"
      width="560px"
      @closed="userForm.password = ''"
    >
      <ElForm label-width="100px">
        <ElFormItem label="账号">
          <ElInput
            v-model="userForm.username"
            maxlength="64"
            autocomplete="off"
          />
</ElFormItem><ElFormItem :label="editingId ? '新密码' : '密码'">
          <ElInput
            v-model="userForm.password"
            type="password"
            show-password
            autocomplete="new-password"
            :placeholder="editingId ? '留空不修改；至少6位' : '至少6位'"
          />
</ElFormItem><ElFormItem label="启用">
          <ElSwitch
            v-model="userForm.enabled"
            :active-value="1"
            :inactive-value="0"
          />
</ElFormItem><ElFormItem label="角色">
          <ElSelect v-model="userForm.roles" multiple style="width: 100%">
            <ElOption
              v-for="role in roles"
              :key="role.code"
              :label="role.name"
              :value="role.code"
            />
          </ElSelect>
        </ElFormItem>
</ElForm><template #footer>
        <ElButton @click="userDialog = false">取消</ElButton><ElButton type="primary" :loading="saving" @click="saveUser">
          保存
        </ElButton>
      </template>
    </ElDialog>
    <ElDialog v-model="roleDialog" title="角色与权限" width="620px">
      <ElForm label-width="100px">
        <ElFormItem label="角色代码">
          <ElInput
            v-model="roleForm.code"
            :disabled="editingRole"
            placeholder="3至64位小写英文、数字、下划线"
          />
</ElFormItem><ElFormItem label="中文名称">
          <ElInput v-model="roleForm.name" maxlength="100" />
</ElFormItem><ElFormItem label="权限">
          <PermissionTree
            v-if="roleDialog"
            v-model="roleForm.permissions"
            :permissions="permissions"
          />
        </ElFormItem>
</ElForm><template #footer>
        <ElButton @click="roleDialog = false">取消</ElButton><ElButton type="primary" :loading="saving" @click="saveRole">
          保存
        </ElButton>
      </template>
    </ElDialog>
  </Page>
</template>

<style scoped>
.upload-mode-split {
  display: grid;
  grid-column: 1 / -1;
  grid-template-columns: minmax(0, 1fr) 1px minmax(0, 1fr);
  gap: 20px;
  align-items: stretch;
  padding: 2px 0 4px;
}

.upload-mode-block {
  min-width: 0;
}

.upload-mode-title {
  margin-bottom: 10px;
  font-size: 14px;
  font-weight: 600;
  line-height: 22px;
  color: var(--el-text-color-primary);
}

.upload-mode-vertical-line {
  width: 1px;
  background: var(--el-border-color);
}

.upload-mode-desc {
  margin: 10px 0 0;
  font-size: 12px;
  line-height: 1.7;
  color: var(--el-text-color-secondary);
}

.config-section[data-config-group='audio_to_text'] {
  --heading-color: #1d4ed8;
  --heading-background: rgb(59 130 246 / 8%);
}

.config-section[data-config-group='text_to_audio'] {
  --heading-color: #047857;
  --heading-background: rgb(16 185 129 / 8%);
}

.dark .config-section[data-config-group='audio_to_text'] {
  --heading-color: #93c5fd;
}

.dark .config-section[data-config-group='text_to_audio'] {
  --heading-color: #6ee7b7;
}

.config-section[data-config-group='audio_to_text'] :deep(.el-card__header),
.config-section[data-config-group='text_to_audio'] :deep(.el-card__header) {
  font-weight: 600;
  color: var(--heading-color);
  background: var(--heading-background);
  border-inline-start: 4px solid var(--heading-color);
}

.config-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 280px), 1fr));
  gap: 16px;
  align-items: start;
  margin-bottom: 20px;
}

.config-grid > :deep(.el-form-item) {
  grid-column: 1 / -1;
  min-width: 0;
  margin-bottom: 0;
}

.config-grid > :deep(.config-switch) {
  grid-column: auto;
}

/* 广告管理：每个功能一行（ID + 开关），行间用横线分隔，输入框限宽避免过宽。 */
.ad-config-rows {
  display: flex;
  flex-direction: column;
  margin-bottom: 20px;
  max-width: 900px;
}

/* 说明已移到标题旁问号图标，隐藏字段下方重复的描述文字（映射表操作提示保留）。 */
.ad-config-row :deep(.config-description:not(.config-free-hint)) {
  display: none;
}

/* 每个广告功能一个块：左侧彩色边框用于区分功能，块内不再用横线分隔。 */
.ad-config-block {
  border: 1px solid var(--el-border-color-lighter);
  border-left: 4px solid var(--el-color-primary);
  border-radius: 6px;
  padding: 6px 14px;
  margin-bottom: 12px;
  background: var(--el-fill-color-blank);
}

.ad-config-row {
  display: flex;
  flex-wrap: nowrap;
  align-items: center;
  gap: 12px 32px;
  padding: 10px 0;
}

.ad-config-row:first-child {
  padding-top: 10px;
}

.ad-config-row:last-child {
  padding-bottom: 10px;
}

/* ID 输入框与开关等宽并排，避免长描述把开关挤到下一行。 */
.ad-config-field.ad-config-field {
  flex: 0 1 380px;
  width: 380px;
  min-width: 0;
  max-width: 380px;
  margin-bottom: 0;
}

/* 单独成行的字段（激励广告位、看广告免费领取映射表）占满容器宽度。 */
.ad-config-row--single .ad-config-field.ad-config-field {
  flex-basis: 100%;
  width: 100%;
  max-width: 100%;
}

/* 解析结果页一行三个字段（ID、开关、间隔），等比缩小以放进 900px 容器。 */
.ad-config-row--triple .ad-config-field.ad-config-field {
  flex: 1 1 0;
  width: 0;
  min-width: 0;
  max-width: none;
}

.ad-config-field .config-field,
.ad-config-field .config-description {
  max-width: 100%;
  white-space: normal;
}

@media (max-width: 720px) {
  .ad-config-row {
    flex-wrap: wrap;
  }

  .ad-config-field.ad-config-field {
    flex: 0 1 100%;
    width: 100%;
    max-width: 100%;
  }
}

.asr-model-panel {
  padding: 18px 20px;
  margin-bottom: 20px;
  background: var(--el-color-primary-light-9);
  border: 1px solid var(--el-color-primary-light-7);
  border-left: 5px solid var(--el-color-primary);
  border-radius: 10px;
}

.asr-model-heading {
  display: flex;
  flex-wrap: wrap;
  gap: 12px;
  align-items: center;
  color: var(--el-color-primary);
}

.asr-model-caption {
  font-size: 12px;
  color: var(--el-text-color-secondary);
}

.asr-model-name {
  font-size: 24px;
  font-weight: 700;
  line-height: 1.4;
  overflow-wrap: anywhere;
}

.asr-language {
  padding: 5px 10px;
  margin-left: auto;
  font-size: 12px;
  font-weight: 600;
  color: var(--el-color-white);
  background: var(--el-color-primary);
  border-radius: 16px;
}

.asr-model-scene {
  margin-top: 12px;
  font-size: 14px;
  color: var(--el-text-color-primary);
}

.asr-model-note {
  margin-top: 8px;
  font-size: 12px;
  line-height: 1.6;
  color: var(--el-text-color-secondary);
}
</style>

<style scoped>
.notes-settings {
  overflow: hidden;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 8px;
}

.notes-settings > :deep(.notes-master-switch) {
  margin: 0;
  border: 0;
  border-bottom: 1px solid var(--el-border-color-lighter);
  border-radius: 0;
}

.notes-config-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 12px;
  min-width: 0;
  padding: 12px;
  margin: 0;
  border: 0;
}

.notes-config-grid:disabled {
  background: var(--el-fill-color-light);
  opacity: 0.55;
}

.notes-config-grid > :deep(.el-form-item) {
  grid-column: 1 / -1;
  min-width: 0;
  margin-bottom: 0;
}

.notes-config-grid > :deep(.notes-learning-switch) {
  grid-column: auto;
  gap: 6px;
  padding: 10px;
}

.notes-config-grid > :deep(.notes-learning-switch .el-form-item__label) {
  font-size: 13px;
}

.ad-type-tag {
  padding: 1px 6px;
  font-size: 11px;
  line-height: 1.6;
  white-space: nowrap;
  border-radius: 4px;
}

.ad-type-tag--native {
  color: var(--el-color-primary);
  background: var(--el-color-primary-light-9);
}

.ad-type-tag--interstitial {
  color: var(--el-color-warning);
  background: var(--el-color-warning-light-9);
}

.ad-type-tag--reward {
  color: var(--el-color-success);
  background: var(--el-color-success-light-9);
}

.ad-payment-row {
  padding-bottom: 6px;
  border-bottom: none;
}

.ad-payment-label {
  display: inline-flex;
  gap: 6px;
  align-items: center;
  font-size: 13px;
  color: var(--el-text-color-primary);
}

.ad-guide-actions {
  display: flex;
  justify-content: flex-start;
  padding: 0 0 12px;
  border-bottom: 1px solid var(--el-border-color-lighter);
}

.ad-guide-note {
  margin: 12px 0 0;
  font-size: 12px;
  line-height: 1.6;
  color: var(--el-text-color-secondary);
}

.ad-guide-status {
  font-weight: 600;
}

.ad-guide-status--used {
  color: var(--el-color-success);
}

.ad-guide-status--available {
  color: var(--el-color-warning);
}

.ad-guide-status--warn {
  color: var(--el-text-color-regular);
}

.ad-guide-status--muted {
  color: var(--el-text-color-placeholder);
}

.hint-icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 15px;
  height: 15px;
  margin-left: 4px;
  font-size: 11px;
  line-height: 1;
  color: var(--el-color-info);
  cursor: help;
  vertical-align: middle;
  background: var(--el-color-info-light-7);
  border-radius: 50%;
}

.config-role-hint {
  margin-top: 2px;
  font-size: 12px;
  line-height: 1.5;
  color: var(--el-color-primary);
}

/* 槽位控件嵌在功能开关卡片内部，作为一张卡片里的子项。 */
.slot-children {
  grid-column: 1 / -1;
  display: grid;
  gap: 10px;
  margin-top: 12px;
  padding-top: 12px;
  border-top: 1px solid var(--el-border-color-lighter);
}

.slot-child-row {
  display: flex;
  flex-wrap: wrap;
  gap: 6px 12px;
  align-items: center;
  justify-content: space-between;
}

.slot-child-head {
  display: inline-flex;
  align-items: center;
  font-size: 13px;
  color: var(--el-text-color-regular);
}

.slot-hint-content {
  max-width: 320px;
  line-height: 1.7;
  white-space: normal;
}
</style>
