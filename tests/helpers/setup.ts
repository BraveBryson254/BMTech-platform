process.env.PGLITE_DIR ??= "memory://";
process.env.FILE_ENCRYPTION_KEY ??= Buffer.alloc(32, 7).toString("base64");
process.env.STORAGE_DIR ??= `.data/test-storage-${process.pid}`;
process.env.PAYSTACK_SECRET_KEY ??= "sk_test_local_contract";

// Server code reads the signed-in person through getViewer(); tests choose who that is.
import { vi } from "vitest";
const testViewer = globalThis as unknown as { __viewerId?: string | null };
vi.mock("@/server/auth/session", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/server/auth/session")>();
  return { ...real, getViewer: async () => (testViewer.__viewerId ? real.viewerById(testViewer.__viewerId) : null) };
});
