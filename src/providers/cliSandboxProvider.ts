import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { SandboxError, isBusinessStatusCode } from '../domain/errors';
import { OperationTracker } from '../domain/operationTracker';
import type { SandboxService } from '../domain/sandboxService';
import type {
  CreateSandboxInput,
  Credentials,
  ExtensionSettings,
  SandboxOperationOptions,
  SandboxRecord,
  WaitForCompletionRequest
} from '../domain/types';
import type { Logger } from '../logging/logger';
import { parseCliJsonOutput } from '../utils/cliJson';
import { extractSandboxArray, normalizeSandboxRecord } from '../utils/sandboxNormalize';

const execFileAsync = promisify(execFile);

export interface CliCommandResult {
  stdout: string;
  stderr: string;
}

export type CliCommandRunner = (command: string, args: string[]) => Promise<CliCommandResult>;

export interface CliSandboxProviderDependencies {
  getCredentials: () => Promise<Credentials | undefined>;
  getSettings: () => ExtensionSettings;
  logger: Logger;
  commandRunner?: CliCommandRunner;
}

export class CliSandboxProvider implements SandboxService {
  private readonly operationTracker = new OperationTracker();
  private readonly commandRunner: CliCommandRunner;

  public constructor(private readonly deps: CliSandboxProviderDependencies) {
    this.commandRunner = deps.commandRunner ?? defaultCommandRunner;
  }

  public async list(): Promise<SandboxRecord[]> {
    const { credentials, settings } = await this.getRuntimeInputs();
    const args = [
      'sandbox',
      'list',
      '--json',
      ...buildAuthArgs(credentials, settings)
    ];

    const payload = await this.runCliJson(args);
    return extractSandboxArray(payload)
      .map((row) => normalizeSandboxRecord(row))
      .filter((row) => row.id.length > 0);
  }

  public async create(input: CreateSandboxInput): Promise<void> {
    const { credentials, settings } = await this.getRuntimeInputs();
    const args = [
      'sandbox',
      'create',
      '--realm',
      input.realm,
      '--json',
      ...buildAuthArgs(credentials, settings)
    ];

    if (typeof input.ttl === 'number') {
      args.push('--ttl', String(input.ttl));
    }

    if (input.profile) {
      args.push('--profile', input.profile);
    }

    if (input.wait ?? true) {
      args.push('--wait');
      args.push('--poll-interval', String(settings.pollIntervalSeconds));
      args.push('--timeout', String(settings.operationTimeoutSeconds));
    }

    await this.runCliJson(args);
  }

  public async start(sandboxId: string, options?: SandboxOperationOptions): Promise<void> {
    await this.runLifecycleCommand('start', sandboxId, options);
  }

  public async stop(sandboxId: string, options?: SandboxOperationOptions): Promise<void> {
    await this.runLifecycleCommand('stop', sandboxId, options);
  }

  public async restart(sandboxId: string, options?: SandboxOperationOptions): Promise<void> {
    await this.runLifecycleCommand('restart', sandboxId, options);
  }

  public async waitForCompletion(request: WaitForCompletionRequest): Promise<void> {
    const { settings } = await this.getRuntimeInputs();
    const timeoutMs = settings.operationTimeoutSeconds * 1000;
    const intervalMs = settings.pollIntervalSeconds * 1000;
    const expectedState = request.expectedState;

    await this.operationTracker.waitFor(
      async () => {
        const sandbox = await this.getSandboxById(request.sandboxId);
        if (!sandbox) {
          return {
            done: true,
            success: false,
            message: `Sandbox ${request.sandboxId} was not found while waiting for completion.`
          };
        }

        if (sandbox.state === 'failed') {
          return {
            done: true,
            success: false,
            message: `Sandbox ${request.sandboxId} is in failed state.`
          };
        }

        if (!expectedState) {
          return { done: true, success: true };
        }

        return {
          done: sandbox.state === expectedState,
          success: sandbox.state === expectedState
        };
      },
      {
        timeoutMs,
        intervalMs,
        timeoutMessage: `Timed out waiting for sandbox ${request.sandboxId} to reach ${expectedState ?? 'target'} state.`
      }
    );
  }

