import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

vi.mock("../db/client", () => ({ getDb: vi.fn() }));
vi.mock("./misa-customer-mirror", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./misa-customer-mirror")>()),
  isMirrorReady: vi.fn(),
  findMirroredCustomer: vi.fn(),
  markMirroredCustomerRemoved: vi.fn(),
  upsertMirroredCustomers: vi.fn(),
}));

vi.mock("./misa-contact-mirror", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./misa-contact-mirror")>()),
  findMirroredContact: vi.fn(),
  markMirroredContactRemoved: vi.fn(),
  upsertMirroredContacts: vi.fn(),
}));

import { getDb } from "../db/client";
import { resetMisaTokenCache, syncMisaOrder } from "./misa";
import { findMirroredContact, markMirroredContactRemoved } from "./misa-contact-mirror";
import { resetMisaRateLimits } from "./misa-rate-limit";
import {
  findMirroredCustomer,
  isMirrorReady,
  markMirroredCustomerRemoved,
} from "./misa-customer-mirror";

const bindings = { MISA_CLIENT_ID: "id", MISA_CLIENT_SECRET: "secret" } as never;

const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200 });
const token = () => json({ data: "token" });

function mockOrder(vatDetailsJson: string | null) {
  const order = {
    id: 7,
    orderNumber: "123",
    customerName: "Jane",
    customerPhone: "090-123",
    customerEmail: null,
    primaryAddressJson: null,
    shippingAddressJson: null,
    totalAmount: 10000,
    notes: null,
    vatDetailsJson,
  };
  const orderQuery = {
    from: vi.fn().mockReturnThis(),
    where: vi.fn().mockReturnThis(),
    limit: vi.fn().mockResolvedValue([order]),
  };
  const itemsQuery = {
    from: vi.fn().mockReturnThis(),
    where: vi.fn().mockReturnThis(),
    then: (resolve: (value: unknown) => unknown) =>
      Promise.resolve([
        {
          id: 1,
          quantity: 1,
          unitPriceAmount: 10000,
          lineSubtotalAmount: 10000,
          variantSnapshotJson: JSON.stringify({ id: 42, title: "Gold" }),
        },
      ]).then(resolve),
  };
  vi.mocked(getDb).mockReturnValue({
    select: vi.fn().mockReturnValueOnce(orderQuery).mockReturnValueOnce(itemsQuery),
  } as never);
}

const requested = (fetchMock: { mock: { calls: unknown[][] } }) =>
  fetchMock.mock.calls.map(
    ([url, init]) =>
      `${(init as RequestInit | undefined)?.method ?? "GET"} ${new URL(String(url)).pathname}`,
  );

beforeEach(() => {
  vi.resetAllMocks();
  resetMisaTokenCache({ enabled: false });
  resetMisaRateLimits();
});
afterEach(() => vi.restoreAllMocks());

