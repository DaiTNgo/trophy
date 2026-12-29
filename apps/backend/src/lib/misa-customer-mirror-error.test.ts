import { describe, expect, it } from "vite-plus/test";
import { describeMirrorError } from "./misa-customer-mirror";

describe("a logged MISA mirror failure", () => {
  it("says why, without phone numbers or emails", () => {
    expect(describeMirrorError(new Error("MISA từ chối SDT 0912345678 a@example.com"))).toEqual({
      errorName: "Error",
      message: "MISA từ chối SDT [number] [email]",
    });
  });

  it("reports the database reason instead of the query and its parameters", () => {
    const cause = Object.assign(new Error('relation "misa_contacts" does not exist'), {
      code: "42P01",
    });
    const error = new Error("Failed query: insert ...\nparams: Nguyen Van A", { cause });
    expect(describeMirrorError(error)).toEqual({
      errorName: "Error",
      code: "42P01",
      message: 'relation "misa_contacts" does not exist',
    });
  });

  it("adds the network reason behind a failed fetch", () => {
    const error = new TypeError("fetch failed", { cause: new Error("connect ECONNREFUSED") });
    expect(describeMirrorError(error)).toEqual({
      errorName: "TypeError",
      message: "fetch failed: connect ECONNREFUSED",
    });
  });
});
