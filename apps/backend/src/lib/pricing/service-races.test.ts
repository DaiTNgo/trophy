import { describe, expect, it } from "vite-plus/test";
import { approveVersion, rejectVersion, submitVersion } from "./service";
import { createMemoryStore } from "./store";
import { SEED_PRICING_TABLE } from "./seed-defaults";

const admin = { id: "admin-1", role: "admin" };
const superAdmin = { id: "super-1", role: "super-admin" };
const submit = (store: ReturnType<typeof createMemoryStore>, actor = admin) =>
  submitVersion(store, { kind: "pricing_table", payload: SEED_PRICING_TABLE, actor, sourceFileKey: null, sourceFileName: null });

describe("pricing config version review races", () => {
  it("rejecting a version that was already approved reports not_pending and keeps it active", async () => {
    const store = createMemoryStore();
    const submitted = await submit(store);
    if (!submitted.ok) throw new Error("submit failed");
    const id = submitted.version.id;

    // Approve lands between reject's status check and its update.
    const realFindById = store.findById.bind(store);
    let approved = false;
    store.findById = async (versionId) => {
      const row = await realFindById(versionId);
      const snapshot = row ? { ...row } : row;
      if (!approved) {
        approved = true;
        store.findById = realFindById;
        await approveVersion(store, id, superAdmin);
      }
      return snapshot;
    };

    const result = await rejectVersion(store, id, superAdmin, "no");
    expect(result).toEqual({ ok: false, reason: "not_pending" });
    expect(store.rows.find((row) => row.id === id)?.status).toBe("active");
  });

  it("a new upload does not reject a pending version that was approved concurrently", async () => {
    const store = createMemoryStore();
    const first = await submit(store);
    if (!first.ok) throw new Error("submit failed");
    const firstId = first.version.id;

    // Approve lands between the new upload's pending lookup and its replace update.
    const realFindByStatus = store.findByStatus.bind(store);
    store.findByStatus = async (kind, status) => {
      const row = await realFindByStatus(kind, status);
      if (status !== "pending") return row;
      const snapshot = row ? { ...row } : row;
      store.findByStatus = realFindByStatus;
      await approveVersion(store, firstId, superAdmin);
      return snapshot;
    };

    const second = await submit(store);
    if (!second.ok) throw new Error("second submit failed");
    expect(store.rows.find((row) => row.id === firstId)?.status).toBe("active");
    expect(store.rows.find((row) => row.id === second.version.id)?.status).toBe("pending");
  });

  it("maps a unique-constraint loss during submit to a conflict result", async () => {
    const store = createMemoryStore();
    store.insert = async () => {
      throw new Error("duplicate key value violates unique constraint (one pending per kind)");
    };
    expect(await submit(store)).toEqual({ ok: false, reason: "conflict" });
  });

  it("rethrows unrelated submit failures", async () => {
    const store = createMemoryStore();
    store.insert = async () => {
      throw new Error("connection reset");
    };
    await expect(submit(store)).rejects.toThrow("connection reset");
  });
});