describe("SaleOrder Customer resolution with the mirror", () => {
  it("attaches the mirrored Customer of a company tax code without creating one", async () => {
    mockOrder(
      JSON.stringify({
        name: "Trophy Co.",
        taxId: "0314 042-508",
        email: "a@b.test",
        address: "1 Nguyen Hue",
      }),
    );
    vi.mocked(isMirrorReady).mockResolvedValue(true);
    vi.mocked(findMirroredCustomer).mockResolvedValue({
      misaId: "9001",
      accountNumber: "KH-OLD-1",
    });
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(token())
      .mockResolvedValueOnce(json({ data: [] })) // SaleOrders/code lookup
      .mockResolvedValueOnce(token())
      .mockResolvedValueOnce(
        json({ data: [{ product_code: "KYNC10_PT", product_name: "Kỷ niệm chương" }] }),
      )
      .mockResolvedValueOnce(token())
      .mockResolvedValueOnce(
        json({
          data: [
            { contact_code: "LH-090123", account_name: "Trophy Co.", account_code: "KH-OLD-1" },
          ],
        }),
      )
      .mockResolvedValueOnce(token())
      .mockResolvedValueOnce(json({ data: { id: 555 } }));

    await expect(syncMisaOrder(bindings, 7)).resolves.toEqual({
      saleOrderId: "555",
      saleOrderNumber: "DPT123",
    });

    expect(findMirroredCustomer).toHaveBeenCalledWith(expect.anything(), { taxCode: "0314042508" });
    expect(
      requested(fetchMock).some((call) => call.startsWith("POST") && call.endsWith("/Customers")),
    ).toBe(false);
    const saleOrder = JSON.parse(String((fetchMock.mock.calls.at(-1)?.[1] as RequestInit).body))[0];
    expect(saleOrder.billing_account).toBe("KH-OLD-1");
  });

  it("looks an individual up by phone", async () => {
    mockOrder(null);
    vi.mocked(isMirrorReady).mockResolvedValue(true);
    vi.mocked(findMirroredCustomer).mockResolvedValue({ misaId: "7", accountNumber: "KH-090123" });
    vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(token())
      .mockResolvedValueOnce(json({ data: [] }))
      .mockResolvedValueOnce(token())
      .mockResolvedValueOnce(
        json({ data: [{ product_code: "KYNC10_PT", product_name: "Kỷ niệm chương" }] }),
      )
      .mockResolvedValueOnce(token())
      .mockResolvedValueOnce(json({ data: { id: 556 } }));

    await syncMisaOrder(bindings, 7);

    expect(findMirroredCustomer).toHaveBeenCalledWith(expect.anything(), { phone: "090123" });
  });

  it("ignores the mirror until its backfill has finished", async () => {
    mockOrder(null);
    vi.mocked(isMirrorReady).mockResolvedValue(false);
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(token())
      .mockResolvedValueOnce(json({ data: [] }))
      .mockResolvedValueOnce(token())
      .mockResolvedValueOnce(
        json({ data: [{ product_code: "KYNC10_PT", product_name: "Kỷ niệm chương" }] }),
      )
      .mockResolvedValueOnce(token())
      .mockResolvedValueOnce(
        json({ data: [{ account_number: "KH-090123", account_name: "Jane" }] }),
      )
      .mockResolvedValueOnce(token())
      .mockResolvedValueOnce(json({ data: { id: 557 } }));

    await syncMisaOrder(bindings, 7);

    expect(findMirroredCustomer).not.toHaveBeenCalled();
    expect(requested(fetchMock)).toContain("GET /apis/amiscrm/v1/Customers/code");
  });

  it("falls back to MISA when the mirror itself fails", async () => {
    mockOrder(null);
    vi.mocked(isMirrorReady).mockRejectedValue(new Error("db down"));
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(token())
      .mockResolvedValueOnce(json({ data: [] }))
      .mockResolvedValueOnce(token())
      .mockResolvedValueOnce(
        json({ data: [{ product_code: "KYNC10_PT", product_name: "Kỷ niệm chương" }] }),
      )
      .mockResolvedValueOnce(token())
      .mockResolvedValueOnce(
        json({ data: [{ account_number: "KH-090123", account_name: "Jane" }] }),
      )
      .mockResolvedValueOnce(token())
      .mockResolvedValueOnce(json({ data: { id: 558 } }));

    await expect(syncMisaOrder(bindings, 7)).resolves.toMatchObject({ saleOrderId: "558" });
  });

  it("marks a mirrored Customer removed when MISA says it was deleted", async () => {
    mockOrder(null);
    vi.mocked(isMirrorReady).mockResolvedValue(true);
    vi.mocked(findMirroredCustomer).mockResolvedValue({ misaId: "7", accountNumber: "KH-090123" });
    vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(token())
      .mockResolvedValueOnce(json({ data: [] }))
      .mockResolvedValueOnce(token())
      .mockResolvedValueOnce(
        json({ data: [{ product_code: "KYNC10_PT", product_name: "Kỷ niệm chương" }] }),
      )
      .mockResolvedValueOnce(token())
      .mockResolvedValueOnce(
        json({ success: false, error_message: "Không thể lưu do khách hàng đã bị xóa." }),
      )
      .mockResolvedValue(json({ data: [] }));

    await syncMisaOrder(bindings, 7).catch(() => undefined);

    expect(markMirroredCustomerRemoved).toHaveBeenCalledWith(expect.anything(), "KH-090123");
  });

  it("creates nothing in MISA when the product code of a line does not exist there", async () => {
    mockOrder(null);
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(token())
      .mockResolvedValueOnce(json({ data: [] }))
      .mockResolvedValueOnce(token())
      .mockResolvedValueOnce(json({ data: [] })); // Products/code lookup

    await expect(syncMisaOrder(bindings, 7)).rejects.toThrow("MISA chưa có mã hàng hóa KYNC10_PT");

    expect(requested(fetchMock).filter((call) => !call.endsWith("/Account"))).toEqual([
      "GET /apis/amiscrm/v1/SaleOrders/code",
      "GET /apis/amiscrm/v1/Products/code",
    ]);
  });
});

