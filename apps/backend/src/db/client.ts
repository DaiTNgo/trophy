import { drizzle, type PostgresJsDatabase } from 'drizzle-orm/postgres-js'
import postgres from 'postgres'
import * as schema from './schema'
import type { AppBindings } from '../lib/env'

let client: postgres.Sql | null = null
let dbInstance: PostgresJsDatabase<typeof schema> | null = null

export const getDb = (
  bindings?: Partial<AppBindings> | null
): PostgresJsDatabase<typeof schema> => {
  if (!dbInstance) {
    const connectionString =
      bindings?.DATABASE_URL ||
      process.env.DATABASE_URL ||
      'postgres://trophy:trophy_secret@localhost:5432/trophy'
    client = postgres(connectionString)
    dbInstance = drizzle(client, { schema })
  }
  return dbInstance
}

export type Database = PostgresJsDatabase<typeof schema>

// Either the root database or a transaction handle from `db.transaction`.
export type DbExecutor = Database | Parameters<Parameters<Database['transaction']>[0]>[0]
