import type { CreateSandboxInput, SandboxOperation } from '../domain/types';

export type DashboardLifecycleRequestType = 'sandbox/start' | 'sandbox/stop' | 'sandbox/restart';

interface DashboardMessageBase {
  requestId: string;
}

export interface DashboardBaseMessage extends DashboardMessageBase {
  type: 'dashboard/init' | 'dashboard/refresh';
}

export interface DashboardLifecycleMessage extends DashboardMessageBase {
  type: DashboardLifecycleRequestType;
  sandboxId: string;
}

export interface DashboardCreateMessage extends DashboardMessageBase {
  type: 'sandbox/create';
  payload: CreateSandboxInput;
}

export type DashboardIncomingMessage =
  | DashboardBaseMessage
  | DashboardLifecycleMessage
  | DashboardCreateMessage;

export interface DashboardResponseMessage {
  type: 'dashboard/response';
  requestId: string;
  status: 'success' | 'error';
  error?: string;
  rows?: unknown[];
  operation?: SandboxOperation | 'create' | 'refresh';
}
