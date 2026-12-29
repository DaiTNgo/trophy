import pino from "pino";
import { describe, expect, it } from "vite-plus/test";
import { loggerOptions } from "./logger";
import { requestContext } from "./request-context";

function capture() {
  const lines: string[] = [];
  const log = pino(loggerOptions, { write: (line: string) => void lines.push(line) });
  return { log, lines, last: () => JSON.parse(lines.at(-1)!) };
}

describe("backend log lines", () => {
  it("carry the id of the request being served, child loggers included", async () => {
    const { log, last } = capture();
    await requestContext.run("req-1", async () => {
      await Promise.resolve();
      log.child({ module: "bankhub" }).info({ event: "bankhub.init.start" });
    });
    expect(last()).toMatchObject({ reqId: "req-1", module: "bankhub" });
  });

  it("name the request once when the line already has reqId", () => {
    const { log, lines } = capture();
    requestContext.run("req-1", () => log.info({ reqId: "req-1" }, "Request completed"));
    expect(lines.at(-1)!.match(/"reqId"/g)).toHaveLength(1);
  });

  it("mask phone numbers and emails in error text", () => {
    const { log, last } = capture();
    log.warn({
      message: "SDT 0912345678 trùng",
      cause: "a@example.com",
      warnings: ["0912 345 678"],
    });
    expect(last()).toMatchObject({
      message: "SDT [number] trùng",
      cause: "[email]",
      warnings: ["[number]"],
    });
  });

  it("leave identifiers outside error text alone", () => {
    const { log, last } = capture();
    log.info({ clientId: "0912345678", amount: 420000 });
    expect(last()).toMatchObject({ clientId: "0912345678", amount: 420000 });
  });

  it("never write the parameters of a failed query", () => {
    const { log, lines, last } = capture();
    const err = Object.assign(
      new Error("Failed query: select 1\nparams: Nguyen Van A,0912345678"),
      {
        query: "select 1",
        params: ["Nguyen Van A", "0912345678"],
      },
    );
    log.error({ err });
    expect(lines.at(-1)).not.toContain("Nguyen Van A");
    expect(lines.at(-1)).not.toContain("0912345678");
    expect(last().err.message).toBe("Failed query: select 1");
    expect(last().err.stack).toContain("logger.test");
  });
});
