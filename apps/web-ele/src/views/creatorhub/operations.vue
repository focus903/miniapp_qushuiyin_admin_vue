<script setup lang="ts">
import { computed, onDeactivated, onUnmounted, ref, watch } from 'vue';
import { RouterLink, useRoute } from 'vue-router';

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
  ElDropdown,
  ElDropdownItem,
  ElDropdownMenu,
  ElForm,
  ElFormItem,
  ElInput,
  ElInputNumber,
  ElMessage,
  ElMessageBox,
  ElOption,
  ElPagination,
  ElProgress,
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
import AppDatePicker from '#/components/app-date-picker.vue';
import CopyValue from '#/components/copy-value.vue';
import {
  ACCOUNT_TYPES,
  accountTypeLabel,
  accountTypeValue,
} from '#/utils/account-type';
import { adminActionLabel } from '#/utils/admin-action';
import { useBusinessRecordDeletion } from '#/utils/business-record-deletion';
import { featureLabel } from '#/utils/feature-label';
import {
  clearListFilterState,
  loadListFilterState,
  saveListFilterState,
} from '#/utils/list-filter-state';

import BusinessVideoPreview from './business-video-preview.vue';
import LoginHistoryDialog from './login-history-dialog.vue';
import MediaFilePreview from './media-file-preview.vue';
import ParseDetail from './parse-detail.vue';
import ParseTestPreview from './parse-test-preview.vue';
type Row = Record<string, unknown>;
type Result = { items: Row[]; total: number };
const route = useRoute();
const access = useAccessStore();
const resource = computed(() => String(route.meta.resource || 'dashboard'));
const developmentSaving = ref<Record<string, boolean>>({});
async function toggleDevelopment(row: Row): Promise<boolean> {
  const openid = String(row.openid || '');
  if (
    !openid ||
    developmentSaving.value[openid] ||
    !access.accessCodes.includes('users:development')
  )
    return false;
  const development = !(
    row.development === true || Number(row.development) === 1
  );
  try {
    await ElMessageBox.confirm(
      development
        ? '设为开发者后，该用户可在小程序更新服务端元宝 Cookie，并沿用开发者账号不能发起虚拟支付的规则。'
        : '取消开发者后，该用户不能再更新元宝 Cookie，等待中的扫码会话将被取消。',
      `确认${development ? '设置' : '取消'}开发者账号`,
      { type: 'warning' },
    );
  } catch {
    return false;
  }
  developmentSaving.value[openid] = true;
  try {
    const result = await requestClient.put<{
      openid: string;
      development: boolean;
    }>(`/users/${encodeURIComponent(openid)}/development`, { development });
    row.development = result.development;
    if (detailName.value === 'users' && detail.value.openid === openid)
      detail.value.development = result.development;
    ElMessage.success('开发者状态已更新，小程序刷新“我的”页面后更新入口');
    return true;
  } catch {
    return false;
  } finally {
    developmentSaving.value[openid] = false;
  }
}
const kind = ref('');
const page = ref(1);
const size = ref(20);
const rows = ref<Row[]>([]);
const total = ref(0);
const paidCount = ref(0);
const paidAmount = ref(0);
const busy = ref(false);
const error = ref('');
const dates = ref<[Date, Date] | null>(null);
const userCreatedDates = ref<[Date, Date] | null>(null);
const userLoginDates = ref<[Date, Date] | null>(null);
/** 功能统计默认统计范围：当天 00:00:00 ~ 23:59:59。 */
function featureStatsTodayRange(): [Date, Date] {
  const now = new Date();
  return [
    new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0),
    new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59),
  ];
}
const featureStatsDates = ref<[Date, Date] | null>(featureStatsTodayRange());
/** 功能统计单元格的展示项，顺序与后端约定字段一致。 */
type FeatureStatSource = 'feature_total' | 'feature_range';
type FeatureStatKey =
  | 'share_parse_success'
  | 'share_parse_failed'
  | 'transcript_url'
  | 'transcript_upload'
  | 'watermark'
  | 'subtitle'
  | 'image_repair'
  | 'tts';
type FeatureStatRow = {
  key: FeatureStatKey;
  label: string;
  failedKey?: FeatureStatKey;
};
const featureStatRows: FeatureStatRow[] = [
  {
    key: 'share_parse_success',
    failedKey: 'share_parse_failed',
    label: '分享链接解析次数',
  },
  { key: 'transcript_url', label: '链接视频文案提取次数' },
  { key: 'transcript_upload', label: '上传视频文案提取次数' },
  { key: 'watermark', label: '上传视频去水印次数' },
  { key: 'subtitle', label: '上传视频去字幕次数' },
  { key: 'image_repair', label: '图片去水印次数' },
  { key: 'tts', label: '配音次数' },
];
function featureStatNumber(value: unknown): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : 0;
}
/**
 * 读取功能统计数值；undefined / 0 / 非法值统一展示为 0。
 * 兼容后端尚未返回嵌套对象时，用旧的成功/失败字段兜底累计列。
 */
function featureStatValue(
  row: Row,
  source: FeatureStatSource,
  key: FeatureStatKey,
): number {
  const stats = row[source];
  const nested =
    stats && typeof stats === 'object'
      ? (stats as Record<string, unknown>)
      : {};
  const value = nested[key];
  if (value !== undefined && value !== null) return featureStatNumber(value);
  if (source === 'feature_total' && key === 'share_parse_success')
    return featureStatNumber(row.share_parse_success_count);
  if (source === 'feature_total' && key === 'share_parse_failed')
    return featureStatNumber(row.share_parse_failed_count);
  return 0;
}
function defaultFilters(): Record<string, string> {
  return {
    openid: '',
    nickname: '',
    status: '',
    platform: '',
    output_mode: '',
    run_id: '',
    resource_key: '',
    feature: '',
    is_valid: '',
    development: '',
    // 来源小程序 AppID；仅用户列表使用，空表示全部。
    app_id: '',
  };
}
const filters = ref<Record<string, string>>(defaultFilters());
/** 来源小程序清单：用于筛选下拉与列名展示，名称由后端 WX_APPS 配置下发。 */
const appOptions = ref<{ appId: string; name: string }[]>([]);
let appOptionsLoaded = false;
async function ensureAppOptions() {
  if (appOptionsLoaded) return;
  try {
    const list =
      await requestClient.get<{ appId: string; name: string }[]>(
        '/users/sources',
      );
    appOptions.value = Array.isArray(list) ? list : [];
  } catch {
    appOptions.value = [];
  }
  appOptionsLoaded = true;
}
type OperationsListState = {
  filters: Record<string, string>;
  dates: [Date, Date] | null;
  userCreatedDates: [Date, Date] | null;
  userLoginDates: [Date, Date] | null;
  featureStatsDates: [Date, Date] | null;
  page: number;
  trashed: boolean;
};
const persistedListKinds = new Set([
  'users',
  'orders',
  'parses',
  'subtitle',
  'watermark',
]);
function listStateKey(name: string) {
  return `operations:${name}`;
}
function toDateRange(value: unknown): [Date, Date] | null {
  return Array.isArray(value) &&
    value.length === 2 &&
    value[0] instanceof Date &&
    value[1] instanceof Date
    ? [new Date(value[0].getTime()), new Date(value[1].getTime())]
    : null;
}
function captureListState() {
  const name = kind.value;
  if (!persistedListKinds.has(name)) return;
  saveListFilterState(listStateKey(name), {
    filters: { ...filters.value },
    dates: dates.value,
    userCreatedDates: userCreatedDates.value,
    userLoginDates: userLoginDates.value,
    featureStatsDates: featureStatsDates.value,
    page: page.value,
    trashed: trashed.value,
  });
}
function restoreListState(name: string) {
  const saved = loadListFilterState<OperationsListState>(listStateKey(name));
  // 合并默认值：旧版本保存的筛选状态不含新增字段（如 app_id），直接展开会得到 undefined。
  filters.value = saved
    ? { ...defaultFilters(), ...saved.filters }
    : defaultFilters();
  dates.value = toDateRange(saved?.dates);
  userCreatedDates.value = toDateRange(saved?.userCreatedDates);
  userLoginDates.value = toDateRange(saved?.userLoginDates);
  featureStatsDates.value = saved
    ? toDateRange(saved.featureStatsDates) ?? featureStatsTodayRange()
    : featureStatsTodayRange();
  page.value = saved?.page ?? 1;
  trashed.value = saved?.trashed ?? false;
}
/** 从用户列表「功能统计」跳转过来时，URL 查询参数优先于已保存状态。 */
function applyParseRouteQuery() {
  if (kind.value === 'parses') {
    if (typeof route.query.openid === 'string')
      filters.value.openid = route.query.openid;
    if (
      typeof route.query.status === 'string' &&
      ['failed', 'processing', 'success'].includes(route.query.status)
    )
      filters.value.status = route.query.status;
    if (typeof route.query.resource_key === 'string')
      filters.value.resource_key = route.query.resource_key;
    applyStatsDateRange();
    return;
  }
  // 视频去水印 / 去字幕：从功能统计跳转时带 openid 过滤。
  if (kind.value === 'watermark' || kind.value === 'subtitle') {
    if (typeof route.query.openid === 'string')
      filters.value.openid = route.query.openid;
    applyStatsDateRange();
  }
}
/** 把 URL 带过来的功能统计时间范围写入列表日期筛选。 */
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
function parseRecordsLocation(row: Row, status: 'failed' | 'success') {
  return {
    path: '/parse-records',
    query: { openid: String(row.openid || ''), status },
  };
}
/** 功能统计当前时间范围（Unix 秒），随跳转带到目标列表页。 */
function featureStatRangeQuery(): { start: string; end: string } {
  const range = featureStatsDates.value;
  return {
    start: range ? String(Math.floor(range[0].getTime() / 1000)) : '0',
    end: range ? String(Math.floor(range[1].getTime() / 1000)) : '0',
  };
}
/** 功能统计项对应的列表页及筛选参数（与分享链接解析跳转同理）。 */
function featureStatLocation(
  row: Row,
  item: FeatureStatRow,
  status?: 'success' | 'failed',
  timeRange = featureStatRangeQuery(),
) {
  const openid = String(row.openid || '');
  switch (item.key) {
    case 'share_parse_success':
      return {
        path: '/parse-records',
        query: { openid, status: status ?? 'success', ...timeRange },
      };
    case 'transcript_url':
      return {
        path: '/transcript-records',
        query: { openid, source: 'url', ...timeRange },
      };
    case 'transcript_upload':
      return {
        path: '/transcript-records',
        query: { openid, source: 'upload', ...timeRange },
      };
    case 'watermark':
      return { path: '/watermark-tasks', query: { openid, ...timeRange } };
    case 'subtitle':
      return { path: '/video-tasks', query: { openid, ...timeRange } };
    case 'image_repair':
      return {
        path: '/creatorhub/image-records',
        query: { openid, ...timeRange },
      };
    case 'tts':
      return { path: '/tts/records', query: { openid, ...timeRange } };
    default:
      return { path: '/parse-records', query: { openid, ...timeRange } };
  }
}
/** 功能统计项跳转所需的权限资源名。 */
function featureStatPermission(item: FeatureStatRow): string {
  switch (item.key) {
    case 'share_parse_success':
      return 'parses';
    case 'transcript_url':
    case 'transcript_upload':
      return 'transcripts';
    case 'watermark':
      return 'watermark';
    case 'subtitle':
      return 'subtitle';
    case 'image_repair':
      return 'image-records';
    case 'tts':
      return 'tts-records';
    default:
      return '';
  }
}
// 邀请人数弹框：点击用户行的邀请人数后加载该用户邀请的好友列表。
const inviteesOpen = ref(false);
const inviteesOwner = ref('');
const inviteesRows = ref<Row[]>([]);
const inviteesTotal = ref(0);
const inviteesLoading = ref(false);
async function openInvitees(row: Row) {
  const count = Number(row.invite_count ?? 0);
  if (!access.accessCodes.includes('users:read') || count <= 0) return;
  inviteesOwner.value = String(row.openid ?? '');
  inviteesRows.value = [];
  inviteesTotal.value = count;
  inviteesOpen.value = true;
  inviteesLoading.value = true;
  try {
    const data = await requestClient.get<Result>(
      `/operations/users/${encodeURIComponent(inviteesOwner.value)}/invitees`,
      { params: { page: 1, page_size: 100 } },
    );
    inviteesRows.value = Array.isArray(data?.items) ? data.items : [];
    inviteesTotal.value = Number(data?.total ?? count);
  } catch {
    inviteesRows.value = [];
  } finally {
    inviteesLoading.value = false;
  }
}
function formatInviteTime(value: unknown): string {
  const seconds = Number(value ?? 0);
  return seconds > 0 ? new Date(seconds * 1000).toLocaleString('zh-CN') : '—';
}
function openLoginHistory(row: Row) {
  if (!access.accessCodes.includes('users:read')) return;
  loginHistoryOwner.value = String(row.openid);
  loginHistoryOpen.value = true;
}
watch(
  () => route.fullPath,
  () => {
    loginHistoryOpen.value = false;
    inviteesOpen.value = false;
  },
);
onDeactivated(() => {
  loginHistoryOpen.value = false;
  inviteesOpen.value = false;
  captureListState();
});
const overview = ref<Row>({});
const detail = ref<Row>({});
const visible = ref(false);
const detailName = ref('');
const selectedUser = ref('');
const tab = ref('');
const history = ref<Row[]>([]);
const historyTotal = ref(0);
const historyPage = ref(1);
const historyBusy = ref(false);
const loginRecordSelection = ref<Row[]>([]);
const overviewGroups = [
  {
    id: 'general',
    title: '基础数据',
    description: '用户数为累计；解析次数和实际消费积分按记录创建时间筛选。',
    metrics: ['users', 'parses', 'consumed_points'],
  },
  {
    id: 'transcripts',
    title: '视频文案提取',
    description:
      '成功次数包含同步和异步结果，链接、上传是其中的分项。异步任务单独统计，成功率不包含同步失败及取消任务。',
    metrics: [
      'transcript_success',
      'transcript_url_success',
      'transcript_upload_success',
      'text_task_completed',
      'text_task_success_rate',
    ],
  },
  {
    id: 'subtitle',
    title: '视频去字幕',
    description: '已结束任务只计成功和失败，排除取消、处理中及已过期任务。',
    metrics: ['subtitle_completed', 'subtitle_success_rate'],
  },
  {
    id: 'watermark',
    title: '视频去水印',
    description: '已结束任务只计成功和失败，排除取消、处理中及已过期任务。',
    metrics: ['watermark_completed', 'watermark_success_rate'],
  },
];
// 详情只展示一份账户和会员信息，隐藏嵌套对象及重复的套餐编号。
const detailFields = computed(() => {
  const value: Row = { ...detail.value };
  if (detailName.value === 'users') {
    const account = detail.value.account as Row | undefined;
    const membership = detail.value.membership as null | Row | undefined;
    value.balance = account?.balance ?? value.balance;
    value.reserved = account?.reserved ?? value.reserved;
    value.plan_name = membership
      ? value.plan_name || membership.plan_code
      : '无';
    value.expires = membership?.expires ?? null;
    delete value.plan_code;
  }
  return Object.fromEntries(
    Object.entries(value).filter(
      ([key]) =>
        !['account', 'membership', 'related_resources'].includes(key) &&
        !(
          ['parses', 'resources'].includes(detailName.value) &&
          ['association_note', 'share_text', 'source_url'].includes(key)
        ) &&
        !(detailName.value === 'points' && key === 'points'),
    ),
  );
});
const resourceFilesBusy = ref(false);
const resourceFilesError = ref('');
const resourceFilesKey = ref('');
const resourceFilesOpen = ref(false);
const resourceCaption = ref('');
const resourceFiles = ref<Row[]>([]);
const resourceFilesPage = ref(1);
const resourceFilesTotal = ref(0);
const resourceFilesSelected = ref<Row[]>([]);
let resourceFilesVersion = 0;
async function loadResourceFiles() {
  const version = ++resourceFilesVersion;
  resourceFilesBusy.value = true;
  resourceFilesError.value = '';
  resourceFilesSelected.value = [];
  resourceFiles.value = [];
  resourceCaption.value = '';
  try {
    const [result, resourceDetail] = await Promise.all([
      requestClient.get<Result>('/operations/records/files', {
        params: {
          resource_key: resourceFilesKey.value,
          page: resourceFilesPage.value,
          page_size: 20,
        },
      }),
      requestClient.get<Row>(
        `/operations/records/resources/${encodeURIComponent(resourceFilesKey.value)}`,
      ),
    ]);
    if (version === resourceFilesVersion) {
      resourceFiles.value = result.items;
      resourceFilesTotal.value = result.total;
      resourceCaption.value = String(resourceDetail.title || '');
    }
  } catch (error) {
    if (version === resourceFilesVersion)
      resourceFilesError.value =
        error instanceof Error ? error.message : '关联文件加载失败';
  } finally {
    if (version === resourceFilesVersion) resourceFilesBusy.value = false;
  }
}
function openResourceFiles(row: Row) {
  if (!canRead('files')) return;
  resourceFilesKey.value = String(row.resource_key);
  resourceFilesPage.value = 1;
  resourceFilesTotal.value = 0;
  resourceFilesOpen.value = true;
  void loadResourceFiles();
}
watch(resourceFilesOpen, (value) => {
  if (!value) {
    resourceFilesVersion++;
    resourceFilesSelected.value = [];
    resourceFiles.value = [];
    resourceFilesBusy.value = false;
  }
});
watch(kind, () => {
  resourceFilesOpen.value = false;
});
const parseResourcesBusy = ref(false);
const parseResourcesError = ref('');
const parseResourcesOpen = ref(false);
const parseResources = ref<Row[]>([]);
// —— 测试解析：用原始分享内容调用手机端解析逻辑，仅预览不落盘 ——
const parseTestOpen = ref(false);
const parseTestShare = ref('');
function openParseTest(row: Row) {
  if (!canRead('parses') || !row.share_text) return;
  parseTestShare.value = String(row.share_text);
  parseTestOpen.value = true;
}
const parseResourcesShare = ref('');
const parseResourcesNote = ref('');
let parseResourcesVersion = 0;
function clearParseResources() {
  parseResourcesVersion++;
  parseResources.value = [];
  parseResourcesBusy.value = false;
  parseResourcesError.value = '';
  parseResourcesShare.value = '';
  parseResourcesNote.value = '';
}
async function openParseResources(row: Row, fromHistory = false) {
  if (!canRead('parses') || !canRead('resources') || !row.id || !row.share_text)
    return;
  clearParseResources();
  parseResourcesOpen.value = true;
  parseResourcesShare.value = String(row.share_text);
  const currentPath = route.fullPath;
  const version = ++parseResourcesVersion;
  parseResourcesBusy.value = true;
  try {
    const result = await requestClient.get<Row>(
      `/operations/records/parses/${encodeURIComponent(String(row.id))}`,
      {
        params: {
          trashed: !fromHistory && kind.value === 'parses' && trashed.value,
        },
      },
    );
    if (
      version !== parseResourcesVersion ||
      !parseResourcesOpen.value ||
      route.fullPath !== currentPath
    )
      return;
    parseResources.value = Array.isArray(result.related_resources)
      ? result.related_resources
      : [];
    parseResourcesShare.value = String(result.share_text || row.share_text);
    parseResourcesNote.value = String(
      result.association_note ||
        '按完整分享链接匹配当前共享资源，包含缓存及直连模式。',
    );
  } catch (error) {
    if (
      version === parseResourcesVersion &&
      parseResourcesOpen.value &&
      route.fullPath === currentPath
    )
      parseResourcesError.value =
        error instanceof Error ? error.message : '共享资源加载失败，请重试';
  } finally {
    if (version === parseResourcesVersion) parseResourcesBusy.value = false;
  }
}
watch(
  parseResourcesOpen,
  (value) => {
    if (!value) clearParseResources();
  },
  { flush: 'sync' },
);
watch(
  () => route.fullPath,
  () => {
    parseResourcesOpen.value = false;
  },
  { flush: 'sync' },
);
watch(kind, () => {
  parseResourcesOpen.value = false;
});
onDeactivated(() => {
  parseResourcesOpen.value = false;
});
onUnmounted(() => {
  captureListState();
  clearParseResources();
});
const pointsBusy = ref(false);
const pointsError = ref('');
const pointsOpen = ref(false);
const pointsBalance = ref<unknown>(null);
const pointsOwner = ref('');
const pointsPage = ref(1);
const pointsRows = ref<Row[]>([]);
const pointsTotal = ref(0);
let pointsVersion = 0;
async function loadUserPoints() {
  const version = ++pointsVersion;
  pointsBusy.value = true;
  pointsError.value = '';
  pointsRows.value = [];
  try {
    const [user, result] = await Promise.all([
      requestClient.get<Row>(
        `/operations/users/${encodeURIComponent(pointsOwner.value)}`,
      ),
      requestClient.get<Result>('/operations/records/points', {
        params: {
          openid: pointsOwner.value,
          page: pointsPage.value,
          page_size: 20,
        },
      }),
    ]);
    if (version === pointsVersion) {
      pointsBalance.value = (user.account as Row)?.balance ?? null;
      pointsRows.value = result.items;
      pointsTotal.value = result.total;
    }
  } catch (error) {
    if (version === pointsVersion)
      pointsError.value =
        error instanceof Error ? error.message : '积分流水加载失败';
  } finally {
    if (version === pointsVersion) pointsBusy.value = false;
  }
}
function openUserPoints(row: Row) {
  if (!access.accessCodes.includes('points:read')) return;
  pointsOwner.value = String(row.openid);
  pointsBalance.value = null;
  pointsPage.value = 1;
  pointsTotal.value = 0;
  pointsOpen.value = true;
  void loadUserPoints();
}
watch(pointsOpen, (value) => {
  if (!value) {
    pointsVersion++;
    pointsRows.value = [];
    pointsBusy.value = false;
  }
});
watch(kind, () => {
  pointsOpen.value = false;
});