  private async runLifecycleCommand(
    operation: 'start' | 'stop' | 'restart',
    sandboxId: string,
    options?: SandboxOperationOptions
  ): Promise<void> {
    const { credentials, settings } = await this.getRuntimeInputs();
    const args = ['sandbox', operation, sandboxId, '--json', ...buildAuthArgs(credentials, settings)];

    if (options?.wait ?? true) {
      args.push('--wait');
      args.push('--poll-interval', String(settings.pollIntervalSeconds));
      args.push('--timeout', String(settings.operationTimeoutSeconds));
    }

    await this.runCliJson(args);
  }

  private async getSandboxById(sandboxId: string): Promise<SandboxRecord | undefined> {
    const { credentials, settings } = await this.getRuntimeInputs();
    const args = ['sandbox', 'get', sandboxId, '--json', ...buildAuthArgs(credentials, settings)];
    const payload = await this.runCliJson(args);
    const rows = extractSandboxArray(payload).map((row) => normalizeSandboxRecord(row));
    if (rows.length > 0) {
      return rows[0];
    }

    if (payload && typeof payload === 'object') {
      const objectPayload = payload as Record<string, unknown>;
      const nestedData = objectPayload.data;
      if (nestedData && typeof nestedData === 'object') {
        return normalizeSandboxRecord(nestedData as Record<string, unknown>);
      }
      return normalizeSandboxRecord(objectPayload);
    }

    return undefined;
  }

  private async getRuntimeInputs(): Promise<{ credentials: Credentials; settings: ExtensionSettings }> {
    const settings = this.deps.getSettings();
    const credentials = await this.deps.getCredentials();
    if (!credentials) {
      throw new SandboxError('Connection is not configured. Run "B2C Sandboxes: Configure Connection" first.', {
        provider: 'extension',
        kind: 'auth',
        fallbackAllowed: false
      });
    }

    return { credentials, settings };
  }

  private async runCliJson(args: string[]): Promise<unknown> {
    this.deps.logger.info(`Running CLI command: b2c ${args.join(' ')}`);

    try {
      const { stdout, stderr } = await this.commandRunner('b2c', args);
      const output = stdout.trim().length > 0 ? stdout : stderr;
      return parseCliJsonOutput(output);
    } catch (error) {
      throw this.toCliError(error);
    }
  }

  private toCliError(error: unknown): SandboxError {
    const message = extractCommandErrorMessage(error);
    const statusCode = extractStatusCode(message);

    return new SandboxError(message, {
      provider: 'cli',
      kind: statusCode === 401 ? 'auth' : 'api',
      statusCode,
      fallbackAllowed: !isBusinessStatusCode(statusCode),
      cause: error
    });
  }
}

function buildAuthArgs(credentials: Credentials, settings: ExtensionSettings): string[] {
  return [
    '--client-id',
    credentials.clientId,
    '--client-secret',
    credentials.clientSecret,
    '--auth-methods',
    'client-credentials',
    '--account-manager-host',
    settings.accountManagerHost,
    '--sandbox-api-host',
    settings.sandboxApiHost
  ];
}

async function defaultCommandRunner(command: string, args: string[]): Promise<CliCommandResult> {
  try {
    const result = await execFileAsync(command, args, { maxBuffer: 10 * 1024 * 1024 });
    return { stdout: result.stdout, stderr: result.stderr };
  } catch (error) {
    if (isEnoent(error) && command === 'b2c') {
      const fallbackArgs = ['@salesforce/b2c-cli', ...args];
      const result = await execFileAsync('npx', fallbackArgs, { maxBuffer: 10 * 1024 * 1024 });
      return { stdout: result.stdout, stderr: result.stderr };
    }

    throw error;
  }
}

function isEnoent(error: unknown): boolean {
  if (!error || typeof error !== 'object') {
    return false;
  }

  return (error as { code?: string }).code === 'ENOENT';
}

function extractCommandErrorMessage(error: unknown): string {
  if (!error || typeof error !== 'object') {
    return 'b2c CLI command failed.';
  }

  const errorLike = error as { stderr?: string; stdout?: string; message?: string };
  const stderr = errorLike.stderr?.trim();
  if (stderr) {
    return stderr;
  }

  const stdout = errorLike.stdout?.trim();
  if (stdout) {
    return stdout;
  }

  return errorLike.message ?? 'b2c CLI command failed.';
}

function extractStatusCode(message: string): number | undefined {
  const match = message.match(/\b(400|401|403|404|422|500|503)\b/);
  if (!match) {
    return undefined;
  }

  return Number.parseInt(match[1], 10);
}

export const __testing = {
  buildAuthArgs,
  extractStatusCode,
  extractCommandErrorMessage
};
