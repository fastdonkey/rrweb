import type { ConsentEvidence, SDKResult } from '../public/types';

export class ConsentManager {
  private evidence: Readonly<ConsentEvidence> | undefined;

  get granted(): boolean {
    return this.evidence !== undefined;
  }

  get currentEvidence(): Readonly<ConsentEvidence> | undefined {
    return this.evidence;
  }

  grant(evidence: ConsentEvidence): SDKResult {
    if (
      !evidence ||
      // action 为客户域字符串（默认 start-recording），非平台枚举
      typeof evidence.action !== 'string' ||
      evidence.action.trim().length === 0 ||
      evidence.action.length > 128 ||
      typeof evidence.noticeVersion !== 'string' ||
      evidence.noticeVersion.trim().length === 0 ||
      (evidence.grantedAt !== undefined &&
        Number.isNaN(Date.parse(evidence.grantedAt)))
    ) {
      return {
        ok: false,
        error: {
          code: 'INVALID_STATE',
          message: 'Valid consent evidence is required.',
        },
      };
    }

    this.evidence = Object.freeze({
      ...evidence,
      grantedAt: evidence.grantedAt ?? new Date().toISOString(),
    });
    return { ok: true, value: undefined };
  }

  revoke(): void {
    this.evidence = undefined;
  }
}