type UserDeletionPreview = {
  openid: string;
  tables: Record<string, number>;
  private_local_files: number;
  cloud_files: number;
  blockers: string[];
  can_delete: boolean;
  preview_token: string;
};
const deletionBusy = ref(false);
const deletionConfirm = ref('');
const deletionError = ref('');
const deletionOpen = ref(false);
const deletionOwner = ref('');
const deletionReason = ref('');
const deletionSaving = ref(false);
const deletionPreview = ref<null | UserDeletionPreview>(null);
let deletionVersion = 0;
const deletionTableLabels: Record<string, string> = {
  user_login_records: '登录记录',
  system_error_logs: '用户相关错误日志',
  user_avatar_files: '用户头像文件',
  sessions: '登录会话',
  client_logs: '客户端日志',
  video_transcripts: '视频文案',
  share_parse_records: '分享解析记录',
  video_subtitle_tasks: '去字幕任务',
  video_watermark_tasks: '去水印任务',
  user_point_records: '积分流水',
  user_reward_records: '奖励记录',
  user_recharge_orders: '充值订单',
  user_feature_usage: '功能用量',
  user_memberships: '会员记录',
  user_point_accounts: '积分账户',
  users: '用户资料',
  virtual_payment_orders: '虚拟支付订单',
  text_extraction_tasks: '文案提取任务',
  worker_tasks: '后台工作任务',
  admin_user_logs_delete: '删除旧用户操作日志',
  admin_user_logs_trim: '清理旧日志关联',
};
const canDeleteUser = computed(
  () =>
    deletionOpen.value &&
    kind.value === 'users' &&
    access.accessCodes.includes('users:delete') &&
    !deletionBusy.value &&
    !deletionSaving.value &&
    deletionPreview.value?.openid === deletionOwner.value &&
    deletionPreview.value?.can_delete === true &&
    deletionPreview.value.blockers.length === 0 &&
    !!deletionPreview.value.preview_token &&
    deletionConfirm.value === deletionOwner.value &&
    !!deletionReason.value.trim() &&
    deletionReason.value.trim().length <= 200,
);
function clearUserDeletion() {
  deletionVersion++;
  deletionOpen.value = false;
  deletionPreview.value = null;
  deletionBusy.value = false;
  deletionConfirm.value = '';
  deletionReason.value = '';
}
async function loadDeletionPreview() {
  if (
    !deletionOpen.value ||
    deletionSaving.value ||
    !access.accessCodes.includes('users:delete')
  )
    return;
  const openid = deletionOwner.value;
  const version = ++deletionVersion;
  deletionBusy.value = true;
  deletionPreview.value = null;
  deletionError.value = '';
  try {
    const result = await requestClient.get<UserDeletionPreview>(
      `/operations/users/${encodeURIComponent(openid)}/deletion-preview`,
    );
    if (version !== deletionVersion) return;
    if (result.openid !== openid) throw new Error('预览用户不一致，请刷新预览');
    deletionPreview.value = result;
  } catch (error) {
    if (version === deletionVersion)
      deletionError.value =
        error instanceof Error ? error.message : '预览加载失败，请重试';
  } finally {
    if (version === deletionVersion) deletionBusy.value = false;
  }
}
async function openUserDeletion(row: Row) {
  if (
    deletionSaving.value ||
    kind.value !== 'users' ||
    !access.accessCodes.includes('users:delete')
  )
    return;
  deletionOwner.value = String(row.openid);
  deletionConfirm.value = '';
  deletionReason.value = '';
  deletionOpen.value = true;
  await loadDeletionPreview();
}
async function submitUserDeletion() {
  if (!canDeleteUser.value || !deletionPreview.value) return;
  const openid = deletionOwner.value;
  const preview_token = deletionPreview.value.preview_token;
  const version = deletionVersion;
  deletionSaving.value = true;
  deletionError.value = '';
  try {
    const result = await requestClient.post<{
      deleted: boolean;
      openid: string;
    }>(`/operations/users/${encodeURIComponent(openid)}/delete`, {
      confirm_openid: deletionConfirm.value,
      preview_token,
      reason: deletionReason.value.trim(),
    });
    if (version !== deletionVersion) return;
    if (!result.deleted || result.openid !== openid)
      throw new Error('删除结果不明确，请刷新预览核对');
    clearUserDeletion();
    visible.value = false;
    pointsOpen.value = false;
    ElMessage.success('用户及其私有数据已删除');
    if (rows.value.length === 1 && page.value > 1) page.value--;
    await load();
  } catch (error) {
    if (version === deletionVersion) {
      deletionPreview.value = null;
      deletionError.value = `${error instanceof Error ? error.message : '删除未完成'}；请刷新预览核对后重试`;
    }
  } finally {
    deletionSaving.value = false;
  }
}
watch(
  deletionOpen,
  (value) => {
    if (!value) clearUserDeletion();
  },
  { flush: 'sync' },
);
watch(() => route.fullPath, clearUserDeletion, { flush: 'sync' });
onDeactivated(clearUserDeletion);
onUnmounted(clearUserDeletion);

const labels: Record<string, string> = {
  register_region: '注册 IP 归属地',
  last_login_region: '最新 IP 归属地',
  region: 'IP 归属地',
  region_source: '解析来源',
  region_resolved_at: '地区解析时间',
  register_ip: '注册 IP',
  last_login_ip: '最新登录 IP',
  last_login_at: '最新登录时间',
  ip: '登录 IP',
  method: '登录方式',
  ledger_user_info: '用户信息',
  avatar: '头像',
  user_info: '用户信息',
  ip_info: 'IP信息',
  member_info: '会员信息',
  time_info: '时间信息',
  nickname: '昵称',
  created_at: '创建时间',
  updated_at: '更新时间',
  is_vip: '会员状态',
  plan_name: '会员套餐',
  share_parse_count: '功能累计',
  feature_stats: '功能统计',
  promotion_info: '邀请信息',
  app_id: '来源小程序',
  source_label: '积分来源',
  remark: '备注',
  source_url: '完整分享链接',
  object_url: '文件地址',
  association_note: '关联说明',
  object_key: '文件路径',
  content_md5: '内容 MD5',
  id: '记录编号',
  openid: '用户 OpenId',
  development: '开发账号',
  status: '状态',
  process_type: '处理类型',
  processor: '处理方式',
  deleted_at: '删除时间',
  deleted_by: '删除管理员ID',
  scene: '场景',
  platform: '平台',
  title: '标题',
  share_text: '原始分享内容',
  error_code: '错误码',
  created: '创建时间',
  finished: '完成时间',
  updated: '更新时间',
  resource_key: '资源标识',
  output_mode: '模式',
  run_id: '批次',
  is_valid: '有效状态',
  upload_status: '上传状态',
  media_type: '媒体类型',
  position: '顺序',
  storage_type: '存储类型',
  storage_ref: '存储引用',
  bucket_code: '存储桶',
  file_size: '文件大小',
  fallback_reason: '回退原因',
  cleanup_pending: '待清理',
  progress: '进度（%）',
  error: '错误原因',
  detected_frames: '修复帧数',
  duration: '时长（秒）',
  provider_credits: '无痕消耗',
  provider_metering: '计费依据',
  provider_progress: '回调进度',
  size: '文件大小',
  width: '视频宽度',
  height: '视频高度',
  x: '区域 X',
  y: '区域 Y',
  w: '区域宽',
  h: '区域高',
  started: '开始时间',
  expires: '到期时间',
  cancelled: '已取消',
  feature: '功能',
  day: '日期',
  balance_before: '变动前积分',
  point_change: '变动积分',
  balance_after: '积分余额',
  points: '积分变动',
  duration_ms: '用量（毫秒）',
  business_id: '业务编号',
  plan_code: '会员套餐',
  starts: '生效时间',
  balance: '积分余额',
  points_used: '消耗积分',
  reserved: '冻结积分',
  used_count: '已用次数',
  reserved_count: '冻结次数',
  used_ms: '已用时长（毫秒）',
  reserved_ms: '冻结时长（毫秒）',
  order_type: '订单类型',
  amount_fen: '金额（元）',
  wx_order_id: '商户单号',
  refund_fen: '累计退款（元）',
  paid_at: '支付时间',
  admin_username: '操作管理员账号',
  admin_id: '管理员编号',
  action: '操作',
  target: '操作目标',
  users: '累计用户数',
  parses: '解析次数',
  consumed_points: '实际消耗积分',
  subtitle_completed: '去字幕已结束任务',
  subtitle_success_rate: '去字幕成功率（%）',
  watermark_completed: '去水印已结束任务',
  watermark_success_rate: '去水印成功率（%）',
  transcript_success: '文案提取成功次数',
  transcript_url_success: '链接文案提取成功次数',
  transcript_upload_success: '上传文案提取成功次数',
  text_task_completed: '异步文案已结束任务',
  text_task_success_rate: '异步文案成功率（%）',
};
const columnMap: Record<string, string[]> = {
  login_records: ['ip', 'region', 'method', 'created'],
  users: [
    'app_id',
    'avatar',
    'user_info',
    'promotion_info',
    'ip_info',
    'member_info',
    'feature_stats',
    'share_parse_count',
    'time_info',
  ],
  parses: [
    'openid',
    'nickname',
    'platform',
    'scene',
    'status',
    'share_text',
    'created',
  ],
  resources: [
    'resource_key',
    'share_text',
    'source_url',
    'platform',
    'output_mode',
    'status',
    'run_id',
    'updated',
  ],
  files: [
    'resource_key',
    'media_type',
    'is_valid',
    'upload_status',
    'output_mode',
    'run_id',
    'file_size',
  ],
  subtitle: [
    'id',
    'openid',
    'nickname',
    'balance',
    'duration',
    'points_used',
    'status',
    'process_type',
    'processor',
    'provider_credits',
    'provider_metering',
    'provider_progress',
    'progress',
    'error',
  ],
  watermark: [
    'id',
    'openid',
    'nickname',
    'balance',
    'duration',
    'points_used',
    'status',
    'process_type',
    'processor',
    'provider_credits',
    'provider_metering',
    'provider_progress',
    'progress',
    'error',
  ],
  points: [
    'openid',
    'nickname',
    'source_label',
    'balance_before',
    'point_change',
    'balance_after',
    'status',
    'updated',
  ],
  memberships: ['openid', 'nickname', 'plan_code', 'starts', 'expires'],
  orders: [
    'openid',
    'nickname',
    'order_type',
    'status',
    'amount_fen',
    'wx_order_id',
    'platform',
    'points',
    'created',
  ],
  usage: ['feature', 'day', 'used_count', 'reserved_count', 'used_ms'],
  logs: ['admin_username', 'action', 'target', 'created'],
};
const trashed = ref(false);
const selected = ref<Row[]>([]);
const recycleSaving = ref(false);
const parseDeleteOpen = ref(false);
const parseDeleteItems = ref<Row[]>([]);
const platformOptions = [
  { value: 'wechat', label: '微信视频号 (wechat)' },
  { value: 'doubao', label: '豆包 (doubao)' },
  { value: 'jimeng', label: '即梦 (jimeng)' },
  { value: 'douyin', label: '抖音 (douyin)' },
  { value: 'xiaohongshu', label: '小红书 (xiaohongshu)' },
  { value: 'bilibili', label: 'B站 (bilibili)' },
  { value: 'kuaishou', label: '快手 (kuaishou)' },
  { value: 'xigua', label: '西瓜视频 (xigua)' },
  { value: 'toutiao', label: '今日头条 (toutiao)' },
  { value: 'weibo', label: '微博 (weibo)' },
  { value: 'dongchedi', label: '懂车帝 (dongchedi)' },
  { value: 'pipixia', label: '皮皮虾 (pipixia)' },
  { value: 'youtube', label: 'YouTube (youtube)' },
];
function normalizePlatformFilter() {
  const value = String(filters.value.platform || '').trim();
  const option = platformOptions.find(
    (item) =>
      item.value === value.toLowerCase() ||
      item.label.split(' (')[0]?.toLowerCase() === value.toLowerCase(),
  );
  filters.value.platform = option?.value || value;
}
const parseColumnWidths: Record<string, number> = {
  nickname: 80,
  platform: 120,
  scene: 128,
  status: 72,
};
const columns = computed(() => {
  if (kind.value === 'users') {
    return columnMap.users || [];
  }
  if (kind.value === 'parses' && trashed.value) {
    return [...(columnMap.parses || []), 'deleted_at', 'deleted_by'];
  }
  return columnMap[kind.value] || [];
});
const task = computed(() => ['subtitle', 'watermark'].includes(kind.value));
const taskColumnWidths: Record<string, number> = {
  id: 260,
  nickname: 72,
  balance: 80,
  points_used: 80,
  status: 72,
  process_type: 92,
  processor: 92,
  provider_credits: 92,
  provider_metering: 92,
  provider_progress: 92,
  progress: 76,
  duration: 76,
  openid: 180,
  error: 180,
  created: 140,
};
function columnLabel(key: string): string {
  if (task.value && key === 'id') return '任务ID';
  if (kind.value === 'points' && key === 'updated') return '结算时间';
  return labels[key] || key;
}
const orderColumnWidths: Record<string, number> = {
  openid: 160,
  nickname: 90,
  order_type: 96,
  status: 110,
  amount_fen: 80,
  wx_order_id: 200,
  platform: 90,
  refund_fen: 108,
  points: 150,
  created: 160,
};
function columnWidth(key: string): number | undefined {
  if (kind.value === 'parses') return parseColumnWidths[key];
  if (kind.value === 'orders') return orderColumnWidths[key];
  if (task.value) return taskColumnWidths[key];
  return undefined;
}
const businessDeletion = useBusinessRecordDeletion(
  () => kind.value,
  async () => {
    visible.value = false;
    selected.value = [];
    await load();
    if (page.value > 1 && rows.value.length === 0) {
      page.value--;
      await load();
    }
  },
);
const {
  allowed: canDeleteBusiness,
  busy: businessDeleteBusy,
  error: businessDeleteError,
} = businessDeletion;
onDeactivated(businessDeletion.reset);
onUnmounted(businessDeletion.reset);
const choices = computed(() => [[resource.value, String(route.meta.title)]]);
const canRecycle = computed(() =>
  access.accessCodes.includes(
    trashed.value ? 'parses:restore' : 'parses:delete',
  ),
);
const canPurge = computed(() => access.accessCodes.includes('parses:purge'));
const canRead = (name: string) =>
  access.accessCodes.includes(
    `${name === 'memberships' ? 'membership' : name}:read`,
  );
