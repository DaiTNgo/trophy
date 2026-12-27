import { DEFAULT_TEMPLATE } from "@trophy/customization";
import { beforeEach, describe, expect, it, vi } from "vite-plus/test";

vi.mock("../../db/client", () => ({
  getDb: vi.fn(),
}));

vi.mock("../../lib/misa", () => ({
  isMisaConfigured: vi.fn(() => false),
  isDuplicateMisaTaxCode: (error: unknown) =>
    error instanceof Error && /^tax_code:/i.test(error.message) && /trùng/i.test(error.message),
  validateMisaCheckoutCustomer: vi.fn(),
  MisaRequestError: class MisaRequestError extends Error {
    resource = "/Customers";
  },
}));

vi.mock("../../lib/misa-order-retry", () => ({
  syncQueuedMisaOrder: vi.fn(async () => undefined),
}));

vi.mock("../../lib/bankhub-payments", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../lib/bankhub-payments")>()),
  initializeBankhubForOrder: vi.fn(async (_db: unknown, _env: unknown, order: unknown) => order),
  initializeBankhubForOrderId: vi.fn(async () => null),
  retryBankhubInitialization: vi.fn(),
}));

vi.mock("../../lib/pricing/store", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../lib/pricing/store")>()),
  getPricingConfigStore: vi.fn(),
}));

vi.mock("../../lib/pricing/variant-pricing", () => ({
  loadVariantPricing: vi.fn(),
}));

import { getDb } from "../../db/client";
import { clearActiveConfigCache } from "../../lib/pricing/active-config";
import { getPricingConfigStore } from "../../lib/pricing/store";
import { createSeededPricingStore } from "../../lib/pricing/testing";
import { loadVariantPricing } from "../../lib/pricing/variant-pricing";
import {
  initializeBankhubForOrder,
  initializeBankhubForOrderId,
  retryBankhubInitialization,
} from "../../lib/bankhub-payments";
import { isMisaConfigured, MisaRequestError, validateMisaCheckoutCustomer } from "../../lib/misa";
import { syncQueuedMisaOrder } from "../../lib/misa-order-retry";
import { createCheckoutAccessToken, storefrontOrdersRoute } from "./orders";

function createQueryChain({
  getQueue,
  selectQueue,
}: {
  getQueue: unknown[];
  selectQueue: unknown[];
}) {
  const chain: any = {
    from: vi.fn(() => chain),
    where: vi.fn(() => chain),
    orderBy: vi.fn(() => chain),
    limit: vi.fn((count?: number) => {
      if (count !== 1) return chain;
      const row = getQueue.shift() ?? null;
      return Promise.resolve(row === null ? [] : [row]);
    }),
    offset: vi.fn(() => chain),
    innerJoin: vi.fn(() => chain),
    leftJoin: vi.fn(() => chain),
    returning: vi.fn(() => chain),
    values: vi.fn(() => chain),
    then: (resolve: (value: unknown) => unknown, reject?: (reason: unknown) => unknown) =>
      Promise.resolve(selectQueue.shift() ?? []).then(resolve, reject),
  };

  return chain;
}

function createMockDb() {
  const getQueue: unknown[] = [];
  const selectQueue: unknown[] = [];
  const valuesCalls: unknown[] = [];
  const updateValuesCalls: unknown[] = [];
  const returningQueue: unknown[] = [];

  const db: any = {
    getQueue,
    selectQueue,
    valuesCalls,
    updateValuesCalls,
    returningQueue,
    transaction: vi.fn(async (fn: (tx: unknown) => unknown) => fn(db)),
    select: vi.fn(() => createQueryChain({ getQueue, selectQueue })),
    insert: vi.fn(() => {
      const chain = createQueryChain({ getQueue, selectQueue });
      chain.values = vi.fn((value: unknown) => {
        valuesCalls.push(value);
        return chain;
      });
      chain.returning = vi.fn(async () => returningQueue.shift() ?? []);
      return chain;
    }),
    update: vi.fn(() => {
      const chain = createQueryChain({ getQueue, selectQueue });
      chain.set = vi.fn((value: unknown) => {
        updateValuesCalls.push(value);
        return chain;
      });
      return chain;
    }),
  };

  return db;
}

