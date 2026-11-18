import { and, eq, isNull, lte, or } from 'drizzle-orm'
import { getDb } from '../db/client'
import { storageCleanupJobs } from '../db/schema'
import type { AppBindings } from './env'
import { newOutboxJob, OUTBOX_BATCH_SIZE, outboxLeaseExpiresAt, outboxNow, outboxRetryAt } from './outbox-schedule'

export function storageCleanupJobValues(objectKeys: string[]) {
  const queuedAt = outboxNow()
  return [...new Set(objectKeys)].map((objectKey) => ({
    ...newOutboxJob(queuedAt),
    objectKey,
  }))
}

export async function processStorageCleanupJobs(env: AppBindings) {
  const db = getDb(env)
  const jobs = await db
    .select()
    .from(storageCleanupJobs)
    .where(and(
      isNull(storageCleanupJobs.completedAt),
      lte(storageCleanupJobs.nextAttemptAt, outboxNow()),
      or(isNull(storageCleanupJobs.leaseExpiresAt), lte(storageCleanupJobs.leaseExpiresAt, outboxNow())),
    ))
    .limit(OUTBOX_BATCH_SIZE)

  for (const job of jobs) {
    const leaseToken = crypto.randomUUID()
    const claimed = await db
      .update(storageCleanupJobs)
      .set({ leaseToken, leaseExpiresAt: outboxLeaseExpiresAt() })
      .where(and(
        eq(storageCleanupJobs.id, job.id),
        isNull(storageCleanupJobs.completedAt),
        or(isNull(storageCleanupJobs.leaseExpiresAt), lte(storageCleanupJobs.leaseExpiresAt, outboxNow())),
      ))
      .returning({ id: storageCleanupJobs.id })
      .get()
    if (!claimed) continue

    try {
      await env.CUSTOMIZATION_ASSETS.delete(job.objectKey)
      await db
        .update(storageCleanupJobs)
        .set({ completedAt: outboxNow(), lastError: null, leaseToken: null, leaseExpiresAt: null })
        .where(and(eq(storageCleanupJobs.id, job.id), eq(storageCleanupJobs.leaseToken, leaseToken)))
    } catch (error) {
      const attempts = job.attempts + 1
      console.error('storage cleanup retry failed', { jobId: job.id, objectKey: job.objectKey, attempts, error })
      await db
        .update(storageCleanupJobs)
        .set({
          attempts,
          nextAttemptAt: outboxRetryAt(attempts),
          lastError: error instanceof Error ? error.message : 'storage cleanup failed',
          leaseToken: null,
          leaseExpiresAt: null,
        })
        .where(and(eq(storageCleanupJobs.id, job.id), eq(storageCleanupJobs.leaseToken, leaseToken)))
    }
  }
}