/** 积分流水的 feature 与用户列表功能统计项映射；只有功能消费才跳对应记录页。 */
const pointFeatureStatItems: Record<string, FeatureStatRow> = {
  parse_share: featureStatRows[0],
  extract_text_link: featureStatRows[1],
  extract_text_upload: featureStatRows[2],
  remove_watermark: featureStatRows[3],
  remove_watermark_fullscreen: featureStatRows[3],
  remove_subtitle: featureStatRows[4],
  remove_subtitle_fullscreen: featureStatRows[4],
  image_repair: featureStatRows[5],
  tts: featureStatRows[6],
};
function canPointFeatureLink(row: Row) {
  const item = pointFeatureStatItems[String(row.feature || '')];
  return !!item && !!row.openid && canRead(featureStatPermission(item));
}
function pointFeatureLocation(row: Row) {
  const item = pointFeatureStatItems[String(row.feature || '')];
  if (!item) return { path: '', query: {} as Record<string, string> };
  // 用本条流水的发生时间筛选，避免用户列表默认「今天」把历史记录漏掉。
  const created = Number(row.created || 0);
  const timeRange = created
    ? { start: String(Math.max(0, created - 3600)), end: String(created + 3600) }
    : { start: '0', end: '0' };
  return featureStatLocation(row, item, undefined, timeRange);
}
const statusOptions = computed(() => {
  if (task.value) {
    return [
      ['0', '处理中'],
      ['1', '成功'],
      ['2', '失败/取消'],
      ['3', '过期'],
    ];
  }
  if (kind.value === 'points') {
    return [
      ['reserved', '冻结'],
      ['committed', '已入账'],
    ];
  }
  if (kind.value === 'resources') {
    return [
      ['ready', '可用'],
      ['failed', '失败'],
      ['processing', '处理中'],
    ];
  }
  if (kind.value === 'orders') {
    return [
      ['pending', '待支付'],
      ['paid', '已支付'],
      ['manual', '人工发放'],
      ['closed', '已关闭'],
      ['refunded', '已退款'],
      ['refund_review', '退款待核对'],
    ];
  }
  return [
    ['success', '成功'],
    ['failed', '失败'],
    ['processing', '处理中'],
  ];
});
function modeHelp(value: unknown) {
  if (value === 'cache')
    return '缓存：下载并持久保存视频、图片，优先存入已启用且可用的云存储；不可用时保存在服务器本地，后续复用已保存的文件。';
  if (value === 'direct')
    return '直连：保存平台原始媒体地址，不下载持久保存；视频通过服务器流式转发播放，图片使用源地址。链接可能过期或受平台访问限制。';
  return '未知模式';
}
function sourceClass(row: Row) {
  if (typeof row.source_label !== 'string' || !row.source_label)
    return undefined;
  const feature = String(row.feature || '');
  let tone = 'unknown';
  if (['ad', 'new_user', 'signin'].includes(feature)) tone = 'reward';
  else if (['admin_grant', 'admin_package'].includes(feature)) tone = 'manual';
  else if (feature === 'admin_deduct') tone = 'deduct';
  else if (
    [
      'extract_text',
      'image_large',
      'image_repair',
      'parse_share',
      'remove_subtitle',
      'remove_watermark',
      'tts',
    ].includes(feature)
  )
    tone = 'usage';
  return ['point-source', `point-source-${tone}`];
}
function changeClass(value: unknown) {
  const amount = Number(value);
  let tone = 'point-neutral';
  if (amount > 0) tone = 'point-increase';
  else if (amount < 0) tone = 'point-decrease';
  return ['point-change', tone];
}
/** 任务消耗：已结算为实扣；处理中额外标出冻结额度；无流水（老任务或未扣费）显示占位。 */
function pointsUsedText(row: Row): string {
  if (row.points_used === null || row.points_used === undefined) return '—';
  const used = Number(row.points_used);
  const reserved = Number(row.points_reserved || 0);
  return reserved > 0 ? `${used}（冻结 ${reserved}）` : String(used);
}
function parseStatusType(
  row: Row,
): 'danger' | 'info' | 'primary' | 'success' | 'warning' {
  if (row.cancelled) return 'info';
  const types: Record<
    string,
    'danger' | 'info' | 'primary' | 'success' | 'warning'
  > = {
    0: 'primary',
    1: 'success',
    2: 'danger',
    3: 'warning',
    processing: 'primary',
    success: 'success',
    failed: 'danger',
    expired: 'warning',
  };
  return types[String(row.status)] || 'info';
}
/** 用户等级（user_tier）的展示文案：normal=普通用户，premium=优质用户。 */
function userTierLabel(value: unknown): string {
  return String(value) === 'premium' ? '优质用户' : '普通用户';
}
/** 用户等级对应的标签类型：normal=info，premium=success。 */
function userTierTagType(value: unknown): 'info' | 'success' {
  return String(value) === 'premium' ? 'success' : 'info';
}
/** 用户终端平台的展示值，取值统一为小写，存量数据缺省为 android。 */
function userPlatformLabel(value: unknown): string {
  const platform = String(value || '').trim().toLowerCase();
  return platform || 'android';
}
/** 用户备注的展示值，空值以破折号占位。 */
function userRemarkLabel(value: unknown): string {
  const remark = String(value || '').trim();
  return remark || '—';
}
function platformTagStyle(value: unknown) {
  const platform = String(value || '')
    .trim()
    .toLowerCase();
  const hues: Record<string, number> = {
    douyin: 215,
    xiaohongshu: 345,
    kuaishou: 25,
    bilibili: 185,
    youtube: 0,
    weibo: 45,
  };
  const hue =
    hues[platform] ??
    [...platform].reduce(
      (hash, char) => (hash * 31 + (char.codePointAt(0) ?? 0)) % 360,
      0,
    );
  return {
    '--el-tag-text-color': `hsl(${hue} 65% 45%)`,
    '--el-tag-bg-color': `hsl(${hue} 65% 50% / 10%)`,
    '--el-tag-border-color': `hsl(${hue} 65% 50% / 25%)`,
  };
}
function show(key: string, value: unknown, row: Row = {}): string {
  if (key === 'platform') {
    const code = String(value || '').trim();
    return (
      platformOptions
        .find((item) => item.value === code.toLowerCase())
        ?.label.split(' (')[0] ||
      code ||
      '未记录'
    );
  }
  if (key === 'amount_fen' || key === 'refund_fen') {
    if (value === null || value === undefined || value === '') return key === 'refund_fen' ? '0' : '—';
    const fen = Number(value);
    return Number.isFinite(fen) ? trimMoney(fen / 100) : '—';
  }
  if (key === 'app_id') {
    // 历史用户未标记来源时显示占位符，避免出现空白单元格。
    const id = String(value ?? '').trim();
    if (!id) return '—';
    return appOptions.value.find((item) => item.appId === id)?.name || id;
  }
  if (key === 'share_parse_count')
    return `成功:${featureStatValue(row, 'feature_total', 'share_parse_success')} / 失败:${featureStatValue(row, 'feature_total', 'share_parse_failed')}`;
  if (key === 'feature_stats')
    return featureStatRows
      .map((item) =>
        item.failedKey
          ? `${item.label} 成功:${featureStatValue(row, 'feature_range', item.key)} / 失败:${featureStatValue(row, 'feature_range', item.failedKey)}`
          : `${item.label} ${featureStatValue(row, 'feature_range', item.key)}`,
      )
      .join('；');
  if (key === 'nickname') return value ? String(value) : '未设置';
  if (['created_at', 'updated_at'].includes(key))
    return value
      ? new Date(Number(value) * 1000).toLocaleString('zh-CN')
      : '未知';
  if (key === 'is_vip') return value ? '会员' : '普通用户';
  if (key === 'action') return adminActionLabel(value);
  if (['file_size', 'size'].includes(key)) {
    if (value === null || value === undefined || value === '') return '—';
    const bytes = Number(value);
    if (!Number.isFinite(bytes) || bytes < 0) return '—';
    const units = ['B', 'KB', 'MB', 'GB', 'TB'];
    const index =
      bytes > 0
        ? Math.min(
            Math.floor(Math.log(bytes) / Math.log(1024)),
            units.length - 1,
          )
        : 0;
    const unit = Math.max(0, index);
    return `${Number((bytes / 1024 ** unit).toFixed(unit === 0 ? 0 : 2))} ${units[unit]}`;
  }
  if (
    key === 'expires' &&
    row.plan_code &&
    Number(value) === 0 &&
    value !== null
  )
    return '永久有效';
  if (key === 'share_text' && !value) return '未记录';
  if (value === null || value === undefined) return '—';
  if (
    [
      'created',
      'deleted_at',
      'expires',
      'finished',
      'paid_at',
      'started',
      'starts',
      'updated',
    ].includes(key)
  )
    return Number(value)
      ? new Date(Number(value) * 1000).toLocaleString('zh-CN')
      : '—';
  if (key === 'status') {
    if (row.cancelled) return '已取消';
    if (value === 'committed' && row.feature === 'admin_deduct')
      return '扣除成功';
    return (
      (
        {
          '0': '处理中',
          '1': '成功',
          '2': '失败',
          '3': '过期',
          committed: Number(row.points) < 0 ? '入账/退回' : '消费结算',
          reserved: '冻结',
          released: '释放',
          success: '成功',
          failed: '失败',
          processing: '处理中',
          pending: '待处理/支付',
          paid: '已支付',
          manual: '人工发放',
          closed: '已关闭',
          refunded: '已退款',
          refund_review: '部分退款待核对',
          ready: '可用',
        } as Record<string, string>
      )[String(value)] || String(value)
    );
  }
  if (key === 'development') return accountTypeLabel(value);
  if (['cancelled', 'cleanup_pending', 'is_valid'].includes(key))
    return value === true || Number(value) === 1 ? '是' : '否';
  if (key === 'scene')
    return (
      (
        {
          parseShareLink: '视频／图集提取',
          extractTextFromLink: '视频文案提取',
        } as Record<string, string>
      )[String(value)] || String(value)
    );
  if (key === 'media_type')
    return (
      ({ image: '图片', video: '视频' } as Record<string, string>)[
        String(value)
      ] || String(value)
    );
  if (key === 'output_mode')
    return (
      ({ direct: '直连', cache: '缓存' } as Record<string, string>)[
        String(value)
      ] || String(value)
    );
  if (key === 'upload_status')
    return (
      (
        {
          success: '成功',
          failed: '失败',
          pending: '待上传',
          uploaded: '已上传',
          local: '本地存储',
        } as Record<string, string>
      )[String(value)] || String(value)
    );
  if (key === 'provider_credits') return String(value);
  if (key === 'provider_metering') return `${value} 秒`;
  if (key === 'provider_progress') return `${value}%`;
  if (key === 'processor')
    return (
      (
        {
          server: '服务器',
          wuhenai: '无痕AI',
          tencent_mps: '腾讯云MPS',
        } as Record<string, string>
      )[String(value)] || String(value)
    );
  if (key === 'source_label') return typeof value === 'string' ? value : '';
  if (key === 'remark') return value ? String(value) : '—';
  if (key === 'feature') return featureLabel(value);
  if (key === 'method')
    return (
      (
        { wechat: '微信登录', development: '本地开发登录' } as Record<
          string,
          string
        >
      )[String(value)] || String(value)
    );
  if (key === 'last_login_at')
    return Number(value)
      ? new Date(Number(value) * 1000).toLocaleString('zh-CN')
      : '—';
  if (key === 'order_type')
    return (
      (
        { points: '积分充值', membership: '会员开通' } as Record<string, string>
      )[String(value)] || String(value)
    );
  if (key === 'duration') {
    const seconds = Number(value);
    return Number.isFinite(seconds) ? String(Math.round(seconds)) : String(value);
  }
  if (key === 'point_change')
    return `${Number(value) > 0 ? '+' : ''}${Number(value)}`;
  if (key === 'points') {
    // 订单保存到账积分；积分流水则采用正数消费、负数入账的记账约定。
    const change = row.order_type ? Number(value) : -Number(value);
    return `${change > 0 ? '+' : ''}${change}`;
  }
  return String(value);
}
let loadVersion = 0;
async function load() {
  if (!canRead(kind.value)) return;
  if (kind.value === 'users') void ensureAppOptions();
  const version = ++loadVersion;
  selected.value = [];
  busy.value = true;
  error.value = '';
  try {
    const userRanges =
      kind.value === 'users'
        ? {
            created_start: userCreatedDates.value
              ? Math.floor(userCreatedDates.value[0].getTime() / 1000)
              : 0,
            created_end: userCreatedDates.value
              ? Math.floor(userCreatedDates.value[1].getTime() / 1000)
              : 0,
            last_login_start: userLoginDates.value
              ? Math.floor(userLoginDates.value[0].getTime() / 1000)
              : 0,
            last_login_end: userLoginDates.value
              ? Math.floor(userLoginDates.value[1].getTime() / 1000)
              : 0,
            stat_start: featureStatsDates.value
              ? Math.floor(featureStatsDates.value[0].getTime() / 1000)
              : 0,
            stat_end: featureStatsDates.value
              ? Math.floor(featureStatsDates.value[1].getTime() / 1000)
              : 0,
          }
        : {
            start: dates.value
              ? Math.floor(dates.value[0].getTime() / 1000)
              : 0,
            end: dates.value ? Math.floor(dates.value[1].getTime() / 1000) : 0,
          };
    const params = {
      trashed: kind.value === 'parses' && trashed.value,
      ...Object.fromEntries(
        Object.entries(filters.value).filter(([, v]) => v !== ''),
      ),
      page: page.value,
      page_size: size.value,
      ...userRanges,
    };
    if (kind.value === 'dashboard') {
      const data = await requestClient.get<Row>('/operations/dashboard', {
        params,
      });
      if (version === loadVersion) overview.value = data;
    } else {
      const data = await requestClient.get<Result>(
        `/operations/records/${kind.value}`,
        { params },
      );
      if (version !== loadVersion) return;
      rows.value = data.items;
      total.value = data.total;
      paidCount.value = Number(data.paid_count || 0);
      paidAmount.value = Number(data.paid_amount_fen || 0) / 100;
    }
  } catch (caughtError) {
    if (version === loadVersion)
      error.value =
        caughtError instanceof Error ? caughtError.message : '加载失败，请重试';
  } finally {
    if (version === loadVersion) busy.value = false;
  }
}
function search() {
  page.value = 1;
  void load();
}

// —— 无痕AI账单回填：去字幕/去水印列表顶部快捷入口 ——
type BillingBackfillResult = {
  billing_rows: number;
  consume_rows: number;
  truncated: boolean;
  video_subtitle_tasks: number;
  video_watermark_tasks: number;
};
const billingBackfillBusy = ref(false);
const canBillingBackfill = computed(
  () =>
    ['subtitle', 'watermark'].includes(kind.value) &&
    access.accessCodes.includes('app-config:update'),
);
async function backfillProviderBillings() {
  if (billingBackfillBusy.value || !canBillingBackfill.value) return;
  try {
    await ElMessageBox.confirm(
      '将按无痕AI账单把最近 90 天的消耗回填到去字幕和去水印任务，补齐「无痕消耗/计费依据/回调进度」三列。仅覆盖能按任务ID匹配到的记录，重复执行不会产生重复数据。确定继续？',
      '账单回填',
      { type: 'warning' },
    );
  } catch {
    return;
  }
  billingBackfillBusy.value = true;
  try {
    const timeStop = Math.floor(Date.now() / 1000);
    const data = await requestClient.post<BillingBackfillResult>(
      '/system/video-cloud-config/wuhenai-billings-backfill',
      { time_start: timeStop - 90 * 86400, time_stop: timeStop },
      { timeout: 180_000 },
    );
    ElMessage.success(
      `回填完成：命中待补 ${data.consume_rows} 条；去字幕更新 ${data.video_subtitle_tasks} 条，` +
        `去水印更新 ${data.video_watermark_tasks} 条` +
        (data.truncated ? '。账单超过 1000 页，仅回填前 1000 页，可缩小时间范围后重试' : ''),
    );
    void load();
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : '账单回填失败');
  } finally {
    billingBackfillBusy.value = false;
  }
}

// —— 充值订单：物理删除（仅待支付/已关闭）——
const orderDeleteBusy = ref(false);
const canDeleteOrder = computed(
  () => kind.value === 'orders' && access.accessCodes.includes('orders:read'),
);
/** 只有待支付、已关闭的订单可以删除。 */
function orderDeletable(row: Row): boolean {
  return ['pending', 'closed'].includes(String(row.status || ''));
}
async function removeOrders(ids: string[]) {
  if (!canDeleteOrder.value || orderDeleteBusy.value) return;
  const unique = [...new Set(ids)].filter(Boolean);
  if (!unique.length) return;
  try {
    await ElMessageBox.confirm(
      `永久删除这 ${unique.length} 笔订单？仅待支付、已关闭订单会被删除，已付款订单将保留。此操作不可恢复。`,
      '确认删除订单',
      { type: 'warning', confirmButtonText: '删除', cancelButtonText: '取消' },
    );
  } catch {
    return;
  }
  orderDeleteBusy.value = true;
  try {
    const result = await requestClient.post<{
      deleted: number;
      deleted_ids: string[];
      failed: { id: string; message: string }[];
    }>('/operations/orders/delete', { ids: unique, confirm: true });
    selected.value = selected.value.filter(
      (row) => !result.deleted_ids.includes(String(row.id)),
    );
    if (result.failed.length) {
      ElMessage.warning(
        `跳过 ${result.failed.length} 笔：${result.failed.map((item) => `${item.id}（${item.message}）`).join('、')}`,
      );
    }
    if (result.deleted) ElMessage.success(`已删除 ${result.deleted} 笔订单`);
    await load();
  } finally {
    orderDeleteBusy.value = false;
  }
}

// —— 充值订单：微信虚拟支付全额退款 ——
const refundBusy = ref(false);
const canRefundOrder = computed(
  () => kind.value === 'orders' && access.accessCodes.includes('orders:read'),
);
/** 只有已支付且有微信订单号的订单可以退款。 */
function orderRefundable(row: Row): boolean {
  return String(row.status || '') === 'paid' && !!row.wx_order_id;
}
/** 金额展示去掉无意义的尾零：1.00→1、1.50→1.5、1.99→1.99。 */
function trimMoney(value: number) {
  return String(Number(Number(value).toFixed(2)));
}
async function refundOrder(row: Row) {
  if (!canRefundOrder.value || refundBusy.value || !orderRefundable(row)) return;
  const amount = trimMoney((Number(row.amount_fen) || 0) / 100);
  try {
    await ElMessageBox.confirm(
      `确认对订单 ${String(row.id)} 发起全额退款？退款金额 ¥${amount}。微信处理完成后会自动更新订单状态并撤回对应积分。`,
      '确认退款',
      { type: 'warning', confirmButtonText: '确认退款', cancelButtonText: '取消' },
    );
  } catch {
    return;
  }
  refundBusy.value = true;
  try {
    const result = await requestClient.post<{ message: string }>(
      '/operations/orders/refund',
      { id: String(row.id), confirm: true, reason: '3' },
    );
    ElMessage.success(result.message || '退款已发起');
    await load();
  } finally {
    refundBusy.value = false;
  }
}

// —— 充值订单：一键清除失效订单（已关闭 / 待支付超过24小时）——
const orderCleanupBusy = ref(false);
async function cleanupInvalidOrders() {
  if (!canDeleteOrder.value || orderCleanupBusy.value) return;
  orderCleanupBusy.value = true;
  try {
    const preview = await requestClient.get<{ count: number }>(
      '/operations/orders/invalid-count',
    );
    if (!preview.count) {
      ElMessage.info('没有需要清除的失效订单');
      return;
    }
    try {
      await ElMessageBox.confirm(
        `共发现 ${preview.count} 笔失效订单（已关闭，或待支付超过 24 小时）。将永久删除，已付款订单保留。此操作不可恢复。`,
        '一键清除失效订单',
        { type: 'warning', confirmButtonText: '清除', cancelButtonText: '取消' },
      );
    } catch {
      return;
    }
    const result = await requestClient.post<{
      deleted: number;
      deleted_ids: string[];
    }>('/operations/orders/cleanup', { confirm: true });
    selected.value = selected.value.filter(
      (row) => !result.deleted_ids.includes(String(row.id)),
    );
    ElMessage.success(`已清除 ${result.deleted} 笔失效订单`);
    await load();
  } finally {
    orderCleanupBusy.value = false;
  }
}

// —— 充值订单：60 秒下单上限配置 ——
const rateLimitSaving = ref(false);
const rateLimitValue = ref<number>(10);
const canEditRateLimit = computed(
  () => kind.value === 'orders' && access.accessCodes.includes('app-config:update'),
);
async function loadRateLimit() {
  if (!canEditRateLimit.value) return;
  try {
    const config = await requestClient.get<Record<string, unknown>>(
      '/system/app-config',
    );
    const value = Number(config.virtualOrderRateLimit);
    rateLimitValue.value = Number.isFinite(value) && value >= 1 ? value : 10;
  } catch {
    // 无权限或读取失败时保留默认值，不阻断订单列表。
  }
}
async function saveRateLimit() {
  if (!canEditRateLimit.value || rateLimitSaving.value) return;
  const value = Number(rateLimitValue.value);
  if (!Number.isInteger(value) || value < 1 || value > 100) {
    ElMessage.warning('下单上限须为 1 到 100 之间的整数');
    return;
  }
  rateLimitSaving.value = true;
  try {
    await requestClient.put('/system/app-config', {
      values: { virtualOrderRateLimit: value },
    });
    ElMessage.success('已保存下单上限');
  } finally {
    rateLimitSaving.value = false;
  }
}
watch(kind, (value) => {
  if (value === 'orders') void loadRateLimit();
});

