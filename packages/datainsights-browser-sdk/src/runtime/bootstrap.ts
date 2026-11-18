import { isValidSelector } from '../config/config';
import { resolveRemoteConfig } from '../config/remote-config';
import type {
  DataInsightsBootstrapOptions,
  DataInsightsClient,
  ResolvedApplicationConfig,
  SDKErrorCode,
  SDKResult,
} from '../public/types';
import { createHttpTransport } from '../transport/http';
import type { Transport } from '../transport/types';

interface BootstrapEventTarget {
  addEventListener(
    type: string,
    listener: EventListenerOrEventListenerObject,
    options?: boolean | AddEventListenerOptions,
  ): void;
  removeEventListener(
    type: string,
    listener: EventListenerOrEventListenerObject,
    options?: boolean | EventListenerOptions,
  ): void;
}

export interface BootstrapDependencies {
  readonly document?: BootstrapEventTarget;
  readonly resolveConfig?: (
    appKey: string,
  ) => Promise<SDKResult<Readonly<ResolvedApplicationConfig>>>;
  readonly createTransport?: (
    config: Readonly<ResolvedApplicationConfig>,
  ) => Transport;
  readonly workerUrl?: string;
  readonly recordError?: (code: SDKErrorCode) => void;
}

export interface InstalledBootstrap {
  readonly client: DataInsightsClient;
  dispose(): void;
}

let defaultWorkerUrl: string | undefined;
let defaultConfigOrigin: string | undefined;

export function setBootstrapWorkerUrl(workerUrl: string | undefined): void {
  defaultWorkerUrl = workerUrl;
}

export function setBootstrapConfigOrigin(origin: string | undefined): void {
  defaultConfigOrigin = origin;
}

function invalidBootstrap(): SDKResult<never> {
  return {
    ok: false,
    error: {
      code: 'INVALID_CONFIG',
      message: 'Bootstrap configuration is invalid.',
    },
  };
}

function validateBootstrapOptions(
  value: unknown,
): value is DataInsightsBootstrapOptions {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return false;
  }
  const options = value as Record<string, unknown>;
  const allowed = new Set([
    'appKey',
    'configOrigin',
    'consent',
    'resolveUserId',
    'onDeliveryStateChange',
    'privacy',
    'debug',
  ]);
  if (!Object.keys(options).every((key) => allowed.has(key))) return false;
  if (
    typeof options.appKey !== 'string' ||
    (options.consent !== undefined &&
      (typeof options.consent !== 'object' ||
        options.consent === null ||
        Array.isArray(options.consent)))
  ) {
    return false;
  }
  const consent = options.consent as Record<string, unknown> | undefined;
  if (consent !== undefined) {
    if (
      !Object.keys(consent).every((key) =>
        ['startSelector', 'noticeVersion', 'action'].includes(key),
      ) ||
      !isValidSelector(consent.startSelector) ||
      typeof consent.noticeVersion !== 'string' ||
      consent.noticeVersion.trim().length === 0 ||
      consent.noticeVersion.length > 128 ||
      (consent.action !== undefined &&
        (typeof consent.action !== 'string' ||
          consent.action.trim().length === 0 ||
          consent.action.length > 128))
    ) {
      return false;
    }
  }
  return (
    (options.resolveUserId === undefined ||
      typeof options.resolveUserId === 'function') &&
    (options.onDeliveryStateChange === undefined ||
      typeof options.onDeliveryStateChange === 'function') &&
    (options.debug === undefined || typeof options.debug === 'boolean')
  );
}

function matchesSelector(event: Event, selector: string): boolean {
  const target = event.target as {
    closest?: (value: string) => unknown;
  } | null;
  return (
    typeof target?.closest === 'function' && Boolean(target.closest(selector))
  );
}

/**
 * 诊断日志（data-debug=1 开启）：输出接入关键节点与错误码，便于客户联调自查。
 */
function diag(enabled: boolean, message: string, detail?: unknown): void {
  if (!enabled) return;
  if (detail === undefined) console.info('[DataInsights] ' + message);
  else console.info('[DataInsights] ' + message, detail);
}

