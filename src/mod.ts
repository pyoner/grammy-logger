import type {
    Context,
    Middleware,
    NextFunction,
    Transformer,
    Update,
} from "./deps.deno.ts";

/**
 * Log entry structure for input/output logging
 */
export interface LogEntry {
    timestamp: string;
    type: "input" | "output";
    data: Record<string, unknown>;
    meta?: Record<string, unknown>;
}

/**
 * Options for configuring the logger middleware
 */
export interface LoggerOptions {
    /**
     * Controls whether to log incoming updates.
     * Can be a boolean or a filter function that receives the raw Update object.
     * @default true
     */
    logInput?: boolean | ((update: Update) => boolean);

    /**
     * Controls whether to log outgoing API calls.
     * Can be a boolean or a filter function that receives the method name and payload.
     * @default true
     */
    logOutput?: boolean | ((method: string, payload: unknown) => boolean);

    /**
     * Custom logger function. Receives structured log entries.
     * Can be synchronous or asynchronous.
     * @default console.log
     */
    logger?: (data: LogEntry) => void | Promise<void>;

    /**
     * Transform function for input updates.
     * Receives the raw Update object and returns custom data to log.
     */
    mapInput?: (update: Update) => Record<string, unknown>;

    /**
     * Transform function for output API calls.
     * Receives the method name, payload, and response, returns custom data to log.
     */
    mapOutput?: (
        method: string,
        payload: unknown,
        response: unknown,
    ) => Record<string, unknown>;

    /**
     * Additional metadata to include in every log entry.
     */
    meta?: Record<string, unknown>;
}

/**
 * Default input mapper - returns the raw Update object
 */
function defaultMapInput(update: Update): Record<string, unknown> {
    return { update };
}

/**
 * Default output mapper - returns method and payload
 */
function defaultMapOutput(
    method: string,
    payload: unknown,
): Record<string, unknown> {
    return { method, payload };
}

/**
 * Checks if input should be logged based on logInput option
 */
function shouldLogInput(
    logInput: LoggerOptions["logInput"],
    update: Update,
): boolean {
    if (typeof logInput === "function") {
        return logInput(update);
    }
    return logInput ?? true;
}

/**
 * Checks if output should be logged based on logOutput option
 */
function shouldLogOutput(
    logOutput: LoggerOptions["logOutput"],
    method: string,
    payload: unknown,
): boolean {
    if (typeof logOutput === "function") {
        return logOutput(method, payload);
    }
    return logOutput ?? true;
}

/**
 * Creates a logger middleware for grammY bots.
 *
 * @example
 * ```typescript
 * // Simple usage
 * bot.use(logger());
 *
 * // With filtering
 * bot.use(logger({
 *   logInput: (update) => !!update.message,
 *   logOutput: (method) => method !== 'getMe'
 * }));
 *
 * // With custom mapping
 * bot.use(logger({
 *   mapInput: (update) => ({
 *     userId: update.message?.from?.id,
 *     text: update.message?.text
 *   }),
 *   logger: (entry) => myCustomLogger.info(entry)
 * }));
 * ```
 */
export function logger<C extends Context = Context>(
    options: LoggerOptions = {},
): Middleware<C> {
    const {
        logInput = true,
        logOutput = true,
        logger: logFn = console.log,
        mapInput,
        mapOutput,
        meta,
    } = options;

    return async (ctx: C, next: NextFunction): Promise<void> => {
        // Log incoming update if enabled
        if (shouldLogInput(logInput, ctx.update)) {
            const inputData = mapInput
                ? mapInput(ctx.update)
                : defaultMapInput(ctx.update);

            const logEntry: LogEntry = {
                timestamp: new Date().toISOString(),
                type: "input",
                data: inputData,
            };

            if (meta) {
                logEntry.meta = meta;
            }

            // Fire-and-forget logging (don't await)
            try {
                logFn(logEntry);
            } catch {
                // Silently ignore logging errors to not break the bot
            }
        }

        // Install transformer to log outgoing API calls
        if (logOutput) {
            const outputTransformer: Transformer = async (
                prev,
                method,
                payload,
                signal,
            ) => {
                const response = await prev(method, payload, signal);

                if (shouldLogOutput(logOutput, method, payload)) {
                    const outputData = mapOutput
                        ? mapOutput(method, payload, response)
                        : defaultMapOutput(method, payload);

                    const logEntry: LogEntry = {
                        timestamp: new Date().toISOString(),
                        type: "output",
                        data: {
                            ...outputData,
                            success: response.ok,
                        },
                    };

                    if (meta) {
                        logEntry.meta = meta;
                    }

                    // Fire-and-forget logging
                    try {
                        logFn(logEntry);
                    } catch {
                        // Silently ignore logging errors
                    }
                }

                return response;
            };

            ctx.api.config.use(outputTransformer);
        }

        // Continue to next middleware
        await next();
    };
}

export default logger;