function resetFilters() {
  if (persistedListKinds.has(kind.value))
    clearListFilterState(listStateKey(kind.value));
  filters.value = defaultFilters();
  dates.value = null;
  userCreatedDates.value = null;
  userLoginDates.value = null;
  featureStatsDates.value = featureStatsTodayRange();
  search();
}
type MediaDeleteFailure = {
  id: string;
  code: number;
  message: string;
  files?: MediaDeleteFailure[];
};
type MediaDeleteResult = {
  requested: number;
  deleted: number;
  deleted_ids: string[];
  deleted_files: number;
  failed: MediaDeleteFailure[];
};
const mediaDeleteBusy = ref(false);
const mediaDeleteError = ref('');
const canDeleteMedia = computed(
  () =>
    ['files', 'resources'].includes(kind.value) &&
    access.accessCodes.includes(`${kind.value}:delete`),
);
async function deleteMedia(
  name: 'files' | 'resources',
  items: Row[],
  inDialog = false,
) {
  if (
    mediaDeleteBusy.value ||
    items.length === 0 ||
    !access.accessCodes.includes(`${name}:delete`)
  )
    return;
  const ids = [
    ...new Set(
      items.map((row) =>
        String(name === 'resources' ? row.resource_key : row.id),
      ),
    ),
  ];
  if (ids.length > 100) {
    ElMessage.warning('每次最多删除100条，请减少选择数量');
    return;
  }
  const currentKey = resourceFilesKey.value;
  const currentKind = kind.value;
  const currentPath = route.fullPath;
  const currentVersion = resourceFilesVersion;
  const sameContext = () =>
    route.fullPath === currentPath &&
    kind.value === currentKind &&
    (!inDialog ||
      (resourceFilesOpen.value &&
        resourceFilesKey.value === currentKey &&
        resourceFilesVersion === currentVersion));
  mediaDeleteBusy.value = true;
  mediaDeleteError.value = '';
  try {
    await ElMessageBox.confirm(
      name === 'resources'
        ? `确认永久删除选中的 ${ids.length} 个共享资源及其所有批次关联文件？将清理本地和云端托管文件，仍被其他记录引用的实体保留，平台源文件保留。此操作不可撤销。`
        : `确认永久删除选中的 ${ids.length} 条关联文件及其本地和云端托管文件？仍被引用的实体和平台源文件保留。删除当前有效文件会使资源缓存失效。此操作不可撤销。`,
      '确认删除',
      { type: 'warning', confirmButtonText: '删除', cancelButtonText: '取消' },
    );
    if (!sameContext() || !access.accessCodes.includes(`${name}:delete`))
      return;
    const result = await requestClient.post<MediaDeleteResult>(
      `/operations/${name}/delete`,
      { ids },
    );
    if (!sameContext()) return;
    const summary = `已删除 ${result.deleted} ${name === 'resources' ? '个资源' : '条文件记录'}，清理 ${result.deleted_files} 条关联文件记录`;
    if (result.failed.length > 0) {
      mediaDeleteError.value = result.failed
        .map(
          (item) =>
            `${item.id}：${item.message}${item.files?.length ? `；${item.files.map((file) => `${file.id}：${file.message}`).join('；')}` : ''}`,
        )
        .join('\n');
      ElMessage.warning(
        `${summary}；${result.failed.length} 项未完成，失败记录已保留，可重试`,
      );
    } else ElMessage.success(summary);
    if (
      name === 'resources' &&
      result.deleted_ids.includes(String(detail.value.resource_key || ''))
    )
      visible.value = false;
    if (
      name === 'resources' &&
      result.deleted_ids.includes(resourceFilesKey.value)
    )
      resourceFilesOpen.value = false;
    if (inDialog) {
      await loadResourceFiles();
      if (resourceFiles.value.length === 0 && resourceFilesPage.value > 1) {
        resourceFilesPage.value--;
        await loadResourceFiles();
      }
    }
    if (route.fullPath === currentPath && kind.value === currentKind) {
      await load();
      if (rows.value.length === 0 && page.value > 1) {
        page.value--;
        await load();
      }
    }
  } catch (error) {
    if (error !== 'cancel' && error !== 'close' && sameContext()) {
      mediaDeleteError.value =
        error instanceof Error ? error.message : '删除未完成，请刷新核对后重试';
      ElMessage.error(mediaDeleteError.value);
    }
  } finally {
    mediaDeleteBusy.value = false;
  }
}
watch(
  () => route.fullPath,
  () => {
    mediaDeleteError.value = '';
    resourceFilesSelected.value = [];
  },
);
let detailOpenVersion = 0;
onDeactivated(() => {
  detailOpenVersion++;
  visible.value = false;
});
onUnmounted(() => {
  detailOpenVersion++;
});
async function open(row: Row) {
  const current = ++detailOpenVersion;
  const name = kind.value;
  try {
    const result = await requestClient.get<Row>(
      name === 'users'
        ? `/operations/users/${encodeURIComponent(String(row.openid))}`
        : `/operations/records/${name}/${encodeURIComponent(String(row.id || row.resource_key))}`,
      { params: { trashed: name === 'parses' && trashed.value } },
    );
    if (current !== detailOpenVersion || name !== kind.value) return;
    detailName.value = name;
    selectedUser.value = name === 'users' ? String(row.openid) : '';
    detail.value = result;
    tab.value = '';
    loginDates.value = null;
    history.value = [];
    historyPage.value = 1;
    historyTotal.value = 0;
    visible.value = true;
  } catch (error) {
    if (current === detailOpenVersion && name === kind.value)
      ElMessage.error(error instanceof Error ? error.message : '详情加载失败');
  }
}
const loginDates = ref<[Date, Date] | null>(null);
const canManageLoginRecords = computed(() =>
  access.accessCodes.includes('users:login-records:manage'),
);
const userTabs = computed(() =>
  [
    ['login_records', '登录记录', 'users:read'],
    ['usage', '使用记录', 'users:read'],
    ['parses', '解析记录', 'parses:read'],
    ['points', '积分流水', 'points:read'],
    ['memberships', '会员记录', 'membership:read'],
    ['logs', '管理员操作', 'users:logs'],
  ].filter((v) => access.accessCodes.includes(String(v[2]))),
);
async function historyLoad() {
  loginRecordSelection.value = [];
  if (!userTabs.value.some((item) => item[0] === tab.value)) return;
  historyBusy.value = true;
  try {
    let url: string;
    if (tab.value === 'login_records') {
      url = `/operations/users/${encodeURIComponent(selectedUser.value)}/login-records`;
    } else if (tab.value === 'logs') {
      url = `/operations/users/${encodeURIComponent(selectedUser.value)}/logs`;
    } else {
      url = `/operations/records/${tab.value}`;
    }
    const data = await requestClient.get<Result>(url, {
      params: {
        openid: selectedUser.value,
        page: historyPage.value,
        page_size: 20,
        ...(tab.value === 'login_records'
          ? {
              start: loginDates.value
                ? Math.floor(loginDates.value[0].getTime() / 1000)
                : 0,
              end: loginDates.value
                ? Math.floor(loginDates.value[1].getTime() / 1000)
                : 0,
            }
          : {}),
      },
    });
    history.value = data.items;
    historyTotal.value = data.total;
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : '加载失败');
  } finally {
    historyBusy.value = false;
  }
}
function syncLoginRecordSelection(rows: Row[]) {
  loginRecordSelection.value = tab.value === 'login_records' ? rows : [];
}
async function recheckLoginRecord(row: Row) {
  try {
    const result = await requestClient.post<{ region: string }>(
      `/operations/users/${encodeURIComponent(selectedUser.value)}/login-records/${encodeURIComponent(String(row.id))}/recheck`,
      {},
    );
    row.region = result.region;
    ElMessage.success(`归属地已更新：${result.region}`);
    await historyLoad();
    detail.value = await requestClient.get(
      `/operations/users/${encodeURIComponent(selectedUser.value)}`,
    );
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : '归属地补查失败');
  }
}
async function deleteSelectedLoginRecords() {
  const ids = loginRecordSelection.value.map((row) => String(row.id));
  if (ids.length === 0) return;
  try {
    await ElMessageBox.confirm(
      `将删除当前选中的 ${ids.length} 条登录记录，此操作不可撤销。`,
      '确认删除登录记录',
      { type: 'warning', confirmButtonText: '删除', cancelButtonText: '取消' },
    );
    const result = await requestClient.post<{ deleted: number }>(
      `/operations/users/${encodeURIComponent(selectedUser.value)}/login-records/delete`,
      { ids },
    );
    ElMessage.success(`已删除 ${result.deleted} 条登录记录`);
    if (history.value.length <= result.deleted && historyPage.value > 1)
      historyPage.value--;
    await historyLoad();
  } catch (error) {
    if (error !== 'cancel' && error !== 'close')
      ElMessage.error(error instanceof Error ? error.message : '删除失败');
  }
}
async function operate(row: Row, action: 'cancel' | 'retry') {
  let max_points = 0;
  try {
    if (action === 'retry') {
      const q = await requestClient.get<{
        points: number;
        availablePoints: number;
        memberCovered: boolean;
      }>(`/operations/tasks/${kind.value}/${row.id}/quote`);
      max_points = q.points;
      await ElMessageBox.confirm(
        `本次预计扣除 ${q.points} 积分，可用 ${q.availablePoints} 积分${q.memberCovered ? '，会员权益覆盖' : ''}。确认重新排队？`,
        '重试费用确认',
        { type: 'warning' },
      );
    } else
      await ElMessageBox.confirm(
        '取消将协作停止任务并释放冻结额度，保留记录和原视频。确认取消？',
        '取消任务',
        { type: 'warning' },
      );
    const { value } = await ElMessageBox.prompt('请输入操作原因', '操作原因', {
      inputValidator: (v) => !!v?.trim() || '请填写原因',
    });
    busy.value = true;
    await requestClient.post(
      `/operations/tasks/${kind.value}/${row.id}/${action}`,
      { max_points, reason: value },
    );
    ElMessage.success('操作成功');
    await load();
  } catch (error) {
    if (error !== 'cancel' && error !== 'close')
      ElMessage.error(
        error instanceof Error ? error.message : '操作未完成，请刷新核对',
      );
  } finally {
    busy.value = false;
  }
}
// 查看云端上游（无痕AI）任务状态：弹窗展示，只读。
const providerStatusOpen = ref(false);
const providerStatusLoading = ref(false);
const providerStatus = ref<{
  supported: boolean;
  status: string;
  statusLabel: string;
  progress: number;
  description: string;
  submitted: boolean;
  uploadFallback: boolean;
  downloadUrl: string;
  resultOnCloud: boolean;
  localResultReady: boolean;
  chargeStatus: 'none' | 'committed' | 'reserved' | 'missing' | 'unknown';
  autoRescueNote: string;
} | null>(null);
const providerStatusRow = ref<Row | null>(null);
async function openProviderStatus(row: Row) {
  providerStatusRow.value = row;
  rescueResult.value = null;
  markFailedResult.value = null;
  reuploadResult.value = null;
  providerStatus.value = null;
  providerStatusOpen.value = true;
  providerStatusLoading.value = true;
  try {
    providerStatus.value = await requestClient.get<typeof providerStatus.value>(
      `/operations/tasks/${kind.value}/${row.id}/provider-status`,
    );
  } catch (error) {
    ElMessage.error(
      error instanceof Error ? error.message : '状态查询失败，请稍后重试',
    );
  } finally {
    providerStatusLoading.value = false;
  }
}

// 补单：上游 success 但结果未回传时，探测下载地址并拉回结果补成功（扣用户积分）。
const rescueBusy = ref(false);
const rescueResult = ref<{
  ok: boolean;
  status: string;
  probe: { reachable: boolean; size: number; note: string };
  size: number;
  cloud: boolean;
  charged: boolean;
  message: string;
} | null>(null);
async function rescueTask() {
  const row = providerStatusRow.value;
  if (!row || rescueBusy.value) return;
  try {
    await ElMessageBox.confirm(
      '补单会尝试从无痕AI拉取已处理完成的结果并恢复为成功，恢复后按正常成功扣除用户积分。确认补单？',
      '补单确认',
      { type: 'warning' },
    );
    const { value } = await ElMessageBox.prompt('请输入补单原因', '操作原因', {
      inputValidator: (v) => !!v?.trim() || '请填写原因',
    });
    rescueBusy.value = true;
    rescueResult.value = await requestClient.post<typeof rescueResult.value>(
      `/operations/tasks/${kind.value}/${row.id}/rescue`,
      { reason: value },
      // 补单可能要从无痕AI下载结果并上传七牛。生产上传带宽实测仅约 400KB/s，
      // 上百 MB 文件需数分钟，放宽到 10 分钟避免前端提前断开（后端仍会继续）。
      { timeout: 600000 },
    );
    if (rescueResult.value?.ok) {
      ElMessage.success(rescueResult.value.message || '补单成功');
      void load();
    } else {
      ElMessage.warning(rescueResult.value?.message || '补单未完成');
    }
  } catch (error) {
    if (error !== 'cancel' && error !== 'close')
      ElMessage.error(error instanceof Error ? error.message : '补单失败，请稍后重试');
  } finally {
    rescueBusy.value = false;
  }
}
// 补传到七牛：已完成任务的结果留在本地时，把本地结果上传到原七牛 key 并改为云端下发。
const reuploadBusy = ref(false);
const reuploadResult = ref<{ ok: boolean; resultKey: string; size: number; message: string } | null>(null);
// 补传进度反馈：接口是同步的、无法拿到真实百分比，用不确定进度条 + 已等待秒数，
// 让用户明确知道"正在处理"，而不是只有一个不动的"补传中…"。
const reuploadElapsed = ref(0);
let reuploadTimer: ReturnType<typeof setInterval> | null = null;
function startReuploadTimer() {
  stopReuploadTimer();
  reuploadElapsed.value = 0;
  reuploadTimer = setInterval(() => {
    reuploadElapsed.value += 1;
  }, 1000);
}
function stopReuploadTimer() {
  if (reuploadTimer !== null) {
    clearInterval(reuploadTimer);
    reuploadTimer = null;
  }
}
onUnmounted(stopReuploadTimer);
const reuploadElapsedText = computed(() => {
  const s = reuploadElapsed.value;
  if (s < 60) return `已等待 ${s} 秒`;
  return `已等待 ${Math.floor(s / 60)} 分 ${s % 60} 秒`;
});
async function reuploadTask() {
  const row = providerStatusRow.value;
  if (!row || reuploadBusy.value) return;
  try {
    await ElMessageBox.confirm(
      '将把服务器本地的结果文件上传到七牛，之后按云端地址下发。确认补传？',
      '补传到七牛确认',
      { type: 'warning' },
    );
    const { value } = await ElMessageBox.prompt('请输入操作原因', '操作原因', {
      inputValidator: (v) => !!v?.trim() || '请填写原因',
    });
    reuploadBusy.value = true;
    startReuploadTimer();
    reuploadResult.value = await requestClient.post<typeof reuploadResult.value>(
      `/operations/tasks/${kind.value}/${row.id}/reupload`,
      { reason: value },
      // 补传要上传本地大文件到七牛。生产上传带宽实测仅约 400KB/s，
      // 上百 MB 文件需数分钟，放宽到 10 分钟避免前端提前断开（后端仍会继续）。
      { timeout: 600000 },
    );
    ElMessage.success(reuploadResult.value?.message || '补传成功');
    void load();
    void openProviderStatus(row);
  } catch (error) {
    if (error !== 'cancel' && error !== 'close')
      ElMessage.error(error instanceof Error ? error.message : '补传失败，请稍后重试');
  } finally {
    reuploadBusy.value = false;
    stopReuploadTimer();
  }
}
// 标记失败：管理员手动把卡住的任务判失败并释放冻结积分（决定权在管理员，不再自动超时判失败）。
const markFailedBusy = ref(false);
const markFailedResult = ref<{ ok: boolean; released: boolean; message: string } | null>(null);
async function markFailedTask() {
  const row = providerStatusRow.value;
  if (!row || markFailedBusy.value) return;
  try {
    await ElMessageBox.confirm(
      '标记失败后任务不可恢复，将释放该用户为此任务冻结的积分。确认标记失败？',
      '标记失败确认',
      { type: 'warning' },
    );
    const { value } = await ElMessageBox.prompt('请输入操作原因', '操作原因', {
      inputValidator: (v) => !!v?.trim() || '请填写原因',
    });
    markFailedBusy.value = true;
    markFailedResult.value = await requestClient.post<typeof markFailedResult.value>(
      `/operations/tasks/${kind.value}/${row.id}/mark-failed`,
      { reason: value },
    );
    if (markFailedResult.value?.ok) {
      ElMessage.success(markFailedResult.value.message || '已标记失败');
      void load();
    } else {
      ElMessage.warning(markFailedResult.value?.message || '操作未完成');
    }
  } catch (error) {
    if (error !== 'cancel' && error !== 'close')
      ElMessage.error(error instanceof Error ? error.message : '标记失败失败，请稍后重试');
  } finally {
    markFailedBusy.value = false;
  }
}
// 补扣积分：任务已成功但积分未扣除时，管理员手动补扣（幂等，已扣则跳过）。
const settleChargeBusy = ref(false);
const settleChargeResult = ref<{ ok: boolean; charged: boolean; message: string } | null>(null);
async function settleChargeTask() {
  const row = providerStatusRow.value;
  if (!row || settleChargeBusy.value) return;
  try {
    await ElMessageBox.confirm(
      '将按成功结算该任务的积分冻结（已扣过则自动跳过，不会重复扣）。确认补扣？',
      '补扣积分确认',
      { type: 'warning' },
    );
    const { value } = await ElMessageBox.prompt('请输入操作原因', '操作原因', {
      inputValidator: (v) => !!v?.trim() || '请填写原因',
    });
    settleChargeBusy.value = true;
    settleChargeResult.value = await requestClient.post<typeof settleChargeResult.value>(
      `/operations/tasks/${kind.value}/${row.id}/settle-charge`,
      { reason: value },
    );
    if (settleChargeResult.value?.ok) {
      ElMessage.success(settleChargeResult.value.message || '补扣成功');
      void load();
      void openProviderStatus(row);
    } else {
      ElMessage.warning(settleChargeResult.value?.message || '补扣未完成');
    }
  } catch (error) {
    if (error !== 'cancel' && error !== 'close')
      ElMessage.error(error instanceof Error ? error.message : '补扣失败，请稍后重试');
  } finally {
    settleChargeBusy.value = false;
  }
}
const granting = ref(false);
const grantType = ref('points');
const plans = ref<Row[]>([]);
const saving = ref(false);
const grant = ref({
  openid: '',
  points: 0,
  plan: '',
  reason: '',
  business_id: '',
});
async function openGrant(row: Row, type = 'points') {
  grant.value = {
    openid: String(row.openid),
    points: 0,
    plan: '',
    reason: '',
    business_id: crypto.randomUUID(),
  };
  grantType.value = type;
  if (type === 'membership') {
    try {
      plans.value = await requestClient.get('/operations/membership-plans');
    } catch {
      ElMessage.error('套餐加载失败');
      return;
    }
  }
  granting.value = true;
}
async function cancelMembership(row: Row) {
  if (saving.value) return;
  try {
    const { value } = await ElMessageBox.prompt(
      `确定取消用户 ${row.openid} 的全部会员权益？包含永久会员，不退款、不扣积分，保留历史记录。请输入原因。`,
      '取消会员',
      {
        type: 'warning',
        inputValidator: (v) =>
          (!!v?.trim() && v.trim().length <= 200) || '请填写1至200字原因',
        confirmButtonText: '确认取消会员',
      },
    );
    saving.value = true;
    const result = await requestClient.post<{ cancelled: number }>(
      '/memberships/cancel',
      { openid: row.openid, reason: value.trim() },
    );
    ElMessage.success(result.cancelled ? '会员已取消' : '该用户已无有效会员');
    await load();
  } catch (error) {
    if (error !== 'cancel' && error !== 'close')
      ElMessage.error(
        error instanceof Error ? error.message : '取消失败，请刷新核对',
      );
  } finally {
    saving.value = false;
  }
}
async function grantSave() {
  if (saving.value) return;
  if (grantType.value === 'membership' && !grant.value.plan) {
    ElMessage.warning('请选择会员套餐');
    return;
  }
  if (!grant.value.reason.trim()) {
    ElMessage.warning('请输入原因');
    return;
  }
  saving.value = true;
  try {
    await requestClient.post(
      grantType.value === 'points' ? '/points/grant' : '/memberships/grant',
      grant.value,
    );
    granting.value = false;
    ElMessage.success('发放成功');
    await load();
  } finally {
    saving.value = false;
  }
}
/** 用户信息编辑弹窗：头像 / 昵称 / 用户等级 / 平台 / 备注。 */
const editing = ref(false);
const editSaving = ref(false);
const editForm = ref({
  openid: '',
  user_tier: 'normal',
  platform: 'android',
  nickname: '',
  remark: '',
});
const editAvatarFile = ref<File | null>(null);
const editAvatarPreview = ref('');
const editingAvatarUrl = ref('');
/** 用户列表直接切换「解析插屏」定向标记，独立于 user_tier（用户忠诚度）。 */
const resultAdSaving = ref('');
async function toggleResultAdTarget(row: Row, enabled: boolean) {
  const openid = String(row.openid || '');
  if (!openid || resultAdSaving.value === openid) return;
  resultAdSaving.value = openid;
  try {
    await requestClient.put(
      `/users/${encodeURIComponent(openid)}/result-ad-target`,
      { enabled },
    );
    row.result_ad_target = enabled ? 1 : 0;
    ElMessage.success(enabled ? '已开启解析插屏投放' : '已关闭解析插屏投放');
  } catch (error) {
    ElMessage.error(
      error instanceof Error ? error.message : '操作失败，请刷新核对',
    );
  } finally {
    resultAdSaving.value = '';
  }
}
const signinAdSaving = ref('');
async function toggleSigninAdRequired(row: Row, enabled: boolean) {
  const openid = String(row.openid || '');
  if (!openid || signinAdSaving.value === openid) return;
  signinAdSaving.value = openid;
  try {
    await requestClient.put(
      `/users/${encodeURIComponent(openid)}/signin-ad-required`,
      { enabled },
    );
    row.signin_ad_required = enabled ? 1 : 0;
    ElMessage.success(enabled ? '已开启签到需看广告' : '已关闭签到需看广告');
  } catch (error) {
    ElMessage.error(
      error instanceof Error ? error.message : '操作失败，请刷新核对',
    );
  } finally {
    signinAdSaving.value = '';
  }
}
function openEdit(row: Row) {
  if (editAvatarPreview.value) URL.revokeObjectURL(editAvatarPreview.value);
  editAvatarFile.value = null;
  editAvatarPreview.value = '';
  editingAvatarUrl.value = String(row.avatar_url || '');
  editForm.value = {
    openid: String(row.openid || ''),
    user_tier: String(row.user_tier) === 'premium' ? 'premium' : 'normal',
    platform:
      String(row.platform || '').trim().toLowerCase() === 'ios'
        ? 'ios'
        : 'android',
    nickname: String(row.nickname || ''),
    remark: String(row.remark || ''),
  };
  editing.value = true;
}
function chooseEditAvatar(event: Event) {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = '';
  if (!file) return;
  if (!file.type.startsWith('image/')) {
    ElMessage.warning('请选择图片文件');
    return;
  }
  if (file.size > 5 * 1024 * 1024) {
    ElMessage.warning('头像不能超过5MB');
    return;
  }
  if (editAvatarPreview.value) URL.revokeObjectURL(editAvatarPreview.value);
  editAvatarFile.value = file;
  editAvatarPreview.value = URL.createObjectURL(file);
}
async function editSave() {
  if (editSaving.value) return;
  const nickname = editForm.value.nickname.trim();
  if (nickname.length > 32) {
    ElMessage.warning('昵称不能超过32个字符');
    return;
  }
  editSaving.value = true;
  try {
    const openid = encodeURIComponent(editForm.value.openid);
    if (editAvatarFile.value) {
      const form = new FormData();
      form.append('image', editAvatarFile.value);
      await requestClient.post(`/users/${openid}/avatar`, form, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });
    }
    await requestClient.put(`/users/${openid}/profile`, {
      user_tier: editForm.value.user_tier,
      platform: editForm.value.platform,
      nickname,
      remark: editForm.value.remark,
    });
    editing.value = false;
    ElMessage.success('用户信息已更新');
    await load();
  } catch (error) {
    ElMessage.error(
      error instanceof Error ? error.message : '保存失败，请刷新核对',
    );
  } finally {
    editSaving.value = false;
  }
}
const deducting = ref(false);
const deductSaving = ref(false);
const availablePoints = ref(0);
const deduction = ref({ openid: '', points: 1, reason: '', business_id: '' });
async function openDeduct(row: Row) {
  try {
    const data = await requestClient.get<{
      account: { balance: number; reserved: number };
    }>(`/operations/users/${encodeURIComponent(String(row.openid))}`);
    availablePoints.value =
      Number(data.account?.balance || 0) - Number(data.account?.reserved || 0);
    deduction.value = {
      openid: String(row.openid),
      points: 1,
      reason: '',
      business_id: crypto.randomUUID(),
    };
    deducting.value = true;
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : '余额加载失败');
  }
}
async function deductSave() {
  if (deductSaving.value) return;
  if (
    !Number.isInteger(deduction.value.points) ||
    deduction.value.points <= 0
  ) {
    ElMessage.warning('请输入正整数积分');
    return;
  }
  if (deduction.value.points > availablePoints.value) {
    ElMessage.warning('可用积分不足');
    return;
  }
  if (!deduction.value.reason.trim()) {
    ElMessage.warning('请输入扣除原因');
    return;
  }
  deductSaving.value = true;
  try {
    const result = await requestClient.post<{ applied: boolean }>(
      '/points/deduct',
      { ...deduction.value, reason: deduction.value.reason.trim() },
    );
    deducting.value = false;
    ElMessage.success(
      result.applied ? '扣除成功' : '该笔扣除已处理，未重复扣款',
    );
    await load();
  } catch (error) {
    ElMessage.error(
      error instanceof Error ? error.message : '扣除未完成，请核对后重试',
    );
  } finally {
    deductSaving.value = false;
  }
}
function openParseDelete(items: Row[]) {
  if (items.length === 0) return;
  parseDeleteItems.value = [...items];
  parseDeleteOpen.value = true;
}
async function changeRecycle(
  action: 'delete' | 'restore',
  items: Row[],
  confirmed = false,
) {
  if (recycleSaving.value || items.length === 0) return;
  const ids = items.map((row) => String(row.id));
  try {
    if (!confirmed)
      await ElMessageBox.confirm(
        action === 'delete'
          ? `确认将 ${ids.length} 条解析记录移入回收站？视频和图片文件会保留。`
          : `确认恢复 ${ids.length} 条解析记录？`,
        action === 'delete' ? '删除解析记录' : '恢复解析记录',
        { type: 'warning' },
      );
    recycleSaving.value = true;
    const result = await requestClient.post<{ changed: number }>(
      `/operations/parses/${action}`,
      { ids },
    );
    ElMessage.success(
      action === 'delete'
        ? `已将 ${result.changed} 条记录移入回收站`
        : `已恢复 ${result.changed} 条记录`,
    );
    if (action === 'delete') {
      parseDeleteOpen.value = false;
      parseDeleteItems.value = [];
    }
    selected.value = [];
    visible.value = false;
    await load();
    if (rows.value.length === 0 && page.value > 1) {
      page.value -= 1;
      await load();
    }
  } catch (error) {
    if (error !== 'cancel' && error !== 'close')
      ElMessage.error(
        error instanceof Error ? error.message : '操作失败，请刷新重试',
      );
  } finally {
    recycleSaving.value = false;
  }
}
async function purgeParseRecords(items: Row[], confirmed = false) {
  if (recycleSaving.value || items.length === 0 || !canPurge.value) return;
  const ids = items.map((row) => String(row.id));
  try {
    if (!confirmed)
      await ElMessageBox.confirm(
        `直接删除 ${ids.length} 条解析记录后不可恢复；关联的视频、图片和共享媒体资源会保留。`,
        '直接删除解析记录',
        {
          type: 'error',
          confirmButtonText: '直接删除',
          cancelButtonText: '取消',
        },
      );
    recycleSaving.value = true;
    const result = await requestClient.post<{
      deleted: number;
      requested: number;
    }>('/operations/parses/purge', { ids });
    ElMessage.success(
      `已直接删除 ${result.deleted} 条解析记录，关联媒体资源保留`,
    );
    parseDeleteOpen.value = false;
    parseDeleteItems.value = [];
    selected.value = [];
    visible.value = false;
    await load();
    if (rows.value.length === 0 && page.value > 1) {
      page.value -= 1;
      await load();
    }
  } catch (error) {
    if (error !== 'cancel' && error !== 'close')
      ElMessage.error(
        error instanceof Error ? error.message : '直接删除失败，请刷新重试',
      );
  } finally {
    recycleSaving.value = false;
  }
}
async function submitParseDelete(action: 'delete' | 'purge') {
  const items = [...parseDeleteItems.value];
  await (action === 'delete'
    ? changeRecycle('delete', items, true)
    : purgeParseRecords(items, true));
}

