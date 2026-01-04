/**
 * Structured Logger
 */

export class Logger {
  constructor(
    private context: string,
    private metadata?: Record<string, any>
  ) {}

  private log(level: string, message: string, data?: any) {
    const log = {
      timestamp: new Date().toISOString(),
      level,
      context: this.context,
      message,
      data,
      ...this.metadata,
    };

    console.log(JSON.stringify(log));
  }

  info(message: string, data?: any) {
    this.log('INFO', message, data);
  }

  warn(message: string, data?: any) {
    this.log('WARN', message, data);
  }

  error(message: string, data?: any) {
    this.log('ERROR', message, data);
  }

  debug(message: string, data?: any) {
    this.log('DEBUG', message, data);
  }
}
