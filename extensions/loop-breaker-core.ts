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
      warnNow: boolean;
      mode: 'none';
      toolSignature: string;
      count: number;
      remainingBeforeEngage: number | null;
    }
  | {
      engagedNow: true;
      warnNow: false;
      mode: 'failure' | 'success';
      toolSignature: string;
      count: number;
      remainingBeforeEngage: 0;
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
  private readonly warnOnlyThreshold: number;
  private lastFailureSignature: string | null = null;
  private repeatedFailureCount = 0;
  private lastWarnedFailureSignature: string | null = null;
  private lastSuccessSignature: string | null = null;
  private repeatedSuccessCount = 0;
  private lastWarnedSuccessSignature: string | null = null;
  private engaged = false;

  constructor(failureThreshold: number, successThreshold: number, warnOnlyThreshold: number) {
    this.failureThreshold = failureThreshold;
    this.successThreshold = successThreshold;
    this.warnOnlyThreshold = warnOnlyThreshold;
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
      this.lastWarnedSuccessSignature = null;
    }

    this.lastFailureSignature = null;
    this.repeatedFailureCount = 0;
    this.lastWarnedFailureSignature = null;

    if (
      !this.engaged &&
      Number.isFinite(this.successThreshold) &&
      this.successThreshold > 0 &&
      this.repeatedSuccessCount >= this.successThreshold
    ) {
      this.engaged = true;
      return {
        engagedNow: true,
        warnNow: false,
        mode: 'success',
        toolSignature,
        count: this.repeatedSuccessCount,
        remainingBeforeEngage: 0
      };
    }

    const shouldWarn =
      !this.engaged &&
      Number.isFinite(this.warnOnlyThreshold) &&
      this.warnOnlyThreshold > 0 &&
      this.repeatedSuccessCount >= this.warnOnlyThreshold &&
      this.lastWarnedSuccessSignature !== toolSignature &&
      (!Number.isFinite(this.successThreshold) ||
        this.successThreshold <= 0 ||
        this.repeatedSuccessCount < this.successThreshold);
    if (shouldWarn) {
      this.lastWarnedSuccessSignature = toolSignature;
    }

    const remainingBeforeEngage =
      Number.isFinite(this.successThreshold) && this.successThreshold > 0
        ? Math.max(this.successThreshold - this.repeatedSuccessCount, 0)
        : null;

    return {
      engagedNow: false,
      warnNow: shouldWarn,
      mode: 'none',
      toolSignature,
      count: this.repeatedSuccessCount,
      remainingBeforeEngage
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
      this.lastWarnedFailureSignature = null;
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
        warnNow: false,
        mode: 'failure',
        toolSignature,
        count: this.repeatedFailureCount,
        remainingBeforeEngage: 0
      };
    }

    const shouldWarn =
      !this.engaged &&
      Number.isFinite(this.warnOnlyThreshold) &&
      this.warnOnlyThreshold > 0 &&
      this.repeatedFailureCount >= this.warnOnlyThreshold &&
      this.lastWarnedFailureSignature !== combinedSignature &&
      (!Number.isFinite(this.failureThreshold) ||
        this.failureThreshold <= 0 ||
        this.repeatedFailureCount < this.failureThreshold);
    if (shouldWarn) {
      this.lastWarnedFailureSignature = combinedSignature;
    }

    const remainingBeforeEngage =
      Number.isFinite(this.failureThreshold) && this.failureThreshold > 0
        ? Math.max(this.failureThreshold - this.repeatedFailureCount, 0)
        : null;

    return {
      engagedNow: false,
      warnNow: shouldWarn,
      mode: 'none',
      toolSignature,
      count: this.repeatedFailureCount,
      remainingBeforeEngage
    };
  }
}
