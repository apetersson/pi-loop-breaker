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
const userMessages: Array<{ content: string; deliverAs?: string }> = [];
let shutdownCount = 0;

const pi = {
  on(event: string, handler: AnyHandler) {
    handlers[event] = handlers[event] || [];
    handlers[event].push(handler);
  },
  sendUserMessage(content: string, options?: { deliverAs?: string }) {
    userMessages.push({ content, deliverAs: options?.deliverAs });
  }
};

process.env.RESEARCH_RPC_REPEAT_TOOL_FAIL_THRESHOLD = '3';
process.env.RESEARCH_RPC_REPEAT_TOOL_SUCCESS_THRESHOLD = '10';
process.env.RESEARCH_RPC_REPEAT_TOOL_WARN_ONLY_THRESHOLD = '2';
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
assert(notifications.length === 0, 'does not warn before warning threshold');
assert(userMessages.length === 0, 'does not inject warning before warning threshold');

await toolResult(
  {
    isError: true,
    toolName: 'bash',
    input: { command: 'curl x' },
    content: [{ type: 'text', text: 'timeout\ntrace' }]
  },
  ctx
);

assert(shutdownCount === 0, 'does not shutdown at warning threshold');
assert(notifications.length === 1, 'sends user notification once');
assert(notifications[0].includes('Potential tool loop detected'), 'warns about potential loop');
assert(userMessages.length === 1, 'injects one steer warning message');
assert(userMessages[0].deliverAs === 'steer', 'warning uses steer delivery');
assert(userMessages[0].content.includes('next 1'), 'warning includes remaining command count');

await toolResult(
  {
    isError: true,
    toolName: 'bash',
    input: { command: 'curl x' },
    content: [{ type: 'text', text: 'timeout\ntrace' }]
  },
  ctx
);

assert(shutdownCount === 1, 'calls shutdown at failure threshold');

blocked = await toolCall({}, ctx);
assert(Boolean(blocked?.block), 'blocks tool_call after engagement');

const handlers2: Record<string, AnyHandler[]> = {};
const notifications2: string[] = [];
const userMessages2: Array<{ content: string; deliverAs?: string }> = [];
let shutdownCount2 = 0;

const pi2 = {
  on(event: string, handler: AnyHandler) {
    handlers2[event] = handlers2[event] || [];
    handlers2[event].push(handler);
  },
  sendUserMessage(content: string, options?: { deliverAs?: string }) {
    userMessages2.push({ content, deliverAs: options?.deliverAs });
  }
};

process.env.RESEARCH_RPC_REPEAT_TOOL_FAIL_THRESHOLD = '99';
process.env.RESEARCH_RPC_REPEAT_TOOL_SUCCESS_THRESHOLD = '3';
process.env.RESEARCH_RPC_REPEAT_TOOL_WARN_ONLY_THRESHOLD = '2';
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
assert(shutdownCount2 === 0, 'does not shutdown at success warning threshold');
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
  userMessages2.some((m) => m.content.includes('Potential tool loop detected')),
  'injects warning before or at success-threshold engagement'
);
assert(
  notifications2.some((m) => m.includes('repeated successful tool command')),
  'notifies on success-threshold engagement'
);

console.log(`\nResults: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