function toggleRecycle() {
  trashed.value = !trashed.value;
  page.value = 1;
  selected.value = [];
  void load();
}
watch(
  resource,
  () => {
    captureListState();
    kind.value = resource.value;
  },
  { immediate: true },
);
function resetList() {
  loadVersion++;
  busy.value = false;
  selected.value = [];
  rows.value = [];
  visible.value = false;

  if (persistedListKinds.has(kind.value)) {
    restoreListState(kind.value);
    applyParseRouteQuery();
    void load();
    return;
  }

  page.value = 1;
  trashed.value = false;
  userCreatedDates.value = null;
  userLoginDates.value = null;
  featureStatsDates.value = featureStatsTodayRange();
  if (kind.value === 'parses') dates.value = null;
  filters.value = {
    ...defaultFilters(),
    resource_key: String(route.query.resource_key || ''),
  };
  void load();
}
watch(
  [
    kind,
    () => route.query.openid,
    () => route.query.status,
    () => route.query.start,
    () => route.query.end,
  ],
  ([name], [previous]) => {
    if (
      name !== previous ||
      (['parses', 'watermark', 'subtitle'].includes(name) &&
        resource.value === name)
    )
      resetList();
  },
  { immediate: true },
);
</script>
<template>
  <Page :title="String(route.meta.title)" description="运营记录与任务管理">
    <ElAlert
      v-if="error"
      :title="error"
      type="error"
      :closable="false"
      class="mb-4"
    />
    <ElAlert
      v-if="mediaDeleteError"
      :title="mediaDeleteError"
      type="warning"
      :closable="false"
      class="mb-4 whitespace-pre-wrap break-all"
    />
    <ElTabs
      v-if="resource === 'parses'"
      v-model="kind"
      class="mb-4"
      :before-leave="() => !recycleSaving"
    >
      <ElTabPane v-for="c in choices" :key="c[0]" :name="c[0]!" :label="c[1]" />
    </ElTabs>
    <div class="mb-4 flex flex-wrap gap-3">
      <ElSelect
        v-if="resource !== 'parses' && choices.length > 1"
        v-model="kind"
        style="width: 180px"
      >
        <ElOption
          v-for="c in choices"
          :key="c[0]"
          :value="c[0]!"
          :label="c[1]"
        />
      </ElSelect>
      <ElInput
        v-if="!['dashboard', 'resources', 'files'].includes(kind)"
        v-model="filters.openid"
        placeholder="完整 OpenId"
        clearable
        style="width: 240px"
        @keyup.enter="search"
      />
      <ElSelect
        v-if="['parses', 'subtitle', 'watermark'].includes(kind)"
        v-model="filters.development"
        clearable
        placeholder="账号类型"
        style="width: 130px"
      >
        <ElOption
          v-for="t in ACCOUNT_TYPES"
          :key="t.value"
          :label="t.label"
          :value="t.value"
        />
      </ElSelect>
      <ElInput
        v-if="kind === 'users'"
        v-model="filters.nickname"
        placeholder="昵称关键字"
        clearable
        style="width: 180px"
        @keyup.enter="search"
      />
      <ElSelect
        v-if="kind === 'users' && appOptions.length"
        v-model="filters.app_id"
        clearable
        placeholder="来源小程序"
        style="width: 180px"
        @change="search"
      >
        <ElOption
          v-for="opt in appOptions"
          :key="opt.appId"
          :label="opt.name"
          :value="opt.appId"
        />
      </ElSelect>
      <ElSelect
        v-if="
          [
            'subtitle',
            'watermark',
            'points',
            'orders',
            'parses',
            'resources',
          ].includes(kind)
        "
        v-model="filters.status"
        clearable
        placeholder="全部状态"
        style="width: 150px"
      >
        <ElOption
          v-for="s in statusOptions"
          :key="s[0]"
          :value="s[0]!"
          :label="s[1]"
        />
      </ElSelect>
      <ElSelect
        v-if="['parses', 'resources'].includes(kind)"
        v-model="filters.platform"
        filterable
        allow-create
        default-first-option
        clearable
        placeholder="输入或选择平台"
        style="width: 200px"
        @change="normalizePlatformFilter"
      >
        <ElOption
          v-for="platform in platformOptions"
          :key="platform.value"
          :label="platform.label"
          :value="platform.value"
        />
      </ElSelect>
      <template v-if="['resources', 'files'].includes(kind)">
        <ElInput
          v-model="filters.resource_key"
          placeholder="资源标识"
          clearable
          style="width: 220px"
        /><ElInput
          v-model="filters.run_id"
          placeholder="批次"
          clearable
          style="width: 170px"
        /><ElInput
          v-model="filters.output_mode"
          placeholder="模式"
          clearable
          style="width: 120px"
        />
      </template>
      <ElSelect
        v-if="kind === 'files'"
        v-model="filters.is_valid"
        clearable
        placeholder="有效状态"
        style="width: 130px"
      >
        <ElOption label="有效" value="1" /><ElOption label="失效" value="0" />
      </ElSelect>
      <template v-if="kind === 'users'">
        <AppDatePicker
          v-model="userCreatedDates"
          type="datetimerange"
          format="YYYY-MM-DD HH:mm"
          style="flex: none; width: 300px; max-width: 100%"
          start-placeholder="创建开始时间"
          end-placeholder="创建结束时间"
        /><AppDatePicker
          v-model="userLoginDates"
          type="datetimerange"
          format="YYYY-MM-DD HH:mm"
          style="flex: none; width: 300px; max-width: 100%"
          start-placeholder="登录开始时间"
          end-placeholder="登录结束时间"
        /><AppDatePicker
          v-model="featureStatsDates"
          type="datetimerange"
          format="YYYY-MM-DD HH:mm"
          style="flex: none; width: 300px; max-width: 100%"
          start-placeholder="统计开始时间"
          end-placeholder="统计结束时间"
        />
      </template>
      <AppDatePicker
        v-if="kind !== 'users'"
        v-model="dates"
        type="datetimerange"
        start-placeholder="开始时间"
        end-placeholder="结束时间"
      />
      <ElButton :loading="busy" type="primary" @click="search">查询</ElButton>
      <ElButton :disabled="busy" @click="resetFilters">重置</ElButton>
      <ElButton
        v-if="canBillingBackfill"
        :disabled="busy"
        :loading="billingBackfillBusy"
        @click="backfillProviderBillings"
      >
        账单回填
      </ElButton>

      <ElButton
        v-if="canDeleteMedia"
        type="danger"
        plain
        :disabled="!selected.length || busy"
        :loading="mediaDeleteBusy"
        @click="deleteMedia(kind as 'resources' | 'files', selected)"
      >
        删除所选（{{ selected.length }}）
      </ElButton>
      <template v-if="kind === 'parses'">
        <ElButton :disabled="busy || recycleSaving" @click="toggleRecycle">
          {{ trashed ? '返回解析记录' : '回收站' }}
</ElButton><ElButton
          v-if="!trashed && (canRecycle || canPurge)"
          type="danger"
          :disabled="!selected.length || busy"
          :loading="recycleSaving"
          @click="openParseDelete(selected)"
        >
          批量删除（{{ selected.length }}）
</ElButton><ElButton
          v-if="trashed && canRecycle"
          type="primary"
          :disabled="!selected.length || busy"
          :loading="recycleSaving"
          @click="changeRecycle('restore', selected)"
        >
          批量恢复（{{ selected.length }}）
</ElButton><ElButton
          v-if="trashed && canPurge"
          type="danger"
          plain
          :disabled="!selected.length || busy"
          :loading="recycleSaving"
          @click="purgeParseRecords(selected)"
        >
          批量直接删除（{{ selected.length }}）
        </ElButton>
      </template>
    </div>
    <template v-if="kind === 'dashboard'">
      <ElAlert
        title="除累计用户数外，各项指标按对应记录的创建时间筛选；结果记录与任务记录的创建时间可能不同。"
        type="info"
        :closable="false"
        class="mb-4"
      />
      <div v-loading="busy" class="overview-groups">
        <ElCard
          v-for="group in overviewGroups"
          :key="group.id"
          shadow="never"
          class="overview-group"
          :class="{
            'overview-group-wide': ['general', 'transcripts'].includes(
              group.id,
            ),
          }"
        >
          <template #header>
            <h3 class="overview-group-title">{{ group.title }}</h3>
          </template>
          <p class="overview-group-description">{{ group.description }}</p>
          <template v-if="group.id === 'transcripts'">
            <div class="overview-transcript-total">
              <div class="overview-metric-label">文案提取总成功次数</div>
              <div class="overview-metric-value">
                {{ overview.transcript_success ?? '暂无数据' }}
              </div>
              <div class="overview-transcript-parts">
                <span>其中：链接
                  <strong>{{ overview.transcript_url_success ?? '—' }}</strong>
                  次</span>
                <span>上传
                  <strong>{{
                    overview.transcript_upload_success ?? '—'
                  }}</strong>
                  次</span>
              </div>
            </div>
            <div class="overview-metrics">
              <div
                v-for="key in ['text_task_completed', 'text_task_success_rate']"
                :key="key"
                class="overview-metric"
              >
                <div class="overview-metric-label">{{ labels[key] }}</div>
                <div class="overview-metric-value">
                  {{ overview[key] ?? '暂无数据' }}
                </div>
              </div>
            </div>
          </template>
          <div
            v-else
            class="overview-metrics"
            :class="{ 'overview-metrics-three': group.metrics.length > 2 }"
          >
            <div
              v-for="key in group.metrics"
              :key="key"
              class="overview-metric"
            >
              <div class="overview-metric-label">{{ labels[key] }}</div>
              <div class="overview-metric-value">
                {{ overview[key] ?? '暂无数据' }}
              </div>
            </div>
          </div>
        </ElCard>
      </div>
    </template>
    <ElCard v-else>
      <ElPagination
        v-if="['users', 'parses', 'subtitle', 'watermark'].includes(kind)"
        v-model:current-page="page"
        v-model:page-size="size"
        class="mb-4"
        :total="total"
        :page-sizes="[20, 50, 100]"
        layout="total, sizes, prev, pager, next, jumper, slot"
        @current-change="load"
        @size-change="search"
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
          :disabled="page >= Math.max(1, Math.ceil(total / size))"
          @click="
            page = Math.max(1, Math.ceil(total / size));
            load();
          "
        >
          末页
        </ElButton>
</ElPagination><ElAlert
        v-if="kind === 'points'"
        title="余额为该笔操作发生时的总积分（含冻结部分）；历史流水未记录余额时显示 —。冻结、释放的总积分变动为 0。"
        type="info"
        :closable="false"
        class="mb-4"
      /><ElAlert
        v-if="kind === 'parses' && trashed"
        title="回收站：记录可恢复或直接删除；关联视频和图片未删除。"
        type="info"
        :closable="false"
        class="mb-4"
      /><ElAlert
        v-if="businessDeleteError"
        :title="businessDeleteError"
        type="warning"
        :closable="false"
        class="mb-3 whitespace-pre-wrap"
      /><ElAlert
        v-if="kind === 'orders'"
        title="仅可删除待支付、已关闭的订单（物理删除，不可恢复）；已付款订单会保留。订单删除后对应待支付名额同步释放。「一键清除失效订单」会删除所有已关闭订单，以及待支付超过 24 小时的订单。"
        type="info"
        :closable="false"
        class="mb-3"
      />
      <div
        v-if="kind === 'orders'"
        class="order-tools mb-3"
        style="display: flex; flex-wrap: wrap; align-items: center; gap: 12px"
      >
        <ElButton
          v-if="canDeleteOrder"
          type="danger"
          plain
          :disabled="!selected.length || busy || orderDeleteBusy"
          @click="removeOrders(selected.map((row) => String(row.id)))"
        >
          删除所选（{{ selected.length }}）
        </ElButton>
        <ElButton
          v-if="canDeleteOrder"
          type="danger"
          plain
          :loading="orderCleanupBusy"
          :disabled="busy || orderDeleteBusy"
          @click="cleanupInvalidOrders"
        >
          一键清除失效订单
        </ElButton>
        <span v-if="canEditRateLimit" class="order-rate-limit">
          60 秒内下单上限：
          <ElInputNumber
            v-model="rateLimitValue"
            :min="1"
            :max="100"
            :step="1"
            style="width: 110px"
          />
          笔
          <ElButton
            size="small"
            type="primary"
            :loading="rateLimitSaving"
            @click="saveRateLimit"
          >
            保存
          </ElButton>
        </span>
        <span v-if="kind === 'orders'" class="order-paid-stats">
          支付成功 {{ paidCount }} 笔，金额 ¥{{ trimMoney(paidAmount) }}
        </span>
      </div>
      <ElButton
        v-if="canDeleteBusiness"
        type="danger"
        plain
        class="mb-3"
        :disabled="!selected.length || busy || businessDeleteBusy"
        @click="businessDeletion.remove(selected.map((row) => String(row.id)))"
      >
        删除所选（{{ selected.length }}）
</ElButton><ElTable
        :class="kind === 'users' ? 'users-compact-table' : ''"
        v-loading="busy || recycleSaving"
        :data="rows"
        :row-key="
          (row: Row) => String(row.id || row.resource_key || row.openid)
        "
        :row-class-name="
          ({ row }: { row: Row }) =>
            kind === 'orders' && row.status === 'paid' ? 'order-paid-row' : ''
        "
        stripe
        border
        empty-text="暂无记录"
        @selection-change="selected = $event"
      >
        <ElTableColumn
          v-if="
            (kind === 'parses' && (canRecycle || canPurge)) ||
            canDeleteMedia ||
            canDeleteBusiness ||
            canDeleteOrder
          "
          type="selection"
          width="48"
          fixed="left"
          :selectable="kind === 'orders' ? orderDeletable : undefined"
        /><ElTableColumn
          v-if="
            [
              'orders',
              'points',
              'memberships',
              'parses',
              'subtitle',
              'watermark',
            ].includes(kind)
          "
          label="头像"
          width="80"
        >
          <template #default="{ row }">
            <ElAvatar :size="44" :src="String(row.avatar_url || '')">
              用户
            </ElAvatar>
          </template>
</ElTableColumn><ElTableColumn v-if="kind === 'files'" label="预览" width="130">
          <template #default="s">
            <MediaFilePreview :file="s.row" compact />
          </template>
</ElTableColumn><ElTableColumn
          v-for="key in columns"
          :key="key"
          :label="columnLabel(key)"
          :width="
            kind === 'orders' || task
              ? undefined
              : columnWidth(key)
                ? columnWidth(key)
                  : key === 'ledger_user_info'
                  ? 340
                  : key === 'avatar'
                    ? 80
                    : undefined
          "
          :min-width="
            columnWidth(key)
              ? columnWidth(key)
              : ['share_text', 'source_url'].includes(key)
                ? 360
                : key === 'ledger_user_info'
                  ? 340
                  : key === 'avatar'
                    ? 80
                    : key === 'user_info'
                    ? 200
                    : key === 'ip_info'
                      ? 150
                      : key === 'promotion_info'
                        ? 95
                        : key === 'member_info' || key === 'time_info'
                          ? 140
                          : key === 'app_id'
                            ? 100
                            : key === 'reserved'
                              ? 90
                              : ['share_parse_count', 'feature_stats'].includes(key)
                                ? 240
                                : key === 'openid' || key === 'error'
                                  ? 220
                                  : 150
          "
          :show-overflow-tooltip="
            ![
              'ledger_user_info',
              'avatar',
              'user_info',
              'promotion_info',
              'ip_info',
              'member_info',
              'time_info',
              'share_parse_count',
              'feature_stats',
              'id',
            ].includes(key)
          "
        >
          <template #header>
            <ElTooltip
              v-if="key === 'reserved'"
              content="处理中任务预占的积分：完成任务后扣除，失败或取消后释放。冻结部分不计入可用积分，超过阈值仍未结算的残留由定时任务自动释放。"
              placement="top"
            >
              <span class="cursor-help">{{ labels[key] }} ⓘ</span>
</ElTooltip><ElTooltip
              v-else-if="key === 'share_parse_count'"
              content="各功能历史累计次数；分享链接解析分别统计成功与失败次数，含回收站记录，不含处理中和文案提取"
              placement="top"
            >
              <span class="cursor-help">{{ labels[key] }} ⓘ</span>
</ElTooltip><ElTooltip
              v-else-if="key === 'feature_stats'"
              content="按所选统计时间范围统计，默认今日"
              placement="top"
            >
              <span class="cursor-help">{{ labels[key] }} ⓘ</span>
</ElTooltip><ElTooltip v-else-if="key === 'output_mode'" placement="top">
              <template #content>
                <div style="max-width: 360px; line-height: 1.7">
                  <p>{{ modeHelp('cache') }}</p>
                  <p class="mt-2">{{ modeHelp('direct') }}</p>
                </div>
