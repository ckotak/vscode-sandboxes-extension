import { SandboxError, isBusinessStatusCode } from '../domain/errors';
import { OperationTracker } from '../domain/operationTracker';
import type { SandboxService } from '../domain/sandboxService';
import type {
  CreateSandboxInput,
  Credentials,
  ExtensionSettings,
  SandboxOperation,
  SandboxOperationOptions,
  SandboxRecord,
  WaitForCompletionRequest
} from '../domain/types';
import type { Logger } from '../logging/logger';
import { extractSandboxArray, normalizeSandboxRecord } from '../utils/sandboxNormalize';

interface OdsLikeClient {
  GET(path: string, options: unknown): Promise<any>;
  POST(path: string, options: unknown): Promise<any>;
}

type OdsClientFactory = (credentials: Credentials, settings: ExtensionSettings) => Promise<OdsLikeClient>;

export interface SdkSandboxProviderDependencies {
  getCredentials: () => Promise<Credentials | undefined>;
  getSettings: () => ExtensionSettings;
  logger: Logger;
  clientFactory?: OdsClientFactory;
}

export class SdkSandboxProvider implements SandboxService {
  private readonly operationTracker = new OperationTracker();
  private readonly clientFactory: OdsClientFactory;

  public constructor(private readonly deps: SdkSandboxProviderDependencies) {
    this.clientFactory = deps.clientFactory ?? defaultOdsClientFactory;
  }

  public async list(): Promise<SandboxRecord[]> {
    const client = await this.getClient();
    const response = await client.GET('/sandboxes', {});
    const payload = this.unwrapResponse(response, 'List sandboxes');
    return extractSandboxArray(payload)
      .map((row) => normalizeSandboxRecord(row))
      .filter((row) => row.id.length > 0);
  }

  public async create(input: CreateSandboxInput): Promise<void> {
    const client = await this.getClient();
    const response = await client.POST('/sandboxes', {
      body: {
        realm: input.realm,
        ttl: input.ttl,
        resourceProfile: input.profile,
        analyticsEnabled: false
      }
    });

    const payload = this.unwrapResponse(response, 'Create sandbox');
    if (!(input.wait ?? true)) {
      return;
    }

    const sandboxId = extractSandboxId(payload);
    if (!sandboxId) {
      throw new SandboxError('Created sandbox response did not include sandbox id for wait operation.', {
        provider: 'sdk',
        kind: 'technical',
        fallbackAllowed: true
      });
    }

    await this.waitForCompletion({
      sandboxId,
      operation: 'create',
      expectedState: 'started'
    });
  }

  public async start(sandboxId: string, options?: SandboxOperationOptions): Promise<void> {
    await this.runOperation('start', sandboxId, options?.wait ?? true);
  }

  public async stop(sandboxId: string, options?: SandboxOperationOptions): Promise<void> {
    await this.runOperation('stop', sandboxId, options?.wait ?? true);
  }

  public async restart(sandboxId: string, options?: SandboxOperationOptions): Promise<void> {
    await this.runOperation('restart', sandboxId, options?.wait ?? true);
  }

  public async waitForCompletion(request: WaitForCompletionRequest): Promise<void> {
    const client = await this.getClient();
    const settings = this.deps.getSettings();
    const timeoutMs = settings.operationTimeoutSeconds * 1000;
    const intervalMs = settings.pollIntervalSeconds * 1000;

    await this.operationTracker.waitFor(
      async () => {
        if (request.operationId) {
          const operationResponse = await client.GET('/sandboxes/{sandboxId}/operations/{operationId}', {
            params: {
              path: {
                sandboxId: request.sandboxId,
                operationId: request.operationId
              }
            }
          });

          const operationPayload = this.unwrapResponse(operationResponse, 'Get sandbox operation');
          const model = extractDataObject(operationPayload);
          const operationState = asString(model.operationState)?.toLowerCase();
          const status = asString(model.status)?.toLowerCase();

          if (operationState === 'finished') {
            const success = status === 'success' || status === undefined;
            return {
              done: true,
              success,
              message: success ? undefined : `Sandbox operation ${request.operationId} failed.`
            };
          }

          return { done: false };
        }

        const sandboxResponse = await client.GET('/sandboxes/{sandboxId}', {
          params: {
            path: {
              sandboxId: request.sandboxId
            }
          }
        });

        const sandboxPayload = this.unwrapResponse(sandboxResponse, 'Get sandbox');
        const sandboxModel = extractDataObject(sandboxPayload);
        const state = asString(sandboxModel.state)?.toLowerCase();

        if (state === 'failed') {
          return {
            done: true,
            success: false,
            message: `Sandbox ${request.sandboxId} entered failed state.`
          };
        }

        if (!request.expectedState) {
          return { done: true, success: true };
        }

        return {
          done: state === request.expectedState.toLowerCase(),
          success: state === request.expectedState.toLowerCase()
        };
      },
      {
        timeoutMs,
        intervalMs,
        timeoutMessage: `Timed out waiting for sandbox ${request.sandboxId} completion.`
      }
    );
  }

