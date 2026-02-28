import {
  LoopBreakerState,
  getToolSignature,
  getErrorSignature
} from '../extensions/loop-breaker-core.ts';

let passed = 0;
let failed = 0;

function assert(condition: boolean, message: string) {
  if (condition) {
    passed += 1;
    console.log(`  ✓ ${message}`);
  } else {
    failed += 1;
    console.error(`  ✗ ${message}`);
  }
}

function section(name: string) {
  console.log(`\n-- ${name} --`);
}

section('Signature helpers');
assert(getToolSignature('bash', { command: 'echo hi' }) === 'bash:echo hi', 'bash signature uses command');
assert(getToolSignature('read', { path: '/tmp/a' }).startsWith('read:'), 'non-bash signature serializes input');
assert(getErrorSignature([{ type: 'text', text: 'boom\nstack' }]) === 'boom', 'error signature uses first line');
assert(getErrorSignature([]) === 'tool_error', 'empty content fallback');

section('State transitions');
{
  const state = new LoopBreakerState(3, 10, 2);
  assert(state.isEnabled(), 'state enabled for threshold > 0');

  let update = state.recordFailure({
    toolName: 'bash',
    input: { command: 'curl x' },
    content: [{ type: 'text', text: 'timeout\ntrace' }]
  });
  assert(!update.engagedNow && update.count === 1, 'first failure does not engage');
  assert(!update.warnNow, 'first failure does not warn');

  update = state.recordFailure({
    toolName: 'bash',
    input: { command: 'curl x' },
    content: [{ type: 'text', text: 'timeout\ntrace' }]
  });
  assert(!update.engagedNow && update.count === 2, 'second matching failure increments count');
  assert(update.warnNow, 'warn threshold emits warning before engagement');

  update = state.recordFailure({
    toolName: 'bash',
    input: { command: 'curl x' },
    content: [{ type: 'text', text: 'timeout\ntrace' }]
  });
  assert(update.engagedNow && state.isEngaged(), 'threshold match engages breaker');
  assert(update.mode === 'failure', 'engages in failure mode');

  state.recordSuccess({ toolName: 'bash', input: { command: 'echo ok' } });
  assert(state.isEngaged(), 'engaged flag stays true once tripped');
}

section('Counter reset on changed signature');
{
  const state = new LoopBreakerState(3, 10, 2);

  state.recordFailure({
    toolName: 'bash',
    input: { command: 'curl x' },
    content: [{ type: 'text', text: 'timeout' }]
  });

  const update = state.recordFailure({
    toolName: 'bash',
    input: { command: 'curl x' },
    content: [{ type: 'text', text: 'permission denied' }]
  });

  assert(!update.engagedNow && update.count === 1, 'different error resets repeated count');
}

section('Success threshold engages breaker');
{
  const state = new LoopBreakerState(4, 3, 2);

  let update = state.recordSuccess({ toolName: 'bash', input: { command: 'echo TEST' } });
  assert(!update.engagedNow && update.count === 1, 'first success does not engage');
  assert(!update.warnNow, 'first success does not warn');

  update = state.recordSuccess({ toolName: 'bash', input: { command: 'echo TEST' } });
  assert(!update.engagedNow && update.count === 2, 'second matching success increments count');
  assert(update.warnNow, 'warn threshold emits warning for repeated success');

  update = state.recordSuccess({ toolName: 'bash', input: { command: 'echo TEST' } });
  assert(update.engagedNow, 'success threshold engages breaker');
  assert(update.mode === 'success', 'engages in success mode');
}

console.log(`\nResults: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
