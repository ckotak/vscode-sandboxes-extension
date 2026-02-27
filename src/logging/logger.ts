import * as vscode from 'vscode';

export interface Logger {
  info(message: string): void;
  warn(message: string): void;
  error(message: string): void;
}

export class OutputChannelLogger implements Logger {
  public constructor(private readonly outputChannel: vscode.OutputChannel) {}

  public info(message: string): void {
    this.outputChannel.appendLine(`[INFO] ${message}`);
  }

  public warn(message: string): void {
    this.outputChannel.appendLine(`[WARN] ${message}`);
  }

  public error(message: string): void {
    this.outputChannel.appendLine(`[ERROR] ${message}`);
  }
}
