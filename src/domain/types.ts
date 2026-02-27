export type SandboxProfile = 'medium' | 'large' | 'xlarge' | 'xxlarge';

export type SandboxOperation = 'start' | 'stop' | 'restart';

export interface SandboxRecord {
  id: string;
  realm?: string;
  instance?: string;
  state?: string;
  profile?: string;
  created?: string;
  eol?: string;
  hostname?: string;
  createdBy?: string;
}

export interface CreateSandboxInput {
  realm: string;
  ttl?: number;
  profile?: SandboxProfile;
  wait?: boolean;
}

export interface WaitForCompletionRequest {
  sandboxId: string;
  operationId?: string;
  expectedState?: string;
  operation?: SandboxOperation | 'create';
}

export interface Credentials {
  clientId: string;
  clientSecret: string;
}

export interface SandboxOperationOptions {
  wait?: boolean;
}

export interface ExtensionSettings {
  pollIntervalSeconds: number;
  operationTimeoutSeconds: number;
  sandboxApiHost: string;
  accountManagerHost: string;
  defaultRealm?: string;
  useCliFallback: boolean;
}
