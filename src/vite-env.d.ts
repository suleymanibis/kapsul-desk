/// <reference types="vite/client" />
import type { KapsulApi } from '../shared/kapsulApi';

declare global {
  const __APP_VERSION__: string;
  interface Window {
    kapsul: KapsulApi;
  }
}

export {};