describe("SaleOrder Contact resolution with the mirror", () => {
  const company = JSON.stringify({
    name: "Trophy Co.",
    taxId: "0314042508",
    email: "a@b.test",
    address: "1 Nguyen Hue",
  });
  const contact = (code: string, account: string) =>
    json({ data: [{ contact_code: code, account_name: "Trophy Co.", account_code: account }] });

  function mockMisa(...responses: Response[]) {
    mockOrder(company);
    vi.mocked(isMirrorReady).mockResolvedValue(true);
    vi.mocked(findMirroredCustomer).mockResolvedValue({ misaId: "9001", accountNumber: "KH00001" });
    const fetchMock = vi.spyOn(globalThis, "fetch");
    for (const response of [
      json({ data: [] }), // SaleOrders/code
      json({ data: [{ product_code: "KYNC10_PT", product_name: "Kỷ niệm chương" }] }),
      ...responses,
      json({ data: { id: 555 } }), // SaleOrders
    ]) {
      fetchMock.mockResolvedValueOnce(token()).mockResolvedValueOnce(response);
    }
    return fetchMock;
  }
  const saleOrder = (fetchMock: { mock: { calls: unknown[][] } }) =>
    JSON.parse(String((fetchMock.mock.calls.at(-1)?.[1] as RequestInit).body))[0];
  const contactWrites = (fetchMock: { mock: { calls: unknown[][] } }) =>
    requested(fetchMock).filter((call) => /^(POST|PUT) .*\/Contacts$/.test(call));

  it("attaches the company's own Contact with that phone and writes no Contact", async () => {
    const fetchMock = mockMisa(contact("LH00012", "KH00001"));
    vi.mocked(findMirroredContact).mockResolvedValue({ contactCode: "LH00012" });

    await syncMisaOrder(bindings, 7);

    expect(findMirroredContact).toHaveBeenCalledWith(expect.anything(), {
      accountCode: "KH00001",
      phone: "090-123",
      email: null,
    });
    expect(saleOrder(fetchMock).contact_name).toBe("LH00012");
    expect(contactWrites(fetchMock)).toEqual([]);
  });

  it("does not rewrite the shop's Contact when it already belongs to the company", async () => {
    const fetchMock = mockMisa(contact("LH-090123", "KH00001"));
    vi.mocked(findMirroredContact).mockResolvedValue(null);

    await syncMisaOrder(bindings, 7);

    expect(saleOrder(fetchMock).contact_name).toBe("LH-090123");
    expect(contactWrites(fetchMock)).toEqual([]);
  });

  const written = (fetchMock: { mock: { calls: unknown[][] } }) =>
    fetchMock.mock.calls
      .filter(([url, init]) => String(url).endsWith("/Contacts") && (init as RequestInit)?.method)
      .map(([, init]) => ({
        method: (init as RequestInit).method,
        ...JSON.parse(String((init as RequestInit).body))[0],
      }));

  it("creates a separate Contact when the phone's Contact belongs to another company", async () => {
    const fetchMock = mockMisa(
      contact("LH-090123", "KH-OTHER"),
      contact("LH-090123-1", "KH-THIRD"),
      json({ data: { id: 13 } }), // POST Contacts
      contact("LH-090123-2", "KH00001"), // read back
    );
    vi.mocked(findMirroredContact).mockResolvedValue(null);

    await syncMisaOrder(bindings, 7);

    expect(written(fetchMock)).toEqual([
      expect.objectContaining({
        method: "POST",
        contact_code: "LH-090123-2",
        account_name: "KH00001",
      }),
    ]);
    expect(saleOrder(fetchMock).contact_name).toBe("LH-090123-2");
  });

  it("reuses the separate Contact on the company's next order", async () => {
    const fetchMock = mockMisa(contact("LH-090123", "KH-OTHER"), contact("LH-090123-1", "KH00001"));
    vi.mocked(findMirroredContact).mockResolvedValue(null);

    await syncMisaOrder(bindings, 7);

    expect(contactWrites(fetchMock)).toEqual([]);
    expect(saleOrder(fetchMock).contact_name).toBe("LH-090123-1");
  });

  it("creates a Contact when the mirrored one was deleted in MISA", async () => {
    const fetchMock = mockMisa(
      json({ data: [] }), // LH00012 is gone
      json({ data: [] }), // LH-090123 does not exist
      json({ data: { id: 12 } }), // POST Contacts
      json({ data: [{ id: 12, contact_code: "LH-090123", account_code: "KH00001" }] }), // read back
    );
    vi.mocked(findMirroredContact).mockResolvedValue({ contactCode: "LH00012" });

    await syncMisaOrder(bindings, 7);

    expect(markMirroredContactRemoved).toHaveBeenCalledWith(expect.anything(), "LH00012");
    expect(contactWrites(fetchMock)).toHaveLength(1);
    expect(saleOrder(fetchMock).contact_name).toBe("LH-090123");
  });

  it("looks up the product code of the configured cost percent", async () => {
    const fetchMock = mockMisa(contact("LH-090123", "KH00001"));
    vi.mocked(findMirroredContact).mockResolvedValue(null);

    // 10.000 đ gives KYNC10_PT at the default 70% and KYNC0_PT at 40%.
    await expect(
      syncMisaOrder(Object.assign({}, bindings, { MISA_PRODUCT_COST_PERCENT: "40" }), 7),
    ).rejects.toThrow("KYNC0_PT");
    expect(contactWrites(fetchMock)).toEqual([]);
  });

  it("looks up and creates the order under its suffixed number outside production", async () => {
    const fetchMock = mockMisa(contact("LH-090123", "KH00001"));
    vi.mocked(findMirroredContact).mockResolvedValue(null);

    await expect(
      syncMisaOrder(Object.assign({}, bindings, { MISA_ORDER_SUFFIX: "_Local" }), 7),
    ).resolves.toEqual({ saleOrderId: "555", saleOrderNumber: "DPT123_Local" });

    expect(new URL(String(fetchMock.mock.calls[1]?.[0])).searchParams.getAll("code")).toEqual([
      "DPT123_Local",
    ]);
    expect(saleOrder(fetchMock).sale_order_no).toBe("DPT123_Local");
  });
});
