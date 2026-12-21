import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

vi.mock("../db/client", () => ({
  getDb: vi.fn(),
}));

import { getDb } from "../db/client";
import {
  buildMisaCreateProductsPayload,
  buildMisaCustomerPayload,
  buildMisaContactPayload,
  buildMisaSaleOrderPayload,
  createMisaProducts,
  deleteMisaSaleOrders,
  findMisaContactsByCodes,
  isMisaConfigured,
  resetMisaTokenCache,
  resolveMisaPayStatus,
  updateMisaSaleOrderPayment,
  checkMisaSaleOrderById,
  syncMisaOrder,
  updateMisaProducts,
  validateMisaCheckoutCustomer,
} from "./misa";

const bindings = {
  MISA_CLIENT_ID: "client-id",
  MISA_CLIENT_SECRET: "client-secret",
  DB: {},
  MISA_API_KEY: "api-key-value",
} as never;

// Legacy tests script one token response per call; the cache has its own suite below.
beforeEach(() => resetMisaTokenCache({ enabled: false }));
afterEach(() => vi.restoreAllMocks());

describe("MISA client", () => {
  it("checks SaleOrder presence by the MISA ID returned by create", async () => {
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ data: "token" }), { status: 200 }),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ data: [{ id: 9663, sale_order_no: "16" }] }),
          { status: 200 },
        ),
      );

    await expect(checkMisaSaleOrderById(bindings, "9663")).resolves.toEqual({
      found: true,
      responseHadData: true,
      snapshot: { orderStatus: null, revenueStatus: null, payStatus: null },
    });
    expect(fetchMock.mock.calls[1]?.[0]).toBe(
      "https://developer.misa.vn/apis/amiscrm/v1/SaleOrders/id?ids=9663",
    );
  });

  it("reads the SaleOrder status, revenue and pay labels verbatim", async () => {
    vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(new Response(JSON.stringify({ data: "token" }), { status: 200 }))
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            data: [{
              id: 9874,
              sale_order_no: "1001",
              status: "Đã hủy bỏ",
              revenue_status: "Đề nghị ghi",
              pay_status: "Đã thanh toán một phần",
              delivery_status: "Chưa giao hàng",
            }],
          }),
          { status: 200 },
        ),
      );

    await expect(checkMisaSaleOrderById(bindings, "9874")).resolves.toEqual({
      found: true,
      responseHadData: true,
      snapshot: { orderStatus: "Đã hủy bỏ", revenueStatus: "Đề nghị ghi", payStatus: "Đã thanh toán một phần" },
    });
  });

  it("returns no snapshot when MISA no longer has the SaleOrder", async () => {
    vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(new Response(JSON.stringify({ data: "token" }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ data: [] }), { status: 200 }));

    await expect(checkMisaSaleOrderById(bindings, "9874")).resolves.toEqual({
      found: false,
      responseHadData: true,
      snapshot: null,
    });
  });

  it("deletes MISA SaleOrders by numeric ID", async () => {
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ data: "token" }), { status: 200 }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ code: 0, data: [] }), { status: 200 }),
      );

    await deleteMisaSaleOrders(bindings, [123]);

    expect(fetchMock.mock.calls[1]?.[0]).toBe(
      "https://developer.misa.vn/apis/amiscrm/v1/SaleOrders",
    );
    const init = fetchMock.mock.calls[1]?.[1] as RequestInit;
    expect(init.method).toBe("DELETE");
    expect(init.body).toBe("[123]");
  });

  it("stores the MISA SaleOrder ID returned in results data", async () => {
    const order = {
      id: 8,
      orderNumber: "8",
      customerName: "Jane",
      customerPhone: "090-123",
      customerEmail: null,
      primaryAddressJson: null,
      shippingAddressJson: null,
      totalAmount: 10000,
      notes: null,
      vatDetailsJson: null,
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
            variantSnapshotJson: JSON.stringify({
              id: 42,
              title: "Gold",
              sku: null,
            }),
          },
        ]).then(resolve),
    };
    vi.mocked(getDb).mockReturnValue({
      select: vi
        .fn()
        .mockReturnValueOnce(orderQuery)
        .mockReturnValueOnce(itemsQuery),
    } as never);
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ data: "token" }), { status: 200 }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ data: [] }), { status: 200 }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ data: "token" }), { status: 200 }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ data: [] }), { status: 200 }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ data: "token" }), { status: 200 }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ data: { id: 77 } }), { status: 200 }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ data: "token" }), { status: 200 }),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            results: [{ success: true, data: 9655 }],
            code: 200,
          }),
          { status: 200 },
        ),
      );

    await expect(syncMisaOrder(bindings, 8)).resolves.toMatchObject({
      saleOrderId: "9655",
    });

    expect(fetchMock.mock.calls[3]?.[0]).toBe(
      "https://developer.misa.vn/apis/amiscrm/v1/Customers/code?code=KH-090123",
    );
    const customerRequest = fetchMock.mock.calls[5]?.[1] as RequestInit;
    expect(JSON.parse(String(customerRequest.body))).toEqual([
      {
        form_layout: "Mẫu tiêu chuẩn",
        account_number: "KH-090123",
        account_name: "Jane",
        is_personal: true,
        office_tel: "090123",
      },
    ]);
    const saleOrderRequest = fetchMock.mock.calls[7]?.[1] as RequestInit;
    expect(JSON.parse(String(saleOrderRequest.body))).toMatchObject([
      {
        account_name: "KH-090123",
        shipping_contact_name: "Jane",
      },
    ]);
    expect(JSON.parse(String(saleOrderRequest.body))[0]).not.toHaveProperty(
      "contact_name",
    );
  });

  it("checks each Customer account number before trying a suffix", async () => {
    const source = {
      order: {
        customerName: "Jane",
        customerPhone: "090-123",
        customerEmail: null,
        primaryAddressJson: null,
        shippingAddressJson: null,
        vatDetailsJson: null,
      },
    } as never;
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ data: "token" }), { status: 200 }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ data: [] }), { status: 200 }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ data: "token" }), { status: 200 }),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            success: false,
            error_message: "account_number: Giá trị đã bị trùng.",
          }),
          { status: 200 },
        ),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ data: "token" }), { status: 200 }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ data: [] }), { status: 200 }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ data: "token" }), { status: 200 }),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            success: false,
            error_message: "account_number: Giá trị đã bị trùng.",
          }),
          { status: 200 },
        ),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ data: "token" }), { status: 200 }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ data: [] }), { status: 200 }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ data: "token" }), { status: 200 }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ data: { id: 77 } }), { status: 200 }),
      );

    await expect(
      validateMisaCheckoutCustomer(bindings, source),
    ).resolves.toEqual({
      customerCode: "KH-090123-2",
    });
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
      "https://developer.misa.vn/apis/amiscrm/v1/Account",
      "https://developer.misa.vn/apis/amiscrm/v1/Customers/code?code=KH-090123",
      "https://developer.misa.vn/apis/amiscrm/v1/Account",
      "https://developer.misa.vn/apis/amiscrm/v1/Customers",
      "https://developer.misa.vn/apis/amiscrm/v1/Account",
      "https://developer.misa.vn/apis/amiscrm/v1/Customers/code?code=KH-090123-1",
      "https://developer.misa.vn/apis/amiscrm/v1/Account",
      "https://developer.misa.vn/apis/amiscrm/v1/Customers",
      "https://developer.misa.vn/apis/amiscrm/v1/Account",
      "https://developer.misa.vn/apis/amiscrm/v1/Customers/code?code=KH-090123-2",
      "https://developer.misa.vn/apis/amiscrm/v1/Account",
      "https://developer.misa.vn/apis/amiscrm/v1/Customers",
    ]);
    expect(fetchMock.mock.calls[3]?.[1]).toMatchObject({
      body: expect.stringContaining('"account_number":"KH-090123"'),
    });
    expect(fetchMock.mock.calls[7]?.[1]).toMatchObject({
      body: expect.stringContaining('"account_number":"KH-090123-1"'),
    });
    expect(fetchMock.mock.calls[11]?.[1]).toMatchObject({
      body: expect.stringContaining('"account_number":"KH-090123-2"'),
    });
  });

  it("sends token and api-key headers when creating a missing product", async () => {
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ data: "token" }), { status: 200 }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ data: [] }), { status: 200 }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ data: "token" }), { status: 200 }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ code: 0, data: [] }), { status: 200 }),
      );
    await createMisaProducts(bindings, [
      {
        product_code: "1",
        product_name: "Cup",
        inactive: false,
        usage_unit: "Cái",
        product_properties: "Hàng hóa",
        form_layout: "Mẫu tiêu chuẩn",
      },
    ]);

    expect(fetchMock).toHaveBeenCalledTimes(4);
    expect(fetchMock.mock.calls[3]?.[0]).toBe(
      "https://developer.misa.vn/apis/amiscrm/v1/Products",
    );
    const init = fetchMock.mock.calls[3]?.[1] as RequestInit;
    expect(init.method).toBe("POST");
    expect((init.headers as Headers).get("Authorization")).toBe("Bearer token");
    expect((init.headers as Headers).get("api-key")).toBe("api-key-value");
    expect(init.body).toBe(
      JSON.stringify([
        {
          product_code: "1",
          product_name: "Cup",
          inactive: false,
          usage_unit: "Cái",
          product_properties: "Hàng hóa",
          form_layout: "Mẫu tiêu chuẩn",
        },
      ]),
    );
  });

  it("looks up an existing MISA contact by contact code before creating an order", async () => {
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ data: "token" }), { status: 200 }),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            data: [{ id: 99, contact_code: "LH-090123", contact_name: "Jane" }],
          }),
          { status: 200 },
        ),
      );

    await expect(
      findMisaContactsByCodes(bindings, ["LH-090123"]),
    ).resolves.toEqual([
      {
        contact_code: "LH-090123",
        contact_name: "Jane",
        account_name: null,
        email: null,
        mobile: null,
      },
    ]);

    expect(fetchMock.mock.calls[1]?.[0]).toBe(
      "https://developer.misa.vn/apis/amiscrm/v1/Contacts/code?code=LH-090123",
    );
    expect(
      (fetchMock.mock.calls[1]?.[1] as RequestInit).method,
    ).toBeUndefined();
  });

  it("reuses existing MISA Customer and Contact records during order synchronization", async () => {
    const order = {
      id: 5,
      orderNumber: "ORD-5",
      customerName: "Jane",
      customerPhone: "090-123",
      customerEmail: null,
      primaryAddressJson: null,
      shippingAddressJson: null,
      totalAmount: 10000,
      notes: null,
      vatDetailsJson: JSON.stringify({
        name: "Trophy Co.",
        taxId: "0314042508",
        email: "accounting@trophy.test",
        address: "1 Nguyen Hue",
      }),
    };
    const items = [
      {
        id: 1,
        quantity: 2,
        unitPriceAmount: 5000,
        lineSubtotalAmount: 10000,
        variantSnapshotJson: JSON.stringify({
          id: 42,
          title: "Gold",
          sku: null,
        }),
      },
    ];
    const orderQuery = {
      from: vi.fn().mockReturnThis(),
      where: vi.fn().mockReturnThis(),
      limit: vi.fn().mockResolvedValue([order]),
    };
    const itemsQuery = {
      from: vi.fn().mockReturnThis(),
      where: vi.fn().mockReturnThis(),
      then: (
        resolve: (value: unknown) => unknown,
        reject?: (reason: unknown) => unknown,
      ) => Promise.resolve(items).then(resolve, reject),
    };
    vi.mocked(getDb).mockReturnValue({
      select: vi
        .fn()
        .mockReturnValueOnce(orderQuery)
        .mockReturnValueOnce(itemsQuery),
    } as never);
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ data: "token" }), { status: 200 }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ data: [] }), { status: 200 }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ data: "token" }), { status: 200 }),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            data: [
              {
                id: 77,
                account_number: "KH-TAX-0314042508",
                account_name: "Trophy Co.",
              },
            ],
          }),
          { status: 200 },
        ),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ data: "token" }), { status: 200 }),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            data: [{ id: 99, contact_code: "LH-090123", contact_name: "Jane" }],
          }),
          { status: 200 },
        ),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ data: "token" }), { status: 200 }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ data: [] }), { status: 200 }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ data: "token" }), { status: 200 }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ data: { id: 123 } }), { status: 200 }),
      );

    await expect(syncMisaOrder(bindings, 5)).resolves.toEqual({
      saleOrderId: "123",
      saleOrderNumber: "DPTORD-5",
    });

    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
      "https://developer.misa.vn/apis/amiscrm/v1/Account",
      "https://developer.misa.vn/apis/amiscrm/v1/SaleOrders/code?code=DPTORD-5",
      "https://developer.misa.vn/apis/amiscrm/v1/Account",
      "https://developer.misa.vn/apis/amiscrm/v1/Customers/code?code=KH-TAX-0314042508",
      "https://developer.misa.vn/apis/amiscrm/v1/Account",
      "https://developer.misa.vn/apis/amiscrm/v1/Contacts/code?code=LH-090123",
      "https://developer.misa.vn/apis/amiscrm/v1/Account",
      "https://developer.misa.vn/apis/amiscrm/v1/Contacts",
      "https://developer.misa.vn/apis/amiscrm/v1/Account",
      "https://developer.misa.vn/apis/amiscrm/v1/SaleOrders",
    ]);

    const contactRequest = fetchMock.mock.calls[7]?.[1] as RequestInit;
    expect(contactRequest.method).toBe("PUT");
    expect(JSON.parse(String(contactRequest.body))).toEqual([
      {
        form_layout: "Mẫu tiêu chuẩn",
        contact_code: "LH-090123",
        account_name: "KH-TAX-0314042508",
      },
    ]);
    const saleOrderRequest = fetchMock.mock.calls[9]?.[1] as RequestInit;
    expect(JSON.parse(String(saleOrderRequest.body))).toMatchObject([
      {
        account_name: "KH-TAX-0314042508",
        contact_name: "LH-090123",
      },
    ]);
  });

  it("reconnects an order to an existing MISA SaleOrder before creating another", async () => {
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
      vatDetailsJson: null,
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
        Promise.resolve([]).then(resolve),
    };
    vi.mocked(getDb).mockReturnValue({
      select: vi
        .fn()
        .mockReturnValueOnce(orderQuery)
        .mockReturnValueOnce(itemsQuery),
    } as never);
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ data: "token" }), { status: 200 }),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ data: [{ id: 555, sale_order_no: "DPT123" }] }),
          { status: 200 },
        ),
      );

    await expect(syncMisaOrder(bindings, 7)).resolves.toEqual({
      saleOrderId: "555",
      saleOrderNumber: "DPT123",
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("recreates a deleted MISA customer and retries the SaleOrder once", async () => {
    const order = {
      id: 8,
      orderNumber: "124",
      customerName: "Jane",
      customerPhone: "090-123",
      customerEmail: null,
      primaryAddressJson: null,
      shippingAddressJson: null,
      totalAmount: 10000,
      notes: null,
      vatDetailsJson: JSON.stringify({
        name: "Trophy Co.",
        taxId: "0314042508",
        email: "accounting@trophy.test",
        address: "1 Nguyen Hue",
      }),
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
      select: vi
        .fn()
        .mockReturnValueOnce(orderQuery)
        .mockReturnValueOnce(itemsQuery),
    } as never);

    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ data: "token" }), { status: 200 }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ data: [] }), { status: 200 }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ data: "token" }), { status: 200 }),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            data: [
              {
                account_number: "KH-TAX-0314042508",
                account_name: "Trophy Co.",
              },
            ],
          }),
          { status: 200 },
        ),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ data: "token" }), { status: 200 }),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            data: [
              {
                contact_code: "LH-090123",
                contact_name: "Jane",
                account_name: "KH-TAX-0314042508",
              },
            ],
          }),
          { status: 200 },
        ),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ data: "token" }), { status: 200 }),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            success: false,
            error_message: "Không thể lưu do khách hàng đã bị xóa.",
          }),
          { status: 200 },
        ),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ data: "token" }), { status: 200 }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ data: [] }), { status: 200 }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ data: "token" }), { status: 200 }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ data: { id: 88 } }), { status: 200 }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ data: "token" }), { status: 200 }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ data: { id: 555 } }), { status: 200 }),
      );

    await expect(syncMisaOrder(bindings, 8)).resolves.toEqual({
      saleOrderId: "555",
      saleOrderNumber: "DPT124",
    });

    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
      "https://developer.misa.vn/apis/amiscrm/v1/Account",
      "https://developer.misa.vn/apis/amiscrm/v1/SaleOrders/code?code=DPT124",
      "https://developer.misa.vn/apis/amiscrm/v1/Account",
      "https://developer.misa.vn/apis/amiscrm/v1/Customers/code?code=KH-TAX-0314042508",
      "https://developer.misa.vn/apis/amiscrm/v1/Account",
      "https://developer.misa.vn/apis/amiscrm/v1/Contacts/code?code=LH-090123",
      "https://developer.misa.vn/apis/amiscrm/v1/Account",
      "https://developer.misa.vn/apis/amiscrm/v1/SaleOrders",
      "https://developer.misa.vn/apis/amiscrm/v1/Account",
      "https://developer.misa.vn/apis/amiscrm/v1/Customers/code?code=KH-TAX-0314042508",
      "https://developer.misa.vn/apis/amiscrm/v1/Account",
      "https://developer.misa.vn/apis/amiscrm/v1/Customers",
      "https://developer.misa.vn/apis/amiscrm/v1/Account",
      "https://developer.misa.vn/apis/amiscrm/v1/SaleOrders",
    ]);
    const recreatedCustomer = fetchMock.mock.calls[11]?.[1] as RequestInit;
    expect(JSON.parse(String(recreatedCustomer.body))).toMatchObject([
      {
        account_number: "KH-TAX-0314042508",
        account_name: "Trophy Co.",
        is_personal: false,
      },
    ]);
  });

  it("creates a SaleOrder without Contact when MISA rejects a duplicate Contact email", async () => {
    const order = {
      id: 6,
      orderNumber: "ORD-6",
      customerName: "Jane",
      customerPhone: "090-123",
      customerEmail: "jane@example.com",
      primaryAddressJson: null,
      shippingAddressJson: null,
      totalAmount: 10000,
      notes: null,
      vatDetailsJson: JSON.stringify({
        name: "Trophy Co.",
        taxId: "0314042508",
        email: "accounting@trophy.test",
        address: "1 Nguyen Hue",
      }),
    };
    const items = [
      {
        id: 1,
        quantity: 2,
        unitPriceAmount: 5000,
        lineSubtotalAmount: 10000,
        variantSnapshotJson: JSON.stringify({
          id: 42,
          title: "Gold",
          sku: null,
        }),
      },
    ];
    const orderQuery = {
      from: vi.fn().mockReturnThis(),
      where: vi.fn().mockReturnThis(),
      limit: vi.fn().mockResolvedValue([order]),
    };
    const itemsQuery = {
      from: vi.fn().mockReturnThis(),
      where: vi.fn().mockReturnThis(),
      then: (
        resolve: (value: unknown) => unknown,
        reject?: (reason: unknown) => unknown,
      ) => Promise.resolve(items).then(resolve, reject),
    };
    vi.mocked(getDb).mockReturnValue({
      select: vi
        .fn()
        .mockReturnValueOnce(orderQuery)
        .mockReturnValueOnce(itemsQuery),
    } as never);
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ data: "token" }), { status: 200 }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ data: [] }), { status: 200 }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ data: "token" }), { status: 200 }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ data: [] }), { status: 200 }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ data: "token" }), { status: 200 }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ data: { id: 77 } }), { status: 200 }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ data: "token" }), { status: 200 }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ data: [] }), { status: 200 }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ data: "token" }), { status: 200 }),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            success: false,
            error_message: "email: Giá trị của Email cá nhân đã bị trùng.",
          }),
          { status: 200 },
        ),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ data: "token" }), { status: 200 }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ data: { id: 124 } }), { status: 200 }),
      );

    await expect(syncMisaOrder(bindings, 6)).resolves.toEqual({
      saleOrderId: "124",
      saleOrderNumber: "DPTORD-6",
    });

    const firstContactRequest = fetchMock.mock.calls[9]?.[1] as RequestInit;
    expect(JSON.parse(String(firstContactRequest.body))).toEqual([
      {
        form_layout: "Mẫu tiêu chuẩn",
        contact_code: "LH-090123",
        contact_name: "Jane",
        account_name: "KH-TAX-0314042508",
        mobile: "090123",
        email: "jane@example.com",
      },
    ]);
    const saleOrderRequest = fetchMock.mock.calls[11]?.[1] as RequestInit;
    expect(JSON.parse(String(saleOrderRequest.body))).toMatchObject([
      {
        account_name: "KH-TAX-0314042508",
        description: expect.stringContaining(
          "Email jane@example.com da ton tai tren MISA",
        ),
      },
    ]);
    expect(JSON.parse(String(saleOrderRequest.body))[0]).not.toHaveProperty(
      "contact_name",
    );
    expect(fetchMock.mock.calls[9]?.[0]).toBe(
      "https://developer.misa.vn/apis/amiscrm/v1/Contacts",
    );
    expect(fetchMock.mock.calls[11]?.[0]).toBe(
      "https://developer.misa.vn/apis/amiscrm/v1/SaleOrders",
    );
  });

  it("creates a SaleOrder without Customer when the VAT tax code already belongs to another MISA Customer", async () => {
    const order = {
      id: 9,
      orderNumber: "ORD-9",
      customerName: "Jane",
      customerPhone: "090-123",
      customerEmail: null,
      primaryAddressJson: null,
      shippingAddressJson: null,
      totalAmount: 10000,
      notes: null,
      vatDetailsJson: JSON.stringify({
        name: "Trophy Co.",
        taxId: "0314042508",
        email: "accounting@trophy.test",
        address: "1 Nguyen Hue",
      }),
    };
    const items = [
      {
        id: 1,
        quantity: 2,
        unitPriceAmount: 5000,
        lineSubtotalAmount: 10000,
        variantSnapshotJson: JSON.stringify({ id: 42, title: "Gold", sku: null }),
      },
    ];
    const orderQuery = {
      from: vi.fn().mockReturnThis(),
      where: vi.fn().mockReturnThis(),
      limit: vi.fn().mockResolvedValue([order]),
    };
    const itemsQuery = {
      from: vi.fn().mockReturnThis(),
      where: vi.fn().mockReturnThis(),
      then: (
        resolve: (value: unknown) => unknown,
        reject?: (reason: unknown) => unknown,
      ) => Promise.resolve(items).then(resolve, reject),
    };
    vi.mocked(getDb).mockReturnValue({
      select: vi.fn().mockReturnValueOnce(orderQuery).mockReturnValueOnce(itemsQuery),
    } as never);
    const token = () => new Response(JSON.stringify({ data: "token" }), { status: 200 });
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(token())
      .mockResolvedValueOnce(new Response(JSON.stringify({ data: [] }), { status: 200 }))
      .mockResolvedValueOnce(token())
      .mockResolvedValueOnce(new Response(JSON.stringify({ data: [] }), { status: 200 }))
      .mockResolvedValueOnce(token())
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            success: false,
            error_message: "tax_code: Giá trị của Mã số thuế đã bị trùng.",
          }),
          { status: 200 },
        ),
      )
      .mockResolvedValueOnce(token())
      .mockResolvedValueOnce(new Response(JSON.stringify({ data: { id: 125 } }), { status: 200 }));

    await expect(syncMisaOrder(bindings, 9)).resolves.toEqual({
      saleOrderId: "125",
      saleOrderNumber: "DPTORD-9",
    });

    expect(fetchMock.mock.calls[7]?.[0]).toBe("https://developer.misa.vn/apis/amiscrm/v1/SaleOrders");
    const saleOrder = JSON.parse(String((fetchMock.mock.calls[7]?.[1] as RequestInit).body))[0];
    expect(saleOrder).not.toHaveProperty("account_name");
    expect(saleOrder).not.toHaveProperty("contact_name");
    expect(saleOrder.description).toContain("MST 0314042508 da ton tai tren MISA");
  });

  it("creates a SaleOrder without Customer, listing the shopper's details, when MISA rejects the Customer", async () => {
    const order = {
      id: 10,
      orderNumber: "ORD-10",
      createdAt: new Date("2026-08-16T00:00:00Z"),
      customerName: "Jane",
      customerPhone: "090-123",
      customerEmail: "jane@example.com",
      primaryAddressJson: null,
      shippingAddressJson: null,
      totalAmount: 10000,
      notes: null,
      vatDetailsJson: null,
    };
    const items = [
      {
        id: 1,
        quantity: 2,
        unitPriceAmount: 5000,
        lineSubtotalAmount: 10000,
        variantSnapshotJson: JSON.stringify({ id: 42, title: "Gold", sku: null }),
      },
    ];
    const orderQuery = {
      from: vi.fn().mockReturnThis(),
      where: vi.fn().mockReturnThis(),
      limit: vi.fn().mockResolvedValue([order]),
    };
    const itemsQuery = {
      from: vi.fn().mockReturnThis(),
      where: vi.fn().mockReturnThis(),
      then: (
        resolve: (value: unknown) => unknown,
        reject?: (reason: unknown) => unknown,
      ) => Promise.resolve(items).then(resolve, reject),
    };
    vi.mocked(getDb).mockReturnValue({
      select: vi.fn().mockReturnValueOnce(orderQuery).mockReturnValueOnce(itemsQuery),
    } as never);
    const token = () => new Response(JSON.stringify({ data: "token" }), { status: 200 });
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(token())
      .mockResolvedValueOnce(new Response(JSON.stringify({ data: [] }), { status: 200 }))
      .mockResolvedValueOnce(token())
      .mockResolvedValueOnce(new Response(JSON.stringify({ data: [] }), { status: 200 }))
      .mockResolvedValueOnce(token())
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ success: false, error_message: "office_email: Email không hợp lệ." }),
          { status: 200 },
        ),
      )
      .mockResolvedValueOnce(token())
      .mockResolvedValueOnce(new Response(JSON.stringify({ data: { id: 126 } }), { status: 200 }));

    await expect(syncMisaOrder(bindings, 10)).resolves.toEqual({
      saleOrderId: "126",
      saleOrderNumber: "DPTORD-10",
    });

    const saleOrder = JSON.parse(String((fetchMock.mock.calls[7]?.[1] as RequestInit).body))[0];
    expect(saleOrder).not.toHaveProperty("account_name");
    expect(saleOrder.description).toContain("office_email: Email không hợp lệ.");
    expect(saleOrder.description).toContain("Ten: Jane");
    expect(saleOrder.description).toContain("SDT: 090123");
    expect(saleOrder.description).toContain("Email: jane@example.com");
  });

  it("surfaces nested MISA validation failures", async () => {
    vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ data: "token" }), { status: 200 }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ data: [] }), { status: 200 }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ data: "token" }), { status: 200 }),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            code: 0,
            results: [
              {
                success: false,
                validate_infos: [{ error_message: "SKU already exists" }],
              },
            ],
          }),
          { status: 200 },
        ),
      );

    await expect(
      createMisaProducts(bindings, [
        {
          product_code: "1",
          product_name: "Cup",
          inactive: false,
          usage_unit: "Cái",
          product_properties: "Hàng hóa",
          form_layout: "Mẫu tiêu chuẩn",
        },
      ]),
    ).rejects.toThrow("SKU already exists");
  });

  it("sends the agreed form when updating a MISA product", async () => {
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ data: "token" }), { status: 200 }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ code: 0, data: [] }), { status: 200 }),
      );
    const product = {
      product_code: "42",
      product_name: "Cup - Gold",
      inactive: false,
      usage_unit: "Cái" as const,
      product_properties: "Hàng hóa" as const,
      form_layout: "Mẫu tiêu chuẩn" as const,
    };

    await updateMisaProducts(bindings, [product]);

    expect(fetchMock.mock.calls[1]?.[0]).toBe(
      "https://developer.misa.vn/apis/amiscrm/v1/Products",
    );
    const init = fetchMock.mock.calls[1]?.[1] as RequestInit;
    expect(init.method).toBe("PUT");
    expect(init.body).toBe(JSON.stringify([product]));
  });

  it("builds the agreed variant-ID MISA product form", () => {
    expect(
      buildMisaCreateProductsPayload({
        title: { vi: "Cup" },
        variants: [{ id: 42, title: { vi: "Gold" } }],
      }),
    ).toEqual([
      {
        product_code: "42",
        product_name: "Cup - Gold",
        inactive: false,
        usage_unit: "Cái",
        product_properties: "Hàng hóa",
        form_layout: "Mẫu tiêu chuẩn",
      },
    ]);
  });

  it("sends Thuế GTGT to the MISA product form only when the variant has one", () => {
    expect(
      buildMisaCreateProductsPayload({
        title: { vi: "Cup" },
        variants: [
          { id: 1, title: { vi: "Gold" }, vatRate: "8%" },
          { id: 2, title: { vi: "Silver" }, vatRate: "KCT" },
          { id: 3, title: { vi: "Bronze" }, vatRate: null },
        ],
      }).map(({ product_code, tax }) => ({ product_code, tax })),
    ).toEqual([
      { product_code: "1", tax: "8%" },
      { product_code: "2", tax: "KCT" },
      { product_code: "3", tax: undefined },
    ]);
  });

  it("sends the checkout-computed unit price (420.000 ₫) and the ward address to the sale order", () => {
    const source = {
      order: {
        orderNumber: "ORD-2",
        customerName: "Jane",
        customerPhone: "0901234567",
        customerEmail: null,
        createdAt: new Date("2026-11-26T03:00:00.000Z"),
        primaryAddressJson: JSON.stringify({
          line1: "123 Kim Mã",
          wardCode: "00004",
          city: "Phường Ba Đình",
          province: "Thành phố Hà Nội",
          provinceCode: "01",
          country: "VN",
        }),
        shippingAddressJson: null,
        // 5 × 420.000 ₫ + 8% VAT
        totalAmount: 2_268_000,
        notes: null,
        vatDetailsJson: null,
      },
      items: [
        {
          id: 1,
          quantity: 5,
          unitPriceAmount: 420_000,
          lineSubtotalAmount: 2_100_000,
          variantSnapshotJson: JSON.stringify({ id: 42, sku: "SKU-1", title: "Gold", priceAmount: 990_000 }),
        },
      ],
    } as any;

    const payload = buildMisaSaleOrderPayload(source);
    expect(payload.sale_order_product_mappings).toEqual([
      expect.objectContaining({ product_code: "42", amount: 5, price: "420000", to_currency: 2_100_000 }),
    ]);
    expect(payload).toMatchObject({
      sale_order_amount: 2_268_000,
      shipping_address: "123 Kim Mã, Phường Ba Đình, Thành phố Hà Nội, VN",
    });
  });

  it("maps contact and sale order data using Trophy phone and variant ID", () => {
    const source = {
      order: {
        orderNumber: "ORD-1",
        customerName: "Jane",
        customerPhone: "090-123",
        customerEmail: "jane@example.com",
        createdAt: new Date("2026-08-15T17:00:00.000Z"),
        primaryAddressJson: JSON.stringify({
          line1: "1 Main",
          city: "HCM",
          country: "VN",
        }),
        shippingAddressJson: null,
        subtotalAmount: 10000,
        vatAmount: 0,
        totalAmount: 10000,
        notes: null,
        vatDetailsJson: null,
      },
      items: [
        {
          id: 1,
          quantity: 2,
          unitPriceAmount: 5000,
          lineSubtotalAmount: 10000,
          variantSnapshotJson: JSON.stringify({
            id: 42,
            sku: "SKU-1",
            title: "Gold",
          }),
        },
      ],
    } as any;
    expect(buildMisaCustomerPayload(source)).toEqual({
      form_layout: "Mẫu tiêu chuẩn",
      account_number: "KH-090123",
      account_name: "Jane",
      is_personal: true,
      office_tel: "090123",
      office_email: "jane@example.com",
      billing_address: "1 Main, HCM, VN",
      shipping_address: "1 Main, HCM, VN",
    });
    expect(buildMisaContactPayload(source, "KH-090123")).toEqual({
      form_layout: "Mẫu tiêu chuẩn",
      contact_code: "LH-090123",
      contact_name: "Jane",
      account_name: "KH-090123",
      mobile: "090123",
      email: "jane@example.com",
    });
    expect(buildMisaSaleOrderPayload(source)).toEqual({
      sale_order_no: "DPTORD-1",
      sale_order_name: "Đơn hàng bán cho Jane",
      sale_order_date: "16/08/2026",
      account_name: "KH-090123",
      shipping_contact_name: "Jane",
      billing_account: "KH-090123",
      phone: "090123",
      sale_order_amount: 10000,
      to_currency_summary: "10000",
      tax_summary: "0",
      total_summary: "10000",
      form_layout: "Mẫu tiêu chuẩn",
      billing_address: "1 Main, HCM, VN",
      shipping_address: "1 Main, HCM, VN",
      sale_order_product_mappings: [
        {
          product_code: "42",
          amount: 2,
          shipping_amount: 2,
          price: "5000",
          to_currency: 10000,
          description: "Gold",
        },
      ],
    });
    expect(() =>
      buildMisaSaleOrderPayload({
        ...source,
        items: [
          {
            ...source.items[0],
            variantSnapshotJson: JSON.stringify({
              title: "Gold",
              sku: "SKU-1",
            }),
          },
        ],
      } as never),
    ).toThrow("has no variant ID");
  });

  it("sends VAT rate, VAT amount and totals per line from the checkout quote", () => {
    const source = {
      order: {
        orderNumber: "ORD-2",
        customerName: "Jane",
        customerPhone: "090-123",
        customerEmail: null,
        createdAt: new Date("2026-11-29T03:00:00.000Z"),
        primaryAddressJson: null,
        shippingAddressJson: null,
        subtotalAmount: 300000,
        vatAmount: 16000,
        totalAmount: 316000,
        notes: null,
        vatDetailsJson: null,
        quoteSnapshotJson: JSON.stringify({
          lines: [
            { variantId: 42, quantity: 2, unitPriceAmount: 100000, lineSubtotalAmount: 200000, vatRate: "8%", vatAmount: 16000 },
            { variantId: 7, quantity: 1, unitPriceAmount: 100000, lineSubtotalAmount: 100000, vatRate: "KCT", vatAmount: 0 },
          ],
        }),
      },
      // Read back in any order: the quote lines follow the item ids.
      items: [
        { id: 12, quantity: 1, unitPriceAmount: 100000, lineSubtotalAmount: 100000, variantSnapshotJson: JSON.stringify({ id: 7, title: "Silver" }) },
        { id: 11, quantity: 2, unitPriceAmount: 100000, lineSubtotalAmount: 200000, variantSnapshotJson: JSON.stringify({ id: 42, title: "Gold" }) },
      ],
    } as any;

    const payload = buildMisaSaleOrderPayload(source);

    expect(payload).toMatchObject({
      sale_order_amount: 316000,
      to_currency_summary: "300000",
      tax_summary: "16000",
      total_summary: "316000",
    });
    expect(payload.sale_order_product_mappings).toEqual([
      { product_code: "42", amount: 2, shipping_amount: 2, price: "100000", to_currency: 200000, tax_percent: "8%", tax: 16000, total: 216000, description: "Gold" },
      { product_code: "7", amount: 1, shipping_amount: 1, price: "100000", to_currency: 100000, tax_percent: "KCT", tax: 0, total: 100000, description: "Silver" },
    ]);
  });

  it("leaves line VAT out when the order has no matching checkout quote", () => {
    const source = {
      order: {
        orderNumber: "ORD-3",
        customerName: "Jane",
        customerPhone: "090-123",
        customerEmail: null,
        createdAt: new Date("2026-11-29T03:00:00.000Z"),
        primaryAddressJson: null,
        shippingAddressJson: null,
        subtotalAmount: 10000,
        vatAmount: 800,
        totalAmount: 10800,
        notes: null,
        vatDetailsJson: null,
        quoteSnapshotJson: JSON.stringify({ lines: [{ variantId: 99, lineSubtotalAmount: 10000, vatRate: "8%", vatAmount: 800 }] }),
      },
      items: [{ id: 1, quantity: 1, unitPriceAmount: 10000, lineSubtotalAmount: 10000, variantSnapshotJson: JSON.stringify({ id: 42, title: "Gold" }) }],
    } as any;

    const [line] = buildMisaSaleOrderPayload(source).sale_order_product_mappings;

    expect(line).not.toHaveProperty("tax");
    expect(line).not.toHaveProperty("tax_percent");
    expect(buildMisaSaleOrderPayload(source).tax_summary).toBe("800");
  });

  it("includes the short payment reference in the MISA sale order description", () => {
    const source = {
      order: {
        id: 123,
        orderNumber: "ORD-1",
        customerName: "Jane",
        customerPhone: "090-123",
        customerEmail: null,
        primaryAddressJson: null,
        shippingAddressJson: null,
        totalAmount: 10000,
        notes: "Please call before delivery.",
        vatDetailsJson: null,
      },
      items: [
        {
          id: 1,
          quantity: 1,
          unitPriceAmount: 10000,
          lineSubtotalAmount: 10000,
          variantSnapshotJson: JSON.stringify({
            id: 42,
            sku: "SKU-1",
            title: "Gold",
          }),
        },
      ],
    } as any;

    expect(buildMisaSaleOrderPayload(source).description).toBe(
      "GHI CHU KHACH\nPlease call before delivery.",
    );
  });

  it("uses the Jetpay order reference as the MISA sale order number and omits an empty description", () => {
    const source = {
      order: {
        id: 123,
        orderNumber: "123",
        paymentDescription: "DPT123 TROPHY",
        customerName: "Jane",
        customerPhone: "090-123",
        customerEmail: null,
        primaryAddressJson: null,
        shippingAddressJson: null,
        totalAmount: 10000,
        notes: null,
        vatDetailsJson: null,
      },
      items: [],
    } as any;

    const payload = buildMisaSaleOrderPayload(source);
    expect(payload.sale_order_no).toBe("DPT123");
    expect(payload).not.toHaveProperty("description");
  });

  it("lists the shopper's name, phone and email when MISA rejects the Customer", () => {
    const source = {
      order: {
        id: 7,
        orderNumber: "7",
        createdAt: new Date("2026-08-16T00:00:00Z"),
        customerName: "Jane",
        customerPhone: "090-123",
        customerEmail: "jane@example.com",
        primaryAddressJson: null,
        shippingAddressJson: null,
        totalAmount: 10000,
        notes: null,
        vatDetailsJson: null,
      },
      items: [],
    } as any;

    const payload = buildMisaSaleOrderPayload(source, undefined, undefined, undefined, {
      kind: "rejected",
      message: "office_email: invalid",
    });
    expect(payload.description).toBe(
      [
        "CANH BAO KHACH HANG",
        "Khong tao duoc Customer tren MISA: office_email: invalid",
        "SaleOrder chua duoc gan Customer. Admin tao/gan Customer thu cong.",
        "Ten: Jane",
        "SDT: 090123",
        "Email: jane@example.com",
      ].join("\n"),
    );
    expect(payload).not.toHaveProperty("account_name");
  });

  it("includes the Trophy admin order URL from the configured admin origin", () => {
    const source = {
      order: {
        id: 53,
        orderNumber: "53",
        customerName: "Jane",
        customerPhone: "090-123",
        customerEmail: null,
        primaryAddressJson: null,
        shippingAddressJson: null,
        totalAmount: 10000,
        notes: null,
        vatDetailsJson: null,
      },
      items: [
        {
          id: 1,
          quantity: 1,
          unitPriceAmount: 10000,
          lineSubtotalAmount: 10000,
          variantSnapshotJson: JSON.stringify({ id: 42, title: "Gold" }),
        },
      ],
    } as any;

    expect(
      buildMisaSaleOrderPayload(
        source,
        undefined,
        undefined,
        undefined,
        null,
        false,
        "https://trophy-admin.pages.dev/",
      ).description,
    ).toContain("TROPHY ADMIN\nhttps://trophy-admin.pages.dev/orders/53");
  });

  it("maps billing and shipping addresses and preserves VAT request details in the order description", () => {
    const source = {
      order: {
        orderNumber: "ORD-VAT-1",
        customerName: "Jane",
        customerPhone: "090-123",
        customerEmail: "jane@example.com",
        primaryAddressJson: JSON.stringify({
          line1: "1 Nguyen Hue",
          line2: "Floor 2",
          city: "Ho Chi Minh City",
          province: "Ho Chi Minh City",
          postalCode: "700000",
          country: "VN",
        }),
        shippingAddressJson: JSON.stringify({
          recipientName: "John",
          recipientPhone: "090-456",
          address: { line1: "2 Le Loi", city: "Da Nang", country: "VN" },
        }),
        totalAmount: 10000,
        notes: "Please call before delivery.",
        vatDetailsJson: JSON.stringify({
          name: "Trophy Co.",
          taxId: "0314042508",
          email: "accounting@trophy.test",
          address: "1 Nguyen Hue, Ho Chi Minh City",
        }),
      },
      items: [
        {
          id: 1,
          quantity: 1,
          unitPriceAmount: 10000,
          lineSubtotalAmount: 10000,
          variantSnapshotJson: JSON.stringify({
            id: 42,
            sku: "SKU-1",
            title: "Gold",
          }),
        },
      ],
    } as any;

    expect(buildMisaCustomerPayload(source)).toMatchObject({
      form_layout: "Mẫu tiêu chuẩn",
      account_number: "KH-TAX-0314042508",
      account_name: "Trophy Co.",
      is_personal: false,
      tax_code: "0314042508",
      office_email: "accounting@trophy.test",
      billing_address: "1 Nguyen Hue, Ho Chi Minh City",
    });
    expect(buildMisaSaleOrderPayload(source)).toMatchObject({
      description: [
        "YEU CAU XUAT HOA DON",
        "Don vi: Trophy Co.",
        "MST: 0314042508",
        "Email hoa don: accounting@trophy.test",
        "Dia chi hoa don: 1 Nguyen Hue, Ho Chi Minh City",
        "",
        "GHI CHU KHACH",
        "Please call before delivery.",
      ].join("\n"),
      shipping_address: "2 Le Loi, Da Nang, VN",
    });
  });

  it("creates an unlinked SaleOrder payload with an admin warning when the VAT tax code already exists", () => {
    const source = {
      order: {
        orderNumber: "ORD-VAT-DUPLICATE",
        customerName: "Jane",
        customerPhone: "090-123",
        customerEmail: "jane@example.com",
        primaryAddressJson: null,
        shippingAddressJson: null,
        totalAmount: 10000,
        notes: null,
        vatDetailsJson: JSON.stringify({
          name: "Trophy Co.",
          taxId: "0314042508",
          email: "accounting@trophy.test",
          address: "1 Nguyen Hue",
        }),
      },
      items: [
        {
          id: 1,
          quantity: 1,
          unitPriceAmount: 10000,
          lineSubtotalAmount: 10000,
          variantSnapshotJson: JSON.stringify({
            id: 42,
            sku: "SKU-1",
            title: "Gold",
          }),
        },
      ],
    } as any;

    expect(
      buildMisaSaleOrderPayload(source, undefined, undefined, undefined, { kind: "duplicate_tax_code" }),
    ).toMatchObject({
      sale_order_no: "DPTORD-VAT-DUPLICATE",
      description: expect.stringContaining(
        "MST 0314042508 da ton tai tren MISA",
      ),
    });
    expect(
      buildMisaSaleOrderPayload(source, undefined, undefined, undefined, { kind: "duplicate_tax_code" }),
    ).not.toHaveProperty("account_name");
    expect(
      buildMisaSaleOrderPayload(source, undefined, undefined, undefined, { kind: "duplicate_tax_code" }),
    ).not.toHaveProperty("contact_name");
  });

  it("uses a normalized VAT tax ID as the stable MISA company customer key", () => {
    const source = {
      order: {
        customerName: "Jane",
        customerPhone: "090-123",
        customerEmail: "jane@example.com",
        primaryAddressJson: null,
        shippingAddressJson: null,
        vatDetailsJson: JSON.stringify({
          name: "Trophy Co.",
          taxId: " 0314 042 508 ",
        }),
      },
      items: [],
    } as any;

    expect(buildMisaCustomerPayload(source)).toMatchObject({
      account_number: "KH-TAX-0314042508",
      account_name: "Trophy Co.",
      is_personal: false,
      tax_code: "0314042508",
    });
  });

  it("reports missing MISA credentials as unconfigured", () => {
    expect(isMisaConfigured({} as never)).toBe(false);
  });
});