export async function installBootstrap(
  client: DataInsightsClient,
  candidate: unknown,
  dependencies: BootstrapDependencies = {},
): Promise<SDKResult<InstalledBootstrap>> {
  const debugEnabled = (candidate as { debug?: boolean }).debug === true;
  diag(debugEnabled, 'bootstrap 开始', {
    appKey: (candidate as { appKey?: string }).appKey,
    configOrigin: (candidate as { configOrigin?: string }).configOrigin,
    consentAction: (candidate as { consent?: { action?: string } }).consent?.action,
  });
  if (!validateBootstrapOptions(candidate)) {
    diag(debugEnabled, 'bootstrap 参数校验失败（INVALID_CONFIG）');
    return invalidBootstrap();
  }

  const eventTarget = dependencies.document ?? globalThis.document;
  if (!eventTarget) return invalidBootstrap();
  const trustedConfigOrigin =
    (typeof (candidate as { configOrigin?: unknown }).configOrigin === 'string'
      ? (candidate as { configOrigin: string }).configOrigin
      : undefined) || defaultConfigOrigin;
  const resolveConfig =
    dependencies.resolveConfig ??
    ((appKey: string, signal?: AbortSignal) =>
      resolveRemoteConfig(appKey, {
        trustedConfigOrigin,
        signal,
      }));
  const resolved = await resolveConfig(candidate.appKey);
  if (!resolved.ok) return resolved;

  const transport = dependencies.createTransport
    ? dependencies.createTransport(resolved.value)
    : createHttpTransport(resolved.value, undefined, { resolveConfig });
  // 授权动作标识：服务端配置优先（管理端按应用配置），其次页面声明，最后默认 start-recording
  const configuredAction = (resolved.value as { consentAction?: string }).consentAction;
  const declaredAction = (candidate.consent as { action?: string } | undefined)?.action;
  const consentAction = configuredAction ?? declaredAction ?? 'start-recording';
  const initialized = client.init({
    appKey: candidate.appKey,
    transport,
    ...(dependencies.workerUrl ?? defaultWorkerUrl
      ? { workerUrl: dependencies.workerUrl ?? defaultWorkerUrl }
      : {}),
    ...(candidate.onDeliveryStateChange
      ? { onDeliveryStateChange: candidate.onDeliveryStateChange }
      : {}),
    ...(candidate.privacy ? { privacy: candidate.privacy } : {}),
    ...(candidate.debug === undefined ? {} : { debug: candidate.debug }),
  });
  if (!initialized.ok) {
    await transport.destroy?.();
    return initialized;
  }

  let disposed = false;
  let starting = false;
  let started = false;
  // 默示同意模式：未声明 consent 时，脚本就绪即记录授权证据并开始录制（不注册点击监听）
  const implicitConsent = candidate.consent === undefined;
  if (implicitConsent) {
    const granted = client.consent.grant({
      noticeVersion: 'di-consent-implicit-v1',
      action: consentAction,
    });
    if (!granted.ok) {
      diag(debugEnabled, '默示同意模式授权失败', granted.error);
      dependencies.recordError?.(granted.error.code);
      return invalidBootstrap();
    }
    let implicitUserId: string | undefined;
    try {
      implicitUserId = await candidate.resolveUserId?.();
    } catch (_error) {
      dependencies.recordError?.('IDENTITY_INVALID');
    }
    diag(debugEnabled, '默示同意模式：自动开始录制', { userId: implicitUserId });
    const implicitStart = await client.start(implicitUserId ? { userId: implicitUserId } : {});
    if (!implicitStart.ok) {
      dependencies.recordError?.(implicitStart.error.code);
      diag(debugEnabled, '默示同意模式启动失败', implicitStart.error);
    }
  }
  const consentOptions = candidate.consent;
  const listener: EventListener = (event) => {
    if (
      disposed ||
      starting ||
      started ||
      !consentOptions ||
      !matchesSelector(event, consentOptions.startSelector)
    ) {
      return;
    }
    starting = true;
    void (async () => {
      diag(debugEnabled, '检测到授权点击，开始授权与启动', {
        startSelector: consentOptions.startSelector,
      });
      const granted = client.consent.grant({
        noticeVersion: consentOptions.noticeVersion,
        action: consentAction,
      });
      if (!granted.ok) {
        dependencies.recordError?.(granted.error.code);
        return;
      }
      let userId: string | undefined;
      try {
        userId = await candidate.resolveUserId?.();
      } catch (_error) {
        dependencies.recordError?.('IDENTITY_INVALID');
      }
      diag(debugEnabled, userId ? '已解析业务 uid' : '未解析到业务 uid（将以匿名标识上报）', {
        userId,
      });
      const result = await client.start(userId ? { userId } : {});
      if (result.ok) {
        started = true;
        diag(debugEnabled, '已开始录制');
      } else {
        dependencies.recordError?.(result.error.code);
        diag(debugEnabled, '启动失败', result.error);
      }
    })()
      .catch(() => dependencies.recordError?.('INVALID_STATE'))
      .finally(() => {
        starting = false;
      });
  };
  if (!implicitConsent) eventTarget.addEventListener('click', listener, true);

  return {
    ok: true,
    value: Object.freeze({
      client,
      dispose() {
        if (disposed) return;
        disposed = true;
        eventTarget.removeEventListener('click', listener, true);
        void transport.destroy?.();
      },
    }),
  };
}
