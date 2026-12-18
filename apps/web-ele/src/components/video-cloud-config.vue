<script setup lang="ts">
import {
  computed,
  onActivated,
  onDeactivated,
  onMounted,
  reactive,
  ref,
  watch,
} from 'vue';

import {
  ElAlert,
  ElButton,
  ElDialog,
  ElForm,
  ElFormItem,
  ElInput,
  ElInputNumber,
  ElMessage,
  ElMessageBox,
  ElOption,
  ElRadio,
  ElRadioGroup,
  ElSelect,
  ElSwitch,
  ElTable,
  ElTableColumn,
  ElTag,
  ElTooltip,
} from 'element-plus';

import { requestClient } from '#/api/request';
import CopyValue from '#/components/copy-value.vue';
import WorkerNodeGuide from '#/components/worker-node-guide.vue';

type Provider = 'aliyun_ims' | 'tencent_mps' | 'volc_mediakit' | 'wuhenai';
type Form = {
  access_key_id: string;
  access_key_secret: string;
  aliyun_region: string;
  aliyun_subtitle_model: string;
  aliyun_subtitle_template_id: string;
  aliyun_watermark_template_id: string;
  cos_bucket: string;
  cos_region: string;
  subtitle_execution: 'local' | 'worker';
  watermark_execution: 'local' | 'worker';
  mode: 'cloud' | 'local';
  provider: Provider;
  secret_id: string;
  secret_key: string;
  api_key: string;
  subtitle_template_id: number;
  watermark_template_id: number;
  timeout_seconds: number;
  subtitle_tool: string;
  check_task_id: string;
  wuhenai_model: string;
  wuhenai_method: string;
  wuhenai_notify_log_enabled: boolean;
};
type Profile = Form & { configured: boolean; endpoint: string };
type LocalValues = {
  videoSubtitleEngine: 'lama' | 'opencv' | 'sttn' | 'propainter' | 'diffueraser';
  videoWatermarkEngine: 'lama' | 'opencv' | 'sttn' | 'propainter' | 'diffueraser';
  videoSttnClip: number;
  videoPropainterClip: number;
  videoPropainterDilation: number;
  videoDiffueraserSize: number;
  videoDiffueraserDilation: number;
};
type Status = Profile & {
  callback_registered?: boolean;
  callback_error?: string;
  local_values?: LocalValues;
  storage_ready: boolean;
  execution_ready: boolean;
  provider_configs: Record<Provider, Profile>;
};
type CheckResult = { ok: boolean; message: string; elapsed_ms?: number };
type BillingItem = {
  billing_id?: string;
  billing_type?: string;
  credits?: number;
  task_id?: string;
  task_type?: string;
  model?: string;
  method?: string;
  metering?: number;
  duration?: number | null;
  amount?: number;
  create_at?: number;
};
type BillingResult = { total_pages: number; items: BillingItem[] };
type EnvironmentItem = {
  install_command?: string;
  install_hint?: string;
  message: string;
  ready: boolean | null;
};
const props = defineProps<{ active: boolean; disabled?: boolean }>();
const localTasks = [
  {
    key: 'subtitle',
    label: '视频去字幕',
    engine: 'videoSubtitleEngine',
    execution: 'subtitle_execution',
  },
  {
    key: 'watermark',
    label: '视频去水印',
    engine: 'videoWatermarkEngine',
    execution: 'watermark_execution',
  },
] as const;
type EnvironmentChecks = Record<
  (typeof localTasks)[number]['key'],
  EnvironmentItem
>;
const providers = [
  { key: 'aliyun_ims' as const, label: '阿里云 IMS' },
  { key: 'tencent_mps' as const, label: '腾讯云 MPS' },
  { key: 'volc_mediakit' as const, label: '火山引擎 AI MediaKit' },
  { key: 'wuhenai' as const, label: '无痕AI' },
];
function defaults(provider: Provider): Form {
  return {
    access_key_id: '',
    access_key_secret: '',
    aliyun_region: 'cn-shanghai',
    aliyun_subtitle_model: 'algo-video-detext-new',
    aliyun_subtitle_template_id: '',
    aliyun_watermark_template_id: '',
    cos_bucket: '',
    cos_region: '',
    mode: 'local',
    subtitle_execution: 'local',
    watermark_execution: 'local',
    provider,
    secret_id: '',
    secret_key: '',
    api_key: '',
    subtitle_template_id: 0,
    watermark_template_id: 0,
    timeout_seconds: 20,
    subtitle_tool: 'erase-video-subtitle-pro',
    check_task_id: '',
    wuhenai_model: 'video_removal_std',
    wuhenai_method: 'auto',
    wuhenai_notify_log_enabled: true,
  };
}
const form = reactive<Form>(defaults('tencent_mps'));
// API Key 明文显示：仅在用户点击「显示」时临时拉取，不写入 form、不参与提交。
const apiKeyVisible = ref(false);
const apiKeyRevealed = ref('');
const apiKeyRevealLoading = ref(false);
async function toggleApiKeyVisible() {
  if (apiKeyVisible.value) {
    apiKeyVisible.value = false;
    apiKeyRevealed.value = '';
    return;
  }
  if (apiKeyRevealLoading.value) return;
  apiKeyRevealLoading.value = true;
  try {
    const data = await requestClient.get<{ api_key: string }>(
      '/system/video-cloud-config/reveal-api-key',
      { params: { provider: form.provider } },
    );
    apiKeyRevealed.value = data?.api_key || '';
    apiKeyVisible.value = true;
    if (!apiKeyRevealed.value) ElMessage.warning('未找到已保存的 API Key，请重新输入。');
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : '读取 API Key 失败');
  } finally {
    apiKeyRevealLoading.value = false;
  }
}
const localValues = reactive<LocalValues>({
  videoSubtitleEngine: 'lama',
  videoWatermarkEngine: 'lama',
  videoSttnClip: 30,
  videoPropainterClip: 80,
  videoPropainterDilation: 4,
  videoDiffueraserSize: 960,
  videoDiffueraserDilation: 8,
});
const drafts = reactive<Partial<Record<Provider, Form>>>({});
const status = ref<Status>();
const loading = ref(false);
const saving = ref(false);
const checking = ref(false);
const errorMessage = ref('');
const result = ref<CheckResult | null>(null);
const pageActive = ref(true);
const guideOpen = ref(false);
const connHelpOpen = ref(false);
const billingOpen = ref(false);
const billingLoading = ref(false);
const billingPage = ref(1);
const billingTotalPages = ref(0);
const billingItems = ref<BillingItem[]>([]);
const billingTypeLabels: Record<string, string> = {
  free: '赠送积分',
  buy_credits: '购买积分',
  consume: '消耗积分',
  refund: '退款',
};
const billingTaskLabels: Record<string, string> = {
  removeWatermark_vid: '去水印/去字幕',
  eraseObject_vid: '万能视频消除',
  upscale_vid: '视频增强',
  eraseObject_pic: '图片消除',
};
// 无痕AI处理方式的中文名与配色：全屏=蓝色，框选=橙色，未知=灰色。
const billingMethodLabels: Record<string, string> = {
  all_area: '全屏识别',
  sel_area: '框选区域',
};
function billingMethodTag(method?: string): 'primary' | 'warning' | 'info' {
  if (method === 'all_area') return 'primary';
  if (method === 'sel_area') return 'warning';
  return 'info';
}
function billingTime(timestamp?: number) {
  return timestamp ? new Date(timestamp * 1000).toLocaleString('zh-CN') : '—';
}
async function loadBilling(page: number) {
  billingLoading.value = true;
  try {
    const timeStop = Math.floor(Date.now() / 1000);
    const data = await requestClient.post<BillingResult>(
      '/system/video-cloud-config/wuhenai-billings',
      { page_index: page, time_start: timeStop - 90 * 86400, time_stop: timeStop },
      { timeout: 30_000 },
    );
    billingPage.value = page;
    billingTotalPages.value = Number(data.total_pages || 0);
    billingItems.value = Array.isArray(data.items) ? data.items : [];
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : '账单查询失败');
  } finally {
    billingLoading.value = false;
  }
}
function openBilling() {
  billingOpen.value = true;
  void loadBilling(1);
}