</template><span class="cursor-help" tabindex="0">{{ labels[key] }} ⓘ</span>
</ElTooltip><span v-else>{{ columnLabel(key) }}</span>
</template><template #default="s">
            <div v-if="key === 'ledger_user_info'" class="ledger-user-info">
              <CopyValue :value="s.row.openid" label="复制用户 OpenId" /><span
                class="ledger-user-nickname"
                :title="show('nickname', s.row.nickname)"
                >{{ show('nickname', s.row.nickname) }}</span>
            </div>
            <div v-else-if="key === 'avatar'">
              <ElAvatar :size="44" :src="String(s.row.avatar_url || '')">
                用户
              </ElAvatar>
            </div>
            <div v-else-if="key === 'user_info'" class="user-info-lines">
              <div>
                <span class="user-info-label">OpenId：</span><CopyValue
                  class="user-info-value"
                  :value="s.row.openid"
                  label="复制用户 OpenId"
                />
              </div>
              <div>
                <span class="user-info-label">昵称：</span><span
                  class="user-info-value user-info-ellipsis"
                  :title="show('nickname', s.row.nickname)"
                  >{{ show('nickname', s.row.nickname) }}</span>
              </div>
              <div>
                <span class="user-info-label">积分余额：</span><span class="user-stat user-stat-balance">{{
                  s.row.balance ?? 0
                }}</span>
                <ElTooltip placement="top" :disabled="!(Number(s.row.reserved) > 0)">
                  <template #content>
                    <div style="max-width: 320px; line-height: 1.7">
                      <div>处理中任务预占的积分：完成任务后扣除，失败或取消后释放。冻结部分不计入可用积分，超过阈值仍未结算的残留由定时任务自动释放。</div>
                      <div v-for="item in s.row.reserved_items || []" :key="item.business_id || item.feature">
                        {{ item.label }} {{ item.points }} 分 · {{ item.frozen_for }}
                      </div>
                      <div v-if="!(s.row.reserved_items || []).length">
                        处理中任务预占 {{ s.row.reserved }} 分
                      </div>
                    </div>
                  </template>
                  <span
                    class="user-stat-label"
                    :class="{ 'cursor-help': Number(s.row.reserved) > 0 }"
                  >（冻结 {{ Number(s.row.reserved || 0) }}）</span>
                </ElTooltip>
              </div>
              <div>
                <span class="user-info-label">开发者账号：</span><ElSwitch
                  :model-value="accountTypeValue(s.row.development) === '1'"
                  active-text="是"
                  inactive-text="否"
                  inline-prompt
                  :loading="developmentSaving[String(s.row.openid)]"
                  :disabled="
                    busy || !access.accessCodes.includes('users:development')
                  "
                  :before-change="() => toggleDevelopment(s.row)"
                  aria-label="开发者账号"
                />
              </div>
              <div>
                <span class="user-info-label">注册：</span><span>{{ show('created_at', s.row.created_at) }}</span>
              </div>
              <div>
                <span class="user-info-label">登录：</span><span>{{ show('last_login_at', s.row.last_login_at) }}</span>
              </div>
            </div>
            <div
              v-else-if="key === 'promotion_info'"
              class="user-info-lines promotion-info-lines"
            >
              <div>
                <span class="user-info-label">我的上级：</span>
                <CopyValue
                  v-if="s.row.inviter_openid"
                  class="user-info-value"
                  :value="s.row.inviter_openid"
                  label="复制上级邀请人 OpenId"
                >
                  <span
                    class="user-info-ellipsis"
                    :title="s.row.inviter_nickname || String(s.row.inviter_openid)"
                    >{{ s.row.inviter_nickname || String(s.row.inviter_openid) }}</span
                  >
                </CopyValue>
                <span v-else class="text-gray-400">无</span>
              </div>
              <div>
                <span class="user-info-label">邀请人数：</span>
                <ElButton
                  v-if="Number(s.row.invite_count ?? 0) > 0"
                  link
                  type="primary"
                  class="user-parse-link"
                  @click="openInvitees(s.row)"
                  ><strong class="promotion-count">{{ s.row.invite_count }}</strong>
                  人</ElButton
                >
                <strong v-else class="promotion-count-zero">0</strong>
              </div>
            </div>
            <div v-else-if="key === 'ip_info'" class="user-info-lines">
              <div>
                <span class="user-info-label">注册 IP：</span><CopyValue :value="s.row.register_ip" label="复制注册 IP" />
              </div>
              <div
                class="user-info-ellipsis"
                :title="String(s.row.register_region || '未知')"
              >
                <span class="user-info-label">注册地区：</span>{{ s.row.register_region || '未知' }}
              </div>
              <div>
                <span class="user-info-label">最新 IP：</span><CopyValue
                  :value="s.row.last_login_ip"
                  label="复制最新登录 IP"
                >
                  <ElButton
                    v-if="s.row.last_login_ip"
                    link
                    type="primary"
                    title="查看登录历史"
                    style="
                      height: auto;
                      text-align: left;
                      overflow-wrap: anywhere;
                      white-space: normal;
                    "
                    @click="openLoginHistory(s.row)"
                  >
                    {{ s.row.last_login_ip }}
</ElButton><span v-else>—</span>
                </CopyValue>
              </div>
              <div
                class="user-info-ellipsis"
                :title="String(s.row.last_login_region || '未知')"
              >
                <span class="user-info-label">最新地区：</span>{{ s.row.last_login_region || '未知' }}
              </div>
            </div>
            <div v-else-if="key === 'member_info'" class="user-info-lines">
              <div>
                <span class="user-info-label">状态：</span><ElTag
                  class="user-member-tag"
                  :effect="s.row.is_vip ? 'dark' : 'light'"
                  :type="s.row.is_vip ? 'warning' : 'info'"
                >
                  {{ show('is_vip', s.row.is_vip, s.row) }}
                </ElTag>
              </div>
              <div>
                <span class="user-info-label">套餐：</span><span
                  class="user-info-value user-info-ellipsis"
                  :title="show('plan_name', s.row.plan_name)"
                  >{{ show('plan_name', s.row.plan_name) }}</span>
              </div>
              <div>
                <span class="user-info-label">到期：</span><span>{{ show('expires', s.row.expires, s.row) }}</span>
              </div>
              <div>
                <span class="user-info-label">用户状态：</span><ElTag
                  class="user-member-tag"
                  effect="light"
                  :type="userTierTagType(s.row.user_tier)"
                >
                  {{ userTierLabel(s.row.user_tier) }}
                </ElTag>
              </div>
              <div>
                <span class="user-info-label">平台：</span><span>{{ userPlatformLabel(s.row.platform) }}</span>
              </div>
              <div v-if="kind === 'users' && access.accessCodes.includes('users:update')">
                <span class="user-info-label">解析插屏投放：</span><ElSwitch
                  :model-value="Boolean(s.row.result_ad_target)"
                  :loading="resultAdSaving === String(s.row.openid)"
                  inline-prompt
                  active-text="开"
                  inactive-text="关"
                  @change="(val) => toggleResultAdTarget(s.row, Boolean(val))"
                />
              </div>
              <div v-if="kind === 'users' && access.accessCodes.includes('users:update')">
                <span class="user-info-label">签到需看广告：</span><ElSwitch
                  :model-value="Boolean(s.row.signin_ad_required)"
                  :loading="signinAdSaving === String(s.row.openid)"
                  inline-prompt
                  active-text="开"
                  inactive-text="关"
                  @change="(val) => toggleSigninAdRequired(s.row, Boolean(val))"
                />
              </div>
              <div>
                <span class="user-info-label">备注：</span><span
                  class="user-info-value user-info-ellipsis"
                  :title="s.row.remark ? String(s.row.remark) : ''"
                >{{ userRemarkLabel(s.row.remark) }}</span>
              </div>
            </div>
            <div v-else-if="key === 'time_info'" class="user-info-lines">
              <div>
                <span class="user-info-label">更新：</span><span>{{ show('updated_at', s.row.updated_at) }}</span>
              </div>
            </div>
            <ElTag
              v-else-if="key === 'is_vip'"
              class="user-member-tag"
              :effect="s.row.is_vip ? 'dark' : 'light'"
              :type="s.row.is_vip ? 'warning' : 'info'"
            >
              {{ show(key, s.row[key], s.row) }}
</ElTag><ElTag
              v-else-if="
                key === 'output_mode' ||
                key === 'status' ||
                key === 'process_type' ||
                key === 'is_valid'
              "
              :type="
                kind === 'parses' && key === 'status'
                  ? parseStatusType(s.row)
                  : kind === 'orders' && key === 'status'
                    ? ({
                        paid: 'success',
                        refunded: 'info',
                        refund_review: 'warning',
                        closed: 'info',
                        pending: 'warning',
                      } as Record<string, string>)[String(s.row.status)] || undefined
                    : undefined
              "
              :effect="
                kind === 'orders' && key === 'status' && s.row.status === 'paid'
                  ? 'dark'
                  : undefined
              "
              :size="kind === 'parses' ? 'small' : undefined"
              :class="{ 'parse-status-tag': kind === 'parses' }"
            >
              {{ show(key, s.row[key], s.row) }}
</ElTag><div
              v-else-if="kind === 'users' && key === 'share_parse_count'"
              class="user-stat-list user-stat-total"
            >
              <div
                v-for="item in featureStatRows"
                :key="item.key"
                class="user-stat-row"
              >
                <span class="user-stat-label">{{ item.label }}</span
                ><span class="user-stat-value">
                  <template v-if="item.failedKey">
                    <template v-if="canRead('parses') && s.row.openid"
                      ><RouterLink
                        :to="parseRecordsLocation(s.row, 'success')"
                        class="user-parse-link user-parse-success"
                        @click.stop
                        >成功:{{
                          featureStatValue(
                            s.row,
                            'feature_total',
                            item.key,
                          )
                        }}</RouterLink
                      ><span> / </span
                      ><RouterLink
                        :to="parseRecordsLocation(s.row, 'failed')"
                        class="user-parse-link user-parse-failed"
                        @click.stop
                        >失败:{{
                          featureStatValue(
                            s.row,
                            'feature_total',
                            item.failedKey ?? 'share_parse_failed',
                          )
                        }}</RouterLink
                      ></template
                    ><span v-else
                      >成功:{{
                        featureStatValue(s.row, 'feature_total', item.key)
                      }} / 失败:{{
                        featureStatValue(
                          s.row,
                          'feature_total',
                          item.failedKey ?? 'share_parse_failed',
                        )
                      }}</span
                    >
                  </template>
                  <template v-else
                    >{{ featureStatValue(s.row, 'feature_total', item.key) }}</template
                  >
                </span>
              </div>
            </div>
            <div
              v-else-if="kind === 'users' && key === 'feature_stats'"
              class="user-stat-list user-stat-range"
            >
              <div
                v-for="item in featureStatRows"
                :key="item.key"
                class="user-stat-row"
              >
                <RouterLink
                  v-if="canRead(featureStatPermission(item)) && s.row.openid"
                  :to="featureStatLocation(s.row, item)"
                  class="user-stat-label user-parse-link"
                  @click.stop
                  >{{ item.label }}</RouterLink
                ><span v-else class="user-stat-label">{{ item.label }}</span
                ><span class="user-stat-value">
                  <template v-if="item.failedKey">
                    <template
                      v-if="canRead(featureStatPermission(item)) && s.row.openid"
                      ><RouterLink
                        :to="featureStatLocation(s.row, item, 'success')"
                        class="user-parse-link user-parse-success"
                        @click.stop
                        >成功:{{
                          featureStatValue(s.row, 'feature_range', item.key)
                        }}</RouterLink
                      ><span> / </span
                      ><RouterLink
                        :to="featureStatLocation(s.row, item, 'failed')"
                        class="user-parse-link user-parse-failed"
                        @click.stop
                        >失败:{{
                          featureStatValue(
                            s.row,
                            'feature_range',
                            item.failedKey ?? 'share_parse_failed',
                          )
                        }}</RouterLink
                      ></template
                    ><span v-else
                      >成功:{{
                        featureStatValue(s.row, 'feature_range', item.key)
                      }} / 失败:{{
                        featureStatValue(
                          s.row,
                          'feature_range',
                          item.failedKey ?? 'share_parse_failed',
                        )
                      }}</span
                    >
                  </template>
                  <template v-else>
                    <RouterLink
                      v-if="canRead(featureStatPermission(item)) && s.row.openid"
                      :to="featureStatLocation(s.row, item)"
                      class="user-parse-link"
                      @click.stop
                      >{{ featureStatValue(s.row, 'feature_range', item.key) }}</RouterLink
                    >
                    <template v-else
                      >{{ featureStatValue(s.row, 'feature_range', item.key) }}</template
                    >
                  </template>
                </span>
              </div>
            </div>
            <ElTooltip
              v-else-if="kind === 'users' && key === 'reserved'"
              placement="top"
              :disabled="!(Number(s.row.reserved) > 0)"
            >
              <template #content>
                <div
                  v-for="item in s.row.reserved_items || []"
                  :key="item.business_id || item.feature"
                >
                  {{ item.label }} {{ item.points }} 分 · {{ item.frozen_for }}
                </div>
                <div v-if="!(s.row.reserved_items || []).length">
                  处理中任务预占 {{ s.row.reserved }} 分
                </div>
              </template>
              <span
                class="user-stat user-stat-balance"
                :class="{ 'cursor-help': Number(s.row.reserved) > 0 }"
                >{{ Number(s.row.reserved || 0) }}</span
              >
            </ElTooltip><span
              v-else-if="kind === 'users' && key === 'balance'"
              class="user-stat user-stat-balance"
              >{{ show(key, s.row[key], s.row) }}</span><CopyValue
              v-else-if="kind === 'resources' && key === 'resource_key'"
              :value="s.row.resource_key"
              label="复制资源标识"
            >
              <ElButton
                v-if="canRead('files')"
                link
                type="primary"
                style="
                  height: auto;
                  overflow-wrap: anywhere;
                  white-space: normal;
                "
                @click="openResourceFiles(s.row)"
              >
                {{ s.row.resource_key }}
</ElButton><span v-else>{{ s.row.resource_key }}</span>
            </CopyValue>
            <div
              v-else-if="kind === 'parses' && key === 'share_text'"
              class="flex flex-col items-start gap-1"
            >
              <CopyValue
                :value="s.row.share_text"
                label="复制原始分享内容"
              />
              <div class="flex w-full items-center justify-end gap-3">
                <ElButton
                  v-if="canRead('resources')"
                  link
                  type="primary"
                  :disabled="!s.row.share_text"
                  @click.stop="openParseResources(s.row)"
                >
                  查看共享资源
                </ElButton>
                <ElButton
                  v-if="canRead('parses')"
                  link
                  type="warning"
                  :disabled="!s.row.share_text"
                  @click.stop="openParseTest(s.row)"
                >
                  测试解析
                </ElButton>
              </div>
            </div>
            <CopyValue
              v-else-if="
                [
                  'source_url',
                  'object_url',
                  'object_key',
                  'audio_url',
                  'share_text',
                ].includes(key)
              "
              :value="s.row[key]"
              :label="`复制${labels[key]}`"
            />
            <div
              v-else-if="key === 'points' && s.row.order_type"
              class="order-point-lines"
            >
              <span>{{ show(key, s.row[key], s.row) }}</span><span class="order-point-balance">变动后余额：{{
                  show('balance_after', s.row.balance_after)
                }}</span>
            </div>
            <ElTag
              v-else-if="kind === 'parses' && key === 'scene'"
              size="small"
              class="parse-scene-tag"
              :type="
                s.row.scene === 'parseShareLink'
                  ? 'primary'
                  : s.row.scene === 'extractTextFromLink'
                    ? 'success'
                    : 'info'
              "
            >
              {{ show(key, s.row[key], s.row) }}
</ElTag><ElTag
              v-else-if="kind === 'parses' && key === 'platform'"
              size="small"
              class="parse-platform-tag"
              :style="platformTagStyle(s.row.platform)"
            >
              {{ show(key, s.row[key], s.row) }}
</ElTag><div
              v-else-if="task && key === 'id'"
              class="task-id-with-created"
            >
              <span class="task-id-value">{{ show('id', s.row.id, s.row) }}</span>
              <span class="task-created-value">{{ show('created', s.row.created, s.row) }}</span>
            </div><CopyValue
              v-else-if="key === 'openid'"
              :value="s.row.openid"
              label="复制用户 OpenId"
            /><CopyValue
              v-else-if="key === 'wx_order_id'"
              :value="s.row.wx_order_id"
              label="复制商户单号"
            /><span
              v-else-if="key === 'points_used'"
              class="task-points-used"
              >{{ pointsUsedText(s.row) }}</span
            ><span
              v-else
              :class="
                key === 'processor'
                  ? 'processor-tag processor-' + s.row.processor
                  : key === 'balance_after'
                  ? 'point-balance'
                  : key === 'point_change'
                    ? changeClass(s.row[key])
                    : key === 'source_label'
                      ? sourceClass(s.row)
                      : undefined
              "
              >{{ show(key, s.row[key], s.row) }}</span>
          </template>
</ElTableColumn><ElTableColumn
          label="操作"
          fixed="right"
          :class-name="
            kind === 'orders'
              ? 'order-actions-column'
              : kind === 'users'
                ? 'users-actions-column'
                : undefined
          "
          :width="
            kind === 'users'
              ? 140
              : task
                ? 340
                : kind === 'orders'
                  ? 110
                  : kind === 'parses' && trashed
                    ? 240
                    : 180
          "
        >
          <template #default="s">
            <ElButton link type="primary" @click="open(s.row)">
              {{ task ? '详情 / 视频' : '详情' }}
</ElButton><ElButton
              v-if="task && [0, 1, 2].includes(Number(s.row.status)) && s.row.processor === 'wuhenai'"
              link
              type="warning"
              :disabled="providerStatusLoading"
              @click="openProviderStatus(s.row)"
            >
              查看状态
</ElButton><ElButton
              v-if="canDeleteOrder && orderDeletable(s.row)"
              link
              type="danger"
              :disabled="busy || orderDeleteBusy"
              @click="removeOrders([String(s.row.id)])"
            >
              删除
</ElButton><ElButton
              v-if="canRefundOrder && orderRefundable(s.row)"
              link
              type="warning"
              :disabled="busy || refundBusy"
              @click="refundOrder(s.row)"
            >
              退款
</ElButton><ElButton
              v-if="canDeleteBusiness"
              link
              type="danger"
              :disabled="busy || businessDeleteBusy"
              @click="businessDeletion.remove([String(s.row.id)])"
            >
              删除
</ElButton><ElButton
              v-if="
                kind === 'users' && access.accessCodes.includes('points:read')
              "
              link
              type="primary"
              @click="openUserPoints(s.row)"
            >
              积分流水
</ElButton><ElButton
              v-if="
                kind === 'users' && access.accessCodes.includes('users:delete')
              "
              link
              type="danger"
              :disabled="busy || deletionSaving"
              @click="openUserDeletion(s.row)"
            >
              删除用户
</ElButton><ElButton
              v-if="canDeleteMedia"
              link
              type="danger"
              :disabled="busy || mediaDeleteBusy"
              @click="deleteMedia(kind as 'resources' | 'files', [s.row])"
            >
              删除
</ElButton><ElButton
              v-if="kind === 'parses' && trashed && canRecycle"
              link
              type="primary"
              :disabled="busy || recycleSaving"
              @click="changeRecycle('restore', [s.row])"
            >
              恢复
</ElButton><ElButton
              v-if="kind === 'parses' && trashed && canPurge"
              link
              type="danger"
              :disabled="busy || recycleSaving"
              @click="purgeParseRecords([s.row])"
            >
              直接删除
</ElButton><ElButton
              v-if="kind === 'parses' && !trashed && (canRecycle || canPurge)"
              link
              type="danger"
              :disabled="busy || recycleSaving"
              @click="openParseDelete([s.row])"
            >
              删除
</ElButton><template v-if="task">
              <ElButton
                v-if="access.accessCodes.includes(`${kind}:retry`)"
                link
                :disabled="busy || Number(s.row.status) !== 2"
                @click="operate(s.row, 'retry')"
              >
                重试
</ElButton><ElButton
                v-if="access.accessCodes.includes(`${kind}:cancel`)"
                link
                type="danger"
                :disabled="busy || Number(s.row.status) !== 0"
                @click="operate(s.row, 'cancel')"
              >
                取消
              </ElButton>
</template><ElButton
              v-if="kind === 'users' && access.accessCodes.includes('users:update')"
              link
              type="primary"
              :disabled="saving"
              @click="openEdit(s.row)"
            >
              编辑
</ElButton><ElButton
              v-if="kind === 'users' && access.accessCodes.includes('points:grant')"
              link
              type="primary"
              :disabled="saving"
              @click="openGrant(s.row)"
            >
              发放积分
</ElButton><ElButton
              v-if="kind === 'users' && access.accessCodes.includes('points:deduct')"
              link
              type="warning"
              :disabled="saving"
              @click="openDeduct(s.row)"
            >
              扣除积分
</ElButton><ElButton
              v-if="kind === 'users' && access.accessCodes.includes('membership:grant')"
              link
              type="success"
              :disabled="saving"
              @click="openGrant(s.row, 'membership')"
            >
              {{ s.row.is_vip ? '续费会员' : '开通会员' }}
</ElButton><ElButton
              v-if="
                kind === 'users' &&
                s.row.is_vip &&
                access.accessCodes.includes('membership:grant')
              "
              link
              type="danger"
              :disabled="saving"
              @click="cancelMembership(s.row)"
            >
              取消会员
</ElButton>
          </template>
        </ElTableColumn>
</ElTable><ElPagination
        v-model:current-page="page"
        v-model:page-size="size"
        class="mt-4"
        :total="total"
        :page-sizes="[20, 50, 100]"
        layout="total, sizes, prev, pager, next, jumper, slot"
        @current-change="load"
        @size-change="search"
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
          :disabled="page >= Math.max(1, Math.ceil(total / size))"
          @click="
            page = Math.max(1, Math.ceil(total / size));
            load();
          "
        >
          末页
        </ElButton>
      </ElPagination>
    </ElCard>
    <ElDialog
      v-model="pointsOpen"
      title="积分流水"
      width="min(1560px,96vw)"
      destroy-on-close
    >
      <template v-if="pointsOpen">
        <div class="mb-4 flex items-center justify-between">
          <strong>积分余额：{{ pointsBalance ?? '—' }}</strong><ElButton :loading="pointsBusy" @click="loadUserPoints">
            刷新
          </ElButton>
        </div>
        <ElAlert
          v-if="pointsError"
          :title="pointsError"
          type="error"
          class="mb-3"
        />
        <ElTable
          v-loading="pointsBusy"
          :data="pointsRows"
          row-key="id"
          border
          empty-text="暂无积分流水"
        >
          <ElTableColumn label="头像" width="80">
            <template #default="{ row }">
              <ElAvatar :size="44" :src="String(row.avatar_url || '')">
                用户
              </ElAvatar>
            </template>
          </ElTableColumn>
          <ElTableColumn label="用户 OpenId" width="260">
            <template #default="{ row }">
              <CopyValue :value="row.openid" label="复制用户 OpenId" />
            </template>
