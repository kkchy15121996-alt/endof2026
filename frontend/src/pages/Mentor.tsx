import { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Bot, Loader2, Send } from "lucide-react";
import { API_BASE, ApiError, apiGet, getAuthHeaders } from "@/lib/api";
import { useSite } from "@/hooks/useSite";
import { useMe } from "@/hooks/useMe";
import type { MentorMessage } from "@/lib/types";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { useLang } from "@/lib/lang";

const QUICK_PROMPTS = [
  "Create a 30-day revision strategy for Polity",
  "Explain the Kesavananda Bharati basic structure doctrine in 4 bullets",
  "How should I structure a 250-word GS-2 answer?",
  "I feel burnt out after 8 months of prep — what should I do?",
];

// Tiny markdown: **bold**, bullet lines, paragraphs. Model replies are short markdown.
function renderMarkdown(text: string) {
  return text.split(/\n{2,}/).map((block, bi) => {
    const lines = block.split("\n");
    const isList = lines.every((l) => /^\s*([-*•]|\d+\.)\s+/.test(l));
    const inline = (s: string) =>
      s.split(/(\*\*[^*]+\*\*|\*[^*\s][^*]*\*)/g).map((part, i) =>
        part.startsWith("**") && part.endsWith("**") ? (
          <strong key={i}>{part.slice(2, -2)}</strong>
        ) : part.length > 2 && part.startsWith("*") && part.endsWith("*") ? (
          <em key={i}>{part.slice(1, -1)}</em>
        ) : (
          <span key={i}>{part}</span>
        ),
      );
    if (isList) {
      return (
        <ul key={bi} className="list-disc space-y-1 pl-5">
          {lines.map((l, li) => <li key={li}>{inline(l.replace(/^\s*([-*•]|\d+\.)\s+/, ""))}</li>)}
        </ul>
      );
    }
    return (
      <p key={bi} className="whitespace-pre-line">
        {lines.map((l, li) => (
          <span key={li}>
            {inline(l.replace(/^#{1,6}\s+/, ""))}
            {li < lines.length - 1 ? "\n" : ""}
          </span>
        ))}
      </p>
    );
  });
}

export default function Mentor() {
  const queryClient = useQueryClient();
  const lang = useLang();
  const [input, setInput] = useState("");
  const [streaming, setStreaming] = useState(false);
  const [pending, setPending] = useState<{ user: string; reply: string } | null>(null);
  const bottomRef = useRef<HTMLDivElement>(null);

  const { data: site } = useSite();
  const mentor = site?.mentor_name || "Kalam Sir";
  const { data: me } = useMe();
  const history = useQuery({
    queryKey: ["mentor", "history"],
    queryFn: () => apiGet<MentorMessage[]>("/mentor/history"),
    retry: false,
    enabled: !!me,
  });

  const signedOut = me === null || (history.error instanceof ApiError && history.error.status === 401);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [history.data, pending?.reply]);

  const send = async (text: string) => {
    const message = text.trim();
    if (!message || streaming) return;
    setInput("");
    setStreaming(true);
    setPending({ user: message, reply: "" });
    try {
      // SSE needs the raw stream body while using the configured backend origin.
      const res = await fetch(`${API_BASE}/mentor/chat`, {
        method: "POST",
        headers: { ...await getAuthHeaders(), "Content-Type": "application/json" },
        body: JSON.stringify({ message, lang }),
        credentials: "include",
      });
      if (res.status === 401) {
        toast.error(`Sign in to chat with ${mentor}`);
        setPending(null);
        return;
      }
      if (res.status === 402) {
        const body = (await res.json().catch(() => null)) as { detail?: string } | null;
        toast.error(body?.detail ?? "Daily free limit reached — upgrade for unlimited chat", { action: { label: "See plans", onClick: () => { window.location.href = "/courses"; } } });
        setPending(null);
        return;
      }
      if (!res.ok || !res.body) throw new Error(`mentor failed: ${res.status}`);
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const events = buffer.split("\n\n");
        buffer = events.pop() ?? "";
        for (const e of events) {
          if (!e.startsWith("data: ")) continue;
          const msg = JSON.parse(e.slice(6)) as { delta?: string; done?: boolean; error?: string };
          if (msg.delta) setPending((p) => (p ? { ...p, reply: p.reply + msg.delta } : p));
          if (msg.error) toast.error(`${mentor} is unavailable right now — try again shortly`);
        }
      }
      await queryClient.invalidateQueries({ queryKey: ["mentor", "history"] });
      setPending(null);
    } catch {
      toast.error("Connection lost — your message may not have been sent");
      setPending(null);
    } finally {
      setStreaming(false);
    }
  };

  const messages = history.data ?? [];

  return (
    <div className="mx-auto flex max-w-4xl flex-col" data-testid="mentor-page">
      <div className="flex items-center gap-4">
        <span className="flex size-14 items-center justify-center rounded-2xl bg-gradient-to-br from-sky-500 to-sky-700 text-white shadow-md">
          <Bot className="size-7" />
        </span>
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.18em] text-sky-700">AI Mentor</p>
          <h1 className="font-heading text-3xl tracking-tight text-slate-900">{mentor}</h1>
          <p className="text-sm text-slate-500">Plans, concepts, answer-writing and the days it all feels too much.</p>
        </div>
      </div>

      <div
        className="mt-6 min-h-[420px] flex-1 space-y-4 rounded-2xl border border-slate-200/90 bg-white p-5 shadow-[0_2px_12px_-4px_rgba(15,23,42,0.06)] sm:p-6"
        data-testid="mentor-chat-thread"
      >
        {signedOut && (
          <p className="py-16 text-center text-sm text-slate-500" data-testid="mentor-signed-out">
            Sign in to start a conversation — your chat history is saved to your account.
          </p>
        )}
        {!signedOut && messages.length === 0 && !pending && (
          <div className="py-10 text-center" data-testid="mentor-empty">
            <p className="font-heading text-xl text-slate-700">“Dream, dream, dream. Dreams transform into thoughts.”</p>
            <p className="mt-2 text-sm text-slate-500">Ask anything about your preparation — or pick a prompt below.</p>
          </div>
        )}
        {messages.map((m) => (
          <Bubble key={m.id} role={m.role} content={m.content} />
        ))}
        {pending && (
          <>
            <Bubble role="user" content={pending.user} />
            {pending.reply ? (
              <Bubble role="assistant" content={pending.reply} />
            ) : (
              <div className="flex items-center gap-2 text-sm text-slate-400" data-testid="mentor-typing">
                <Loader2 className="size-4 animate-spin" /> {mentor} is thinking…
              </div>
            )}
          </>
        )}
        <div ref={bottomRef} />
      </div>

      <div className="mt-4 flex flex-wrap gap-2" data-testid="mentor-quick-prompts">
        {QUICK_PROMPTS.map((p, i) => (
          <button
            key={p}
            data-testid={`mentor-quick-prompt-${i}`}
            disabled={streaming}
            onClick={() => void send(p)}
            className="rounded-full border border-sky-200 bg-sky-50 px-3 py-1.5 text-xs font-medium text-sky-800 transition-colors hover:bg-sky-100 disabled:opacity-50"
          >
            {p}
          </button>
        ))}
      </div>

      <div className="mt-4 flex items-end gap-3">
        <Textarea
          data-testid="mentor-message-input"
          placeholder={`Ask ${mentor}… (Enter to send, Shift+Enter for a new line)`}
          className="min-h-[56px] flex-1 resize-none bg-white"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              void send(input);
            }
          }}
        />
        <Button
          data-testid="mentor-send-message-btn"
          size="lg"
          className="h-14 rounded-2xl bg-sky-600 px-5 hover:bg-sky-700"
          disabled={!input.trim() || streaming}
          onClick={() => void send(input)}
        >
          {streaming ? <Loader2 className="size-5 animate-spin" /> : <Send className="size-5" />}
        </Button>
      </div>
    </div>
  );
}

function Bubble({ role, content }: { role: string; content: string }) {
  const mine = role === "user";
  return (
    <div className={cn("flex", mine ? "justify-end" : "justify-start")} data-testid={`mentor-bubble-${role}`}>
      <div
        className={cn(
          "max-w-[85%] space-y-2 rounded-2xl px-4 py-3 text-[15px] leading-relaxed",
          mine ? "rounded-br-md bg-sky-600 text-white" : "rounded-bl-md border border-slate-200 bg-[#F8FAFC] text-slate-800",
        )}
      >
        {mine ? <p className="whitespace-pre-line">{content}</p> : renderMarkdown(content)}
      </div>
    </div>
  );
}
