import { describe, expect, it, vi } from 'vitest';
import { CliSandboxProvider, __testing } from '../src/providers/cliSandboxProvider';
import { parseCliJsonOutput } from '../src/utils/cliJson';

describe('parseCliJsonOutput', () => {
  it('extracts JSON after log lines', () => {
    const payload = parseCliJsonOutput('INFO: running\\n{"data":[{"id":"abcd-1"}]}');
    expect(payload).toEqual({ data: [{ id: 'abcd-1' }] });
  });
});

describe('cli testing helpers', () => {
  it('builds auth args with explicit hosts and client credentials', () => {
    const args = __testing.buildAuthArgs(
      { clientId: 'abc', clientSecret: 'secret' },
      {
        sandboxApiHost: 'admin.dx.commercecloud.salesforce.com',
        accountManagerHost: 'account.demandware.com'
      } as any
    );

    expect(args).toContain('--client-id');
    expect(args).toContain('abc');
    expect(args).toContain('--client-secret');
    expect(args).toContain('secret');
    expect(args).toContain('--auth-methods');
    expect(args).toContain('client-credentials');
  });

  it('extracts status code from CLI output text', () => {
    expect(__testing.extractStatusCode('Request failed with 404')).toBe(404);
    expect(__testing.extractStatusCode('No status code here')).toBeUndefined();
  });
});

describe('CliSandboxProvider list', () => {
  it('normalizes list response rows', async () => {
    const provider = new CliSandboxProvider({
      getCredentials: async () => ({ clientId: 'id', clientSecret: 'secret' }),
      getSettings: () => ({
        pollIntervalSeconds: 10,
        operationTimeoutSeconds: 600,
        sandboxApiHost: 'admin.dx.commercecloud.salesforce.com',
        accountManagerHost: 'account.demandware.com',
        useCliFallback: true
      }),
      logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
      commandRunner: async () => ({
        stdout: JSON.stringify({ data: [{ id: 'abcd-1', realm: 'abcd', state: 'started' }] }),
        stderr: ''
      })
    });

    const rows = await provider.list();
    expect(rows).toEqual([
      {
        id: 'abcd-1',
        realm: 'abcd',
        instance: '1',
        state: 'started',
        profile: undefined,
        created: undefined,
        eol: undefined,
        hostname: undefined,
        createdBy: undefined
      }
    ]);
  });
});
