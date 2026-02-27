import * as vscode from 'vscode';
import type { SandboxService } from '../domain/sandboxService';
import type { SandboxRecord } from '../domain/types';
import type { Logger } from '../logging/logger';
import type {
  DashboardCreateMessage,
  DashboardIncomingMessage,
  DashboardLifecycleMessage,
  DashboardResponseMessage
} from './messages';

export interface DashboardViewProviderDependencies {
  extensionUri: vscode.Uri;
  service: SandboxService;
  logger: Logger;
}

export class DashboardViewProvider implements vscode.WebviewViewProvider {
  private webviewView: vscode.WebviewView | undefined;
  private pendingRefresh = false;

  public constructor(private readonly deps: DashboardViewProviderDependencies) {}

  public hasResolvedView(): boolean {
    return this.webviewView !== undefined;
  }

  public async refresh(): Promise<void> {
    if (!this.webviewView) {
      this.pendingRefresh = true;
      return;
    }

    const rows = await this.deps.service.list();
    this.postResponse({
      type: 'dashboard/response',
      requestId: `refresh-${Date.now()}`,
      status: 'success',
      operation: 'refresh',
      rows
    });
  }

  public resolveWebviewView(webviewView: vscode.WebviewView): void {
    this.webviewView = webviewView;

    webviewView.webview.options = {
      enableScripts: true,
      localResourceRoots: [vscode.Uri.joinPath(this.deps.extensionUri, 'media')]
    };

    webviewView.webview.html = this.getHtml(webviewView.webview);

    webviewView.webview.onDidReceiveMessage(async (message: DashboardIncomingMessage) => {
      await this.handleMessage(message);
    });

    webviewView.onDidDispose(() => {
      this.webviewView = undefined;
    });

    if (this.pendingRefresh) {
      this.pendingRefresh = false;
      void this.refresh().catch((error) => {
        const message = error instanceof Error ? error.message : String(error);
        this.deps.logger.error(`Dashboard refresh failed: ${message}`);
      });
    }
  }

  private async handleMessage(message: DashboardIncomingMessage): Promise<void> {
    if (!message?.requestId || !message?.type) {
      return;
    }

    try {
      switch (message.type) {
        case 'dashboard/init':
        case 'dashboard/refresh': {
          const rows = await this.deps.service.list();
          this.postResponse({
            type: 'dashboard/response',
            requestId: message.requestId,
            status: 'success',
            operation: 'refresh',
            rows
          });
          return;
        }
        case 'sandbox/start':
        case 'sandbox/stop':
        case 'sandbox/restart': {
          await this.handleLifecycle(message);
          return;
        }
        case 'sandbox/create': {
          await this.handleCreate(message);
          return;
        }
        default:
          return;
      }
    } catch (error) {
      const messageText = error instanceof Error ? error.message : String(error);
      this.deps.logger.error(`Dashboard action failed: ${messageText}`);
      this.postResponse({
        type: 'dashboard/response',
        requestId: message.requestId,
        status: 'error',
        error: messageText
      });
    }
  }

  private async handleLifecycle(message: DashboardLifecycleMessage): Promise<void> {
    const operation = message.type.replace('sandbox/', '') as 'start' | 'stop' | 'restart';

    await vscode.window.withProgress(
      {
        location: vscode.ProgressLocation.Notification,
        title: `Sandbox ${operation}: ${message.sandboxId}`,
        cancellable: false
      },
      async () => {
        if (operation === 'start') {
          await this.deps.service.start(message.sandboxId, { wait: true });
        } else if (operation === 'stop') {
          await this.deps.service.stop(message.sandboxId, { wait: true });
        } else {
          await this.deps.service.restart(message.sandboxId, { wait: true });
        }
      }
    );

    const rows = await this.deps.service.list();
    this.postResponse({
      type: 'dashboard/response',
      requestId: message.requestId,
      status: 'success',
      operation,
      rows
    });
  }

  private async handleCreate(message: DashboardCreateMessage): Promise<void> {
    const proceed = await vscode.window.showWarningMessage(
      'Creating an on-demand sandbox may consume credits and incur cost. Continue?',
      { modal: true },
      'Create'
    );

    if (proceed !== 'Create') {
      this.postResponse({
        type: 'dashboard/response',
        requestId: message.requestId,
        status: 'error',
        error: 'Create cancelled by user.'
      });
      return;
    }

    await vscode.window.withProgress(
      {
        location: vscode.ProgressLocation.Notification,
        title: `Creating sandbox in realm ${message.payload.realm}`,
        cancellable: false
      },
      async () => {
        await this.deps.service.create({ ...message.payload, wait: true });
      }
    );

    const rows = await this.deps.service.list();
    this.postResponse({
      type: 'dashboard/response',
      requestId: message.requestId,
      status: 'success',
      operation: 'create',
      rows
    });
  }

