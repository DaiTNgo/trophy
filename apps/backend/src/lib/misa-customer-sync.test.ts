import { beforeEach, describe, expect, it, vi } from "vite-plus/test";

vi.mock("./misa", () => ({
  MISA_CUSTOMER_PAGE_SIZE: 100,
  fetchMisaContactPage: vi.fn(),
  fetchMisaCustomerPage: vi.fn(),
  isMisaConfigured: () => true,
}));
vi.mock("./misa-contact-mirror", () => ({ upsertMirroredContacts: vi.fn() }));
vi.mock("./misa-customer-mirror", () => ({
  CUSTOMER_SYNC: 1,
  CONTACT_SYNC: 2,
  describeMirrorError: () => ({}),
  readMirrorSyncState: vi.fn(),
  upsertMirroredCustomers: vi.fn(),
  writeMirrorSyncState: vi.fn(),
}));

import { fetchMisaContactPage, fetchMisaCustomerPage } from "./misa";
import { upsertMirroredContacts } from "./misa-contact-mirror";
import {
  readMirrorSyncState,
  upsertMirroredCustomers,
  writeMirrorSyncState,
} from "./misa-customer-mirror";
import {
  backfillMisaCustomers,
  processMisaCustomerSync,
  syncChangedMisaContacts,
  syncChangedMisaCustomers,
} from "./misa-customer-sync";

const env = {} as never;
const customer = (n: number, modified: string) => ({
  misaId: String(n),
  accountNumber: `KH-${n}`,
  accountName: `Khách ${n}`,
  taxCode: "",
  phone: "",
  email: "",
  isPersonal: true,
  modifiedAt: new Date(modified),
});
const fullPage = (from: number) =>
  Array.from({ length: 100 }, (_, i) => customer(from + i, "2026-01-01T00:00:00Z"));
const state = (patch: Record<string, unknown> = {}) => ({
  watermark: null,
  backfilledAt: null,
  backfillNextPage: 0,
  lastSyncedAt: null,
  ...patch,
});

beforeEach(() => vi.resetAllMocks());

describe("backfillMisaCustomers", () => {
  it("reads pages 0 to 2 for 250 Customers and marks the mirror ready", async () => {
    vi.mocked(readMirrorSyncState).mockResolvedValue(state());
    vi.mocked(fetchMisaCustomerPage)
      .mockResolvedValueOnce({ customers: fullPage(1), received: 100 })
      .mockResolvedValueOnce({ customers: fullPage(101), received: 100 })
      .mockResolvedValueOnce({ customers: fullPage(201).slice(0, 50), received: 50 });

    const result = await backfillMisaCustomers(env);

    expect(result).toEqual({ done: true, upserted: 250 });
    expect(vi.mocked(fetchMisaCustomerPage).mock.calls.map(([, page]) => page)).toEqual([0, 1, 2]);
    expect(vi.mocked(writeMirrorSyncState).mock.calls.at(-1)?.[1]).toMatchObject({
      backfilledAt: expect.any(Date),
    });
  });

  it("resumes from the stored page and does nothing once finished", async () => {
    vi.mocked(readMirrorSyncState).mockResolvedValue(state({ backfillNextPage: 3 }));
    vi.mocked(fetchMisaCustomerPage).mockResolvedValue({ customers: [], received: 0 });
    await backfillMisaCustomers(env);
    expect(fetchMisaCustomerPage).toHaveBeenCalledWith(env, 3);

    vi.mocked(readMirrorSyncState).mockResolvedValue(state({ backfilledAt: new Date() }));
    vi.mocked(fetchMisaCustomerPage).mockClear();
    await expect(backfillMisaCustomers(env)).resolves.toEqual({ done: true, upserted: 0 });
    expect(fetchMisaCustomerPage).not.toHaveBeenCalled();
  });
});