  private async runOperation(operation: SandboxOperation, sandboxId: string, wait: boolean): Promise<void> {
    const client = await this.getClient();
    const response = await client.POST('/sandboxes/{sandboxId}/operations', {
      params: {
        path: {
          sandboxId
        }
      },
      body: {
        operation
      }
    });

    const payload = this.unwrapResponse(response, `Run ${operation} operation`);

    if (!wait) {
      return;
    }

    const operationModel = extractDataObject(payload);
    const operationId = asString(operationModel.id);
    await this.waitForCompletion({
      sandboxId,
      operationId,
      operation,
      expectedState: operation === 'stop' ? 'stopped' : 'started'
    });
  }

  private async getClient(): Promise<OdsLikeClient> {
    const settings = this.deps.getSettings();
    const credentials = await this.deps.getCredentials();
    if (!credentials) {
      throw new SandboxError('Connection is not configured. Run "B2C Sandboxes: Configure Connection" first.', {
        provider: 'extension',
        kind: 'auth',
        fallbackAllowed: false
      });
    }

    try {
      return await this.clientFactory(credentials, settings);
    } catch (error) {
      throw new SandboxError(`Unable to initialize SDK ODS client: ${error instanceof Error ? error.message : String(error)}`, {
        provider: 'sdk',
        kind: 'technical',
        fallbackAllowed: true,
        cause: error
      });
    }
  }

  private unwrapResponse(response: any, action: string): unknown {
    if (response?.error) {
      const statusCode = extractStatusCode(response);
      const message = extractSdkErrorMessage(response, action);
      const kind = statusCode === 401 ? 'auth' : 'api';
      const fallbackAllowed =
        kind === 'auth'
          ? true
          : !(isBusinessStatusCode(statusCode) || statusCode === 403);

      throw new SandboxError(message, {
        provider: 'sdk',
        kind,
        statusCode,
        fallbackAllowed,
        cause: response.error
      });
    }

    return response?.data;
  }
}

async function defaultOdsClientFactory(
  credentials: Credentials,
  settings: ExtensionSettings
): Promise<OdsLikeClient> {
  const sdkModule = await import('@salesforce/b2c-tooling-sdk');
  const { createOdsClient, OAuthStrategy } = sdkModule;

  const auth = new OAuthStrategy({
    clientId: credentials.clientId,
    clientSecret: credentials.clientSecret,
    accountManagerHost: settings.accountManagerHost
  });

  return createOdsClient(
    {
      host: settings.sandboxApiHost
    },
    auth
  );
}

function extractSandboxId(payload: unknown): string | undefined {
  const data = extractDataObject(payload);
  return asString(data.id) ?? asString(data.sandboxId);
}

function extractDataObject(payload: unknown): Record<string, unknown> {
  if (!payload || typeof payload !== 'object') {
    return {};
  }

  const objectPayload = payload as Record<string, unknown>;
  if (objectPayload.data && typeof objectPayload.data === 'object') {
    return objectPayload.data as Record<string, unknown>;
  }

  return objectPayload;
}

function asString(value: unknown): string | undefined {
  if (typeof value !== 'string') {
    return undefined;
  }

  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function extractStatusCode(response: any): number | undefined {
  const fromResponse = response?.response?.status;
  if (typeof fromResponse === 'number') {
    return fromResponse;
  }

  const fromError = response?.error?.status;
  if (typeof fromError === 'number') {
    return fromError;
  }

  return undefined;
}

function extractSdkErrorMessage(response: any, action: string): string {
  const message =
    response?.error?.error?.message ??
    response?.error?.message ??
    response?.error?.msg;

  if (typeof message === 'string' && message.trim().length > 0) {
    return message;
  }

  const status = extractStatusCode(response);
  return status ? `${action} failed with HTTP ${status}.` : `${action} failed.`;
}