</ElTableColumn><ElTableColumn label="昵称" width="120" show-overflow-tooltip>
            <template #default="{ row }">
              {{ show('nickname', row.nickname) }}
            </template>
          </ElTableColumn>
          <ElTableColumn
            v-for="field in [
              'source_label',
              'remark',
              'balance_before',
              'point_change',
              'balance_after',
              'updated',
            ]"
            :key="field"
            :label="field === 'updated' ? '结算时间' : field === 'source_label' ? '积分来源／用途' : labels[field]"
            :min-width="
              field === 'updated'
                ? 180
                : field === 'source_label'
                  ? 180
                  : field === 'remark'
                    ? 220
                    : 120
            "
            show-overflow-tooltip
          >
            <template #default="{ row }">
              <RouterLink
                v-if="field === 'source_label' && canPointFeatureLink(row)"
                :to="pointFeatureLocation(row)"
                class="user-parse-link"
                :class="sourceClass(row)"
                @click.stop
                >{{ show(field, row[field], row) }}</RouterLink
              >
              <span
                v-else
                :class="
                  field === 'balance_after'
                    ? 'point-balance'
                    : field === 'point_change'
                      ? changeClass(row[field])
                      : field === 'source_label'
                        ? sourceClass(row)
                        : undefined
                "
                >{{ show(field, row[field], row) }}</span>
            </template>
          </ElTableColumn>
        </ElTable>
        <ElPagination
          v-model:current-page="pointsPage"
          :total="pointsTotal"
          :page-size="20"
          layout="total, prev, pager, next, jumper, slot"
          class="mt-3"
          @current-change="loadUserPoints"
          style="flex-wrap: wrap; row-gap: 8px; justify-content: center"
        >
          <ElButton
            size="small"
            :disabled="pointsPage <= 1"
            @click="
              pointsPage = 1;
              loadUserPoints();
            "
          >
            首页
</ElButton><ElButton
            size="small"
            :disabled="pointsPage >= Math.max(1, Math.ceil(pointsTotal / 20))"
            @click="
              pointsPage = Math.max(1, Math.ceil(pointsTotal / 20));
              loadUserPoints();
            "
          >
            末页
          </ElButton>
        </ElPagination>
      </template>
    </ElDialog>
    <ElDialog
      v-model="parseResourcesOpen"
      title="共享资源列表"
      width="min(1400px,96vw)"
      append-to-body
      destroy-on-close
    >
      <template v-if="parseResourcesOpen">
        <div class="mb-3 whitespace-pre-wrap break-all">
          <strong>原始分享内容：</strong><CopyValue :value="parseResourcesShare" label="复制原始分享内容" />
        </div>
        <ElAlert
          v-if="parseResourcesError"
          :title="parseResourcesError"
          type="error"
          :closable="false"
          class="mb-3"
        />
        <ElAlert
          v-else
          :title="parseResourcesNote || '正在查询匹配的共享资源…'"
          type="info"
          :closable="false"
          class="mb-3"
        />
        <ElTable
          v-loading="parseResourcesBusy"
          :data="parseResources"
          row-key="resource_key"
          border
          empty-text="暂无匹配的共享资源"
        >
          <ElTableColumn label="资源标识" min-width="280">
            <template #default="{ row }">
              <CopyValue :value="row.resource_key" label="复制资源标识" />
            </template>
          </ElTableColumn>
          <ElTableColumn
            v-for="field in [
              'platform',
              'output_mode',
              'status',
              'run_id',
              'updated',
            ]"
            :key="field"
            :label="labels[field]"
            :min-width="field === 'run_id' ? 260 : 140"
          >
            <template #default="{ row }">
              {{ show(field, row[field], row) }}
            </template>
          </ElTableColumn>
          <ElTableColumn label="完整分享链接" min-width="280">
            <template #default="{ row }">
              <CopyValue :value="row.source_url" label="复制完整分享链接" />
            </template>
          </ElTableColumn>
          <ElTableColumn
            v-if="canRead('files')"
            label="操作"
            width="140"
            fixed="right"
          >
            <template #default="{ row }">
              <ElButton link type="primary" @click="openResourceFiles(row)">
                查看关联文件
              </ElButton>
            </template>
          </ElTableColumn>
        </ElTable>
      </template>
    </ElDialog>
    <ElDialog
      v-model="resourceFilesOpen"
      title="资源关联文件"
      width="min(1400px,96vw)"
      append-to-body
      destroy-on-close
    >
      <template v-if="resourceFilesOpen">
        <div class="mb-3">
          资源标识：<CopyValue :value="resourceFilesKey" label="复制资源标识" />
        </div>
        <ElAlert
          v-if="resourceFilesError"
          :title="resourceFilesError"
          type="error"
          class="mb-3"
        />
        <ElButton
          class="mb-3"
          :loading="resourceFilesBusy"
          @click="loadResourceFiles"
        >
          刷新
        </ElButton>
        <ElButton
          v-if="access.accessCodes.includes('files:delete')"
          class="mb-3 ml-2"
          type="danger"
          plain
          :disabled="!resourceFilesSelected.length || resourceFilesBusy"
          :loading="mediaDeleteBusy"
          @click="deleteMedia('files', resourceFilesSelected, true)"
        >
          删除所选（{{ resourceFilesSelected.length }}）
        </ElButton>
        <ElAlert
          v-if="mediaDeleteError"
          :title="mediaDeleteError"
          type="warning"
          :closable="false"
          class="mb-3 whitespace-pre-wrap break-all"
        />
        <ElCard shadow="never" class="mb-3">
          <template #header><strong>视频文案</strong></template>
          <div
            v-loading="resourceFilesBusy"
            style="
              max-height: 240px;
              overflow: auto;
              overflow-wrap: anywhere;
              white-space: pre-wrap;
            "
          >
            <CopyValue :value="resourceCaption" label="复制视频文案">
              {{
                resourceCaption ||
                (resourceFilesBusy ? '加载中…' : '暂无视频文案')
              }}
            </CopyValue>
          </div>
        </ElCard>
        <ElTable
          v-loading="resourceFilesBusy"
          :data="resourceFiles"
          row-key="id"
          border
          empty-text="暂无关联文件"
          @selection-change="resourceFilesSelected = $event"
        >
          <ElTableColumn
            v-if="access.accessCodes.includes('files:delete')"
            type="selection"
            width="48"
          />
          <ElTableColumn label="预览" width="130">
            <template #default="{ row }">
              <MediaFilePreview :file="row" compact />
            </template>
          </ElTableColumn>
          <ElTableColumn
            v-for="field in [
              'media_type',
              'is_valid',
              'upload_status',
              'output_mode',
              'run_id',
              'file_size',
            ]"
            :key="field"
            :label="labels[field]"
            min-width="130"
          >
            <template #default="{ row }">
              {{ show(field, row[field], row) }}
            </template>
          </ElTableColumn>
          <ElTableColumn label="文件地址" min-width="260">
            <template #default="{ row }">
              <CopyValue :value="row.object_url" label="复制文件地址" />
            </template>
          </ElTableColumn>
          <ElTableColumn
            v-if="access.accessCodes.includes('files:delete')"
            label="操作"
            width="90"
            fixed="right"
          >
            <template #default="{ row }">
              <ElButton
                link
                type="danger"
                :disabled="resourceFilesBusy || mediaDeleteBusy"
                @click="deleteMedia('files', [row], true)"
              >
                删除
              </ElButton>
            </template>
          </ElTableColumn>
        </ElTable>
        <ElPagination
          v-model:current-page="resourceFilesPage"
          :total="resourceFilesTotal"
          :page-size="20"
          layout="total, prev, pager, next, jumper, slot"
          class="mt-3"
          @current-change="loadResourceFiles"
          style="flex-wrap: wrap; row-gap: 8px; justify-content: center"
        >
          <ElButton
            size="small"
            :disabled="resourceFilesPage <= 1"
            @click="
              resourceFilesPage = 1;
              loadResourceFiles();
            "
          >
            首页
</ElButton><ElButton
            size="small"
            :disabled="
              resourceFilesPage >=
              Math.max(1, Math.ceil(resourceFilesTotal / 20))
            "
            @click="
              resourceFilesPage = Math.max(
                1,
                Math.ceil(resourceFilesTotal / 20),
              );
              loadResourceFiles();
            "
          >
            末页
          </ElButton>
        </ElPagination>
      </template>
    </ElDialog>
    <ElDialog v-model="visible" title="记录详情" width="85%">
      <div v-if="visible && detailName === 'files'" class="mb-4">
        <MediaFilePreview :file="detail" />
      </div>
      <ElDescriptions :column="2" border>
        <ElDescriptionsItem
          v-for="(value, key) in detailFields"
          :key="key"
          :label="
            detailName === 'users' && key === 'plan_name'
              ? '有效会员'
              : detailName === 'users' && key === 'expires'
                ? '会员到期'
                : labels[key] || String(key)
          "
        >
          <CopyValue
            v-if="
              [
                'register_ip',
                'last_login_ip',
                'source_url',
                'object_url',
                'object_key',
                'audio_url',
                'video_url',
                'image_url',
                'input_path',
                'output_path',
              ].includes(String(key))
            "
            :value="value"
            :label="`复制${labels[key] || String(key)}`"
          /><span
            v-else
            :class="
              key === 'balance_after'
                ? 'point-balance'
                : key === 'point_change'
                  ? changeClass(value)
                  : key === 'source_label'
                    ? sourceClass(detail)
                    : undefined
            "
            >{{ show(String(key), value, detail) }}</span>
        </ElDescriptionsItem>
      </ElDescriptions>
      <BusinessVideoPreview
        v-if="visible && ['subtitle', 'watermark'].includes(detailName)"
        :resource="detailName"
        :record-id="String(detail.id)"
      /><ParseDetail
        v-if="['parses', 'resources'].includes(detailName)"
        :detail="detail"
        :can-resources="canRead('resources')"
        :can-files="canRead('files')"
      /><ElButton
        v-if="detailName === 'resources' && canRead('files')"
        class="mt-4"
        @click="openResourceFiles(detail)"
      >
        查看关联文件
</ElButton><template v-if="selectedUser">
        <div class="my-4 flex gap-2">
          <ElButton
            v-for="t in userTabs"
            :key="t[0]"
            :type="tab === t[0] ? 'primary' : 'default'"
            @click="
              tab = t[0]!;
              historyPage = 1;
              historyLoad();
            "
          >
            {{ t[1] }}
          </ElButton>
        </div>
        <div v-if="tab === 'login_records'" class="mb-4">
          <AppDatePicker
            v-model="loginDates"
            type="datetimerange"
            start-placeholder="登录开始时间"
            end-placeholder="登录结束时间"
            @change="
              historyPage = 1;
              historyLoad();
            "
          />
        </div>
        <div
          v-if="tab === 'login_records' && canManageLoginRecords"
          class="mb-4"
        >
          <ElButton
            type="danger"
            plain
            :disabled="!loginRecordSelection.length"
            @click="deleteSelectedLoginRecords"
          >
            删除所选{{
              loginRecordSelection.length
                ? ` (${loginRecordSelection.length})`
                : ''
            }}
          </ElButton>
        </div>
        <ElTable
          v-if="tab"
          v-loading="historyBusy"
          :data="history"
          border
          empty-text="暂无记录"
          @selection-change="syncLoginRecordSelection"
        >
          <ElTableColumn
            v-if="tab === 'login_records' && canManageLoginRecords"
            type="selection"
            width="48"
          /><ElTableColumn
            v-if="
              [
                'points',
                'memberships',
                'parses',
                'subtitle',
                'watermark',
              ].includes(tab)
            "
            label="头像"
            width="80"
          >
            <template #default="{ row }">
              <ElAvatar :size="44" :src="String(row.avatar_url || '')">
                用户
              </ElAvatar>
            </template>
</ElTableColumn><ElTableColumn
            v-for="key in columnMap[tab]"
            :key="key"
            :label="labels[key]"
            :width="key === 'ledger_user_info' ? 340 : undefined"
            :min-width="key === 'share_text' ? 360 : 160"
            :show-overflow-tooltip="key !== 'share_text'"
          >
            <template #default="s">
              <div v-if="key === 'ledger_user_info'" class="ledger-user-info">
                <CopyValue :value="s.row.openid" label="复制用户 OpenId" /><span
                  class="ledger-user-nickname"
                  :title="show('nickname', s.row.nickname)"
                  >{{ show('nickname', s.row.nickname) }}</span>
              </div>
              <CopyValue
                v-else-if="tab === 'login_records' && key === 'ip'"
                :value="s.row.ip"
                label="复制登录 IP"
              />
              <div
                v-else-if="tab === 'parses' && key === 'share_text'"
                class="flex flex-col items-start gap-1"
              >
                <CopyValue
                  class="history-share-copy"
                  :value="s.row.share_text"
                  label="复制原始分享内容"
                >
                  <ElTooltip
                    placement="right-start"
                    :offset="16"
                    :show-after="350"
                    :hide-after="0"
                    :enterable="false"
                    :disabled="!s.row.share_text"
                  >
                    <template #content>
                      <div
                        style="
                          max-width: 360px;
                          max-height: 180px;
                          overflow: auto;
                          line-height: 1.6;
                          overflow-wrap: anywhere;
                          white-space: normal;
                        "
                      >
                        {{ s.row.share_text }}
                      </div>
</template><span class="history-share-text">{{
                      show(key, s.row[key], s.row)
                    }}</span>
                  </ElTooltip>
</CopyValue>
              <div class="flex w-full items-center justify-end gap-3">
                <ElButton
                  v-if="canRead('resources')"
                  link
                  type="primary"
                  :disabled="!s.row.share_text"
                  @click.stop="openParseResources(s.row, true)"
                >
                  查看共享资源
                </ElButton>
                <ElButton
                  v-if="canRead('parses')"
                  link
                  type="warning"
                  :disabled="!s.row.share_text"
                  @click.stop="openParseTest(s.row)"
                >
                  测试解析
                </ElButton>
              </div>
              </div>
              <div
                v-else-if="key === 'points' && s.row.order_type"
                class="order-point-lines"
              >
                <span>{{ show(key, s.row[key], s.row) }}</span><span class="order-point-balance">变动后余额：{{
                    show('balance_after', s.row.balance_after)
                  }}</span>
              </div>
              <CopyValue
                v-else-if="key === 'openid'"
                :value="s.row.openid"
                label="复制用户 OpenId"
              /><span
                v-else
                :class="
                  key === 'balance_after'
                    ? 'point-balance'
                    : key === 'point_change'
                      ? changeClass(s.row[key])
                      : key === 'source_label'
                        ? sourceClass(s.row)
                        : undefined
                "
                >{{ show(key, s.row[key], s.row) }}</span>
            </template>
</ElTableColumn><ElTableColumn
            v-if="tab === 'login_records' && canManageLoginRecords"
            label="操作"
            width="120"
            fixed="right"
          >
            <template #default="{ row }">
              <ElButton
                link
                type="primary"
                :disabled="!row.ip"
                @click="recheckLoginRecord(row)"
              >
                补查归属地
              </ElButton>
            </template>
          </ElTableColumn>
</ElTable><ElPagination
          v-if="tab"
          v-model:current-page="historyPage"
          :total="historyTotal"
          :page-size="20"
          layout="total, prev, pager, next, jumper, slot"
          @current-change="historyLoad"
          style="flex-wrap: wrap; row-gap: 8px; justify-content: center"
        >
          <ElButton
            size="small"
            :disabled="historyPage <= 1"
            @click="
              historyPage = 1;
              historyLoad();
            "
          >
            首页
</ElButton><ElButton
            size="small"
            :disabled="historyPage >= Math.max(1, Math.ceil(historyTotal / 20))"
            @click="
              historyPage = Math.max(1, Math.ceil(historyTotal / 20));
              historyLoad();
            "
          >
            末页
          </ElButton>
        </ElPagination>
      </template>
    </ElDialog>
    <ElDialog
      v-model="deletionOpen"
      title="永久删除单个用户"
      width="680px"
      :close-on-click-modal="false"
      :close-on-press-escape="!deletionSaving"
      :show-close="!deletionSaving"
    >
      <ElAlert
        title="删除后不可恢复。用户再次访问小程序会重新注册，并可能再次获得新人奖励。"
        type="error"
        :closable="false"
        class="mb-4"
      />
      <ElAlert
        title="保留共享媒体资源、管理员账号和本次删除审计；仅删除当前用户及其私有数据，不支持批量删除。"
        type="warning"
        :closable="false"
        class="mb-4"
      />
      <ElForm label-position="top" :disabled="deletionSaving">
        <ElFormItem label="待删除用户 OpenID">
          <CopyValue :value="deletionOwner" label="复制待删除用户 OpenID" />
        </ElFormItem>
      </ElForm>
      <ElAlert
        v-if="deletionError"
        :title="deletionError"
        type="error"
        :closable="false"
        class="mb-4"
      />
      <div v-loading="deletionBusy" style="min-height: 48px">
        <template v-if="deletionPreview">
          <ElDescriptions title="预计删除范围" :column="2" border>
            <ElDescriptionsItem
              v-for="(count, name) in deletionPreview.tables"
              :key="name"
              :label="deletionTableLabels[name] || String(name)"
            >
              {{ count }} 条
</ElDescriptionsItem><ElDescriptionsItem label="私有本地文件">
              {{ deletionPreview.private_local_files }} 个
</ElDescriptionsItem><ElDescriptionsItem label="云存储文件">
              {{ deletionPreview.cloud_files }} 个
            </ElDescriptionsItem>
          </ElDescriptions>
          <ElAlert
            v-for="blocker in deletionPreview.blockers"
            :key="blocker"
            :title="blocker"
            type="error"
            :closable="false"
            class="mt-3"
          /><ElAlert
            v-if="
              !deletionPreview.can_delete && !deletionPreview.blockers.length
            "
            title="当前状态不允许删除，请刷新预览后核对。"
            type="error"
            :closable="false"
            class="mt-3"
          />
        </template>
      </div>
      <ElForm class="mt-4" label-position="top" :disabled="deletionSaving">
        <ElFormItem label="再次完整输入上方 OpenID 确认删除">
          <ElInput
            v-model="deletionConfirm"
            autocomplete="off"
            placeholder="必须与上方 OpenID 完全一致"
          />
</ElFormItem><ElFormItem label="删除原因（必填，最多 200 字）">
          <ElInput
            v-model="deletionReason"
            type="textarea"
            maxlength="200"
            show-word-limit
          />
        </ElFormItem>
      </ElForm>
      <template #footer>
        <ElButton :disabled="deletionSaving" @click="deletionOpen = false">
          取消
</ElButton><ElButton
          :loading="deletionBusy"
          :disabled="deletionSaving"
          @click="loadDeletionPreview"
        >
          刷新预览
</ElButton><ElButton
          type="danger"
          :loading="deletionSaving"
          :disabled="!canDeleteUser"
          @click="submitUserDeletion"
        >
          永久删除该用户
        </ElButton>
      </template>
    </ElDialog>
    <ElDialog
      v-model="parseDeleteOpen"
      title="删除解析记录"
      width="540px"
      :close-on-click-modal="!recycleSaving"
      :close-on-press-escape="!recycleSaving"
      :show-close="!recycleSaving"
    >
      <ElAlert
        title="移入回收站后可恢复；直接删除不可恢复，仅移除解析记录，关联的视频、图片和共享媒体资源会保留。"
        type="warning"
        :closable="false"
        class="mb-4"
      />
      <ElDescriptions :column="1" border>
        <ElDescriptionsItem label="待处理记录">
          {{ parseDeleteItems.length }} 条
        </ElDescriptionsItem>
      </ElDescriptions>
      <template #footer>
        <ElButton :disabled="recycleSaving" @click="parseDeleteOpen = false">
          取消
</ElButton><ElButton
          v-if="canRecycle"
          type="warning"
          :loading="recycleSaving"
          :disabled="!parseDeleteItems.length"
          @click="submitParseDelete('delete')"
        >
          移入回收站
</ElButton><ElButton
          v-if="canPurge"
          type="danger"
          :loading="recycleSaving"
          :disabled="!parseDeleteItems.length"
          @click="submitParseDelete('purge')"
        >
          直接删除
        </ElButton>
      </template>
    </ElDialog>
    <ElDialog
      v-model="granting"
      :title="
        grantType === 'membership'
          ? '开通／续费会员（不代表微信支付）'
          : '人工发放积分'
      "
      width="520px"
    >
      <ElForm label-position="top">
        <ElFormItem label="用户">
          <ElInput v-model="grant.openid" disabled />
</ElFormItem><ElFormItem v-if="grantType === 'points'" label="积分">
          <ElInputNumber
            v-model="grant.points"
            :min="0"
            :precision="0"
          />
</ElFormItem><ElFormItem v-else label="会员套餐">
          <ElSelect v-model="grant.plan">
            <ElOption
              v-for="p in plans"
              :key="String(p.code)"
              :label="String(p.name)"
              :value="String(p.code)"
            />
          </ElSelect>
</ElFormItem><ElFormItem label="原因">
          <ElInput v-model="grant.reason" maxlength="200" />
        </ElFormItem>
