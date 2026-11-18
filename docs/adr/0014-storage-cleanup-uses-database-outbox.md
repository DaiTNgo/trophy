# Storage Cleanup Uses a Database Outbox

Catalog lifecycle commands commit their database state and a request-owned storage cleanup job in the same database batch. A scheduled backend job leases queued storage object keys before deleting them, then records completion or a capped exponential-backoff retry. Lease expiry makes interrupted processing recoverable and prevents overlapping cron invocations from racing the same job. Failed jobs remain durable and observable rather than being discarded. This deliberately favors a correct catalog outcome over synchronous blob cleanup, because database and storage cannot participate in one transaction and these admin-only deletions do not require near-real-time object removal.

Permanent Product Deletion snapshots every Product-owned, Variant Gallery, and
Customization Background asset before removing their associations. Its database
batch deletes the asset rows and enqueues their object keys; no product-owned
Storage object is intentionally retained after permanent deletion.

**Considered Options**

- An external queue service plus an outbox: rejected for now because the administrative deletion volume and latency requirements do not justify an additional service and consumer. A durable database outbox remains necessary even with a queue to reconcile enqueue failures.
- Return an error and compensate database when storage deletion fails: rejected because an API failure after the catalog data is deleted misrepresents the completed business action and can restore inconsistent references.