describe("MISA token cache", () => {
  beforeEach(() => resetMisaTokenCache({ enabled: true }));
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

  it("requests the token once for consecutive calls", async () => {
    const fetchMock = vi.fn(async (url: string) =>
      String(url).endsWith("/Account")
        ? json({ success: true, data: "tok" })
        : json({ success: true, data: [] }),
    );
    vi.stubGlobal("fetch", fetchMock);

    await findMisaContactsByCodes(bindings, ["A"]);
    await findMisaContactsByCodes(bindings, ["B"]);

    expect(fetchMock.mock.calls.filter(([u]) => String(u).endsWith("/Account"))).toHaveLength(1);
    vi.unstubAllGlobals();
  });

  it("refreshes the token once when MISA answers 401", async () => {
    let tokenCount = 0;
    let dataCount = 0;
    const fetchMock = vi.fn(async (url: string) => {
      if (String(url).endsWith("/Account")) return json({ success: true, data: `tok${++tokenCount}` });
      return ++dataCount === 1 ? json({ success: false }, 401) : json({ success: true, data: [] });
    });
    vi.stubGlobal("fetch", fetchMock);

    await expect(findMisaContactsByCodes(bindings, ["A"])).resolves.toEqual([]);
    expect(tokenCount).toBe(2);
    vi.unstubAllGlobals();
  });
});