type BackfillResult = {
  billing_rows: number;
  consume_rows: number;
  truncated: boolean;
  video_subtitle_tasks: number;
  video_watermark_tasks: number;
};
const backfilling = ref(false);
async function backfillBilling() {
  if (backfilling.value) return;
  try {
    await ElMessageBox.confirm(
      '将按账单把最近 90 天的无痕AI消耗回填到视频任务，补齐「无痕消耗/计费依据/回调进度」三列。仅覆盖能按任务ID匹配到的记录，重复执行不会产生重复数据。确定继续？',
      '账单回填',
      { type: 'warning' },
    );
  } catch {
    return;
  }
  backfilling.value = true;
  try {
    const timeStop = Math.floor(Date.now() / 1000);
    const data = await requestClient.post<BackfillResult>(
      '/system/video-cloud-config/wuhenai-billings-backfill',
      { time_start: timeStop - 90 * 86400, time_stop: timeStop },
      { timeout: 180_000 },
    );
    ElMessage.success(
      `回填完成：账单 ${data.billing_rows} 条，命中待补 ${data.consume_rows} 条；` +
        `去字幕更新 ${data.video_subtitle_tasks} 条，去水印更新 ${data.video_watermark_tasks} 条` +
        (data.truncated ? '。账单超过 1000 页，仅回填前 1000 页，可缩小时间范围后重试' : ''),
    );
    void loadBilling(billingPage.value);
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : '账单回填失败');
  } finally {
    backfilling.value = false;
  }
}
// 每条命令单独一块、单独一个复制按钮。cd 这类路径提示放在文字说明里，不进命令块。
const NODE_PROJECT_HINT = '含 .env 和 .venv 的工作节点项目目录';
const nodeCheckSteps = [
  {
    title: '1. 确认地址和凭据已读取（在跑节点的机器执行）',
    desc: '比如你的项目路径是：~/projects/Video-Tools/miniapp_qushuiyin_api_python（即含 .env 和 .venv 的工作节点目录），先执行第一条 cd 命令切换到该目录，再执行第二条；路径按你本机实际情况改。应显示 wss://api.dspyh.xyz/ws/worker；token 为空或没设置，启动时会让你手动输入，输错就连不上。',
    commands: [
      'cd ~/projects/Video-Tools/miniapp_qushuiyin_api_python',
      String.raw`grep -E 'WORKER_SERVER_URL|WORKER_TOKEN' .env | sed -E 's/(WORKER_TOKEN=).*/\1***/'`,
    ],
  },
  {
    title: '2. 检查网络能否到服务器',
    desc: '两条命令分别执行。0% 丢包、HTTP 200 说明网络正常；ping 不通查 DNS/代理，curl 返回 000 或超时说明 443 不通。',
    commands: [
      'ping -c 3 api.dspyh.xyz',
      String.raw`curl -sS -o /dev/null -w "HTTP %{http_code}  耗时 %{time_total}s\n" https://api.dspyh.xyz/health`,
    ],
  },
  {
    title: '3. 检查 443 端口（wss 走 443）',
    desc: '不通多为服务器没监听或防火墙拦截。',
    commands: [
      'timeout 10 bash -c \'cat < /dev/null > /dev/tcp/api.dspyh.xyz/443\' && echo "443 通" || echo "443 不通"',
    ],
  },
  {
    title: '4. 直接测 WebSocket 握手（最关键，能区分网络 / 凭据 / 服务端）',
    desc: `先 cd 到${NODE_PROJECT_HINT}再执行整段脚本。结果解读：「握手成功」或「握手成功（连接已正常关闭）」= 网络、凭据、服务端都正常；「HTTP 403」= 同一 token 已有节点在线（start.sh 还开着），属正常保护，不是故障；「HTTP 401」= token 错或被禁用；「timeout / ConnectionRefused」= 服务端没监听。`,
    commands: [
      [
        ".venv/bin/python - <<'EOF'",
        'import asyncio, os',
        'from dotenv import load_dotenv',
        "load_dotenv('.env')",
        'from websockets.asyncio.client import connect',
        'from websockets.exceptions import ConnectionClosed',
        "url = os.environ.get('WORKER_SERVER_URL')",
        "token = os.environ.get('WORKER_TOKEN')",
        "print('连接地址:', url)",
        'async def main():',
        '    try:',
        "        async with connect(url, additional_headers={'Authorization': 'Bearer '+token}, open_timeout=15) as ws:",
        "            print('握手成功')",
        '    except ConnectionClosed:',
        "        print('握手成功（连接已正常关闭）')",
        '    except Exception as e:',
        "        print('握手失败:', type(e).__name__, str(e)[:300], '｜可能同一 token 已有节点在线（start.sh 还开着），属正常保护，不是故障')",
        'asyncio.run(main())',
        'EOF',
      ].join('\n'),
    ],
  },
  {
    title: '5. 看服务端有没有收到连接（在服务器上执行）',
    desc: '节点一直重试但日志没有连接痕迹 → 请求根本没到服务器，重点查第 1-3 步，尤其 WSL 的代理/DNS。服务名以实际为准。',
    commands: [
      "journalctl -u creatorhub -n 50 --no-pager | grep -iE 'worker|websocket|ws|error'",
    ],
  },
];
const environment = ref<EnvironmentChecks>();
const environmentChecking = ref(false);
const environmentError = ref('');
const busy = computed(
  () => props.disabled || loading.value || saving.value || checking.value,
);
const isTencent = computed(() => form.provider === 'tencent_mps');
// UI 上「处理方式」是三选一；worker 落到后端仍是 mode=local + execution=worker。
type DisplayMode = 'cloud' | 'local' | 'worker';
const displayMode = computed<DisplayMode>({
  get: () => {
    if (form.mode === 'cloud') return 'cloud';
    if (
      form.subtitle_execution === 'worker' ||
      form.watermark_execution === 'worker'
    )
      return 'worker';
    return 'local';
  },
  set: (value) => {
    if (value === 'cloud') {
      form.mode = 'cloud';
      // 云端不走本地/节点引擎，把 execution 复位，避免遗留 worker 让配置产生歧义。
      form.subtitle_execution = 'local';
      form.watermark_execution = 'local';
      return;
    }
    form.mode = 'local';
    form.subtitle_execution = value === 'worker' ? 'worker' : 'local';
    form.watermark_execution = value === 'worker' ? 'worker' : 'local';
  },
});
const endpoint = computed(() => {
  if (isTencent.value) return 'https://mps.tencentcloudapi.com';
  if (form.provider === 'aliyun_ims')
    return `https://ice.${form.aliyun_region}.aliyuncs.com`;
  if (form.provider === 'wuhenai') return 'https://api.wuhenai.com/v2';
  return 'https://mediakit.cn-beijing.volces.com';
});
function payload() {
  const common = {
    local_values: { ...localValues },
    mode: form.mode,
    provider: form.provider,
    timeout_seconds: form.timeout_seconds,
    subtitle_execution: form.subtitle_execution,
    watermark_execution: form.watermark_execution,
  };
  if (isTencent.value)
    return {
      ...common,
      secret_id: form.secret_id,
      secret_key: form.secret_key,
      cos_bucket: form.cos_bucket.trim(),
      cos_region: form.cos_region.trim(),
      subtitle_template_id: form.subtitle_template_id,
      watermark_template_id: form.watermark_template_id,
    };
  if (form.provider === 'aliyun_ims')
    return {
      ...common,
      access_key_id: form.access_key_id,
      access_key_secret: form.access_key_secret,
      aliyun_region: form.aliyun_region,
      aliyun_subtitle_model: form.aliyun_subtitle_model,
      aliyun_subtitle_template_id: form.aliyun_subtitle_template_id,
      aliyun_watermark_template_id: form.aliyun_watermark_template_id,
    };
  if (form.provider === 'wuhenai')
    return {
      ...common,
      api_key: form.api_key,
      wuhenai_model: form.wuhenai_model,
      wuhenai_method: form.wuhenai_method,
      wuhenai_notify_log_enabled: form.wuhenai_notify_log_enabled,
    };
  return {
    ...common,
    api_key: form.api_key,
    subtitle_tool: form.subtitle_tool,
    check_task_id: form.check_task_id,
  };
}
function apply(value: Status) {
  status.value = value;
  apiKeyVisible.value = false;
  apiKeyRevealed.value = '';
  Object.assign(localValues, value.local_values || {});
  for (const provider of providers) {
    drafts[provider.key] = {
      ...defaults(provider.key),
      ...value.provider_configs[provider.key],
    };
  }
  const values = {
    ...defaults(value.provider),
    ...value.provider_configs[value.provider],
    ...value,
  };
  // Only copy form fields; server metadata must stay outside submissions.
  for (const key of Object.keys(defaults(value.provider)) as (keyof Form)[]) {
    Object.assign(form, { [key]: values[key] });
  }
}
function selectProvider(provider: Provider) {
  if (busy.value || provider === form.provider) return;
  apiKeyVisible.value = false;
  apiKeyRevealed.value = '';
  drafts[form.provider] = { ...form };
  const shared = {
    mode: form.mode,
    subtitle_execution: form.subtitle_execution,
    watermark_execution: form.watermark_execution,
  };
  const values = {
    ...defaults(provider),
    ...(drafts[provider] || status.value?.provider_configs[provider]),
    provider,
    ...shared,
  };
  for (const key of Object.keys(defaults(provider)) as (keyof Form)[])
    Object.assign(form, { [key]: values[key] });
}
async function load() {
  loading.value = true;
  errorMessage.value = '';
  status.value = undefined;
  result.value = null;
  try {
    apply(await requestClient.get<Status>('/system/video-cloud-config'));
  } catch (error) {
    errorMessage.value =
      error instanceof Error ? error.message : '配置加载失败';
  } finally {
    loading.value = false;
  }
}
async function save() {
  if (busy.value || !status.value?.storage_ready) return;
  saving.value = true;
  errorMessage.value = '';
  try {
    apply(
      await requestClient.put<Status>('/system/video-cloud-config', payload()),
    );
    ElMessage.success('视频处理配置已保存');
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : '保存失败';
  } finally {
    saving.value = false;
  }
}
async function check() {
  if (busy.value || !status.value || form.mode !== 'cloud') return;
  checking.value = true;
  errorMessage.value = '';
  result.value = null;
  try {
    result.value = await requestClient.post<CheckResult>(
      '/system/video-cloud-config/check',
      payload(),
      { timeout: 30_000 },
    );
  } catch (error) {
    result.value = {
      ok: false,
      message: error instanceof Error ? error.message : '配置检查失败',
    };
  } finally {
    checking.value = false;
  }
}
watch(form, () => {
  result.value = null;
});
watch(
  [
    () =>
      pageActive.value &&
      props.active &&
      !!status.value &&
      !loading.value &&
      form.mode === 'local',
    () => form.subtitle_execution,
    () => form.watermark_execution,
    () => localValues.videoSubtitleEngine,
    () => localValues.videoWatermarkEngine,
  ],
  async ([shouldCheck], _, onCleanup) => {
    environmentChecking.value = shouldCheck;
    environment.value = undefined;
    environmentError.value = '';
    if (!shouldCheck) return;

    const controller = new AbortController();
    onCleanup(() => controller.abort());
    try {
      const response = await requestClient.post<EnvironmentChecks>(
        '/system/video-cloud-config/check-environment',
        {
          local_values: { ...localValues },
          subtitle_execution: form.subtitle_execution,
          watermark_execution: form.watermark_execution,
        },
        { signal: controller.signal },
      );
      if (!controller.signal.aborted) environment.value = response;
    } catch (error) {
      if (!controller.signal.aborted) {
        environmentError.value =
          error instanceof Error ? error.message : '视频运行环境检查失败';
      }
    } finally {
      if (!controller.signal.aborted) environmentChecking.value = false;
    }
  },
);
function environmentLabel(item: EnvironmentItem) {
  if (item.ready === null) return '未验证远程环境';
  return item.ready ? '检查通过' : '未就绪';
}
onMounted(load);
onActivated(() => {
  pageActive.value = true;
});
onDeactivated(() => {
  pageActive.value = false;
});
</script>
<template>
  <ElForm v-loading="loading" label-position="top" :disabled="busy">
    <ElAlert
      v-if="errorMessage"
      :title="errorMessage"
      type="error"
      :closable="false"
      class="mb-4"
    />
    <ElAlert
      v-if="status && !status.storage_ready"
      title="请先执行后端 AI 服务配置数据库迁移，再保存视频处理配置。"
      type="warning"
      :closable="false"
      class="mb-4"
    />
    <ElFormItem label="处理方式">
      <ElRadioGroup v-model="displayMode">
        <ElRadio value="local">本地处理</ElRadio>
        <ElRadio value="worker">远程工作节点</ElRadio>
        <ElRadio value="cloud">云端 API</ElRadio>
      </ElRadioGroup>
      <p class="help">
        适用于视频去字幕、视频区域去水印。本地处理在本机跑模型占用服务器
        CPU；远程工作节点把任务派给独立节点、本机只做调度，两者都用本地模型。云端
        API 调用第三方付费服务。
      </p>
      <ElButton
        v-if="displayMode === 'worker'"
        text
        type="primary"
        @click="guideOpen = true"
      >
        查看工作节点部署说明
      </ElButton>
      <ElButton
        v-if="displayMode === 'worker'"
        text
        type="primary"
        @click="connHelpOpen = true"
      >
        节点连接不可用，如何检查？
      </ElButton>
    </ElFormItem>
    <ElAlert
      v-if="form.mode === 'cloud'"
      :title="
        isTencent
          ? '腾讯云 MPS 使用 COS 传入原视频并取回擦除结果，配置保存后对新任务生效。'
          : form.provider === 'wuhenai'
            ? '无痕AI 按 API 计费，保存后新任务直接由无痕AI 处理，不再走本地或节点引擎；结果回传方式取决于「存储管理 → 存储桶」的 S3 直传是否可用。'
            : '此供应商可保存配置，新任务暂按已保存的本地处理设置执行。'
      "
      type="info"
      :closable="false"
      class="mb-4"
    />
    <ElDialog
      v-model="guideOpen"
      title="工作节点部署说明"
      width="min(1680px, 96vw)"
      top="6vh"
      destroy-on-close
    >
      <WorkerNodeGuide />
      <template #footer>
        <ElButton type="primary" @click="guideOpen = false">知道了</ElButton>
      </template>
    </ElDialog>
    <ElDialog
      v-model="connHelpOpen"
      title="节点连接不可用，如何检查？"
      width="760px"
      top="6vh"
      destroy-on-close
    >
      <p class="help">
        节点端提示「连接暂不可用」时，按顺序在<strong>运行节点的那台机器</strong>上执行下面的命令（第
        5 步在服务器上执行）。把输出发我即可定位是哪一层的问题。 第 1、4 步需先
        <code>cd</code> 到<strong>{{ NODE_PROJECT_HINT }}</strong>（命令块里不含该路径，请自行切换目录）。每条命令末尾的图标可单独复制。
      </p>
      <div v-for="step in nodeCheckSteps" :key="step.title" class="check-step">
        <p class="check-title">{{ step.title }}</p>
        <p class="help">{{ step.desc }}</p>
        <div
          v-for="(command, index) in step.commands"
          :key="index"
          class="check-code"
        >
          <pre>{{ command }}</pre>
          <CopyValue :value="command" label="复制命令" icon-only />
        </div>
      </div>
      <template #footer>
        <ElButton type="primary" @click="connHelpOpen = false">知道了</ElButton>
      </template>
    </ElDialog>
    <ElDialog
      v-model="billingOpen"
      title="无痕AI账单（近 90 天）"
      width="min(1100px, 96vw)"
      top="6vh"
      destroy-on-close
    >
      <p class="billing-hint">
        账单由无痕AI生成，通常延迟约 1–3 天，最近几天的消耗可能尚未入账。「无痕消耗」是平台向无痕AI支付的积分成本，不是用户积分；「计费依据」是视频时长（秒）或图片张数。
      </p>
      <ElTable v-loading="billingLoading" :data="billingItems" size="small" border>
        <ElTableColumn label="时间" width="170">
          <template #default="{ row }">{{ billingTime(row.create_at) }}</template>
        </ElTableColumn>
        <ElTableColumn label="类型" width="110">
          <template #default="{ row }">{{ billingTypeLabels[row.billing_type] || row.billing_type || '—' }}</template>
        </ElTableColumn>
        <ElTableColumn width="110">
          <template #header>
            <ElTooltip content="无痕AI账户的积分增减（负数为消耗）。这是平台向无痕AI支付的成本积分，不是小程序用户的积分。">
              <span class="billing-head-hint">无痕消耗</span>
            </ElTooltip>
          </template>
          <template #default="{ row }">{{ row.credits ?? '—' }}</template>
        </ElTableColumn>
        <ElTableColumn label="任务类型" width="140">
          <template #default="{ row }">{{ billingTaskLabels[row.task_type] || row.task_type || '—' }}</template>
        </ElTableColumn>
        <ElTableColumn label="任务ID" min-width="220">
          <template #default="{ row }">
            <CopyValue v-if="row.task_id" :value="row.task_id" label="复制任务ID" />
            <span v-else>—</span>
          </template>
        </ElTableColumn>
        <ElTableColumn label="模型" width="150" prop="model" show-overflow-tooltip />
        <ElTableColumn label="处理方式" width="120">
          <template #default="{ row }">
            <ElTag v-if="row.method" :type="billingMethodTag(row.method)" size="small" effect="light">
              {{ billingMethodLabels[row.method] || row.method }}
            </ElTag>
            <span v-else>—</span>
          </template>
        </ElTableColumn>
        <ElTableColumn width="110">
          <template #header>
            <ElTooltip content="无痕AI的计费依据：视频去水印/去字幕、视频消除为视频时长（秒），图片消除为张数。">
              <span class="billing-head-hint">计费依据(秒)</span>
            </ElTooltip>
          </template>
          <template #default="{ row }">{{ row.metering ?? '—' }}</template>
        </ElTableColumn>
        <ElTableColumn label="时长（秒）" width="110">
          <template #default="{ row }">
            {{ row.duration ?? '—' }}
          </template>
        </ElTableColumn>
        <ElTableColumn label="金额（元）" width="110" prop="amount" />
      </ElTable>
      <template #footer>
        <ElButton :disabled="billingLoading || billingPage <= 1" @click="loadBilling(billingPage - 1)">
          上一页
        </ElButton>
        <span class="billing-page">第 {{ billingPage }} / {{ Math.max(1, billingTotalPages) }} 页</span>
        <ElButton
          :disabled="billingLoading || (billingTotalPages > 0 && billingPage >= billingTotalPages)"
          @click="loadBilling(billingPage + 1)"
        >
          下一页
        </ElButton>
        <ElButton type="primary" :loading="backfilling" @click="backfillBilling">
          回填到任务
        </ElButton>
        <ElButton @click="billingOpen = false">关闭</ElButton>
      </template>
    </ElDialog>
    <template v-if="form.mode === 'local'">
      <p class="help" aria-live="polite">
        {{
          environmentChecking
            ? '正在自动检查视频运行环境…'
            : '进入视频处理或切换选项时，自动检查当前后端的运行环境。'
        }}
      </p>
      <ElAlert
        v-if="environmentError"
        :title="environmentError"
        type="error"
        :closable="false"
        class="mb-4"
      />
      <div class="fields local-sections">
        <section
          v-for="task in localTasks"
          :key="task.key"
          class="local-section"
        >
          <h3>{{ task.label }}</h3>
          <ElFormItem label="本地修复引擎">
            <ElRadioGroup v-model="localValues[task.engine]">
              <ElRadio value="lama">LaMa（效果优先）</ElRadio>
              <ElRadio value="opencv">OpenCV（CPU，速度优先）</ElRadio>
              <ElRadio value="sttn">STTN（真人视频，时序修复）</ElRadio>
              <ElRadio value="propainter">ProPainter（运动剧烈，显存要求高）</ElRadio>
              <ElRadio value="diffueraser">DiffuEraser（扩散模型，效果最好，需20G+显存）</ElRadio>
            </ElRadioGroup>
          </ElFormItem>
          <ElFormItem
            v-if="localValues[task.engine] === 'sttn'"
            label="STTN 时序窗口帧数"
          >
            <ElInputNumber
              v-model="localValues.videoSttnClip"
              :min="20"
              :max="120"
              :precision="0"
            />
            <p class="help">
              20到120的整数，默认30。一次送入模型推理的帧数，越大越稳但越慢；仅影响新提交的
              STTN 任务，节点端生效。
            </p>
          </ElFormItem>
          <ElFormItem
            v-if="localValues[task.engine] === 'propainter'"
            label="ProPainter 时序窗口帧数"
          >
            <ElInputNumber
              v-model="localValues.videoPropainterClip"
              :min="20"
              :max="120"
              :precision="0"
            />
            <p class="help">
              20到120的整数，默认80。一次送入模型推理的帧数，越大修复越连贯但越慢、显存占用越高；仅影响新提交的
              ProPainter 任务，节点端生效。
            </p>
          </ElFormItem>
          <ElFormItem
            v-if="localValues[task.engine] === 'propainter'"
            label="ProPainter mask 膨胀（像素）"
          >
            <ElInputNumber
              v-model="localValues.videoPropainterDilation"
              :min="0"
              :max="12"
              :precision="0"
            />
            <p class="help">
              0到12的整数，默认4。遮挡区域向外扩张的像素数，调小可减少修复区域的噪点纹理；0
              表示不膨胀。仅影响新提交的 ProPainter 任务，节点端生效。
            </p>
          </ElFormItem>
          <ElFormItem
            v-if="localValues[task.engine] === 'diffueraser'"
            label="DiffuEraser 处理尺寸（长边像素）"
          >
            <ElInputNumber
              v-model="localValues.videoDiffueraserSize"
              :min="256"
              :max="1920"
              :precision="0"
            />
            <p class="help">
              256到1920的整数，默认960（约540P）。越大越清晰但显存和耗时按面积增长：960约需20G显存，1280（720P）约需33G；显存不足会推理失败。仅影响新提交的
              DiffuEraser 任务，节点端生效。
            </p>
          </ElFormItem>
          <ElFormItem
            v-if="localValues[task.engine] === 'diffueraser'"
            label="DiffuEraser mask 膨胀（像素）"
          >
            <ElInputNumber
              v-model="localValues.videoDiffueraserDilation"
              :min="0"
              :max="12"
              :precision="0"
            />
            <p class="help">
              0到12的整数，默认8（官方默认）。固定水印可调小到2，字幕用默认即可。仅影响新提交的
              DiffuEraser 任务，节点端生效。
            </p>
          </ElFormItem>
          <template v-if="environment">
            <ElAlert
              :title="`${environmentLabel(environment[task.key])}：${environment[task.key].message}`"
              :type="
                environment[task.key].ready === true ? 'success' : 'warning'
              "
              :closable="false"
            />
            <p v-if="environment[task.key].install_hint" class="help">
              {{ environment[task.key].install_hint }}
            </p>
            <div
              v-if="environment[task.key].install_command"
              class="install-guide"
            >
              <CopyValue
                :value="environment[task.key].install_command"
                label="复制安装命令"
              >
                安装命令
              </CopyValue>
              <pre>{{ environment[task.key].install_command }}</pre>
            </div>
          </template>
        </section>
      </div>
      <p class="help">
        LaMa/STTN/ProPainter 使用 AI 修复模型，OpenCV 使用传统修复算法；STTN/ProPainter 仅在工作节点执行，需先在节点安装模型。选择 worker
        时，需先按部署说明配置在线工作节点，模型和依赖安装在实际执行的机器上；本机环境检查此时显示「未验证远程环境」属正常。保存后新任务生效，已提交任务保留提交时的引擎与执行位置。上传大小限制仍在「小程序配置
        → 视频处理」中设置。
      </p>
    </template>
    <template v-else>
      <ElFormItem label="云端处理供应商">
        <div class="providers">
          <ElButton
            v-for="provider in providers"
            :key="provider.key"
            :type="form.provider === provider.key ? 'primary' : 'default'"
            @click="selectProvider(provider.key)"
          >
            {{ provider.label }}
          </ElButton>
        </div>
        <p class="help">
          {{
            isTencent
              ? '使用腾讯云 API 密钥 SecretId / SecretKey，需开通媒体处理（MPS）。'
              : form.provider === 'aliyun_ims'
                ? '使用阿里云 AccessKey，需开通智能媒体服务（IMS）并完成 RAM 和存储授权。'
                : form.provider === 'wuhenai'
                  ? '使用无痕AI API Key，按积分计费；需在基础配置填写公网接口地址用于接收处理结果。'
                  : '使用火山引擎 AI MediaKit API Key；与火山方舟的模型服务配置独立。'
          }}
        </p>
      </ElFormItem>
      <ElFormItem label="接口地址">
        <ElInput :model-value="endpoint" disabled />
      </ElFormItem>
      <template v-if="isTencent">
        <ElAlert
          v-if="
            status?.mode === 'cloud' &&
            status.provider === 'tencent_mps' &&
            !status.execution_ready
          "
          title="已保存的腾讯云 MPS 配置还不完整。请补齐密钥、两种模板 ID 和 COS 配置后再提交新任务。"
          type="warning"
          :closable="false"
          class="mb-4"
        />
        <div class="fields">
          <ElFormItem label="SecretId">
            <ElInput
              v-model="form.secret_id"
              :type="form.secret_id === '************' ? 'text' : 'password'"
              :show-password="form.secret_id !== '************'"
              autocomplete="new-password"
              placeholder="腾讯云 API 密钥 SecretId"
              maxlength="2048"
            />
          </ElFormItem>
          <ElFormItem label="SecretKey">
            <ElInput
              v-model="form.secret_key"
              :type="form.secret_key === '************' ? 'text' : 'password'"
              :show-password="form.secret_key !== '************'"
              autocomplete="new-password"
              placeholder="腾讯云 API 密钥 SecretKey"
              maxlength="2048"
            />
          </ElFormItem>
          <ElFormItem label="去字幕模板 ID">
            <ElInputNumber
              v-model="form.subtitle_template_id"
              :min="0"
              :max="Number.MAX_SAFE_INTEGER"
              :precision="0"
            />
            <p class="help">腾讯云 MPS 智能擦除中类型为「去字幕」的模板 ID。</p>
          </ElFormItem>
          <ElFormItem label="去水印模板 ID">
            <ElInputNumber
              v-model="form.watermark_template_id"
              :min="0"
              :max="Number.MAX_SAFE_INTEGER"
              :precision="0"
            />
            <p class="help">
              类型为「去水印 / 去 Logo」的模板
              ID。自然修复背景需选择对应的无痕擦除能力。0
              表示未填写，可先保存凭据，填写两个模板后再检查。
            </p>
          </ElFormItem>
          <ElFormItem label="COS 桶名">
            <ElInput
              v-model="form.cos_bucket"
              placeholder="例如 mps-video-1250000000"
              maxlength="63"
            />
            <p class="help">填写包含 APPID 的完整桶名。可使用私有桶。</p>
          </ElFormItem>
          <ElFormItem label="COS 地域">
            <ElInput
              v-model="form.cos_region"
              placeholder="例如 ap-guangzhou"
              maxlength="32"
            />
            <p class="help">
              填写桶所在地域的代码，可在 COS 存储桶列表中查看。
            </p>
          </ElFormItem>
        </div>
        <p class="help">
          更换 SecretId 时须同时填写对应的新 SecretKey。<a
            href="https://cloud.tencent.com/document/practice/862/119629"
            target="_blank"
            rel="noopener noreferrer"
            >腾讯云接入说明</a>
        </p>
      </template>
      <template v-else-if="form.provider === 'wuhenai'">
        <ElAlert
          v-if="status?.callback_error"
          :title="'无痕AI回调注册失败：' + status.callback_error"
          type="warning"
          :closable="false"
          class="mb-4"
        />
        <ElFormItem label="API Key">
          <ElInput
            :model-value="apiKeyVisible ? apiKeyRevealed : form.api_key"
            :type="apiKeyVisible ? 'text' : (form.api_key === '************' ? 'text' : 'password')"
            :show-password="!apiKeyVisible && form.api_key !== '************'"
            :readonly="apiKeyVisible"
            autocomplete="new-password"
            placeholder="无痕AI API Key"
            maxlength="2048"
            @update:model-value="(value) => { if (!apiKeyVisible) form.api_key = String(value); }"
          />
          <ElButton
            link
            type="primary"
            :loading="apiKeyRevealLoading"
            :disabled="busy"
            class="api-key-toggle"
            @click="toggleApiKeyVisible"
          >
            {{ apiKeyVisible ? '隐藏 API Key' : '显示 API Key' }}
          </ElButton>
          <p class="help">
            在
            <a
              href="https://api.wuhenai.com/manager/"
              target="_blank"
              rel="noopener noreferrer"
              >无痕AI 管理工作台</a
            >
            创建并复制 API Key。点击「显示」可临时查看已保存的 Key。
          </p>
        </ElFormItem>
        <div class="fields">
          <ElFormItem label="处理模型">
            <ElSelect v-model="form.wuhenai_model">
              <ElOption
                label="STD 标准（效果更好，约 0.36 元/分钟）"
                value="video_removal_std"
              />
              <ElOption
                label="PRO 高级（速度更快，约 0.72 元/分钟）"
                value="video_removal_pro"
              />
            </ElSelect>
          </ElFormItem>
          <ElFormItem label="处理方式">
            <ElSelect v-model="form.wuhenai_method">
              <ElOption label="自动（有框选则局部，否则全屏）" value="auto" />
              <ElOption label="始终全屏自动识别" value="all_area" />
              <ElOption label="始终按框选区域" value="sel_area" />
            </ElSelect>
          </ElFormItem>
        </div>
        <ElFormItem label="记录回调日志">
          <ElSwitch v-model="form.wuhenai_notify_log_enabled" />
          <p class="help">
            开启后把无痕AI每次回调（含账单、进度及验签失败）记录到后台「错误日志」，便于排查回调是否到达；关闭后不再记录，避免日志过多。默认开启。
          </p>
        </ElFormItem>
        <p class="help">
          去水印与去字幕共用此接口。用户框选区域时按局部处理，未框选时全屏处理。
          结果由无痕AI回传主站，需在基础配置中填写小程序接口地址（公网可访问）。保存本配置时会自动向无痕AI注册任务回调，用于记录本次消耗积分和进度；已保存过的配置请再点一次保存。
          处理按积分计费，失败不扣费。<a
            href="https://www.wuhenai.com/api-docs"
            target="_blank"
            rel="noopener noreferrer"
            >无痕AI接口文档</a
          >
        </p>
        <ElButton text type="primary" @click="openBilling">查询无痕AI账单</ElButton>
        <p class="help">
          使用已保存的无痕AI API Key 查询近 90 天账单，只读、不扣费。任务回调会把本次消耗的积分和计费时长写入对应任务记录。
        </p>
      </template>
      <template v-else-if="form.provider === 'volc_mediakit'">
        <ElFormItem label="API Key">
          <ElInput
            v-model="form.api_key"
            :type="form.api_key === '************' ? 'text' : 'password'"
            :show-password="form.api_key !== '************'"
            autocomplete="new-password"
            placeholder="AI MediaKit API Key"
            maxlength="2048"
          />
        </ElFormItem>
        <ElFormItem label="字幕擦除版本">
          <ElSelect v-model="form.subtitle_tool">
            <ElOption
              label="精细化版（支持指定区域）"
              value="erase-video-subtitle-pro"
            /><ElOption
              label="标准版（自动字幕擦除）"
              value="erase-video-subtitle"
            />
          </ElSelect>
        </ElFormItem>
        <p class="help">
          火山方案支持字幕擦除；文字水印使用精细化版 Text 模式。图形 Logo
          暂未纳入此配置对应的接口能力。<a
            href="https://github.com/volcengine/mediakit-cli/blob/main/skills/byted-mediakit-video/reference/erase-video-subtitle-pro.md"
            target="_blank"
            rel="noopener noreferrer"
            >火山官方接口说明（GitHub）</a>
        </p>
        <ElFormItem label="用于检查的已有任务 ID（可选）">
          <ElInput
            v-model="form.check_task_id"
            placeholder="amk-…，当前账号近30天已有任务"
            maxlength="184"
          />
          <p class="help">
            仅用于只读鉴权查询，不创建新任务。未填写时可保存配置，但无法通过云端鉴权检查。任务本身处理失败不影响查询权限检查。
          </p>
        </ElFormItem>
      </template>
      <template v-else>
        <div class="fields">
          <ElFormItem label="AccessKey ID">
            <ElInput
              v-model="form.access_key_id"
              :type="
                form.access_key_id === '************' ? 'text' : 'password'
              "
              :show-password="form.access_key_id !== '************'"
              autocomplete="new-password"
              placeholder="阿里云 RAM AccessKey ID"
              maxlength="2048"
            />
          </ElFormItem>
          <ElFormItem label="AccessKey Secret">
            <ElInput
              v-model="form.access_key_secret"
              :type="
                form.access_key_secret === '************' ? 'text' : 'password'
              "
              :show-password="form.access_key_secret !== '************'"
              autocomplete="new-password"
              placeholder="阿里云 AccessKey Secret"
              maxlength="2048"
            />
          </ElFormItem>
          <ElFormItem label="服务地域">
            <ElSelect v-model="form.aliyun_region">
              <ElOption label="华东2（上海）" value="cn-shanghai" /><ElOption
                label="华北2（北京）"
                value="cn-beijing"
              />
            </ElSelect>
            <p class="help">
              服务和输入输出 OSS
              存储须使用匹配地域；具体擦除能力以账号开通情况及官方支持地域为准。
            </p>
          </ElFormItem>
          <ElFormItem label="字幕擦除版本">
            <ElSelect v-model="form.aliyun_subtitle_model">
              <ElOption
                label="高级版（效果优先）"
                value="algo-video-detext-new"
              /><ElOption label="普通版" value="default" />
            </ElSelect>
          </ElFormItem>
          <ElFormItem label="去字幕模板 ID（可选）">
            <ElInput
              v-model="form.aliyun_subtitle_template_id"
              placeholder="IMS 自定义字幕擦除模板 ID"
              maxlength="128"
            />
          </ElFormItem>
          <ElFormItem label="去图标模板 ID（可选）">
            <ElInput
              v-model="form.aliyun_watermark_template_id"
              placeholder="IMS 自定义图标擦除模板 ID"
              maxlength="128"
            />
          </ElFormItem>
        </div>
        <p class="help">
          更换 AccessKey ID 时须同时填写对应的新 AccessKey
          Secret。当前仅保存阿里云配置；检查按钮只校验格式，不发起云端鉴权或收费擦除任务。
        </p>
        <p class="help">
          <a
            href="https://help.aliyun.com/zh/ims/user-guide/intelligent-erasure/"
            target="_blank"
            rel="noopener noreferrer"
            >阿里云 IMS 智能擦除文档</a>
          ·
          <a
            href="https://help.aliyun.com/zh/ims/developer-reference/api-ice-2020-11-09-submitiproductionjob"
            target="_blank"
            rel="noopener noreferrer"
            >提交智能生产任务 API</a>
        </p>
      </template>
      <p class="help">
        凭据按供应商分别加密保存；已保存仅显示
        ************，留空或保留掩码沿用该供应商原值。切换供应商不会混用密钥，未保存的表单内容可在本页切换后继续编辑。
      </p>
      <ElFormItem label="检查超时（秒）">
        <ElInputNumber
          v-model="form.timeout_seconds"
          :min="5"
          :max="20"
          :precision="0"
        />
      </ElFormItem>
      <ElButton :loading="checking" :disabled="!status" @click="check">
        检查配置
      </ElButton>
      <p class="help">
        点击后使用当前表单检查云端配置，不自动保存。腾讯云检查鉴权、模板查询权限和擦除类型；火山检查鉴权与已有任务查询权限；阿里云目前仅检查配置格式，尚未验证云端鉴权。不提交视频任务，不扣用户积分；检查通过不代表实际擦除权限、输出存储和效果已验证。
      </p>
      <ElAlert
        v-if="result"
        :title="result.message"
        :type="result.ok ? 'success' : 'warning'"
        :closable="false"
        class="mb-4"
      />
    </template>
    <ElButton
      type="primary"
      :loading="saving"
      :disabled="!status?.storage_ready"
      @click="save"
    >
      保存视频处理配置
    </ElButton>
  </ElForm>
