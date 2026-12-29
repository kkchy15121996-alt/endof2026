import type { CapacitorConfig } from '@capacitor/cli'

const config: CapacitorConfig = {
  appId: 'in.kapaglobal.app',
  appName: 'KapaGlobal',
  webDir: 'dist',
  server: {
    url: 'https://kapaglobal.in',
    cleartext: false,
    errorPath: 'index.html',
  },
}

export default config
