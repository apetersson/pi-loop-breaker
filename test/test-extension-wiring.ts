import loopBreakerExtension from '../extensions/index.ts';

type AnyHandler = (event: any, ctx: any) => Promise<any> | any;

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

const handlers: Record<string, AnyHandler[]> = {};
const notifications: string[] = [];
let shutdownCount = 0;

const pi = {
  on(event: string, handler: AnyHandler) {
    handlers[event] = handlers[event] || [];
    handlers[event].push(handler);
  }
};

process.env.RESEARCH_RPC_REPEAT_TOOL_FAIL_THRESHOLD = '2';
process.env.RESEARCH_RPC_REPEAT_TOOL_SUCCESS_THRESHOLD = '10';
loopBreakerExtension(pi as any);

assert(Array.isArray(handlers.tool_result) && handlers.tool_result.length > 0, 'registers tool_result handler');
assert(Array.isArray(handlers.tool_call) && handlers.tool_call.length > 0, 'registers tool_call handler');

const ctx = {
  hasUI: true,
  ui: {
    notify(message: string) {
      notifications.push(message);
    }
  },
  shutdown() {
    shutdownCount += 1;
  }
};

const toolResult = handlers.tool_result[0];
const toolCall = handlers.tool_call[0];

await toolResult(
  {
    isError: true,
    toolName: 'bash',
    input: { command: 'curl x' },
    content: [{ type: 'text', text: 'timeout\ntrace' }]
  },
  ctx
);

let blocked = await toolCall({}, ctx);
assert(blocked === undefined, 'does not block before threshold');

await toolResult(
  {
    isError: true,
    toolName: 'bash',
    input: { command: 'curl x' },
    content: [{ type: 'text', text: 'timeout\ntrace' }]
  },
  ctx
);

assert(shutdownCount === 1, 'calls shutdown at threshold');
assert(notifications.length === 1, 'sends user notification once');

blocked = await toolCall({}, ctx);
assert(Boolean(blocked?.block), 'blocks tool_call after engagement');

const handlers2: Record<string, AnyHandler[]> = {};
const notifications2: string[] = [];
let shutdownCount2 = 0;

const pi2 = {
  on(event: string, handler: AnyHandler) {
    handlers2[event] = handlers2[event] || [];
    handlers2[event].push(handler);
  }
};

process.env.RESEARCH_RPC_REPEAT_TOOL_FAIL_THRESHOLD = '99';
process.env.RESEARCH_RPC_REPEAT_TOOL_SUCCESS_THRESHOLD = '3';
loopBreakerExtension(pi2 as any);

const ctx2 = {
  hasUI: true,
  ui: {
    notify(message: string) {
      notifications2.push(message);
    }
  },
  shutdown() {
    shutdownCount2 += 1;
  }
};

const successToolResult = handlers2.tool_result[0];

await successToolResult(
  {
    isError: false,
    toolName: 'bash',
    input: { command: 'echo TEST' },
    content: [{ type: 'text', text: 'TEST' }]
  },
  ctx2
);
await successToolResult(
  {
    isError: false,
    toolName: 'bash',
    input: { command: 'echo TEST' },
    content: [{ type: 'text', text: 'TEST' }]
  },
  ctx2
);
await successToolResult(
  {
    isError: false,
    toolName: 'bash',
    input: { command: 'echo TEST' },
    content: [{ type: 'text', text: 'TEST' }]
  },
  ctx2
);

assert(shutdownCount2 === 1, 'calls shutdown at success threshold');
assert(
  notifications2.some((m) => m.includes('repeated successful tool command')),
  'notifies on success-threshold engagement'
);

console.log(`\nResults: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