describe("storefront orders route", () => {
  let db: ReturnType<typeof createMockDb>;

  beforeEach(() => {
    db = createMockDb();
    vi.mocked(getDb).mockReturnValue(db as never);
    vi.mocked(isMisaConfigured).mockReturnValue(false);
    vi.mocked(syncQueuedMisaOrder).mockClear();
    vi.mocked(validateMisaCheckoutCustomer).mockReset();
    vi.mocked(initializeBankhubForOrder)
      .mockReset()
      .mockImplementation(async (_db, _env, order) => order);
    vi.mocked(initializeBankhubForOrderId).mockReset().mockResolvedValue(null);
    vi.mocked(retryBankhubInitialization).mockReset();
    clearActiveConfigCache();
    vi.mocked(getPricingConfigStore).mockReturnValue(createSeededPricingStore());
    vi.mocked(loadVariantPricing)
      .mockReset()
      .mockResolvedValue([
        { variantId: 10, productId: 1, referencePriceAmount: 200_000, vatRate: "8%" },
      ]);
  });

  const validPayload = {
    customer: {
      name: "John Doe",
      phone: "(012) 345-6789",
      email: "john@example.com",
    },
    shipping: {
      primaryAddress: {
        line1: "123 Kim Mã",
        wardCode: "00004",
      },
      shipToDifferentAddress: false,
    },
    payment: { method: "bank_transfer" },
    // 2 × round1000(200.000 ₫ × 210%) = 840.000 ₫ + 8% VAT 67.200 ₫
    daysOptionKey: "1-2",
    expectedTotalAmount: 907_200,
    notes: "Please call before delivery.",
    vat: {
      name: "Trophy Co.",
      taxId: "0314042508",
      email: "accounting@trophy.test",
      address: "1 Nguyen Hue, Ho Chi Minh City",
    },
    items: [
      {
        productId: 1,
        variantId: 10,
        quantity: 2,
      },
    ],
  };

  it("creates a bank transfer order, stores the selected payment method, and returns signed checkout access", async () => {
    db.getQueue.push(
      {
        id: 1,
        title: "Champion Cup",
        handle: "champion-cup",
        status: "published",
      },
      {
        id: 10,
        productId: 1,
        title: "Gold",
        sku: "SKU-1",
        priceAmount: 5000,
        referencePriceAmount: 200_000,
        vatRate: "8%",
      },
      { assetId: "asset-1", position: 0 },
      null,
    );
    db.returningQueue.push([{ id: 123, createdAt: new Date("2026-07-05T00:00:00.000Z") }]);

    const res = await storefrontOrdersRoute.request("/", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(validPayload),
    });

    expect(res.status).toBe(201);
    const body = (await res.json()) as any;
    expect(body.order.orderNumber).toBe("123");
    expect(body.order).not.toHaveProperty("paymentReference");
    expect(body.order.paymentStatus).toBe("pending");
    expect(body.order).not.toHaveProperty("status");
    expect(body.order).not.toHaveProperty("fulfillmentStatus");
    expect(vi.mocked(initializeBankhubForOrderId).mock.calls[0]?.[2]).toBe(123);

    expect(db.valuesCalls[0]).toMatchObject({
      paymentMethod: "bank_transfer",
      customerPhone: "0123456789",
      notes: "Please call before delivery.",
      vatDetailsJson: JSON.stringify(validPayload.vat),
    });
    expect(db.updateValuesCalls[0]).toEqual({ orderNumber: "123" });
    expect(body.order.checkoutAccessToken).toMatch(/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/);
    expect(body.order.checkoutAccessExpiresAt).toBeTruthy();
  });

  it("replays the existing order when the same Idempotency-Key is sent again", async () => {
    db.getQueue.push({
      id: 123,
      orderNumber: "123",
      paymentStatus: "pending",
      subtotalAmount: 840_000,
      vatAmount: 67_200,
      totalAmount: 907_200,
      currencyCode: "VND",
      itemCount: 2,
      createdAt: new Date("2026-07-05T00:00:00.000Z"),
    });

    const res = await storefrontOrdersRoute.request("/", {
      method: "POST",
      headers: { "Content-Type": "application/json", "Idempotency-Key": "key-12345678" },
      body: JSON.stringify(validPayload),
    });

    expect(res.status).toBe(200);
    const body = (await res.json()) as any;
    expect(body.order).toMatchObject({ id: 123, orderNumber: "123", totalAmount: 907_200 });
    expect(body.order.checkoutAccessToken).toBeTruthy();
    expect(db.valuesCalls).toHaveLength(0);
    expect(initializeBankhubForOrderId).not.toHaveBeenCalled();
  });

  it("rejects a malformed Idempotency-Key", async () => {
    const res = await storefrontOrdersRoute.request("/", {
      method: "POST",
      headers: { "Content-Type": "application/json", "Idempotency-Key": "bad key!" },
      body: JSON.stringify(validPayload),
    });
    expect(res.status).toBe(400);
    expect(db.valuesCalls).toHaveLength(0);
  });

  it("stores the Idempotency-Key and creates the order inside one transaction", async () => {
    db.getQueue.push(
      null, // no existing order for the key
      { id: 1, title: "Champion Cup", handle: "champion-cup", status: "published" },
      {
        id: 10,
        productId: 1,
        title: "Gold",
        sku: "SKU-1",
        priceAmount: 5000,
        referencePriceAmount: 200_000,
        vatRate: "8%",
      },
      { assetId: "asset-1", position: 0 },
      null,
    );
    db.returningQueue.push([{ id: 123, createdAt: new Date("2026-07-05T00:00:00.000Z") }]);

    const res = await storefrontOrdersRoute.request("/", {
      method: "POST",
      headers: { "Content-Type": "application/json", "Idempotency-Key": "key-12345678" },
      body: JSON.stringify(validPayload),
    });

    expect(res.status).toBe(201);
    expect(db.transaction).toHaveBeenCalledTimes(1);
    expect(db.valuesCalls[0]).toMatchObject({ idempotencyKey: "key-12345678" });
  });

  it("still creates the order when BankHub initialization throws", async () => {
    db.getQueue.push(
      { id: 1, title: "Champion Cup", handle: "champion-cup", status: "published" },
      {
        id: 10,
        productId: 1,
        title: "Gold",
        sku: "SKU-1",
        priceAmount: 5000,
        referencePriceAmount: 200_000,
        vatRate: "8%",
      },
      { assetId: "asset-1", position: 0 },
      null,
    );
    db.returningQueue.push([{ id: 125, createdAt: new Date("2026-07-05T00:00:00.000Z") }]);
    vi.mocked(initializeBankhubForOrderId).mockRejectedValue(new Error("connection reset"));
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);

    const res = await storefrontOrdersRoute.request("/", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(validPayload),
    });

    expect(res.status).toBe(201);
    expect(((await res.json()) as any).order.orderNumber).toBe("125");
    consoleError.mockRestore();
  });

  it("prices the order from the reference price, ward region and production time, storing VAT and a quote snapshot", async () => {
    db.getQueue.push(
      { id: 1, title: "Champion Cup", handle: "champion-cup", status: "published" },
      {
        id: 10,
        productId: 1,
        title: "Gold",
        sku: "SKU-1",
        priceAmount: 990_000,
        referencePriceAmount: 200_000,
        vatRate: "8%",
      },
      { assetId: "asset-1", position: 0 },
      null,
    );
    db.returningQueue.push([{ id: 124, createdAt: new Date("2026-07-05T00:00:00.000Z") }]);

    const res = await storefrontOrdersRoute.request("/", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(validPayload),
    });

    expect(res.status).toBe(201);
    expect(((await res.json()) as any).order).toMatchObject({
      subtotalAmount: 840_000,
      vatAmount: 67_200,
      totalAmount: 907_200,
    });
    const order = db.valuesCalls[0];
    expect(order).toMatchObject({
      wardCode: "00004",
      subtotalAmount: 840_000,
      vatAmount: 67_200,
      totalAmount: 907_200,
    });
    expect(JSON.parse(order.primaryAddressJson)).toEqual({
      line1: "123 Kim Mã",
      wardCode: "00004",
      city: "Phường Ba Đình",
      province: "Thành phố Hà Nội",
      provinceCode: "01",
      country: "VN",
    });
    expect(JSON.parse(order.quoteSnapshotJson)).toMatchObject({
      pricingVersionId: 1,
      zoningVersionId: 2,
      ward: { code: "00004", name: "Phường Ba Đình", provinceName: "Thành phố Hà Nội" },
      region: "NOI_THANH",
      quantityBand: { min: 1, max: 10 },
      daysRange: { key: "1-2", daysMin: 1, daysMax: 2 },
      coefficientBps: 21000,
      seasonFactorBps: 10000,
      lines: [
        {
          variantId: 10,
          quantity: 2,
          referencePriceAmount: 200_000,
          unitPriceAmount: 420_000,
          lineSubtotalAmount: 840_000,
          vatAmount: 67_200,
        },
      ],
    });
    expect(db.valuesCalls[1]).toMatchObject({
      unitPriceAmount: 420_000,
      lineSubtotalAmount: 840_000,
    });
  });

  it("rejects with 409 quote_changed and the new quote when the expected total differs", async () => {
    db.getQueue.push(
      { id: 1, title: "Champion Cup", handle: "champion-cup", status: "published" },
      {
        id: 10,
        productId: 1,
        title: "Gold",
        sku: "SKU-1",
        priceAmount: null,
        referencePriceAmount: 200_000,
      },
      { assetId: "asset-1", position: 0 },
      null,
    );

    const res = await storefrontOrdersRoute.request("/", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...validPayload, expectedTotalAmount: 2_268_000 }),
    });

    expect(res.status).toBe(409);
    const body = (await res.json()) as any;
    expect(body.code).toBe("quote_changed");
    expect(body.quote.selection.totalAmount).toBe(907_200);
    expect(db.valuesCalls).toHaveLength(0);
  });

  it("rejects a variant without reference price with 422 variant_unpurchasable", async () => {
    db.getQueue.push(
      { id: 1, title: "Champion Cup", handle: "champion-cup", status: "published" },
      {
        id: 10,
        productId: 1,
        title: "Gold",
        sku: "SKU-1",
        priceAmount: 300_000,
        referencePriceAmount: null,
      },
      { assetId: "asset-1", position: 0 },
      null,
    );
    vi.mocked(loadVariantPricing).mockResolvedValue([
      { variantId: 10, productId: 1, referencePriceAmount: null, vatRate: null },
    ]);

    const res = await storefrontOrdersRoute.request("/", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(validPayload),
    });

    expect(res.status).toBe(422);
    expect(await res.json()).toMatchObject({ code: "variant_unpurchasable", variantIds: [10] });
    expect(db.valuesCalls).toHaveLength(0);
  });

  it("rejects an order to an unserved region with 422 region_not_served", async () => {
    db.getQueue.push(
      { id: 1, title: "Champion Cup", handle: "champion-cup", status: "published" },
      {
        id: 10,
        productId: 1,
        title: "Gold",
        sku: "SKU-1",
        priceAmount: null,
        referencePriceAmount: 200_000,
      },
      { assetId: "asset-1", position: 0 },
      null,
    );

    const res = await storefrontOrdersRoute.request("/", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        ...validPayload,
        shipping: {
          primaryAddress: { line1: "1 Cô Tô", wardCode: "07192" },
          shipToDifferentAddress: false,
        },
      }),
    });

    expect(res.status).toBe(422);
    expect(await res.json()).toMatchObject({ code: "region_not_served" });
  });

  it("rejects a ward code absent from the active zoning with 422 ward_unknown", async () => {
    db.getQueue.push(
      { id: 1, title: "Champion Cup", handle: "champion-cup", status: "published" },
      {
        id: 10,
        productId: 1,
        title: "Gold",
        sku: "SKU-1",
        priceAmount: null,
        referencePriceAmount: 200_000,
      },
      { assetId: "asset-1", position: 0 },
      null,
    );

    const res = await storefrontOrdersRoute.request("/", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        ...validPayload,
        shipping: {
          primaryAddress: { line1: "1 Đâu đó", wardCode: "99999" },
          shipToDifferentAddress: false,
        },
      }),
    });

    expect(res.status).toBe(422);
    expect(await res.json()).toMatchObject({ code: "ward_unknown" });
  });

  const bankSnapshot = {
    bankCode: "VCB",
    bankName: "Ngân hàng TMCP Ngoại thương Việt Nam",
    bankAccountNumber: "9987996745",
    bankAccountName: "CTCP PHUNG THI",
    branchName: null,
    bankLogoUrl: "https://bankhub.test/vcb.svg",
  };

  function pendingOrder(overrides: Record<string, unknown> = {}) {
    return {
      id: 123,
      orderNumber: "ORD-ABC-1234",
      totalAmount: 10000,
      paidAmount: 0,
      currencyCode: "VND",
      paymentMethod: "bank_transfer",
      paymentStatus: "pending",
      bankhubStatus: "initialized",
      paymentDescription: "DH123",
      vietQrUrl: "https://qr.test/123.png",
      bankhubBankJson: JSON.stringify(bankSnapshot),
      createdAt: new Date("2026-08-09T00:00:00.000Z"),
      ...overrides,
    };
  }

  async function paymentQuery(path: string) {
    const orderNumber = "ORD-ABC-1234";
    const bindings = { BETTER_AUTH_SECRET: "test-secret" } as never;
    const { token } = await createCheckoutAccessToken(bindings, orderNumber);
    return storefrontOrdersRoute.request(
      `${path}?orderNumber=${orderNumber}&accessToken=${encodeURIComponent(token)}`,
      undefined,
      bindings,
    );
  }

  it("returns BankHub payment instructions only with a valid signed checkout token", async () => {
    db.getQueue.push(pendingOrder());

    const res = await paymentQuery("/payment-instructions");

    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toEqual({
      order: {
        orderNumber: "ORD-ABC-1234",
        totalAmount: 10000,
        paidAmount: 0,
        currencyCode: "VND",
        paymentMethod: "bank_transfer",
        paymentStatus: "pending",
        createdAt: "2026-08-09T00:00:00.000Z",
        bankhubStatus: "initialized",
        paymentDescription: "DH123",
        vietQrUrl: "https://qr.test/123.png",
        retryAvailableAt: null,
      },
      bank: bankSnapshot,
    });
    expect(initializeBankhubForOrder).not.toHaveBeenCalled();
  });

  it("only reads payment instructions: a failed BankHub init is not retried by GET", async () => {
    db.getQueue.push(
      pendingOrder({
        bankhubStatus: "failed",
        paymentDescription: null,
        vietQrUrl: null,
        bankhubBankJson: null,
      }),
    );

    const res = await paymentQuery("/payment-instructions");
    const body = (await res.json()) as any;

    expect(res.status).toBe(200);
    expect(body.order).toMatchObject({
      bankhubStatus: "failed",
      paymentDescription: null,
      vietQrUrl: null,
    });
    expect(body.bank).toBeNull();
    expect(initializeBankhubForOrder).not.toHaveBeenCalled();
    expect(retryBankhubInitialization).not.toHaveBeenCalled();
  });

  it("tells the shopper when the next retry is allowed", async () => {
    const retryAt = new Date(Date.now() + 20_000);
    db.getQueue.push(pendingOrder({ bankhubStatus: "failed", bankhubNextAttemptAt: retryAt }));

    const body = (await (await paymentQuery("/payment-instructions")).json()) as any;

    expect(body.order.retryAvailableAt).toBe(retryAt.toISOString());
  });

  async function retryRequest(body: unknown) {
    return storefrontOrdersRoute.request(
      "/payment-instructions/retry",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      },
      { BETTER_AUTH_SECRET: "test-secret" } as never,
    );
  }

  async function signedRetryBody() {
    const { token } = await createCheckoutAccessToken(
      { BETTER_AUTH_SECRET: "test-secret" } as never,
      "ORD-ABC-1234",
    );
    return { orderNumber: "ORD-ABC-1234", accessToken: token };
  }

  it("retries BankHub through POST and returns the fresh instructions", async () => {
    vi.mocked(retryBankhubInitialization).mockResolvedValue({
      status: "retried",
      order: pendingOrder() as never,
    });

    const res = await retryRequest(await signedRetryBody());
    const body = (await res.json()) as any;

    expect(res.status).toBe(200);
    expect(retryBankhubInitialization).toHaveBeenCalledWith(db, expect.anything(), "ORD-ABC-1234");
    expect(body.order).toMatchObject({
      bankhubStatus: "initialized",
      paymentDescription: "DH123",
      retryAvailableAt: null,
    });
    expect(body.bank.bankAccountNumber).toBe("9987996745");
  });

  it("answers a retry during the cooldown with the current state and the next allowed time", async () => {
    const retryAt = new Date(Date.now() + 25_000);
    vi.mocked(retryBankhubInitialization).mockResolvedValue({
      status: "cooling_down",
      order: pendingOrder({ bankhubStatus: "failed", bankhubNextAttemptAt: retryAt }) as never,
    });

    const res = await retryRequest(await signedRetryBody());
    const body = (await res.json()) as any;

    expect(res.status).toBe(200);
    expect(body.order).toMatchObject({
      bankhubStatus: "failed",
      retryAvailableAt: retryAt.toISOString(),
    });
    expect(body.bank).toBeNull();
  });

  it("refuses a retry for an order that is no longer awaiting payment", async () => {
    vi.mocked(retryBankhubInitialization).mockResolvedValue({
      status: "not_awaiting_payment",
      order: pendingOrder({ paymentStatus: "paid" }) as never,
    });

    const res = await retryRequest(await signedRetryBody());

    expect(res.status).toBe(409);
    await expect(res.json()).resolves.toEqual({ error: "Order is not awaiting payment" });
  });

  it("rejects a retry with an invalid checkout token without touching BankHub", async () => {
    const res = await retryRequest({ orderNumber: "ORD-ABC-1234", accessToken: "invalid.token" });

    expect(res.status).toBe(404);
    expect(retryBankhubInitialization).not.toHaveBeenCalled();
  });

  it("rejects a retry without payment access fields", async () => {
    const res = await retryRequest({ orderNumber: "ORD-ABC-1234" });

    expect(res.status).toBe(400);
    expect(retryBankhubInitialization).not.toHaveBeenCalled();
  });

  it("reports payment status for polling", async () => {
    db.getQueue.push({
      paymentStatus: "paid",
      paidAmount: 10000,
      totalAmount: 10000,
      paidAt: new Date("2026-08-09T00:05:00.000Z"),
    });

    const res = await paymentQuery("/payment-status");

    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toEqual({
      paymentStatus: "paid",
      paidAmount: 10000,
      totalAmount: 10000,
      paidAt: "2026-08-09T00:05:00.000Z",
    });
  });

  it("rejects payment status with an invalid checkout token", async () => {
    const res = await storefrontOrdersRoute.request(
      "/payment-status?orderNumber=ORD-ABC-1234&accessToken=invalid.token",
    );

    expect(res.status).toBe(404);
  });

  it("rejects payment instructions with an invalid checkout token", async () => {
    const res = await storefrontOrdersRoute.request(
      "/payment-instructions?orderNumber=ORD-ABC-1234&accessToken=invalid.token",
    );

    expect(res.status).toBe(404);
  });

  it("returns 400 for structural validation errors", async () => {
    const res = await storefrontOrdersRoute.request("/", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...validPayload, items: [] }),
    });

    expect(res.status).toBe(400);
    await expect(res.json()).resolves.toMatchObject({
      error: "Validation failed",
    });
  });

  it("rejects cash on delivery because checkout only takes bank transfers", async () => {
    const res = await storefrontOrdersRoute.request("/", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...validPayload, payment: { method: "cash_on_delivery" } }),
    });

    expect(res.status).toBe(400);
    await expect(res.json()).resolves.toMatchObject({ error: "Validation failed" });
    expect(db.valuesCalls).toHaveLength(0);
  });

  it("rejects a VAT invoice request without complete VAT details", async () => {
    const res = await storefrontOrdersRoute.request("/", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        ...validPayload,
        vatRequested: true,
        vat: { ...validPayload.vat, email: "" },
      }),
    });

    expect(res.status).toBe(400);
    await expect(res.json()).resolves.toMatchObject({
      error: "Validation failed",
    });
    expect(db.valuesCalls).toEqual([]);
  });

  it("rejects a VAT invoice request that omits VAT details", async () => {
    const res = await storefrontOrdersRoute.request("/", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        ...validPayload,
        vatRequested: true,
        vat: undefined,
      }),
    });

    expect(res.status).toBe(422);
    await expect(res.json()).resolves.toEqual({
      error: "VAT details are required when requesting a VAT invoice",
    });
    expect(db.valuesCalls).toEqual([]);
  });

  it("returns MISA VAT validation errors before creating a checkout order", async () => {
    vi.mocked(isMisaConfigured).mockReturnValue(true);
    vi.mocked(validateMisaCheckoutCustomer).mockRejectedValue(
      new MisaRequestError("tax_code: Giá trị của trường không hợp lệ", 200, {
        resource: "/Customers",
      }),
    );
    db.getQueue.push(
      {
        id: 1,
        title: "Champion Cup",
        handle: "champion-cup",
        status: "published",
      },
      {
        id: 10,
        productId: 1,
        title: "Gold",
        sku: "SKU-1",
        priceAmount: 5000,
        referencePriceAmount: 200_000,
        vatRate: "8%",
      },
      { assetId: "asset-1", position: 0 },
      null,
    );
    const res = await storefrontOrdersRoute.request("/", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        ...validPayload,
        vat: { ...validPayload.vat, taxId: "0312345678" },
      }),
    });

    expect(res.status).toBe(422);
    await expect(res.json()).resolves.toEqual({
      error: "tax_code: Giá trị của trường không hợp lệ",
      field: "vat.taxId",
    });
    expect(db.valuesCalls).toEqual([]);
  });

  it("continues checkout when MISA reports a duplicate VAT tax ID and queues the SaleOrder sync", async () => {
    vi.mocked(isMisaConfigured).mockReturnValue(true);
    vi.mocked(validateMisaCheckoutCustomer).mockRejectedValue(
      new MisaRequestError("tax_code: Giá trị của Mã số thuế đã bị trùng.", 200, {
        resource: "/Customers",
      }),
    );
    db.getQueue.push(
      {
        id: 1,
        title: "Champion Cup",
        handle: "champion-cup",
        status: "published",
      },
      {
        id: 10,
        productId: 1,
        title: "Gold",
        sku: "SKU-1",
        priceAmount: 5000,
        referencePriceAmount: 200_000,
        vatRate: "8%",
      },
      { assetId: "asset-1", position: 0 },
      null,
    );
    db.returningQueue.push([{ id: 123, createdAt: new Date("2026-07-05T00:00:00.000Z") }]);

    const res = await storefrontOrdersRoute.request(
      "/",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(validPayload),
      },
      { MISA_CLIENT_ID: "client", MISA_CLIENT_SECRET: "secret" } as never,
    );

    expect(res.status).toBe(201);
    expect(db.valuesCalls[0]).toMatchObject({
      vatDetailsJson: JSON.stringify(validPayload.vat),
      misaNextAttemptAt: expect.any(Date),
    });
    expect(syncQueuedMisaOrder).toHaveBeenCalledWith(expect.anything(), 123);
  });

  function queueMisaCheckoutOrder(orderId: number) {
    vi.mocked(isMisaConfigured).mockReturnValue(true);
    vi.mocked(validateMisaCheckoutCustomer).mockResolvedValue(undefined as never);
    db.getQueue.push(
      { id: 1, title: "Champion Cup", handle: "champion-cup", status: "published" },
      {
        id: 10,
        productId: 1,
        title: "Gold",
        sku: "SKU-1",
        priceAmount: 5000,
        referencePriceAmount: 200_000,
        vatRate: "8%",
      },
      { assetId: "asset-1", position: 0 },
      null,
    );
    db.returningQueue.push([{ id: orderId, createdAt: new Date("2026-07-05T00:00:00.000Z") }]);
  }

  function postMisaCheckout() {
    return storefrontOrdersRoute.request(
      "/",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(validPayload),
      },
      { MISA_CLIENT_ID: "client", MISA_CLIENT_SECRET: "secret" } as never,
    );
  }

  it("starts Jetpay and the MISA SaleOrder together and answers only after MISA has finished", async () => {
    queueMisaCheckoutOrder(130);
    let finishMisa!: () => void;
    let finishJetpay!: () => void;
    vi.mocked(syncQueuedMisaOrder).mockImplementationOnce(
      () => new Promise((resolve) => (finishMisa = () => resolve({ ok: true }))),
    );
    vi.mocked(initializeBankhubForOrderId).mockImplementationOnce(
      () => new Promise((resolve) => (finishJetpay = () => resolve(null))),
    );

    let answered = false;
    const pending = Promise.resolve(postMisaCheckout()).then((res) => {
      answered = true;
      return res;
    });
    await vi.waitFor(() => {
      expect(syncQueuedMisaOrder).toHaveBeenCalledWith(expect.anything(), 130);
      expect(initializeBankhubForOrderId).toHaveBeenCalled();
    });

    finishJetpay();
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(answered).toBe(false);

    finishMisa();
    const res = await pending;
    expect(res.status).toBe(201);
    expect(((await res.json()) as any).order.orderNumber).toBe("130");
  });

  it("still answers the shopper with the order when the MISA SaleOrder sync fails", async () => {
    queueMisaCheckoutOrder(131);
    vi.mocked(syncQueuedMisaOrder).mockResolvedValueOnce({ ok: false, message: "MISA down" });

    const res = await postMisaCheckout();

    expect(res.status).toBe(201);
    expect(((await res.json()) as any).order.orderNumber).toBe("131");
  });

  it("does not hang checkout when MISA never answers: the shopper gets the order after the deadline", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      queueMisaCheckoutOrder(132);
      vi.mocked(syncQueuedMisaOrder).mockImplementationOnce(() => new Promise(() => undefined));
      const consoleWarn = vi.spyOn(console, "warn").mockImplementation(() => undefined);

      const pending = postMisaCheckout();
      await vi.waitFor(() => expect(syncQueuedMisaOrder).toHaveBeenCalled());
      await vi.advanceTimersByTimeAsync(25_000);
      const res = await pending;

      expect(res.status).toBe(201);
      expect(((await res.json()) as any).order.orderNumber).toBe("132");
      expect(consoleWarn).toHaveBeenCalledWith("Checkout answered before integrations finished", {
        orderId: 132,
        pending: ["misa"],
      });
      consoleWarn.mockRestore();
    } finally {
      vi.useRealTimers();
    }
  });

  it("resolves a valid cart line with shopper-safe display data", async () => {
    db.getQueue.push(
      {
        id: 1,
        title: "Champion Cup",
        handle: "champion-cup",
        status: "published",
      },
      {
        id: 10,
        productId: 1,
        title: "Gold",
        sku: "SKU-1",
        priceAmount: 5000,
        referencePriceAmount: 200_000,
        vatRate: "8%",
      },
      { enabled: true },
      null,
      { assetId: "asset-1", position: 0 },
    );

    const res = await storefrontOrdersRoute.request("/resolve", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ items: [{ productId: 1, variantId: 10 }] }),
    });

    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toEqual({
      items: [
        {
          productId: 1,
          variantId: 10,
          valid: true,
          reason: null,
          product: {
            title: "Champion Cup",
            handle: "champion-cup",
            variantTitle: "Gold",
            sku: "SKU-1",
            thumbnail: null,
            priceAmount: 5000,
            purchasable: true,
            customizable: true,
            requiresCustomization: true,
            isContactPrice: false,
            customization: {
              enabled: true,
              formFields: [],
            },
          },
        },
      ],
    });
  });

  it("marks stale and contact-price cart lines with explicit reasons", async () => {
    db.getQueue.push(
      null,
      {
        id: 1,
        title: "Champion Cup",
        handle: "champion-cup",
        status: "published",
      },
      {
        id: 10,
        productId: 2,
        title: "Other",
        sku: "SKU-OTHER",
        priceAmount: 5000,
      },
      {
        id: 1,
        title: "Champion Cup",
        handle: "champion-cup",
        status: "published",
      },
      {
        id: 10,
        productId: 1,
        title: "Gold",
        sku: "SKU-1",
        priceAmount: 5000,
        referencePriceAmount: null,
      },
      null,
      null,
      { assetId: "asset-1", position: 0 },
    );

    const res = await storefrontOrdersRoute.request("/resolve", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        items: [
          { productId: 1, variantId: 10 },
          { productId: 1, variantId: 10 },
          { productId: 1, variantId: 10 },
        ],
      }),
    });

    expect(res.status).toBe(200);
    const body = (await res.json()) as any;
    expect(body.items[0]).toMatchObject({
      valid: false,
      reason: "product_unavailable",
    });
    expect(body.items[1]).toMatchObject({
      valid: false,
      reason: "variant_mismatch",
    });
    expect(body.items[2]).toMatchObject({
      valid: false,
      reason: "contact_price",
    });
  });

  it("uses the first product media as the cart thumbnail before variant media", async () => {
    db.getQueue.push(
      {
        id: 1,
        title: "Champion Cup",
        handle: "champion-cup",
        status: "published",
      },
      {
        id: 10,
        productId: 1,
        title: "Gold",
        sku: "SKU-1",
        priceAmount: 5000,
        referencePriceAmount: 200_000,
        vatRate: "8%",
      },
      { enabled: false },
      {
        id: 50,
        productId: 1,
        url: "/api/assets/products/product-asset/content",
        position: 0,
      },
      { assetId: "variant-asset", position: 0 },
    );

    const res = await storefrontOrdersRoute.request("/resolve", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ items: [{ productId: 1, variantId: 10 }] }),
    });

    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toMatchObject({
      items: [{ product: { thumbnail: null } }],
    });
  });

  it("looks up an order by order number and matching phone", async () => {
    db.getQueue.push({
      id: 5,
      orderNumber: "ORD-ABC-1234",
      paymentStatus: "pending",
      paymentMethod: "manual",
      customerName: "John Doe",
      customerPhone: "0123456789",
      customerEmail: "john@example.com",
      primaryAddressJson: JSON.stringify({
        line1: "123 Main St",
        city: "HCM",
        country: "VN",
      }),
      shippingAddressJson: null,
      shipToDifferentAddress: false,
      subtotalAmount: 10000,
      totalAmount: 10000,
      currencyCode: "VND",
      itemCount: 2,
      createdAt: new Date("2026-07-05T00:00:00.000Z"),
      updatedAt: new Date("2026-07-05T00:00:00.000Z"),
    });
    db.selectQueue.push([
      {
        id: 1,
        orderId: 5,
        quantity: 2,
        unitPriceAmount: 5000,
        lineSubtotalAmount: 10000,
        productSnapshotJson: JSON.stringify({
          id: 1,
          title: "Champion Cup",
          handle: "champion-cup",
          status: "published",
          thumbnail: "http://localhost/api/assets/products/asset-1/content",
        }),
        variantSnapshotJson: JSON.stringify({
          id: 10,
          title: "Gold",
          sku: "SKU-1",
          priceAmount: 5000,
        }),
        backgroundSnapshotJson: JSON.stringify({
          assetId: "asset-1",
          previewUrl: "http://localhost/api/assets/products/asset-1/content",
          widthPx: null,
          heightPx: null,
        }),
        customizationSnapshotJson: JSON.stringify({
          values: {
            text_1: { text: "Alice" },
          },
          design: { layers: [] },
          templateSnapshot: {
            layers: [],
            formFields: [
              {
                id: "text_1",
                layerId: "layer-1",
                label: "Name",
                required: true,
                order: 0,
              },
            ],
            canvasWidthPx: 100,
            canvasHeightPx: 100,
          },
        }),
      },
    ]);

    const res = await storefrontOrdersRoute.request("/lookup", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        orderNumber: "ORD-ABC-1234",
        phone: "0123 456 789",
      }),
    });

    expect(res.status).toBe(200);
    const body = (await res.json()) as any;
    expect(body.order.customer.phoneMasked).toBe("******6789");
    expect(body.order.items[0].customizationValues).toEqual([
      { fieldId: "text_1", label: "Name", valueSummary: "Alice" },
    ]);
    expect(body.order.items[0].previewImageUrl).toBe(
      "http://localhost/api/assets/products/asset-1/content",
    );
    expect(body.order.items[0].customizationPreview.values.text_1).toEqual({
      text: "Alice",
    });
    expect(body.order.items[0].customizationPreview.template.formFields[0].id).toBe("text_1");
    expect(JSON.stringify(body)).not.toContain("design");
  });

  it("falls back to the persisted background image for older item snapshots", async () => {
    db.getQueue.push({
      id: 6,
      orderNumber: "ORD-LEGACY-1234",
      paymentStatus: "pending",
      customerName: "Legacy Buyer",
      customerPhone: "0123456789",
      customerEmail: null,
      primaryAddressJson: null,
      shippingAddressJson: null,
      totalAmount: 5000,
      currencyCode: "VND",
      itemCount: 1,
      createdAt: new Date("2026-07-05T00:00:00.000Z"),
    });
    db.selectQueue.push([
      {
        id: 2,
        orderId: 6,
        quantity: 1,
        unitPriceAmount: 5000,
        lineSubtotalAmount: 5000,
        productSnapshotJson: JSON.stringify({
          id: 1,
          title: "Legacy Cup",
          handle: "legacy-cup",
          status: "published",
        }),
        variantSnapshotJson: JSON.stringify({
          id: 11,
          title: "Silver",
          sku: null,
          priceAmount: 5000,
        }),
        backgroundSnapshotJson: JSON.stringify({
          assetId: "legacy-asset",
          previewUrl: "http://localhost/api/assets/products/legacy-asset/content",
          widthPx: null,
          heightPx: null,
        }),
        customizationSnapshotJson: null,
      },
    ]);

    const res = await storefrontOrdersRoute.request("/lookup", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        orderNumber: "ORD-LEGACY-1234",
        phone: "0123456789",
      }),
    });

    expect(res.status).toBe(200);
    const body = (await res.json()) as any;
    expect(body.order.items[0].previewImageUrl).toBe(
      "http://localhost/api/assets/products/legacy-asset/content",
    );
  });

  it("summarizes selected icon values in order lookups", async () => {
    db.getQueue.push({
      id: 5,
      orderNumber: "ORD-ICON-1234",
      paymentStatus: "pending",
      paymentMethod: "manual",
      customerName: "John Doe",
      customerPhone: "0123456789",
      customerEmail: "john@example.com",
      primaryAddressJson: JSON.stringify({
        line1: "123 Main St",
        city: "HCM",
        country: "VN",
      }),
      shippingAddressJson: null,
      shipToDifferentAddress: false,
      subtotalAmount: 10000,
      totalAmount: 10000,
      currencyCode: "VND",
      itemCount: 1,
      createdAt: new Date("2026-07-05T00:00:00.000Z"),
      updatedAt: new Date("2026-07-05T00:00:00.000Z"),
    });
    db.selectQueue.push([
      {
        id: 1,
        orderId: 5,
        quantity: 1,
        unitPriceAmount: 10000,
        lineSubtotalAmount: 10000,
        productSnapshotJson: JSON.stringify({
          id: 1,
          title: "Champion Cup",
          handle: "champion-cup",
          status: "published",
        }),
        variantSnapshotJson: JSON.stringify({
          id: 10,
          title: "Gold",
          sku: "SKU-1",
          priceAmount: 10000,
        }),
        customizationSnapshotJson: JSON.stringify({
          values: {
            badge_shape: {
              source: "clipart",
              clipartAssetId: "clipart_star",
              clipartAssetName: "Star",
              sourceAssetId: "asset_star",
              previewUrl: "/api/assets/customizations/asset_star/content",
              mimeType: "image/svg+xml",
              sourceWidthPx: 200,
              sourceHeightPx: 200,
              categoryId: "sports",
            },
          },
          design: { layers: [] },
          templateSnapshot: {
            layers: [],
            formFields: [
              {
                id: "badge_shape",
                layerId: "layer-1",
                label: "Badge",
                required: true,
                order: 0,
              },
            ],
            canvasWidthPx: 100,
            canvasHeightPx: 100,
          },
        }),
      },
    ]);

    const res = await storefrontOrdersRoute.request("/lookup", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        orderNumber: "ORD-ICON-1234",
        phone: "0123456789",
      }),
    });

    expect(res.status).toBe(200);
    const body = (await res.json()) as any;
    expect(body.order.items[0].customizationValues).toEqual([
      { fieldId: "badge_shape", label: "Badge", valueSummary: "Star" },
    ]);
  });

  it("stores selected clipart snapshot metadata when creating an order", async () => {
    const iconLayers = DEFAULT_TEMPLATE.layers.map((layer) =>
      layer.id === "badge_shape" && layer.type === "image_shape"
        ? {
            ...layer,
            sourcePolicy: "upload_or_clipart_category" as const,
            presentation: "source_select" as const,
            clipartCategoryMode: "allow_list" as const,
            allowedClipartCategories: [{ id: "sports", name: "Sports" }],
            clipartAssets: [
              {
                id: "clipart_star",
                sourceAssetId: "asset_star",
                name: "Star",
                categoryId: "sports",
                fileName: "star.svg",
                previewUrl: "/api/assets/customizations/asset_star/content",
                mimeType: "image/svg+xml",
                sourceWidthPx: 200,
                sourceHeightPx: 200,
                active: true,
              },
            ],
          }
        : layer,
    );

    db.getQueue.push(
      {
        id: 1,
        title: "Champion Cup",
        handle: "champion-cup",
        status: "published",
      },
      {
        id: 10,
        productId: 1,
        title: "Gold",
        sku: "SKU-1",
        priceAmount: 5000,
        referencePriceAmount: 200_000,
        vatRate: "8%",
      },
      { assetId: "asset-1", position: 0 },
      {
        enabled: true,
        canvasWidthPx: 1200,
        canvasHeightPx: 900,
        layersJson: JSON.stringify(iconLayers),
        formFieldsJson: JSON.stringify(DEFAULT_TEMPLATE.formFields),
      },
      { variantId: 10, assetId: "customization-asset-1" },
    );
    db.returningQueue.push([{ id: 123, createdAt: new Date("2026-07-05T00:00:00.000Z") }]);

    const res = await storefrontOrdersRoute.request("/", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        ...validPayload,
        // 1 × 420.000 ₫ + 8% VAT
        expectedTotalAmount: 453_600,
        items: [
          {
            productId: 1,
            variantId: 10,
            quantity: 1,
            customization: {
              values: {
                field_badge_shape: {
                  source: "clipart",
                  clipartAssetId: "clipart_star",
                  clipartAssetName: "Star",
                  sourceAssetId: "asset_star",
                  previewUrl: "/api/assets/customizations/asset_star/content",
                  mimeType: "image/svg+xml",
                  sourceWidthPx: 200,
                  sourceHeightPx: 200,
                  categoryId: "sports",
                },
              },
            },
          },
        ],
      }),
    });

    expect(res.status).toBe(201);

    const orderItemInsert = db.valuesCalls.find(
      (value: any) => value && typeof value === "object" && "customizationSnapshotJson" in value,
    ) as
      | {
          backgroundSnapshotJson: string | null;
          customizationSnapshotJson: string;
        }
      | undefined;
    const backgroundSnapshot = orderItemInsert?.backgroundSnapshotJson
      ? JSON.parse(orderItemInsert.backgroundSnapshotJson)
      : null;
    const snapshot = orderItemInsert ? JSON.parse(orderItemInsert.customizationSnapshotJson) : null;

    expect(backgroundSnapshot?.assetId).toBe("customization-asset-1");

    expect(snapshot?.values?.field_badge_shape).toMatchObject({
      source: "clipart",
      clipartAssetId: "clipart_star",
      clipartAssetName: "Star",
      sourceAssetId: "asset_star",
      mimeType: "image/svg+xml",
      categoryId: "sports",
    });
  });

  it("transfers customized media and rewrites order item snapshot URLs to order asset paths", async () => {
    db.getQueue.push(
      {
        id: 1,
        title: "Champion Cup",
        handle: "champion-cup",
        status: "published",
      },
      {
        id: 10,
        productId: 1,
        title: "Gold",
        sku: "SKU-1",
        priceAmount: 5000,
        referencePriceAmount: 200_000,
        vatRate: "8%",
      },
      { assetId: "asset-1", position: 0 },
      {
        enabled: true,
        canvasWidthPx: 1200,
        canvasHeightPx: 900,
        layersJson: "[]",
        formFieldsJson: "[]",
      },
      { variantId: 10, assetId: "customization-asset-1" },
      {
        id: "customization-asset-1",
        objectKey: "catalog/1/customization-asset-1.png",
        previewObjectKey: null,
        mimeType: "image/png",
      },
      {
        id: "customization-asset-1",
        objectKey: "catalog/1/customization-asset-1.png",
        previewObjectKey: null,
        mimeType: "image/png",
      },
    );
    db.returningQueue.push(
      [{ id: 999, createdAt: new Date("2026-07-05T00:00:00.000Z") }],
      [{ id: 42 }],
    );

    const res = await storefrontOrdersRoute.request("/", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        ...validPayload,
        // 1 × 420.000 ₫ + 8% VAT
        expectedTotalAmount: 453_600,
        items: [
          {
            productId: 1,
            variantId: 10,
            quantity: 1,
            customization: {
              values: {},
            },
          },
        ],
      }),
    });

    expect(res.status).toBe(201);

    const updatedOrderItem = db.updateValuesCalls.find(
      (value: any) => value && typeof value === "object" && "backgroundSnapshotJson" in value,
    ) as
      | {
          backgroundSnapshotJson: string | null;
        }
      | undefined;

    expect(updatedOrderItem).toBeDefined();
    const rewrittenBackground = updatedOrderItem?.backgroundSnapshotJson
      ? JSON.parse(updatedOrderItem.backgroundSnapshotJson)
      : null;

    expect(rewrittenBackground?.previewUrl).toMatch(/\/api\/assets\/orders\/[0-9a-f-]+\/content/);
  });

  it("rejects order lookup with the wrong phone", async () => {
    db.getQueue.push({
      id: 5,
      orderNumber: "ORD-ABC-1234",
      paymentStatus: "pending",
      paymentMethod: "manual",
      customerName: "John Doe",
      customerPhone: "0123456789",
      customerEmail: "john@example.com",
      primaryAddressJson: JSON.stringify({
        line1: "123 Main St",
        city: "HCM",
        country: "VN",
      }),
      shippingAddressJson: null,
      shipToDifferentAddress: false,
      subtotalAmount: 10000,
      totalAmount: 10000,
      currencyCode: "VND",
      itemCount: 2,
      createdAt: new Date("2026-07-05T00:00:00.000Z"),
      updatedAt: new Date("2026-07-05T00:00:00.000Z"),
    });
    db.selectQueue.push([]);

    const res = await storefrontOrdersRoute.request("/lookup", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        orderNumber: "ORD-ABC-1234",
        phone: "0999999999",
      }),
    });

    expect(res.status).toBe(404);
  });
});
