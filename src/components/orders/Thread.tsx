import { fmtDateTime } from "@/lib/format";
import type { Message } from "@/server/quotes/queries";

export function Thread({ messages, other }: { messages: Message[]; other: string }) {
  if (!messages.length) return <p className="text-[0.9rem] text-ink-muted">No messages yet.</p>;
  return (
    <ol className="grid gap-3">
      {messages.map((m) => (
        <li key={m.id} className={`max-w-[85%] rounded-[var(--radius-m)] border border-rule px-4 py-3 text-[0.93rem] ${m.mine ? "justify-self-end bg-surface" : "bg-surface-raised"}`}>
          <p className="whitespace-pre-line">{m.body}</p>
          <p className="mt-1 text-[0.78rem] text-ink-muted">{m.mine ? "You" : other} · {fmtDateTime(m.created_at)}</p>
        </li>
      ))}
    </ol>
  );
}