describe("MISA payment status", () => {
  it("maps received amounts to MISA pay_status values", () => {
    expect(resolveMisaPayStatus(0, 100_000)).toBe("Chưa thanh toán");
    expect(resolveMisaPayStatus(40_000, 100_000)).toBe("Đã thanh toán một phần");
    expect(resolveMisaPayStatus(100_000, 100_000)).toBe("Đã thanh toán");
    expect(resolveMisaPayStatus(120_000, 100_000)).toBe("Đã thanh toán");
  });

  it("PUTs pay_status, total_receipted_amount and paid_date for a fully paid order", async () => {
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(new Response(JSON.stringify({ data: "token" }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ success: true }), { status: 200 }));

    await updateMisaSaleOrderPayment(bindings, {
      saleOrderId: "555",
      paidAmount: 907_200,
      totalAmount: 907_200,
      paidAt: new Date("2026-07-05T03:00:00.000Z"),
    });

    expect(fetchMock.mock.calls[1]?.[0]).toBe("https://developer.misa.vn/apis/amiscrm/v1/SaleOrders");
    const init = fetchMock.mock.calls[1]?.[1] as RequestInit;
    expect(init.method).toBe("PUT");
    const [body] = JSON.parse(String(init.body));
    expect(body).toMatchObject({
      id: "555",
      form_layout: "Mẫu tiêu chuẩn",
      pay_status: "Đã thanh toán",
      total_receipted_amount: 907_200,
    });
    expect(body.paid_date).toBeTruthy();
  });

  it("omits paid_date while the order is only partially paid", async () => {
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(new Response(JSON.stringify({ data: "token" }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ success: true }), { status: 200 }));

    await updateMisaSaleOrderPayment(bindings, { saleOrderId: "555", paidAmount: 100, totalAmount: 1000, paidAt: null });

    const [body] = JSON.parse(String((fetchMock.mock.calls[1]?.[1] as RequestInit).body));
    expect(body).toEqual({
      id: "555",
      form_layout: "Mẫu tiêu chuẩn",
      pay_status: "Đã thanh toán một phần",
      total_receipted_amount: 100,
    });
  });
});
