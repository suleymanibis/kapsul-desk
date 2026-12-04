/// <reference types="vite/client" />
import type { KapsulApi } from '../electron/preload';

declare global {
  const __APP_VERSION__: string;
  interface Window {
    kapsul: KapsulApi;
  }
}

export {};
