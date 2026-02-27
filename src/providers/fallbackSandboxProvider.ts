import { SandboxError, toSandboxError } from '../domain/errors';
import type { SandboxService } from '../domain/sandboxService';
import type {
  CreateSandboxInput,
  ExtensionSettings,
  SandboxOperationOptions,
  SandboxRecord,
  WaitForCompletionRequest
} from '../domain/types';
import type { Logger } from '../logging/logger';

export interface FallbackSandboxProviderDependencies {
  sdkProvider: SandboxService;
  cliProvider: SandboxService;
  getSettings: () => ExtensionSettings;
  logger: Logger;
}

export class FallbackSandboxProvider implements SandboxService {
  public constructor(private readonly deps: FallbackSandboxProviderDependencies) {}

  public async list(): Promise<SandboxRecord[]> {
    return this.executeWithFallback('list', () => this.deps.sdkProvider.list(), () => this.deps.cliProvider.list());
  }

  public async create(input: CreateSandboxInput): Promise<void> {
    await this.executeWithFallback(
      'create',
      () => this.deps.sdkProvider.create(input),
      () => this.deps.cliProvider.create(input)
    );
  }

  public async start(sandboxId: string, options?: SandboxOperationOptions): Promise<void> {
    await this.executeWithFallback(
      'start',
      () => this.deps.sdkProvider.start(sandboxId, options),
      () => this.deps.cliProvider.start(sandboxId, options)
    );
  }

  public async stop(sandboxId: string, options?: SandboxOperationOptions): Promise<void> {
    await this.executeWithFallback(
      'stop',
      () => this.deps.sdkProvider.stop(sandboxId, options),
      () => this.deps.cliProvider.stop(sandboxId, options)
    );
  }

  public async restart(sandboxId: string, options?: SandboxOperationOptions): Promise<void> {
    await this.executeWithFallback(
      'restart',
      () => this.deps.sdkProvider.restart(sandboxId, options),
      () => this.deps.cliProvider.restart(sandboxId, options)
    );
  }

  public async waitForCompletion(request: WaitForCompletionRequest): Promise<void> {
    await this.executeWithFallback(
      'waitForCompletion',
      () => this.deps.sdkProvider.waitForCompletion(request),
      () => this.deps.cliProvider.waitForCompletion(request)
    );
  }

  private async executeWithFallback<T>(
    action: string,
    sdkAction: () => Promise<T>,
    cliAction: () => Promise<T>
  ): Promise<T> {
    try {
      return await sdkAction();
    } catch (sdkError) {
      const normalized =
        sdkError instanceof SandboxError
          ? sdkError
          : new SandboxError(
              sdkError instanceof Error ? sdkError.message : String(sdkError),
              {
                provider: 'sdk',
                kind: 'technical',
                fallbackAllowed: true,
                cause: sdkError
              }
            );
      if (!this.shouldFallback(normalized)) {
        throw normalized;
      }

      this.deps.logger.warn(`SDK ${action} failed: ${normalized.message}. Falling back to CLI.`);

      try {
        return await cliAction();
      } catch (cliError) {
        throw toSandboxError(cliError, false);
      }
    }
  }

  private shouldFallback(error: SandboxError): boolean {
    if (!this.deps.getSettings().useCliFallback) {
      return false;
    }

    if (error.provider !== 'sdk') {
      return false;
    }

    return error.fallbackAllowed;
  }
}
