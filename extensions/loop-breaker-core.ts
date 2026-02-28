export type ToolResultContentItem = {
  type?: string;
  text?: string;
};

export type FailureSample = {
  toolName: string;
  input: unknown;
  content: unknown;
};

export type SuccessSample = {
  toolName: string;
  input: unknown;
};

export type LoopBreakerUpdate =
  | {
      engagedNow: false;
      mode: 'none';
      toolSignature: string;
      count: number;
    }
  | {
      engagedNow: true;
      mode: 'failure' | 'success';
      toolSignature: string;
      count: number;
    };

export function getToolSignature(toolName: string, input: unknown): string {
  if (toolName === 'bash' && input && typeof input === 'object') {
    const command =
      typeof (input as { command?: unknown }).command === 'string'
        ? (input as { command: string }).command.trim()
        : '';
    if (command.length > 0) {
      return `${toolName}:${command}`;
    }
  }

  try {
    return `${toolName}:${JSON.stringify(input ?? {})}`;
  } catch {
    return `${toolName}:<unserializable>`;
  }
}

export function getErrorSignature(content: unknown): string {
  if (!Array.isArray(content) || content.length === 0) {
    return 'tool_error';
  }
  const first = content[0] as ToolResultContentItem;
  const text = typeof first?.text === 'string' ? first.text : '';
  const firstLine = text.split('\n')[0]?.trim();
  return firstLine && firstLine.length > 0 ? firstLine : 'tool_error';
}

export class LoopBreakerState {
  private readonly failureThreshold: number;
  private readonly successThreshold: number;
  private lastFailureSignature: string | null = null;
  private repeatedFailureCount = 0;
  private lastSuccessSignature: string | null = null;
  private repeatedSuccessCount = 0;
  private engaged = false;

  constructor(failureThreshold: number, successThreshold: number) {
    this.failureThreshold = failureThreshold;
    this.successThreshold = successThreshold;
  }

  isEnabled(): boolean {
    return (
      (Number.isFinite(this.failureThreshold) && this.failureThreshold > 0) ||
      (Number.isFinite(this.successThreshold) && this.successThreshold > 0)
    );
  }

  isEngaged(): boolean {
    return this.engaged;
  }

  recordSuccess(sample: SuccessSample): LoopBreakerUpdate {
    const toolSignature = getToolSignature(sample.toolName, sample.input);
    if (toolSignature === this.lastSuccessSignature) {
      this.repeatedSuccessCount += 1;
    } else {
      this.lastSuccessSignature = toolSignature;
      this.repeatedSuccessCount = 1;
    }

    this.lastFailureSignature = null;
    this.repeatedFailureCount = 0;

    if (
      !this.engaged &&
      Number.isFinite(this.successThreshold) &&
      this.successThreshold > 0 &&
      this.repeatedSuccessCount >= this.successThreshold
    ) {
      this.engaged = true;
      return {
        engagedNow: true,
        mode: 'success',
        toolSignature,
        count: this.repeatedSuccessCount
      };
    }

    return {
      engagedNow: false,
      mode: 'none',
      toolSignature,
      count: this.repeatedSuccessCount
    };
  }

  recordFailure(sample: FailureSample): LoopBreakerUpdate {
    const toolSignature = getToolSignature(sample.toolName, sample.input);
    const errorSignature = getErrorSignature(sample.content);
    const combinedSignature = `${toolSignature}::${errorSignature}`;

    this.lastSuccessSignature = null;
    this.repeatedSuccessCount = 0;

    if (combinedSignature === this.lastFailureSignature) {
      this.repeatedFailureCount += 1;
    } else {
      this.lastFailureSignature = combinedSignature;
      this.repeatedFailureCount = 1;
    }

    if (
      !this.engaged &&
      Number.isFinite(this.failureThreshold) &&
      this.failureThreshold > 0 &&
      this.repeatedFailureCount >= this.failureThreshold
    ) {
      this.engaged = true;
      return {
        engagedNow: true,
        mode: 'failure',
        toolSignature,
        count: this.repeatedFailureCount
      };
    }

    return {
      engagedNow: false,
      mode: 'none',
      toolSignature,
      count: this.repeatedFailureCount
    };
  }
}
