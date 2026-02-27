# B2C Sandboxes VS Code Extension

Internal VS Code extension for Salesforce B2C Commerce on-demand sandbox lifecycle management.

## Features

- Activity Bar dashboard view for sandbox lifecycle operations
- List sandboxes with filter controls (realm/state/search)
- Start/stop/restart operations with wait-by-default behavior
- Guided sandbox create flow (realm + optional TTL/profile)
- Secure connection setup using VS Code `SecretStorage`
- SDK-first execution via `@salesforce/b2c-tooling-sdk`
- Automatic fallback to `b2c` CLI for technical/auth SDK failures

## Commands

- `B2C Sandboxes: Open Dashboard` (reveals the Activity Bar dashboard view)
- `B2C Sandboxes: Configure Connection`
- `B2C Sandboxes: Refresh`
- `B2C Sandboxes: Start Sandbox`
- `B2C Sandboxes: Stop Sandbox`
- `B2C Sandboxes: Restart Sandbox`
- `B2C Sandboxes: Create Sandbox`

## Configuration

- `b2cSandboxes.pollIntervalSeconds` (default `10`)
- `b2cSandboxes.operationTimeoutSeconds` (default `600`)
- `b2cSandboxes.sandboxApiHost` (default `admin.dx.commercecloud.salesforce.com`)
- `b2cSandboxes.accountManagerHost` (default `account.demandware.com`)
- `b2cSandboxes.defaultRealm` (optional)
- `b2cSandboxes.useCliFallback` (default `true`)

## Development

```bash
npm install
npm run compile
npm test
```

Package for internal distribution:

```bash
npx @vscode/vsce package
```
