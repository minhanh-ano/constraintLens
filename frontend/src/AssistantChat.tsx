import { useEffect, useRef, useState } from "react";
import { ChatBubbleIcon } from "./MethodIcons";
import type { FormEvent } from "react";
import { LoaderCircle, MessageCircle, Send, X } from "lucide-react";

export interface AssistantReply {
  intent: string;
  answer: string;
  actions: { label: string; target: "schedule" | "board" | "setup" | "progress" | "help" }[];
  trace: { step: string; detail: string }[];
}

interface Message { from: "you" | "bot"; text: string; reply?: AssistantReply }

const STARTERS = ["Nhóm có kịp hạn không?", "Còn việc nào chưa ai nhận?", "Xếp lịch giúp mình"];

/** Trợ lý trò chuyện nổi ở góc phải dưới: hỏi bằng câu thường về dự án đang mở. */
export function AssistantChat({ ask, onAction }: {
  ask: (message: string) => Promise<AssistantReply>;
  onAction: (target: AssistantReply["actions"][number]["target"]) => void;
}) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [messages, setMessages] = useState<Message[]>([
    { from: "bot", text: "Chào bạn! Hỏi mình bằng câu thường nhé, ví dụ \"Ai đang ôm nhiều việc?\" hay \"Nhóm có kịp hạn không?\"." },
  ]);
  const list = useRef<HTMLOListElement>(null);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => { list.current?.lastElementChild?.scrollIntoView({ block: "end" }); }, [messages, open]);
  useEffect(() => { if (open) input.current?.focus(); }, [open]);

  async function send(message: string) {
    const question = message.trim();
    if (!question || busy) return;
    setText("");
    setMessages((current) => [...current, { from: "you", text: question }]);
    setBusy(true);
    try {
      const reply = await ask(question);
      setMessages((current) => [...current, { from: "bot", text: reply.answer, reply }]);
    } catch {
      setMessages((current) => [...current, { from: "bot", text: "Mình chưa kết nối được máy chủ. Bạn thử lại sau chút nhé." }]);
    } finally {
      setBusy(false);
    }
  }

  if (!open) {
    return (
      <button type="button" className="assistant-fab" onClick={() => setOpen(true)} aria-label="Hỏi trợ lý">
        <ChatBubbleIcon /> <span>Hỏi trợ lý</span>
      </button>
    );
  }
  return (
    <section className="assistant-panel" role="dialog" aria-label="Trợ lý dự án">
      <header className="assistant-head">
        <strong>Trợ lý dự án</strong>
        <button type="button" className="button quiet icon-button" aria-label="Đóng trợ lý" onClick={() => setOpen(false)}><X size={16} aria-hidden="true" /></button>
      </header>
      <ol ref={list} className="assistant-messages" aria-live="polite">
        {messages.map((message, index) => (
          <li key={index} className={`assistant-message from-${message.from}`}>
            <p>{message.text}</p>
            {message.reply && message.reply.actions.length > 0 && (
              <div className="assistant-actions">
                {message.reply.actions.map((action) => (
                  <button key={action.label} type="button" className="button" onClick={() => { onAction(action.target); setOpen(false); }}>{action.label}</button>
                ))}
              </div>
            )}
            {message.reply && (
              <details className="assistant-why">
                <summary>Vì sao mình trả lời vậy?</summary>
                <ul>{message.reply.trace.map((step) => <li key={step.step}><b>{step.step}:</b> {step.detail}</li>)}</ul>
              </details>
            )}
          </li>
        ))}
        {busy && <li className="assistant-message from-bot"><LoaderCircle size={16} className="animate-spin" aria-label="Đang trả lời" /></li>}
      </ol>
      {messages.length === 1 && (
        <div className="assistant-starters">
          {STARTERS.map((starter) => <button key={starter} type="button" onClick={() => void send(starter)}>{starter}</button>)}
        </div>
      )}
      <form className="assistant-form" onSubmit={(event: FormEvent) => { event.preventDefault(); void send(text); }}>
        <input ref={input} className="control" value={text} maxLength={400} onChange={(event) => setText(event.target.value)}
          placeholder="Hỏi về dự án…" aria-label="Câu hỏi cho trợ lý" />
        <button className="button primary" disabled={busy || !text.trim()} aria-label="Gửi"><Send size={16} aria-hidden="true" /></button>
      </form>
    </section>
  );
}
