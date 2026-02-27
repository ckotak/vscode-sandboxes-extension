import type {
  CreateSandboxInput,
  SandboxOperationOptions,
  SandboxRecord,
  WaitForCompletionRequest
} from './types';

export interface SandboxService {
  list(): Promise<SandboxRecord[]>;
  create(input: CreateSandboxInput): Promise<void>;
  start(sandboxId: string, options?: SandboxOperationOptions): Promise<void>;
  stop(sandboxId: string, options?: SandboxOperationOptions): Promise<void>;
  restart(sandboxId: string, options?: SandboxOperationOptions): Promise<void>;
  waitForCompletion(request: WaitForCompletionRequest): Promise<void>;
}
