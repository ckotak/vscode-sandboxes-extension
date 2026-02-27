import { describe, expect, it, vi } from 'vitest';
import { SdkSandboxProvider } from '../src/providers/sdkSandboxProvider';
import { SandboxError } from '../src/domain/errors';

describe('SdkSandboxProvider', () => {
  it('maps list response rows', async () => {
    const provider = new SdkSandboxProvider({
      getCredentials: async () => ({ clientId: 'id', clientSecret: 'secret' }),
      getSettings: () => ({
        pollIntervalSeconds: 10,
        operationTimeoutSeconds: 600,
        sandboxApiHost: 'admin.dx.commercecloud.salesforce.com',
        accountManagerHost: 'account.demandware.com',
        useCliFallback: true
      }),
      logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
      clientFactory: async () => ({
        GET: async () => ({
          data: {
            data: [{ id: 'abcd-2', realm: 'abcd', state: 'stopped', resourceProfile: 'medium' }]
          }
        }),
        POST: async () => ({ data: {} })
      })
    });

    const rows = await provider.list();
    expect(rows).toEqual([
      {
        id: 'abcd-2',
        realm: 'abcd',
        instance: '2',
        state: 'stopped',
        profile: 'medium',
        created: undefined,
        eol: undefined,
        hostname: undefined,
        createdBy: undefined
      }
    ]);
  });

  it('throws non-fallback business error for 404 response', async () => {
    const provider = new SdkSandboxProvider({
      getCredentials: async () => ({ clientId: 'id', clientSecret: 'secret' }),
      getSettings: () => ({
        pollIntervalSeconds: 10,
        operationTimeoutSeconds: 600,
        sandboxApiHost: 'admin.dx.commercecloud.salesforce.com',
        accountManagerHost: 'account.demandware.com',
        useCliFallback: true
      }),
      logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
      clientFactory: async () => ({
        GET: async () => ({
          error: { message: 'Not found' },
          response: { status: 404 }
        }),
        POST: async () => ({ data: {} })
      })
    });

    await expect(provider.list()).rejects.toBeInstanceOf(SandboxError);
    try {
      await provider.list();
    } catch (error) {
      const sdkError = error as SandboxError;
      expect(sdkError.fallbackAllowed).toBe(false);
      expect(sdkError.statusCode).toBe(404);
    }
  });
});
