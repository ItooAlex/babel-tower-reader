import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.babel.reader',
  appName: '巴别塔阅读',
  webDir: 'dist',
  android: {
    backgroundColor: '#f6f1e7',
    allowMixedContent: false,
    // 发布包不开 WebView 远程调试：否则 adb attach 即可读走 IndexedDB 里的密钥与书库
    webContentsDebuggingEnabled: false,
  },
  server: {
    androidScheme: 'https',
  },
  plugins: {
    // 不用全局 CapacitorHttp 补丁：AI 请求在 http.ts 里按需走原生，保留 Web 端的流式能力
    CapacitorHttp: {
      enabled: false,
    },
  },
};

export default config;
