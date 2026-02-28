import type { ExtensionAPI } from '@mariozechner/pi-coding-agent';
import { LoopBreakerState } from './loop-breaker-core.ts';

export default function loopBreakerExtension(pi: ExtensionAPI) {
  const failureThreshold = Number.parseInt(
    process.env.RESEARCH_RPC_REPEAT_TOOL_FAIL_THRESHOLD || '4',
    10
  );
  const successThreshold = Number.parseInt(
    process.env.RESEARCH_RPC_REPEAT_TOOL_SUCCESS_THRESHOLD || '10',
    10
  );
  const state = new LoopBreakerState(failureThreshold, successThreshold);

  if (!state.isEnabled()) {
    return;
  }

  pi.on('tool_result', async (event, ctx) => {
    if (state.isEngaged()) {
      return;
    }

    if (!event.isError) {
      const update = state.recordSuccess({
        toolName: event.toolName,
        input: event.input
      });
      if (!update.engagedNow) {
        return;
      }
      const reason =
        `Loop breaker engaged: repeated successful tool command ` +
        `(${update.count}x >= ${successThreshold}): ${update.toolSignature}`;
      console.error(`[loop-breaker] ${reason}`);
      if (ctx.hasUI) {
        ctx.ui.notify(reason, 'error');
      }
      ctx.shutdown();
      return;
    }

    const update = state.recordFailure({
      toolName: event.toolName,
      input: event.input,
      content: event.content
    });

    if (!update.engagedNow) {
      return;
    }

    const reason =
      `Loop breaker engaged: repeated failing tool command ` +
      `(${update.count}x >= ${failureThreshold}): ${update.toolSignature}`;

    console.error(`[loop-breaker] ${reason}`);

    if (ctx.hasUI) {
      ctx.ui.notify(reason, 'error');
    }

    // Stop as soon as pi reaches idle (end of current command/turn in RPC mode).
    ctx.shutdown();
  });

  // Once engaged, block any further tool calls while shutdown is pending.
  pi.on('tool_call', async () => {
    if (!state.isEngaged()) {
      return;
    }

    return {
      block: true,
      reason: 'Loop breaker engaged due to repeated tool command loop'
    };
  });
}
