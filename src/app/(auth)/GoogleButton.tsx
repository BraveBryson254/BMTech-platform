import { googleConfigured } from "@/server/auth/google";

/** "Continue with Google", shown only when Google sign-in is configured. Plain link: it leaves the site. */
export function GoogleButton({ next }: { next?: string }) {
  if (!googleConfigured()) return null;
  const href = `/auth/google${next ? `?next=${encodeURIComponent(next)}` : ""}`;
  return (
    <div className="grid gap-4">
      <a
        href={href}
        className="inline-flex min-h-12 items-center justify-center rounded-full border border-rule bg-surface-raised px-6 text-[1rem] font-semibold hover:border-accent focus-visible:outline-offset-4"
      >
        Continue with Google
      </a>
      <p className="flex items-center gap-3 text-[0.85rem] text-ink-muted before:h-px before:flex-1 before:bg-rule after:h-px after:flex-1 after:bg-rule">
        or use your email
      </p>
    </div>
  );
}

export function AuthNotice({ message }: { message?: string }) {
  if (!message) return null;
  return (
    <p role="alert" className="rounded-[var(--radius-s)] border border-[#ff6b6b] px-4 py-3 text-[0.95rem] text-[#ffb3b3]">
      {message.slice(0, 200)}
    </p>
  );
}
