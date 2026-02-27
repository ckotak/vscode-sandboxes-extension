export type SandboxErrorKind = 'technical' | 'api' | 'auth' | 'timeout';

export interface SandboxErrorOptions {
  provider: 'sdk' | 'cli' | 'extension';
  kind: SandboxErrorKind;
  statusCode?: number;
  fallbackAllowed?: boolean;
  cause?: unknown;
}

export class SandboxError extends Error {
  public readonly provider: 'sdk' | 'cli' | 'extension';
  public readonly kind: SandboxErrorKind;
  public readonly statusCode?: number;
  public readonly fallbackAllowed: boolean;
  public override readonly cause: unknown;

  public constructor(message: string, options: SandboxErrorOptions) {
    super(message);
    this.name = 'SandboxError';
    this.provider = options.provider;
    this.kind = options.kind;
    this.statusCode = options.statusCode;
    this.fallbackAllowed = options.fallbackAllowed ?? (options.kind === 'technical' || options.kind === 'auth');
    this.cause = options.cause;
  }
}

export const BUSINESS_STATUS_CODES = new Set([400, 404, 422]);

export function isBusinessStatusCode(statusCode: number | undefined): boolean {
  return typeof statusCode === 'number' && BUSINESS_STATUS_CODES.has(statusCode);
}

export function toSandboxError(error: unknown, fallbackAllowedDefault = true): SandboxError {
  if (error instanceof SandboxError) {
    return error;
  }

  const message = error instanceof Error ? error.message : String(error);
  return new SandboxError(message, {
    provider: 'extension',
    kind: 'technical',
    fallbackAllowed: fallbackAllowedDefault,
    cause: error
  });
}