</template>
<style scoped>
.billing-page {
  margin: 0 10px;
  color: var(--el-text-color-secondary);
  font-size: 13px;
}

.help {
  width: 100%;
  margin: 6px 0 16px;
  font-size: 13px;
  line-height: 1.8;
  color: var(--el-text-color-secondary);
  overflow-wrap: anywhere;
}

.help a {
  color: var(--el-color-primary);
}

.api-key-toggle {
  align-self: flex-start;
  padding: 4px 0;
  height: auto;
}

.fields {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 280px), 1fr));
  gap: 0 24px;
}

.local-section {
  padding: 16px;
  margin-bottom: 16px;
  border: 1px solid var(--el-border-color);
  border-radius: 8px;
}

.local-section h3 {
  margin: 0 0 18px;
  font-size: 16px;
  font-weight: 600;
}

.install-guide {
  margin-top: 12px;
  font-size: 13px;
}

.install-guide pre {
  padding: 8px 10px;
  margin: 4px 0 0;
  color: var(--el-text-color-primary);
  overflow-wrap: anywhere;
  white-space: pre-wrap;
  background: var(--el-fill-color-light);
  border-radius: 4px;
}

.providers {
  display: flex;
  flex-wrap: wrap;
  gap: 16px;
  width: 100%;
  max-width: 760px;
}

