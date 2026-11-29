/// <reference types="vite/client" />
import type { KapsulApi } from '../electron/preload';

declare global {
  interface Window {
    kapsul: KapsulApi;
  }
}

export {};
