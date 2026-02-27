import * as vscode from 'vscode';
import type { Credentials } from '../domain/types';

const CLIENT_ID_KEY = 'b2cSandboxes.clientId';
const CLIENT_SECRET_KEY = 'b2cSandboxes.clientSecret';

export class SecretsStore {
  public constructor(private readonly secretStorage: vscode.SecretStorage) {}

  public async getCredentials(): Promise<Credentials | undefined> {
    const [clientId, clientSecret] = await Promise.all([
      this.secretStorage.get(CLIENT_ID_KEY),
      this.secretStorage.get(CLIENT_SECRET_KEY)
    ]);

    if (!clientId || !clientSecret) {
      return undefined;
    }

    return { clientId, clientSecret };
  }

  public async setCredentials(credentials: Credentials): Promise<void> {
    await Promise.all([
      this.secretStorage.store(CLIENT_ID_KEY, credentials.clientId.trim()),
      this.secretStorage.store(CLIENT_SECRET_KEY, credentials.clientSecret)
    ]);
  }

  public async clearCredentials(): Promise<void> {
    await Promise.all([
      this.secretStorage.delete(CLIENT_ID_KEY),
      this.secretStorage.delete(CLIENT_SECRET_KEY)
    ]);
  }
}
