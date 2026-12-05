/** An error whose message is safe to show to the person who caused it. */
export class UserError extends Error {
  constructor(
    message: string,
    readonly fieldErrors: Record<string, string> = {},
  ) {
    super(message);
    this.name = "UserError";
  }
}

export class AccessDenied extends Error {
  constructor(message = "You don't have access to this.") {
    super(message);
    this.name = "AccessDenied";
  }
}

export type ActionResult = { ok: true; message?: string } | { ok: false; error: string; fieldErrors?: Record<string, string> };

export const initialAction: ActionResult = { ok: true };

/** Turn thrown errors into a form result; unexpected errors are logged and hidden. */
export function toActionError(err: unknown): ActionResult {
  if (err instanceof UserError) return { ok: false, error: err.message, fieldErrors: err.fieldErrors };
  if (err instanceof AccessDenied) return { ok: false, error: err.message };
  if (err && typeof err === "object" && "digest" in err && String(err.digest).startsWith("NEXT_")) throw err;
  console.error(err);
  return { ok: false, error: "Something went wrong on our side. Nothing was saved; please try again." };
}
