import * as vscode from 'vscode';
import type { ExtensionSettings } from '../domain/types';

export function getExtensionSettings(): ExtensionSettings {
  const config = vscode.workspace.getConfiguration('b2cSandboxes');

  return {
    pollIntervalSeconds: config.get<number>('pollIntervalSeconds', 10),
    operationTimeoutSeconds: config.get<number>('operationTimeoutSeconds', 600),
    sandboxApiHost: config.get<string>('sandboxApiHost', 'admin.dx.commercecloud.salesforce.com'),
    accountManagerHost: config.get<string>('accountManagerHost', 'account.demandware.com'),
    defaultRealm: normalizeOptionalString(config.get<string>('defaultRealm', '')),
    useCliFallback: config.get<boolean>('useCliFallback', true)
  };
}

function normalizeOptionalString(value: string | undefined): string | undefined {
  if (!value) {
    return undefined;
  }

  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}
