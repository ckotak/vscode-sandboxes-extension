import { describe, expect, it } from 'vitest';
import { OperationTracker } from '../src/domain/operationTracker';
import { SandboxError } from '../src/domain/errors';

describe('OperationTracker', () => {
  it('resolves when poll eventually completes with success', async () => {
    const tracker = new OperationTracker();
    let counter = 0;

    await tracker.waitFor(
      async () => {
        counter += 1;
        return {
          done: counter >= 3,
          success: true
        };
      },
      {
        timeoutMs: 300,
        intervalMs: 5,
        timeoutMessage: 'timeout'
      }
    );

    expect(counter).toBeGreaterThanOrEqual(3);
  });

  it('throws timeout error when poll never completes', async () => {
    const tracker = new OperationTracker();

    await expect(
      tracker.waitFor(
        async () => ({ done: false }),
        {
          timeoutMs: 20,
          intervalMs: 5,
          timeoutMessage: 'timed out'
        }
      )
    ).rejects.toBeInstanceOf(SandboxError);
  });
});
