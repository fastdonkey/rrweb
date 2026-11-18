import type {
  RemoteConfigResolverOptions,
  ResolvedApplicationConfig,
  SDKResult,
} from '../public/types';
import { resolveConfigOrigin } from './app-key';

const CONFIG_KEYS = new Set([
  'consentAction',
  'appKey',
  'enabled',
  'configVersion',
  'collectorUrls',
  'uploadToken',
  'expiresAt',
]);

function invalidConfig<T>(): SDKResult<T> {
  return {
    ok: false,
    error: {
      code: 'REMOTE_CONFIG_INVALID',
      message: 'The application configuration is invalid.',
    },
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isTrustedCollectorUrl(value: unknown, allowHttp: boolean): value is string {
  if (typeof value !== 'string' || value.length > 2048) return false;
  try {
    const url = new URL(value);
    // http 仅在两种情形放行：①localhost/127.0.0.1 ②配置来自显式信任源（私有部署/本地模拟）
    const httpAllowed =
      allowHttp || url.hostname === '127.0.0.1' || url.hostname === 'localhost';
    const localHttp = url.protocol === 'http:' && httpAllowed;
    return (
      (url.protocol === 'https:' || localHttp) &&
      !url.username &&
      !url.password &&
      url.search === '' &&
      url.hash === ''
    );
  } catch (_error) {
    return false;
  }
}

function normalizeTrustedOrigin(value: string): string | undefined {
  try {
    const url = new URL(value);
    // 显式声明的 trustedConfigOrigin 允许 http（本地模拟投产域名场景）；
    // 非显式来源（appKey 公网路由）仍由调用方保证 https。
    const explicitHttp = url.protocol === 'http:';
    if (
      (url.protocol !== 'https:' && !explicitHttp) ||
      url.username ||
      url.password ||
      url.pathname !== '/' ||
      url.search ||
      url.hash
    ) {
      return undefined;
    }
    return url.origin;
  } catch (_error) {
    return undefined;
  }
}

function validateRemoteConfig(
  appKey: string,
  value: unknown,
  now: number,
  allowHttpCollectors = false,
): SDKResult<Readonly<ResolvedApplicationConfig>> {
  if (
    !isRecord(value) ||
    !Object.keys(value).every((key) => CONFIG_KEYS.has(key))
  ) {
    return invalidConfig();
  }
  if (value.enabled === false) {
    return {
      ok: false,
      error: {
        code: 'APPLICATION_DISABLED',
        message: 'The application is disabled.',
      },
    };
  }

  const collectors = value.collectorUrls;
  const expiresAt =
    typeof value.expiresAt === 'string' ? Date.parse(value.expiresAt) : NaN;
  if (
    value.appKey !== appKey ||
    value.enabled !== true ||
    typeof value.configVersion !== 'string' ||
    value.configVersion.length === 0 ||
    value.configVersion.length > 128 ||
    !Array.isArray(collectors) ||
    collectors.length === 0 ||
    collectors.length > 3 ||
    !collectors.every((value) => isTrustedCollectorUrl(value, allowHttpCollectors)) ||
    new Set(collectors).size !== collectors.length ||
    typeof value.uploadToken !== 'string' ||
    value.uploadToken.length === 0 ||
    value.uploadToken.length > 4096 ||
    !Number.isFinite(expiresAt) ||
    expiresAt <= now
  ) {
    return invalidConfig();
  }

  const consentAction = value.consentAction;
  if (
    consentAction !== undefined &&
    (typeof consentAction !== 'string' ||
      consentAction.trim().length === 0 ||
      consentAction.length > 128)
  ) {
    return invalidConfig();
  }
  return {
    ok: true,
    value: Object.freeze({
      appKey,
      enabled: true,
      configVersion: value.configVersion,
      collectorUrls: Object.freeze([...collectors]) as readonly [
        string,
        ...string[],
      ],
      uploadToken: value.uploadToken,
      expiresAt: value.expiresAt as string,
      ...(consentAction !== undefined ? { consentAction } : {}),
    }),
  };
}

export async function resolveRemoteConfig(
  appKey: string,
  options: RemoteConfigResolverOptions = {},
): Promise<SDKResult<Readonly<ResolvedApplicationConfig>>> {
  // 显式信任源优先（本地模拟投产域名场景）：跳过 appKey 公网路由解析，
  // 直接由集成方声明的 config origin 决定配置拉取地址。
  const explicitOrigin = options.trustedConfigOrigin
    ? normalizeTrustedOrigin(options.trustedConfigOrigin)
    : undefined;
  const configuredOrigin = explicitOrigin ?? (() => {
    const routeOrigin = resolveConfigOrigin(appKey);
    return routeOrigin.ok ? routeOrigin.value : undefined;
  })();
  if (!configuredOrigin) {
    return {
      ok: false,
      error: {
        code: 'APP_KEY_ROUTE_UNSUPPORTED',
        message: 'The application key route is not supported.',
      },
    };
  }

  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  if (typeof fetchImpl !== 'function') {
    return {
      ok: false,
      error: {
        code: 'REMOTE_CONFIG_FAILED',
        message: 'The application configuration could not be loaded.',
      },
    };
  }

  try {
    const response = await fetchImpl(
      `${configuredOrigin}/sdk/config?appKey=${encodeURIComponent(appKey)}`,
      {
        method: 'GET',
        credentials: 'omit',
        referrerPolicy: 'no-referrer',
        signal: options.signal,
        headers: { Accept: 'application/json' },
      },
    );
    if (response.status === 403)
      return {
        ok: false,
        error: {
          code: 'APPLICATION_DISABLED',
          message: 'The application is not authorized.',
        },
      };
    if (!response.ok) throw new Error('remote-config-http-failure');
    return validateRemoteConfig(
      appKey,
      await response.json(),
      options.now?.() ?? Date.now(),
      explicitOrigin !== undefined,
    );
  } catch (_error) {
    return {
      ok: false,
      error: {
        code: 'REMOTE_CONFIG_FAILED',
        message: 'The application configuration could not be loaded.',
      },
    };
  }
}