describe("syncChangedMisaCustomers", () => {
  const watermark = new Date("2026-12-01T00:00:00Z");

  it("upserts the two newer Customers, stops at the known one and moves the watermark", async () => {
    vi.mocked(readMirrorSyncState).mockResolvedValue(
      state({ watermark, backfilledAt: new Date() }),
    );
    vi.mocked(fetchMisaCustomerPage).mockResolvedValue({
      customers: [
        customer(3, "2026-12-03T00:00:00Z"),
        customer(2, "2026-12-02T00:00:00Z"),
        customer(1, "2026-12-01T00:00:00Z"),
      ],
      received: 3,
    });

    await expect(syncChangedMisaCustomers(env)).resolves.toEqual({ upserted: 2 });
    expect(fetchMisaCustomerPage).toHaveBeenCalledWith(env, 0);
    expect(vi.mocked(upsertMirroredCustomers).mock.calls[0]?.[1].map((c) => c.misaId)).toEqual([
      "3",
      "2",
    ]);
    expect(writeMirrorSyncState).toHaveBeenCalledWith(
      env,
      {
        watermark: new Date("2026-12-03T00:00:00Z"),
        lastSyncedAt: expect.any(Date),
      },
      1,
    );
  });

  it("asks MISA once and writes no Customer when the newest Customer is not newer than the watermark", async () => {
    vi.mocked(readMirrorSyncState).mockResolvedValue(
      state({ watermark, backfilledAt: new Date() }),
    );
    vi.mocked(fetchMisaCustomerPage).mockResolvedValue({
      customers: [customer(1, "2026-12-01T00:00:00Z")],
      received: 1,
    });

    await expect(syncChangedMisaCustomers(env)).resolves.toEqual({ upserted: 0 });
    expect(fetchMisaCustomerPage).toHaveBeenCalledTimes(1);
    expect(vi.mocked(upsertMirroredCustomers).mock.calls.flatMap(([, rows]) => rows)).toEqual([]);
    expect(writeMirrorSyncState).toHaveBeenCalledWith(
      env,
      { watermark, lastSyncedAt: expect.any(Date) },
      1,
    );
  });

  it("keeps the watermark when MISA fails so the next run retries", async () => {
    vi.mocked(readMirrorSyncState).mockResolvedValue(
      state({ watermark, backfilledAt: new Date() }),
    );
    vi.mocked(fetchMisaCustomerPage).mockRejectedValue(new Error("MISA down"));

    await expect(syncChangedMisaCustomers(env)).rejects.toThrow("MISA down");
    expect(writeMirrorSyncState).not.toHaveBeenCalled();
  });
});

describe("processMisaCustomerSync", () => {
  const now = new Date("2026-12-10T12:00:00Z");
  const lastRun = (iso: string) => {
    vi.mocked(readMirrorSyncState).mockResolvedValue(
      state({
        backfilledAt: new Date("2026-12-01T00:00:00Z"),
        watermark: now,
        lastSyncedAt: new Date(iso),
      }),
    );
    vi.mocked(fetchMisaCustomerPage).mockResolvedValue({ customers: [], received: 0 });
    vi.mocked(fetchMisaContactPage).mockResolvedValue({ contacts: [], received: 0 });
  };

  it("does not call MISA when the last sync was 23 hours ago", async () => {
    lastRun("2026-12-09T13:00:00Z");
    await processMisaCustomerSync(env, now);
    expect(fetchMisaCustomerPage).not.toHaveBeenCalled();
    expect(fetchMisaContactPage).not.toHaveBeenCalled();
  });

  it("asks MISA for changes when the last sync was 24 hours ago", async () => {
    lastRun("2026-12-09T12:00:00Z");
    await processMisaCustomerSync(env, now);
    expect(fetchMisaCustomerPage).toHaveBeenCalledTimes(1);
    expect(fetchMisaContactPage).toHaveBeenCalledTimes(1);
  });

  it("keeps the last sync time of a failed list, and still syncs the other one", async () => {
    lastRun("2026-12-09T12:00:00Z");
    vi.mocked(fetchMisaCustomerPage).mockRejectedValue(new Error("MISA down"));
    await expect(processMisaCustomerSync(env, now)).resolves.toBeUndefined();
    expect(vi.mocked(writeMirrorSyncState).mock.calls.map(([, , id]) => id)).toEqual([2]);
  });
});

describe("syncChangedMisaContacts", () => {
  it("stores only the Contact changed since the last run, under the Contact sync state", async () => {
    const watermark = new Date("2026-12-01T00:00:00Z");
    const contact = (n: number, modified: string) => ({
      misaId: String(n),
      contactCode: `LH0000${n}`,
      contactName: "",
      accountCode: "",
      accountName: "",
      phone: "",
      email: "",
      modifiedAt: new Date(modified),
    });
    vi.mocked(readMirrorSyncState).mockResolvedValue(
      state({ watermark, backfilledAt: new Date() }),
    );
    vi.mocked(fetchMisaContactPage).mockResolvedValue({
      contacts: [contact(2, "2026-12-02T00:00:00Z"), contact(1, "2026-12-01T00:00:00Z")],
      received: 2,
    });

    await expect(syncChangedMisaContacts(env)).resolves.toEqual({ upserted: 1 });

    expect(readMirrorSyncState).toHaveBeenCalledWith(env, 2);
    expect(vi.mocked(upsertMirroredContacts).mock.calls[0]?.[1].map((c) => c.contactCode)).toEqual([
      "LH00002",
    ]);
  });
});
