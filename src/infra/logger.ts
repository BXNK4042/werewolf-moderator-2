class EngineError extends Error {
  code: string;
  context: unknown;

  constructor(code: string, message: string, context?: unknown) {
    super(message);
    this.name = "EngineError";
    this.code = code;
    this.context = context;
  }
}

export { EngineError };