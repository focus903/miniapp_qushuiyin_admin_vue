import { defineConfig, viteCssLayerPlugin } from '@vben/vite-config';

import ElementPlus from 'unplugin-element-plus/vite';

// dev 与 preview 复用同一份代理：本地开发走 dev，机器扛不住时可改用构建产物 preview。
const proxy = {
  '/ws/admin': {
    target: 'http://127.0.0.1:8001',
    changeOrigin: true,
    ws: true,
  },
  '/admin-api': {
    changeOrigin: true,
    target: 'http://127.0.0.1:8001',
    ws: true,
  },
};

export default defineConfig(async () => {
  return {
    application: {},
    vite: {
      // 开发模式默认生成 sourcemap（js: true），浏览器解析成本高；本地联调需要断点时临时改为 true。
      dev: { sourcemap: false },
      plugins: [
        // element-plus 的 css 包进 @layer el，使 Tailwind 工具类可覆盖组件样式
        viteCssLayerPlugin({ layerName: 'el', packageName: 'element-plus' }),
        ElementPlus({ format: 'esm' }),
      ],
      server: {
        host: '127.0.0.1',
        strictPort: true,
        // 不用 warmup：大项目会顺着 import 链预热几百个模块，反而拖慢启动、加剧卡顿
        // 忽略无关目录的文件监听，降低 HMR 扫描开销
        watch: { ignored: ['**/node_modules/**', '**/dist/**', '**/.git/**'] },
        proxy,
      },
      // 构建产物预览模式：打包后只有少量 JS，不再逐模块请求编译，配置同样的代理保持后端可用
      preview: {
        host: '127.0.0.1',
        strictPort: true,
        proxy,
      },
    },
  };
});
