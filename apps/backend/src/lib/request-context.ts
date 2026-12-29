import { AsyncLocalStorage } from "node:async_hooks";

/** Holds the id of the request (or scheduled run) being served, so every log line can carry it. */
export const requestContext = new AsyncLocalStorage<string>();
