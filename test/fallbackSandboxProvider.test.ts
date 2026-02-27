import { describe, expect, it, vi } from 'vitest';
import { FallbackSandboxProvider } from '../src/providers/fallbackSandboxProvider';
import { SandboxError } from '../src/domain/errors';

function createServiceMock() {
  return {
    list: vi.fn(),
    create: vi.fn(),
    start: vi.fn(),
    stop: vi.fn(),
    restart: vi.fn(),
    waitForCompletion: vi.fn()
  };
}

describe('FallbackSandboxProvider', () => {
  it('uses SDK result when SDK succeeds', async () => {
    const sdk = createServiceMock();
    const cli = createServiceMock();
    sdk.list.mockResolvedValue([{ id: 'abcd-1' }]);

    const provider = new FallbackSandboxProvider({
      sdkProvider: sdk,
      cliProvider: cli,
      getSettings: () => ({ useCliFallback: true } as any),
      logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() }
    });

    const result = await provider.list();
    expect(result).toEqual([{ id: 'abcd-1' }]);
    expect(cli.list).not.toHaveBeenCalled();
  });

  it('falls back to CLI on SDK technical failure', async () => {
    const sdk = createServiceMock();
    const cli = createServiceMock();

    sdk.list.mockRejectedValue(
      new SandboxError('sdk runtime failure', {
        provider: 'sdk',
        kind: 'technical',
        fallbackAllowed: true
      })
    );
    cli.list.mockResolvedValue([{ id: 'abcd-2' }]);

    const provider = new FallbackSandboxProvider({
      sdkProvider: sdk,
      cliProvider: cli,
      getSettings: () => ({ useCliFallback: true } as any),
      logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() }
    });

    const result = await provider.list();
    expect(result).toEqual([{ id: 'abcd-2' }]);
    expect(cli.list).toHaveBeenCalledTimes(1);
  });

  it('does not fall back on SDK business error', async () => {
    const sdk = createServiceMock();
    const cli = createServiceMock();

    sdk.list.mockRejectedValue(
      new SandboxError('sandbox not found', {
        provider: 'sdk',
        kind: 'api',
        statusCode: 404,
        fallbackAllowed: false
      })
    );

    const provider = new FallbackSandboxProvider({
      sdkProvider: sdk,
      cliProvider: cli,
      getSettings: () => ({ useCliFallback: true } as any),
      logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() }
    });

    await expect(provider.list()).rejects.toBeInstanceOf(SandboxError);
    expect(cli.list).not.toHaveBeenCalled();
  });
});
