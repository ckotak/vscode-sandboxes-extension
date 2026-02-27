import * as vscode from 'vscode';
import { SecretsStore } from './config/secrets';
import { getExtensionSettings } from './config/settings';
import { OutputChannelLogger } from './logging/logger';
import { CliSandboxProvider } from './providers/cliSandboxProvider';
import { FallbackSandboxProvider } from './providers/fallbackSandboxProvider';
import { SdkSandboxProvider } from './providers/sdkSandboxProvider';
import { DashboardViewProvider, getSandboxQuickPick } from './webview/dashboardViewProvider';
import type { CreateSandboxInput, SandboxOperation } from './domain/types';

export async function activate(context: vscode.ExtensionContext): Promise<void> {
  const outputChannel = vscode.window.createOutputChannel('B2C Sandboxes');
  context.subscriptions.push(outputChannel);

  const logger = new OutputChannelLogger(outputChannel);
  const secretsStore = new SecretsStore(context.secrets);

  const getCredentials = async () => secretsStore.getCredentials();
  const getSettings = () => getExtensionSettings();

  const sdkProvider = new SdkSandboxProvider({
    getCredentials,
    getSettings,
    logger
  });

  const cliProvider = new CliSandboxProvider({
    getCredentials,
    getSettings,
    logger
  });

  const service = new FallbackSandboxProvider({
    sdkProvider,
    cliProvider,
    getSettings,
    logger
  });

  const dashboardViewProvider = new DashboardViewProvider({
    extensionUri: context.extensionUri,
    service,
    logger
  });

  const dashboardViewRegistration = vscode.window.registerWebviewViewProvider(
    'b2cSandboxes.dashboardView',
    dashboardViewProvider,
    {
      webviewOptions: {
        retainContextWhenHidden: true
      }
    }
  );

  const openDashboard = vscode.commands.registerCommand('b2cSandboxes.openDashboard', async () => {
    try {
      await vscode.commands.executeCommand('workbench.view.extension.b2cSandboxes');
      try {
        await vscode.commands.executeCommand('b2cSandboxes.dashboardView.focus');
      } catch {
        // Ignore when focus command is not available in host version.
      }
      await dashboardViewProvider.refresh();
    } catch (error) {
      await showError('Open dashboard failed', error);
    }
  });

  const configureConnection = vscode.commands.registerCommand('b2cSandboxes.configureConnection', async () => {
    const credentials = await promptForCredentials();
    if (!credentials) {
      return;
    }

    await secretsStore.setCredentials(credentials);
    logger.info('Connection updated in secure secret storage.');
    await vscode.window.showInformationMessage('B2C connection saved securely for this extension.');
  });

  const refresh = vscode.commands.registerCommand('b2cSandboxes.refresh', async () => {
    try {
      if (dashboardViewProvider.hasResolvedView()) {
        await dashboardViewProvider.refresh();
        return;
      }

      const rows = await service.list();
      await vscode.window.showInformationMessage(`Found ${rows.length} sandboxes.`);
    } catch (error) {
      await showError('Refresh failed', error);
    }
  });

  const start = vscode.commands.registerCommand('b2cSandboxes.start', async (sandboxId?: string) => {
    await runLifecycleOperation('start', sandboxId);
  });

  const stop = vscode.commands.registerCommand('b2cSandboxes.stop', async (sandboxId?: string) => {
    await runLifecycleOperation('stop', sandboxId);
  });

  const restart = vscode.commands.registerCommand('b2cSandboxes.restart', async (sandboxId?: string) => {
    await runLifecycleOperation('restart', sandboxId);
  });

  const create = vscode.commands.registerCommand('b2cSandboxes.create', async () => {
    const input = await promptForCreateInput(getSettings().defaultRealm);
    if (!input) {
      return;
    }

    const proceed = await vscode.window.showWarningMessage(
      'Creating an on-demand sandbox may consume credits and incur cost. Continue?',
      { modal: true },
      'Create'
    );

    if (proceed !== 'Create') {
      return;
    }

    try {
      await vscode.window.withProgress(
        {
          location: vscode.ProgressLocation.Notification,
          title: `Creating sandbox in realm ${input.realm}`,
          cancellable: false
        },
        async () => {
          await service.create({ ...input, wait: true });
        }
      );

      await vscode.window.showInformationMessage('Sandbox create request completed.');
      if (dashboardViewProvider.hasResolvedView()) {
        await dashboardViewProvider.refresh();
      }
    } catch (error) {
      await showError('Create sandbox failed', error);
    }
  });

  context.subscriptions.push(
    dashboardViewRegistration,
    openDashboard,
    configureConnection,
    refresh,
    start,
    stop,
    restart,
    create
  );

  async function runLifecycleOperation(operation: SandboxOperation, sandboxId?: string): Promise<void> {
    try {
      const selectedId = await resolveSandboxId(operation, sandboxId);
      if (!selectedId) {
        return;
      }

      await vscode.window.withProgress(
        {
          location: vscode.ProgressLocation.Notification,
          title: `${capitalize(operation)} sandbox ${selectedId}`,
          cancellable: false
        },
        async () => {
          if (operation === 'start') {
            await service.start(selectedId, { wait: true });
          } else if (operation === 'stop') {
            await service.stop(selectedId, { wait: true });
          } else {
            await service.restart(selectedId, { wait: true });
          }
        }
      );

      await vscode.window.showInformationMessage(`Sandbox ${selectedId} ${operation} completed.`);
      if (dashboardViewProvider.hasResolvedView()) {
        await dashboardViewProvider.refresh();
      }
    } catch (error) {
      await showError(`${capitalize(operation)} sandbox failed`, error);
    }
  }

  async function resolveSandboxId(operation: SandboxOperation, sandboxId?: string): Promise<string | undefined> {
    if (sandboxId && sandboxId.trim().length > 0) {
      return sandboxId;
    }

    const selected = await getSandboxQuickPick(service, operation);
    return selected?.id;
  }

  async function showError(title: string, error: unknown): Promise<void> {
    const message = error instanceof Error ? error.message : String(error);
    logger.error(`${title}: ${message}`);
    await vscode.window.showErrorMessage(`${title}: ${message}`);
  }
}