</ElForm><template #footer>
        <ElButton :loading="saving" type="primary" @click="grantSave">
          确认发放
        </ElButton>
      </template>
    </ElDialog>
    <ElDialog
      v-model="deducting"
      title="扣除积分"
      width="520px"
      :close-on-click-modal="false"
      :close-on-press-escape="!deductSaving"
      :show-close="!deductSaving"
    >
      <ElForm label-position="top" :disabled="deductSaving">
        <ElFormItem label="用户">
          <ElInput :model-value="deduction.openid" disabled />
        </ElFormItem>
        <ElAlert
          :title="`当前可用积分：${availablePoints}（不含冻结积分）`"
          type="warning"
          :closable="false"
          class="mb-4"
        />
        <ElFormItem label="扣除积分">
          <ElInputNumber
            v-model="deduction.points"
            :min="1"
            :max="1000000000"
            :precision="0"
          />
        </ElFormItem>
        <ElFormItem label="扣除原因（必填）">
          <ElInput
            v-model="deduction.reason"
            type="textarea"
            maxlength="200"
            show-word-limit
          />
        </ElFormItem>
      </ElForm>
      <template #footer>
        <ElButton :disabled="deductSaving" @click="deducting = false">
          取消
</ElButton><ElButton :loading="deductSaving" type="danger" @click="deductSave">
          确认扣除
        </ElButton>
      </template>
    </ElDialog>
    <ElDialog
      v-model="editing"
      title="编辑用户信息"
      width="520px"
      :close-on-click-modal="false"
      :close-on-press-escape="!editSaving"
      :show-close="!editSaving"
    >
      <ElForm label-position="top" :disabled="editSaving">
        <ElFormItem label="用户">
          <ElInput :model-value="editForm.openid" disabled />
        </ElFormItem>
        <ElFormItem label="头像">
          <div class="edit-avatar-row">
            <ElAvatar :size="56" :src="editAvatarPreview || editingAvatarUrl">
              用户
            </ElAvatar>
            <div>
              <label class="edit-avatar-pick">
                {{ editAvatarFile ? '重新选择' : '选择图片' }}
                <input
                  type="file"
                  accept="image/*"
                  :disabled="editSaving"
                  @change="chooseEditAvatar"
                />
              </label>
              <div class="edit-avatar-hint">支持 JPG / PNG / WEBP，不超过 5MB</div>
            </div>
          </div>
        </ElFormItem>
        <ElFormItem label="昵称">
          <ElInput
            v-model="editForm.nickname"
            maxlength="32"
            show-word-limit
            placeholder="留空表示不修改"
          />
        </ElFormItem>
        <ElFormItem label="用户状态">
          <ElSelect v-model="editForm.user_tier">
            <ElOption label="普通用户" value="normal" />
            <ElOption label="优质用户" value="premium" />
          </ElSelect>
        </ElFormItem>
        <ElFormItem label="平台">
          <ElSelect v-model="editForm.platform">
            <ElOption label="Android" value="android" />
            <ElOption label="iOS" value="ios" />
          </ElSelect>
        </ElFormItem>
        <ElFormItem label="备注">
          <ElInput
            v-model="editForm.remark"
            type="textarea"
            maxlength="500"
            show-word-limit
          />
        </ElFormItem>
      </ElForm>
      <template #footer>
        <ElButton :disabled="editSaving" @click="editing = false">
          取消
        </ElButton>
        <ElButton :loading="editSaving" type="primary" @click="editSave">
          保存
        </ElButton>
      </template>
    </ElDialog>
    <ElDialog
      v-model="providerStatusOpen"
      title="无痕AI 任务状态"
      width="480px"
      destroy-on-close
    >
      <div v-loading="providerStatusLoading" class="provider-status-body">
        <template v-if="providerStatus">
          <ElDescriptions :column="1" border>
            <ElDescriptionsItem label="是否支持">
              {{ providerStatus.supported ? '无痕AI 可查' : '不支持查询' }}
            </ElDescriptionsItem>
            <ElDescriptionsItem label="上游状态">
              <ElTag
                :type="
                  providerStatus.status === 'success'
                    ? 'success'
                    : providerStatus.status === 'failed'
                      ? 'danger'
                      : 'warning'
                "
              >
                {{ providerStatus.statusLabel || '—' }}
              </ElTag>
            </ElDescriptionsItem>
            <ElDescriptionsItem label="进度">
              {{ providerStatus.progress ?? 0 }}%
            </ElDescriptionsItem>
            <ElDescriptionsItem label="说明">
              {{ providerStatus.description || '—' }}
            </ElDescriptionsItem>
            <ElDescriptionsItem label="已提交">
              {{ providerStatus.submitted ? '是' : '否' }}
            </ElDescriptionsItem>
            <ElDescriptionsItem label="积分结算">
              <ElTag
                :type="
                  providerStatus.chargeStatus === 'committed'
                    ? 'success'
                    : providerStatus.chargeStatus === 'reserved'
                      ? 'warning'
                      : 'danger'
                "
              >
                {{
                  providerStatus.chargeStatus === 'committed'
                    ? '已扣除'
                    : providerStatus.chargeStatus === 'reserved'
                      ? '冻结中（未扣）'
                      : providerStatus.chargeStatus === 'missing'
                        ? '未扣除（流水缺失）'
                        : providerStatus.chargeStatus === 'unknown'
                          ? '查询异常'
                          : '—'
                }}
              </ElTag>
            </ElDescriptionsItem>
            <ElDescriptionsItem v-if="providerStatus.autoRescueNote" label="自动补单">
              <ElTag type="warning">{{ providerStatus.autoRescueNote }}</ElTag>
            </ElDescriptionsItem>
            <ElDescriptionsItem v-if="providerStatus.downloadUrl" label="无痕下载地址">
              <ElLink
                type="primary"
                :href="providerStatus.downloadUrl"
                target="_blank"
                rel="noopener"
              >
                点击查看（临时签名地址）
              </ElLink>
            </ElDescriptionsItem>
          </ElDescriptions>
          <div
            v-if="providerStatus.supported && providerStatus.status === 'success'"
            class="provider-rescue-box"
          >
            <div class="provider-rescue-hint">
              上游已完成，但结果可能未回传到云存储。可探测下载地址并补单恢复。
            </div>
            <div v-if="rescueResult" class="provider-rescue-result">
              探测：{{ rescueResult.probe?.note || '—' }}
              <span v-if="rescueResult.probe?.size">
                （约 {{ Math.round(rescueResult.probe.size / 1024 / 1024) }} MB）
              </span>
              <br />
              结论：{{ rescueResult.message }}
            </div>
            <ElButton
              type="primary"
              :loading="rescueBusy"
              :disabled="rescueBusy"
              @click="rescueTask"
            >
              {{ rescueBusy ? '补单中…' : '补单' }}
            </ElButton>
          </div>
          <div
            v-if="providerStatus.supported && Number(providerStatusRow?.status) === 1 && providerStatus.localResultReady && !providerStatus.resultOnCloud"
            class="provider-reupload-box"
          >
            <div class="provider-rescue-hint">
              任务已完成，但结果留在服务器本地、未上传到七牛。可补传到七牛，改用云端地址下发。
            </div>
            <div v-if="reuploadResult" class="provider-rescue-result">
              结论：{{ reuploadResult.message }}
            </div>
            <div v-if="reuploadBusy" class="provider-reupload-progress">
              <ElProgress :percentage="0" :indeterminate="true" :stroke-width="8" />
              <div class="provider-reupload-progress-hint">
                正在上传结果文件到七牛… {{ reuploadElapsedText }}（大文件较慢，请勿关闭页面）
              </div>
            </div>
            <ElButton
              type="warning"
              plain
              :loading="reuploadBusy"
              :disabled="reuploadBusy"
              @click="reuploadTask"
            >
              {{ reuploadBusy ? '补传中…' : '补传到七牛' }}
            </ElButton>
          </div>
          <div
            v-if="providerStatus.supported && providerStatusRow && Number(providerStatusRow.status) === 1 && providerStatus.chargeStatus !== 'committed' && providerStatus.chargeStatus !== 'none'"
            class="provider-settle-charge-box"
          >
            <div class="provider-rescue-hint">
              任务已完成，但积分未成功扣除（或仍为冻结）。为避免结果已交付却未扣积分，可手动补扣；已扣过会自动跳过。
            </div>
            <div v-if="settleChargeResult" class="provider-rescue-result">
              结论：{{ settleChargeResult.message }}
            </div>
            <ElButton
              type="danger"
              plain
              :loading="settleChargeBusy"
              :disabled="settleChargeBusy"
              @click="settleChargeTask"
            >
              {{ settleChargeBusy ? '补扣中…' : '补扣积分' }}
            </ElButton>
          </div>
          <div
            v-if="providerStatus.supported && providerStatusRow && Number(providerStatusRow.status) !== 1"
            class="provider-mark-failed-box"
          >
            <div class="provider-rescue-hint">
              结果迟迟未回传时由管理员决定是否判失败；标记失败会释放用户为此任务冻结的积分。
            </div>
            <div v-if="markFailedResult" class="provider-rescue-result">
              结论：{{ markFailedResult.message }}
            </div>
            <ElButton
              type="danger"
              plain
              :loading="markFailedBusy"
              :disabled="markFailedBusy"
              @click="markFailedTask"
            >
              {{ markFailedBusy ? '处理中…' : '标记失败' }}
            </ElButton>
          </div>
        </template>
        <div v-else-if="!providerStatusLoading" class="text-sm text-gray-500">
          暂无状态数据
        </div>
      </div>
      <template #footer>
        <ElButton @click="providerStatusOpen = false">关闭</ElButton>
      </template>
    </ElDialog>
    <ElDialog
      v-model="inviteesOpen"
      title="邀请的好友"
      width="640px"
      destroy-on-close
    >
      <div class="mb-3 text-sm text-gray-500">
        共 {{ inviteesTotal }} 位好友 · 用户 {{ inviteesOwner }}
      </div>
      <ElTable
        v-loading="inviteesLoading"
        :data="inviteesRows"
        border
        stripe
        max-height="420"
        empty-text="暂无邀请记录"
      >
        <ElTableColumn prop="nickname" label="好友昵称" min-width="120">
          <template #default="s">
            {{ s.row.nickname || '未设置' }}
          </template>
        </ElTableColumn>
        <ElTableColumn label="好友 OpenId" min-width="200">
          <template #default="s">
            <CopyValue :value="s.row.invitee_openid" label="复制好友 OpenId" />
          </template>
        </ElTableColumn>
        <ElTableColumn label="邀请奖励" width="100">
          <template #default="s"> {{ s.row.rewarded_points ?? 0 }} 分 </template>
        </ElTableColumn>
        <ElTableColumn label="好友余额" width="100">
          <template #default="s"> {{ s.row.balance ?? 0 }} 分 </template>
        </ElTableColumn>
        <ElTableColumn label="注册时间" width="160">
          <template #default="s">
            {{ formatInviteTime(s.row.created_at || s.row.created) }}
          </template>
        </ElTableColumn>
      </ElTable>
    </ElDialog>
    <LoginHistoryDialog
      v-model="loginHistoryOpen"
      :openid="loginHistoryOwner"
      @updated="load"
    />
    <ParseTestPreview v-model="parseTestOpen" :share-text="parseTestShare" />
  </Page>
</template>

<style scoped>
.provider-rescue-box {
  margin-top: 14px;
  padding: 12px;
  border-left: 3px solid var(--el-color-warning);
  background: var(--el-fill-color-light);
  border-radius: 4px;
}
.provider-rescue-hint {
  font-size: 13px;
  color: var(--el-text-color-regular);
  margin-bottom: 8px;
}
.provider-rescue-result {
  font-size: 12px;
  color: var(--el-text-color-secondary);
  line-height: 1.6;
  margin-bottom: 10px;
}
.provider-mark-failed-box {
  margin-top: 14px;
  padding: 12px;
  border-left: 3px solid var(--el-color-danger);
  background: var(--el-fill-color-light);
  border-radius: 4px;
}
.provider-settle-charge-box {
  margin-top: 12px;
  padding: 10px 12px;
  border-left: 3px solid #f56c6c;
  background: #fef0f0;
  border-radius: 4px;
}
.provider-reupload-box {
  margin-top: 14px;
  padding: 12px;
  border-left: 3px solid var(--el-color-warning);
  background: var(--el-fill-color-light);
  border-radius: 4px;
}
.provider-reupload-progress {
  margin: 4px 0 10px;
}
.provider-reupload-progress-hint {
  margin-top: 6px;
  font-size: 12px;
  color: var(--el-text-color-secondary);
}
:deep(.order-paid-row > td.el-table__cell) {
  background-color: var(--el-color-success-light-9);
}

.order-paid-stats {
  font-size: 13px;
  font-weight: 600;
  color: var(--el-color-success);
}

:deep(.order-actions-column .cell) {
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: 2px 4px;
}

/* 用户列表操作按钮：两列网格对齐，按钮之间留出间距。 */
:deep(.users-actions-column .cell) {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  align-items: center;
  justify-items: stretch;
  gap: 6px 12px;
  padding-top: 4px;
  padding-bottom: 4px;
}
:deep(.users-actions-column .el-button) {
  margin-left: 0 !important;
  padding: 0;
  text-align: center;
}

.user-parse-link {
  text-underline-offset: 3px;
}

.edit-avatar-row {
  display: flex;
  align-items: center;
  gap: 14px;
}
.edit-avatar-pick {
  display: inline-block;
  padding: 5px 12px;
  border: 1px solid var(--el-border-color);
  border-radius: var(--el-border-radius-base);
  color: var(--el-color-primary);
  cursor: pointer;
}
.edit-avatar-pick:hover {
  border-color: var(--el-color-primary);
}
.edit-avatar-pick input {
  display: none;
}
.edit-avatar-hint {
  margin-top: 4px;
  font-size: 12px;
  color: var(--el-text-color-secondary);
}

.user-parse-link:hover,
.user-parse-link:focus-visible {
  text-decoration: underline;
}

.user-parse-success {
  color: var(--el-color-success);
}

.user-parse-failed {
  color: var(--el-color-danger);
}

.overview-groups {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 16px;
}

.overview-group-wide {
  grid-column: 1 / -1;
}

.overview-group-title {
  margin: 0;
  font-size: 16px;
  font-weight: 600;
}

.overview-group-description {
  margin: 0 0 16px;
  font-size: 12px;
  line-height: 1.7;
  color: var(--el-text-color-secondary);
}

.overview-metrics {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 12px;
}

.overview-metrics-three {
  grid-template-columns: repeat(3, minmax(0, 1fr));
}

.overview-metric {
  padding: 16px;
  background: var(--el-fill-color-light);
  border-radius: 8px;
}

.overview-metric-label {
  font-size: 13px;
  color: var(--el-text-color-secondary);
}

.overview-metric-value {
  margin-top: 10px;
  font-size: 28px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  overflow-wrap: anywhere;
}

.overview-transcript-total {
  padding: 20px;
  margin-bottom: 12px;
  background: var(--el-color-primary-light-9);
  border-radius: 8px;
}

.overview-transcript-total .overview-metric-value {
  font-size: 36px;
  color: var(--el-color-primary);
}

.overview-transcript-parts {
  display: flex;
  flex-wrap: wrap;
  gap: 8px 24px;
  margin-top: 12px;
  font-size: 14px;
  color: var(--el-text-color-secondary);
}

.overview-transcript-parts strong {
  font-variant-numeric: tabular-nums;
  color: var(--el-text-color-primary);
}

@media (max-width: 767px) {
  .overview-groups,
  .overview-metrics,
  .overview-metrics-three {
    grid-template-columns: 1fr;
  }
}

.history-share-copy {
  display: flex;
  align-items: center;
  width: 100%;
  min-width: 0;
  white-space: nowrap;
}

.history-share-text {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.history-share-copy :deep(.copy-icon) {
  flex-shrink: 0;
}

.order-point-lines {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.order-point-balance {
  font-size: 12px;
  font-variant-numeric: tabular-nums;
  color: var(--el-color-primary);
}

.point-balance {
  font-weight: 700;
  font-variant-numeric: tabular-nums;
}

.task-id-with-created {
  display: flex;
  flex-direction: column;
  gap: 2px;
  line-height: 1.4;
}
.task-id-value {
  font-variant-numeric: tabular-nums;
}
.task-created-value {
  font-size: 12px;
  color: var(--el-text-color-secondary);
  font-variant-numeric: tabular-nums;
}

.processor-tag {
  display: inline-block;
  padding: 0 6px;
  border-radius: 10px;
  font-size: 11px;
  line-height: 18px;
  white-space: nowrap;
}
.processor-server {
  color: var(--el-text-color-regular);
  background: var(--el-fill-color-light);
}
.processor-wuhenai {
  color: var(--el-color-primary);
  background: var(--el-color-primary-light-9);
}
.processor-tencent_mps {
  color: var(--el-color-success);
  background: var(--el-color-success-light-9);
}

.ledger-user-info {
  display: flex;
  gap: 6px;
  align-items: center;
}

.ledger-user-nickname {
  flex-shrink: 1;
  max-width: 160px;
  overflow: hidden;
  text-overflow: ellipsis;
  color: var(--el-text-color-secondary);
  white-space: nowrap;
}

.user-info-lines {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 4px 0;
}

.user-info-lines > div {
  display: flex;
  gap: 4px;
  align-items: center;
  min-width: 0;
}

.user-info-label {
  flex-shrink: 0;
  color: var(--el-text-color-secondary);
}

.user-info-value {
  flex: 1;
  min-width: 0;
}

.user-info-ellipsis {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.promotion-info-lines {
  font-size: 11px;
  gap: 2px;
  padding: 2px 0;
}
.promotion-info-lines > div {
  white-space: nowrap;
}
.promotion-count {
  font-size: 12px;
  font-weight: 700;
  color: var(--el-color-primary);
}
.promotion-count-zero {
  font-weight: 700;
  color: var(--el-text-color-secondary);
}
/* 用户列表内容整体收紧到 11px，仅作用于该表体的单元格。 */
.users-compact-table :deep(.el-table__body-wrapper .cell) {
  font-size: 11px;
  line-height: 1.45;
}
.users-compact-table :deep(.el-table__body-wrapper .el-button) {
  font-size: 11px;
}
.users-compact-table :deep(.user-stat-list) {
  font-size: 11px;
}
.users-compact-table :deep(.user-stat) {
  font-size: 11px;
}

.user-stat {
  display: inline-block;
  padding: 2px 10px;
  font-size: 15px;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  border-radius: 6px;
}

.user-stat-parses {
  color: var(--el-color-primary);
  background: var(--el-color-primary-light-9);
}

/* 功能累计 / 功能统计：紧凑的多行列表，每项一行。
   用两列网格保证各行的数值左边缘对齐，避免短数值被 space-between 推到最右边。 */
.user-stat-list {
  display: grid;
  grid-template-columns: max-content max-content;
  justify-content: start;
  align-items: baseline;
  column-gap: 8px;
  row-gap: 2px;
  padding: 4px 8px;
  font-size: 12px;
  line-height: 1.5;
  font-variant-numeric: tabular-nums;
  border-radius: 6px;
}

.user-stat-total {
  color: var(--el-color-primary);
  background: var(--el-color-primary-light-9);
}

.user-stat-range {
  color: var(--el-color-success);
  background: var(--el-color-success-light-9);
}

.user-stat-row {
  /* 不生成自身盒子，让 label / value 直接成为网格项，实现跨行对齐。 */
  display: contents;
  white-space: nowrap;
}

.user-stat-label {
  color: var(--el-text-color-secondary);
}

.user-stat-value {
  font-weight: 700;
}

.user-stat-balance {
  color: var(--el-color-success);
  background: var(--el-color-success-light-9);
}

.user-member-tag {
  font-weight: 600;
}

.point-change {
  display: inline-block;
  padding: 2px 8px;
  font-size: 15px;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  border-radius: 5px;
}

.point-increase {
  color: var(--el-color-success);
  background: var(--el-color-success-light-9);
}

.point-decrease {
  color: var(--el-color-danger);
  background: var(--el-color-danger-light-9);
}

.point-neutral {
  color: var(--el-text-color-secondary);
}

.point-source {
  display: inline-block;
  padding: 3px 9px;
  font-weight: 600;
  line-height: 1.5;
  border-radius: 5px;
}

.point-source-reward {
  color: var(--el-color-success);
  background: var(--el-color-success-light-9);
}

.point-source-manual {
  color: var(--el-color-warning);
  background: var(--el-color-warning-light-9);
}

.point-source-deduct {
  color: var(--el-color-danger);
  background: var(--el-color-danger-light-9);
}

.point-source-usage {
  color: var(--el-color-primary);
  background: var(--el-color-primary-light-9);
}

.point-source-unknown {
  color: var(--el-text-color-secondary);
  background: var(--el-fill-color-light);
}

.parse-platform-tag,
.parse-scene-tag {
  max-width: 100%;
  vertical-align: middle;
}

.parse-platform-tag :deep(.el-tag__content),
.parse-scene-tag :deep(.el-tag__content) {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.parse-status-tag {
  max-width: 100%;
  padding: 0 3px;
}
</style>
