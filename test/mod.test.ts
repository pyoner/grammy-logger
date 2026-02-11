import { assertEquals, assertExists } from "@std/assert";
import { describe, it } from "@std/testing/bdd";
import type { Context, Update } from "../src/deps.deno.ts";
import { LogEntry, logger } from "../src/mod.ts";

// Define NextFunction type locally to avoid import issues
type NextFunction = () => Promise<void>;

type TransformerFn = (
    // deno-lint-ignore no-explicit-any
    prev: any,
    method: string,
    // deno-lint-ignore no-explicit-any
    payload: any,
    signal?: AbortSignal,
    // deno-lint-ignore no-explicit-any
) => Promise<any>;

// Helper to create a mock context with transformer support
function createMockContext(update: Update): Context {
    const transformers: TransformerFn[] = [];

    // Mock API that supports transformers
    const mockApi = {
        raw: (method: string, payload: unknown, signal?: AbortSignal) => {
            // Execute the chain of transformers
            const executeTransformers = (
                index: number,
                m: string,
                p: unknown,
                s?: AbortSignal,
            ): Promise<unknown> => {
                if (index >= transformers.length) {
                    return Promise.resolve({ ok: true, result: {} });
                }
                const transformer = transformers[index];
                return transformer(
                    (nextM: string, nextP: unknown, nextS?: AbortSignal) =>
                        executeTransformers(index + 1, nextM, nextP, nextS),
                    m,
                    p,
                    s,
                );
            };

            return executeTransformers(0, method, payload, signal);
        },
        config: {
            use: (transformer: TransformerFn) => {
                transformers.push(transformer);
            },
        },
    };

    return {
        update,
        api: mockApi,
        // deno-lint-ignore no-explicit-any
    } as any;
}

// Helper to create a mock next function
function createMockNext(): NextFunction {
    return async () => {
        // Mock next does nothing
    };
}

// Helper type for callable middleware
type MiddlewareFn<C> = (ctx: C, next: NextFunction) => Promise<void>;

describe("logger middleware", () => {
    it("should log input updates by default", async () => {
        const logs: LogEntry[] = [];
        const customLogger = (entry: LogEntry) => {
            logs.push(entry);
        };

        const middleware = logger({
            logger: customLogger,
        }) as MiddlewareFn<Context>;

        const update: Update = {
            update_id: 123,
            message: {
                message_id: 1,
                date: Date.now(),
                chat: {
                    id: 456,
                    type: "private",
                    first_name: "Test",
                },
                text: "Hello bot",
                from: {
                    id: 789,
                    is_bot: false,
                    first_name: "Test",
                    username: "testuser",
                },
            },
        };

        const ctx = createMockContext(update);
        const next = createMockNext();

        await middleware(ctx, next);

        assertEquals(logs.length, 1);
        assertEquals(logs[0].type, "input");
        // deno-lint-ignore no-explicit-any
        const loggedUpdate = logs[0].data.update as any;
        assertEquals(loggedUpdate.update_id, 123);
        assertEquals(loggedUpdate.message?.text, "Hello bot");
    });

    it("should respect logInput filter function", async () => {
        const logs: LogEntry[] = [];
        const customLogger = (entry: LogEntry) => {
            logs.push(entry);
        };

        // Only log messages
        const middleware = logger({
            logInput: (update) => !!update.message,
            logger: customLogger,
        }) as MiddlewareFn<Context>;

        // Test with callback query (should not log)
        const update: Update = {
            update_id: 124,
            callback_query: {
                id: "query123",
                from: {
                    id: 789,
                    is_bot: false,
                    first_name: "Test",
                },
                chat_instance: "test",
                data: "callback_data",
            },
        };

        const ctx = createMockContext(update);
        const next = createMockNext();

        await middleware(ctx, next);

        assertEquals(logs.length, 0);
    });

    it("should use custom mapInput function", async () => {
        const logs: LogEntry[] = [];
        const customLogger = (entry: LogEntry) => {
            logs.push(entry);
        };

        const middleware = logger({
            logger: customLogger,
            mapInput: (update) => ({
                customId: update.update_id,
                hasText: !!update.message?.text,
            }),
        }) as MiddlewareFn<Context>;

        const update: Update = {
            update_id: 125,
            message: {
                message_id: 2,
                date: Date.now(),
                chat: {
                    id: 456,
                    type: "private",
                    first_name: "Test",
                },
                text: "Test message",
                from: {
                    id: 789,
                    is_bot: false,
                    first_name: "Test",
                },
            },
        };

        const ctx = createMockContext(update);
        const next = createMockNext();

        await middleware(ctx, next);

        assertEquals(logs.length, 1);
        assertEquals(logs[0].data.customId, 125);
        assertEquals(logs[0].data.hasText, true);
        assertEquals(logs[0].data.updateId, undefined); // Not in custom mapper
    });

    it("should include meta in log entries", async () => {
        const logs: LogEntry[] = [];
        const customLogger = (entry: LogEntry) => {
            logs.push(entry);
        };

        const middleware = logger({
            logger: customLogger,
            meta: { environment: "test", version: "1.0.0" },
        }) as MiddlewareFn<Context>;

        const update: Update = {
            update_id: 126,
            message: {
                message_id: 3,
                date: Date.now(),
                chat: {
                    id: 456,
                    type: "private",
                    first_name: "Test",
                },
                text: "Test",
                from: {
                    id: 789,
                    is_bot: false,
                    first_name: "Test",
                },
            },
        };

        const ctx = createMockContext(update);
        const next = createMockNext();

        await middleware(ctx, next);

        assertEquals(logs.length, 1);
        assertEquals(logs[0].meta, { environment: "test", version: "1.0.0" });
    });

    it("should have timestamp in ISO format", async () => {
        const logs: LogEntry[] = [];
        const customLogger = (entry: LogEntry) => {
            logs.push(entry);
        };

        const middleware = logger({
            logger: customLogger,
        }) as MiddlewareFn<Context>;

        const update: Update = {
            update_id: 127,
            message: {
                message_id: 4,
                date: Date.now(),
                chat: {
                    id: 456,
                    type: "private",
                    first_name: "Test",
                },
                text: "Test",
                from: {
                    id: 789,
                    is_bot: false,
                    first_name: "Test",
                },
            },
        };

        const ctx = createMockContext(update);
        const next = createMockNext();

        await middleware(ctx, next);

        assertEquals(logs.length, 1);
        assertExists(logs[0].timestamp);
        // Verify it's a valid ISO timestamp
        const date = new Date(logs[0].timestamp);
        assertEquals(isNaN(date.getTime()), false);
    });

    it("should not break when logger throws", async () => {
        const customLogger = () => {
            throw new Error("Logger error");
        };

        const middleware = logger({
            logger: customLogger,
        }) as MiddlewareFn<Context>;

        const update: Update = {
            update_id: 128,
            message: {
                message_id: 5,
                date: Date.now(),
                chat: {
                    id: 456,
                    type: "private",
                    first_name: "Test",
                },
                text: "Test",
                from: {
                    id: 789,
                    is_bot: false,
                    first_name: "Test",
                },
            },
        };

        const ctx = createMockContext(update);
        const next = createMockNext();

        // Should not throw
        await middleware(ctx, next);
    });
});
