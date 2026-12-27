import { describe, expect, it, vi } from "vite-plus/test";

vi.mock("../db/client", () => ({ getDb: vi.fn() }));

import { getDb } from "../db/client";
import {
  findMirroredCustomer,
  mirrorPhoneKey,
  normalizeMirroredCustomer,
} from "./misa-customer-mirror";

describe("normalizeMirroredCustomer", () => {
  it("reads a company Customer with its tax code, phone and email normalised", () => {
    expect(
      normalizeMirroredCustomer({
        id: 9001,
        account_number: "KH-TAX-0123456789",
        account_name: "Công ty TNHH A",
        tax_code: "0123 456-789",
        office_tel: "024 1234 567",
        office_email: " Kế.Toán@Example.COM ",
        modified_date: "2026-12-01T03:00:00Z",
      }),
    ).toEqual({
      misaId: "9001",
      accountNumber: "KH-TAX-0123456789",
      accountName: "Công ty TNHH A",
      taxCode: "0123456789",
      phone: "0241234567",
      email: "kế.toán@example.com",
      isPersonal: false,
      modifiedAt: new Date("2026-12-01T03:00:00Z"),
    });
  });

  it("keeps a Customer that has no tax code, phone, email or modified date", () => {
    expect(normalizeMirroredCustomer({ ID: "7", account_number: "KH-0912345678" })).toEqual({
      misaId: "7",
      accountNumber: "KH-0912345678",
      accountName: "KH-0912345678",
      taxCode: "",
      phone: "",
      email: "",
      isPersonal: true,
      modifiedAt: null,
    });
  });

  it("skips records without a MISA id or a code", () => {
    expect(normalizeMirroredCustomer({ account_number: "KH-1" })).toBeNull();
    expect(normalizeMirroredCustomer({ id: 1 })).toBeNull();
    expect(normalizeMirroredCustomer(null)).toBeNull();
  });
});

describe("mirrorPhoneKey", () => {
  it("gives every spelling of one phone number the same key", () => {
    for (const spelling of [
      "0901 234 567",
      "+84 901 234 567",
      "84901234567",
      "840901234567",
      "901234567",
    ]) {
      expect(mirrorPhoneKey(spelling)).toBe("0901234567");
    }
    expect(mirrorPhoneKey("024 1234 5678")).toBe("02412345678");
    expect(mirrorPhoneKey("")).toBe("");
  });
});

describe("findMirroredCustomer", () => {
  const found = (...accountNumbers: string[]) => {
    const query = {
      from: vi.fn().mockReturnThis(),
      where: vi.fn().mockReturnThis(),
      orderBy: vi.fn().mockReturnThis(),
      limit: vi
        .fn()
        .mockResolvedValue(
          accountNumbers.map((accountNumber, i) => ({ misaId: String(i), accountNumber })),
        ),
    };
    vi.mocked(getDb).mockReturnValue({ select: () => query } as never);
  };
  const byPhone = () => findMirroredCustomer({} as never, { phone: "0901234567" });

  it("returns the only individual with the phone, whatever its MISA code", async () => {
    found("KH00123");
    await expect(byPhone()).resolves.toMatchObject({ accountNumber: "KH00123" });
  });

  it("attaches nobody when several individuals share the phone", async () => {
    found("KH00123", "KH00124");
    await expect(byPhone()).resolves.toBeNull();
  });

  it("prefers the Customer this shop created for a shared phone", async () => {
    found("KH-0901234567", "KH00124");
    await expect(byPhone()).resolves.toMatchObject({ accountNumber: "KH-0901234567" });
  });
});