.providers :deep(.el-button) {
  flex: 1 1 260px;
  min-height: 54px;
  margin-left: 0;
  font-size: 16px;
  font-weight: 600;
}

.check-step {
  margin-bottom: 18px;
}

.check-title {
  margin: 0 0 6px;
  font-size: 14px;
  font-weight: 600;
  color: var(--el-text-color-primary);
}

.help code {
  padding: 1px 5px;
  font-size: 12px;
  background: var(--el-fill-color-light);
  border-radius: 3px;
}

.check-code {
  position: relative;
  padding: 10px 44px 10px 12px;
  margin: 6px 0 0;
  font-size: 12px;
  line-height: 1.6;
  color: var(--el-text-color-primary);
  overflow-wrap: anywhere;
  white-space: pre-wrap;
  background: var(--el-fill-color-light);
  border-radius: 4px;
}

.check-code pre {
  margin: 0;
  font: inherit;
  overflow-wrap: anywhere;
  white-space: pre-wrap;
}

.check-code :deep(.copy-value) {
  position: absolute;
  top: 4px;
  right: 6px;
}

.billing-hint {
  margin: 0 0 12px;
  font-size: 12px;
  line-height: 1.6;
  color: var(--el-text-color-secondary);
}

.billing-head-hint {
  cursor: help;
  border-bottom: 1px dashed var(--el-border-color);
}
</style>
