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
  const warnOnlyThreshold = Number.parseInt(
    process.env.RESEARCH_RPC_REPEAT_TOOL_WARN_ONLY_THRESHOLD || '3',
    10
  );
  const state = new LoopBreakerState(failureThreshold, successThreshold, warnOnlyThreshold);

  if (!state.isEnabled()) {
    return;
  }

  const emitWarning = (message: string, ctx: Parameters<Parameters<ExtensionAPI['on']>[1]>[1]) => {
    console.warn(`[loop-breaker] ${message}`);
    if (ctx.hasUI) {
      ctx.ui.notify(message, 'warning');
    }
    try {
      pi.sendUserMessage(message, { deliverAs: 'steer' });
    } catch (error) {
      console.warn(
        `[loop-breaker] Failed to inject warning into stream: ${
          error instanceof Error ? error.message : String(error)
        }`
      );
    }
  };

  pi.on('tool_result', async (event, ctx) => {
    if (state.isEngaged()) {
      return;
    }

    if (!event.isError) {
      const update = state.recordSuccess({
        toolName: event.toolName,
        input: event.input
      });
      if (update.warnNow) {
        const remaining = update.remainingBeforeEngage;
        const warning =
          remaining !== null
            ? `[Warning] Potential tool loop detected. Stop for a second and try something else or the next ${remaining} will terminate this run.`
            : `[Warning] Potential tool loop detected. Stop for a second and try something else.`;
        emitWarning(warning, ctx);
      }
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

    if (update.warnNow) {
      const remaining = update.remainingBeforeEngage;
      const warning =
        remaining !== null
          ? `[Warning] Potential tool loop detected. Stop for a second and try something else or the next ${remaining} will terminate this run.`
          : `[Warning] Potential tool loop detected. Stop for a second and try something else.`;
      emitWarning(warning, ctx);
    }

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