export function deactivate(): void {}

async function promptForCredentials(): Promise<{ clientId: string; clientSecret: string } | undefined> {
  const clientId = await vscode.window.showInputBox({
    title: 'Configure B2C Connection',
    prompt: 'Enter Account Manager client ID',
    ignoreFocusOut: true,
    validateInput: (value) => (value.trim().length === 0 ? 'Client ID is required.' : undefined)
  });

  if (!clientId) {
    return undefined;
  }

  const clientSecret = await vscode.window.showInputBox({
    title: 'Configure B2C Connection',
    prompt: 'Enter Account Manager client secret',
    password: true,
    ignoreFocusOut: true,
    validateInput: (value) => (value.trim().length === 0 ? 'Client secret is required.' : undefined)
  });

  if (!clientSecret) {
    return undefined;
  }

  return {
    clientId: clientId.trim(),
    clientSecret
  };
}

async function promptForCreateInput(defaultRealm: string | undefined): Promise<CreateSandboxInput | undefined> {
  const realm = await vscode.window.showInputBox({
    title: 'Create Sandbox',
    prompt: 'Realm (4 characters)',
    value: defaultRealm ?? '',
    ignoreFocusOut: true,
    validateInput: (value) => {
      const trimmed = value.trim().toLowerCase();
      if (trimmed.length !== 4) {
        return 'Realm must be exactly 4 characters.';
      }
      return undefined;
    }
  });

  if (!realm) {
    return undefined;
  }

  const ttlValue = await vscode.window.showInputBox({
    title: 'Create Sandbox',
    prompt: 'TTL hours (optional, 0 = infinite)',
    placeHolder: '24',
    ignoreFocusOut: true,
    validateInput: (value) => {
      const trimmed = value.trim();
      if (trimmed.length === 0) {
        return undefined;
      }
      const parsed = Number.parseInt(trimmed, 10);
      if (Number.isNaN(parsed)) {
        return 'TTL must be a valid integer.';
      }
      if (parsed < 0) {
        return 'TTL cannot be negative.';
      }
      return undefined;
    }
  });

  const ttl = ttlValue && ttlValue.trim().length > 0 ? Number.parseInt(ttlValue.trim(), 10) : undefined;

  const profile = await vscode.window.showQuickPick(
    [
      { label: 'Default (medium)', value: undefined },
      { label: 'medium', value: 'medium' as const },
      { label: 'large', value: 'large' as const },
      { label: 'xlarge', value: 'xlarge' as const },
      { label: 'xxlarge', value: 'xxlarge' as const }
    ],
    {
      title: 'Create Sandbox',
      placeHolder: 'Choose resource profile (optional)',
      ignoreFocusOut: true
    }
  );

  if (!profile) {
    return undefined;
  }

  return {
    realm: realm.trim().toLowerCase(),
    ttl,
    profile: profile.value,
    wait: true
  };
}

function capitalize(value: string): string {
  if (value.length === 0) {
    return value;
  }

  return value[0].toUpperCase() + value.slice(1);
}
