import { SandboxError } from './errors';

export interface PollResult {
  done: boolean;
  success?: boolean;
  message?: string;
}

export interface WaitOptions {
  timeoutMs: number;
  intervalMs: number;
  timeoutMessage: string;
}

const sleep = async (ms: number): Promise<void> => {
  await new Promise<void>((resolve) => {
    setTimeout(resolve, ms);
  });
};

export class OperationTracker {
  public async waitFor(
    poll: () => Promise<PollResult>,
    options: WaitOptions
  ): Promise<void> {
    const started = Date.now();

    while (true) {
      const result = await poll();
      if (result.done) {
        if (result.success === false) {
          throw new SandboxError(result.message ?? 'Sandbox operation failed.', {
            provider: 'sdk',
            kind: 'api',
            fallbackAllowed: false
          });
        }
        return;
      }

      if (Date.now() - started > options.timeoutMs) {
        throw new SandboxError(options.timeoutMessage, {
          provider: 'sdk',
          kind: 'timeout',
          fallbackAllowed: false
        });
      }

      await sleep(options.intervalMs);
    }
  }
}
