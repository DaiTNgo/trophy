import { describe, expect, it } from "vite-plus/test";
import { normalizeMirroredContact } from "./misa-contact-mirror";

describe("normalizeMirroredContact", () => {
  it("reads the company's code and name, and normalises phone and email", () => {
    expect(
      normalizeMirroredContact({
        id: 12,
        contact_code: "LH00012",
        contact_name: "Nguyễn Văn A",
        account_code: "KH00001",
        account_name: "Công ty TNHH A",
        mobile: "+84 901 234 567",
        email: " A@Example.com ",
        modified_date: "2026-12-01T03:00:00Z",
      }),
    ).toEqual({
      misaId: "12",
      contactCode: "LH00012",
      contactName: "Nguyễn Văn A",
      accountCode: "KH00001",
      accountName: "Công ty TNHH A",
      phone: "0901234567",
      email: "a@example.com",
      modifiedAt: new Date("2026-12-01T03:00:00Z"),
    });
  });

  it("skips records without a MISA id or a code", () => {
    expect(normalizeMirroredContact({ contact_code: "LH1" })).toBeNull();
    expect(normalizeMirroredContact({ id: 1 })).toBeNull();
  });
});
