export interface Sql {
  query<T = Record<string, unknown>>(text: string, params?: unknown[]): Promise<T[]>;
}

export interface Driver {
  transaction<T>(fn: (sql: Sql) => Promise<T>): Promise<T>;
  /** Run a multi-statement script (migrations, seeds) in one transaction. */
  exec(script: string): Promise<void>;
  close(): Promise<void>;
}

/** Postgres error with its SQLSTATE code, normalised across drivers. */
export function pgCode(err: unknown): string | undefined {
  if (err && typeof err === "object" && "code" in err && typeof err.code === "string") return err.code;
  return undefined;
}

export const PG = {
  uniqueViolation: "23505",
  checkViolation: "23514",
  foreignKeyViolation: "23503",
  exclusionViolation: "23P01",
  insufficientPrivilege: "42501",
} as const;