  private postResponse(message: DashboardResponseMessage): void {
    if (!this.webviewView) {
      return;
    }
    this.webviewView.webview.postMessage(message);
  }

  private getHtml(webview: vscode.Webview): string {
    const scriptUri = webview.asWebviewUri(vscode.Uri.joinPath(this.deps.extensionUri, 'media', 'dashboard.js'));
    const styleUri = webview.asWebviewUri(vscode.Uri.joinPath(this.deps.extensionUri, 'media', 'dashboard.css'));
    const nonce = createNonce();

    return `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${webview.cspSource}; script-src 'nonce-${nonce}';" />
    <link rel="stylesheet" href="${styleUri}" />
    <title>B2C Sandboxes</title>
  </head>
  <body>
    <main class="app">
      <section class="header">
        <h1>B2C Sandbox Lifecycle</h1>
        <p>Manage on-demand sandbox list/start/stop/create/restart from one view.</p>
      </section>

      <section id="banner" class="banner" aria-live="polite"></section>

      <section class="toolbar">
        <div class="filters">
          <input id="filterRealm" type="text" placeholder="Filter realm" />
          <select id="filterState">
            <option value="">All states</option>
            <option value="started">started</option>
            <option value="stopped">stopped</option>
            <option value="creating">creating</option>
            <option value="starting">starting</option>
            <option value="stopping">stopping</option>
            <option value="failed">failed</option>
          </select>
          <input id="filterQuery" type="text" placeholder="Search id/hostname" />
        </div>
        <div class="actions">
          <button id="refreshButton" type="button">Refresh</button>
          <button id="openCreateButton" type="button" class="primary">Create Sandbox</button>
        </div>
      </section>

      <section class="tableWrap">
        <table>
          <thead>
            <tr>
              <th>Realm</th>
              <th>Instance</th>
              <th>State</th>
              <th>Profile</th>
              <th>Created</th>
              <th>EOL</th>
              <th>ID</th>
              <th>Hostname</th>
              <th>Created By</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody id="sandboxTableBody"></tbody>
        </table>
      </section>

      <dialog id="createDialog">
        <form id="createForm" method="dialog">
          <h2>Create Sandbox</h2>
          <label>
            Realm
            <input id="createRealm" name="realm" type="text" maxlength="4" required />
          </label>
          <label>
            TTL (hours, optional)
            <input id="createTtl" name="ttl" type="number" min="0" placeholder="24" />
          </label>
          <label>
            Profile (optional)
            <select id="createProfile" name="profile">
              <option value="">Default (medium)</option>
              <option value="medium">medium</option>
              <option value="large">large</option>
              <option value="xlarge">xlarge</option>
              <option value="xxlarge">xxlarge</option>
            </select>
          </label>
          <menu>
            <button id="cancelCreateButton" value="cancel" type="button">Cancel</button>
            <button value="default" type="submit" class="primary">Create</button>
          </menu>
        </form>
      </dialog>
    </main>
    <script nonce="${nonce}" src="${scriptUri}"></script>
  </body>
</html>`;
  }
}

function createNonce(): string {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  let nonce = '';
  for (let index = 0; index < 32; index += 1) {
    nonce += alphabet.charAt(Math.floor(Math.random() * alphabet.length));
  }
  return nonce;
}

export async function getSandboxQuickPick(
  service: SandboxService,
  operation: 'start' | 'stop' | 'restart'
): Promise<SandboxRecord | undefined> {
  const rows = await service.list();
  if (rows.length === 0) {
    await vscode.window.showInformationMessage('No sandboxes were found.');
    return undefined;
  }

  const pick = await vscode.window.showQuickPick(
    rows.map((row) => ({
      label: row.id,
      description: `${row.realm ?? '-'} / ${row.instance ?? '-'} / ${row.state ?? '-'}`,
      detail: row.hostname,
      row
    })),
    {
      title: `Select sandbox to ${operation}`,
      matchOnDescription: true,
      matchOnDetail: true
    }
  );

  return pick?.row;
}
