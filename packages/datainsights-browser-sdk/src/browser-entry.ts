import { DataInsights as defaultClient } from './index';
import type { DataInsightsClient, Transport } from './public/types';
import { UNCONFIGURED_TRANSPORT } from './transport/unconfigured';
import {
  setBootstrapConfigOrigin,
  setBootstrapWorkerUrl,
} from './runtime/bootstrap';

declare global {
  interface Window {
    DataInsights?: DataInsightsClient;
    DataInsightsTransport?: Transport;
  }
}

function isFacade(value: unknown): value is DataInsightsClient {
  if (typeof value !== 'object' || value === null) return false;
  const candidate = value as Partial<DataInsightsClient>;
  return (
    typeof candidate.init === 'function' &&
    typeof candidate.bootstrap === 'function' &&
    typeof candidate.start === 'function' &&
    typeof candidate.stop === 'function' &&
    typeof candidate.getDebugInfo === 'function'
  );
}

function currentScriptAppKey(): string | undefined {
  if (typeof document === 'undefined') return undefined;
  const script = document.currentScript;
  if (!(script instanceof HTMLScriptElement)) return undefined;
  const fromDataset = script.dataset.appKey?.trim();
  if (fromDataset) return fromDataset;
  // 百度统计式：script src 的查询参数 ?appKey=xxx（与 data-app-key 等价）
  if (script.src) {
    try {
      const fromQuery = new URL(script.src).searchParams.get('appKey')?.trim();
      if (fromQuery) return fromQuery;
    } catch (_error) {
      return undefined;
    }
  }
  return undefined;
}

/** 脚本声明式参数（data-* 属性）→ bootstrap 选项映射。 */
function currentScriptBootstrapOptions(): {
  consentSelector?: string;
  consentAction?: string;
  userIdSelector?: string;
  userIdGlobal?: string;
  noticeVersion?: string;
  debug: boolean;
} {
  const empty = {
    consentSelector: undefined,
    consentAction: undefined,
    userIdSelector: undefined,
    userIdGlobal: undefined,
    noticeVersion: undefined,
    debug: false,
  };
  if (typeof document === 'undefined') return empty;
  const script = document.currentScript;
  if (!(script instanceof HTMLScriptElement)) return empty;
  const dataset = script.dataset;
  return {
    consentSelector: dataset.consentSelector?.trim() || undefined,
    consentAction: dataset.consentAction?.trim() || undefined,
    userIdSelector: dataset.userIdSelector?.trim() || undefined,
    userIdGlobal: dataset.userIdGlobal?.trim() || undefined,
    noticeVersion: dataset.consentNoticeVersion?.trim() || undefined,
    debug: dataset.debug === '1' || dataset.debug === 'true',
  };
}

function currentScriptWorkerUrl(): string | undefined {
  if (typeof document === 'undefined') return undefined;
  const script = document.currentScript;
  if (!(script instanceof HTMLScriptElement)) return undefined;
  const configured = script.dataset.workerUrl?.trim();
  if (configured) return configured;
  if (!script.src) return undefined;
  try {
    return new URL('serialization.worker.js', script.src).toString();
  } catch (_error) {
    return undefined;
  }
}

function currentScriptPrivateOrigin(): string | undefined {
  if (typeof document === 'undefined') return undefined;
  const script = document.currentScript;
  if (!(script instanceof HTMLScriptElement) || !script.src) return undefined;
  // 显式信任的配置源（data-config-origin）：本地模拟投产域名用 http 时，
  // 由集成方显式声明信任的 SDK 服务域名（如 http://dws.yunhuijing.com）。
  const explicit = script.dataset.configOrigin?.trim();
  if (explicit) {
    try {
      const url = new URL(explicit, location.href);
      return url.origin;
    } catch (_error) {
      return undefined;
    }
  }
  try {
    const url = new URL(script.src);
    return /(^|\.)datainsights\.io$/i.test(url.hostname)
      ? undefined
      : url.origin;
  } catch (_error) {
    return undefined;
  }
}

const existing =
  typeof window === 'undefined' ? undefined : window.DataInsights;
const facade = isFacade(existing) ? existing : defaultClient;
const appKey = currentScriptAppKey();
setBootstrapWorkerUrl(currentScriptWorkerUrl());
// 全局显式信任源（在 SDK script 之前由集成方设置），优先于 script 属性推断；
// 本地模拟投产域名（http）由此显式声明，避免依赖 document.currentScript 时序。
const globalTrusted = (globalThis as { __DATAINSIGHTS_TRUSTED_ORIGIN__?: string })
  .__DATAINSIGHTS_TRUSTED_ORIGIN__;
setBootstrapConfigOrigin(globalTrusted || currentScriptPrivateOrigin());

if (appKey && facade.getDebugInfo().state === 'uninitialized') {
  // 标准一段代码接入：script 标签声明参数 → 自动 bootstrap（内置 HTTP transport）。
  // 高级用法（自定义 transport）仍可用 window.DataInsightsTransport 或显式 init/bootstrap。
  const declared = currentScriptBootstrapOptions();
  const customTransport =
    typeof window === 'undefined' ? undefined : window.DataInsightsTransport;
  // 保守模式：仅当页面声明了标准接入参数时才自动 bootstrap（开箱即用）；
  // 未声明任何新参数时保持既有行为（高级 API：init + 注入 transport），确保向后兼容。
  const standardDeclared =
    declared.consentSelector !== undefined ||
    declared.consentAction !== undefined ||
    declared.userIdSelector !== undefined ||
    declared.userIdGlobal !== undefined ||
    declared.debug;
  if (customTransport || !standardDeclared) {
    facade.init({
      appKey,
      workerUrl: currentScriptWorkerUrl(),
      transport: customTransport ?? UNCONFIGURED_TRANSPORT,
    });
  } else {
    const consentSelector = declared.consentSelector;
    const resolveUserId = (): string | undefined => {
      if (declared.userIdSelector) {
        const element = document.querySelector(declared.userIdSelector);
        const text = element?.textContent?.trim();
        return text || undefined;
      }
      if (declared.userIdGlobal) {
        const value = (globalThis as Record<string, unknown>)[declared.userIdGlobal];
        return typeof value === 'string' && value.trim() ? value.trim() : undefined;
      }
      return undefined;
    };
    void facade
      .bootstrap({
        appKey,
        ...(currentScriptPrivateOrigin()
          ? { configOrigin: currentScriptPrivateOrigin() }
          : {}),
        // 声明了授权按钮 → 显式确认模式（点击后开始录制）
        // 未声明 → 默示同意模式（脚本就绪即自动开始录制，授权动作由服务端配置下发）
        ...(consentSelector
          ? {
              consent: {
                startSelector: consentSelector,
                noticeVersion: declared.noticeVersion ?? 'di-consent-v1',
                ...(declared.consentAction ? { action: declared.consentAction } : {}),
              },
            }
          : {}),
        resolveUserId,
        debug: declared.debug,
      })
      .catch(() => undefined);
  }
}
if (typeof window !== 'undefined' && !isFacade(window.DataInsights)) {
  window.DataInsights = facade;
}

export { facade as DataInsights };
export { createDataInsights } from './index';
export type * from './public/types';
