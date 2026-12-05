import { useEffect, useRef, useState } from "react";
import { Camera, CheckCircle2, MessageSquare, Send } from "lucide-react";

import { relativeTime } from "@/lib/dealer-format";
import { listingPhotoFromFile } from "@/lib/partner-listings";
import type { PartnerSession } from "@/lib/partner-session";
import {
  messagesForThread,
  sendPartMessage,
  threadsForPartner,
  type PartChatMessage,
  type PartChatThread,
} from "@/lib/parts-chat";

/**
 * Photo requests — the shop side of the parts chat.
 *
 * Every shopper thread on this shop's quick listings lands here, so the vendor
 * can answer "can you send a photo?" with a picture of the actual part. Text and
 * photos both go into the same thread the customer is reading.
 */
export function PhotoRequests({ session }: { session: PartnerSession }) {
  const [threads, setThreads] = useState<PartChatThread[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [messages, setMessages] = useState<PartChatMessage[]>([]);
  const [draft, setDraft] = useState("");
  const [flash, setFlash] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const reload = () => setThreads(threadsForPartner(session.partnerId));

  useEffect(() => {
    const next = threadsForPartner(session.partnerId);
    setThreads(next);
    setActiveId(next[0]?.id ?? null);
  }, [session.partnerId]);

  useEffect(() => {
    setMessages(activeId ? messagesForThread(activeId) : []);
  }, [activeId]);

  const active = threads.find((thread) => thread.id === activeId) ?? null;

  const send = (text: string, photoUrl: string | null = null) => {
    if (!active) return;
    setError(null);
    const result = sendPartMessage({ threadId: active.id, from: "partner", text, photoUrl });
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setDraft("");
    setMessages(messagesForThread(active.id));
    setFlash("Reply sent — the customer sees it in their parts chat.");
    reload();
  };

  const attach = async (file: File | null) => {
    if (!file) return;
    setBusy(true);
    setError(null);
    const shrunk = await listingPhotoFromFile(file);
    setBusy(false);
    if (!shrunk.ok) {
      setError(shrunk.error);
      return;
    }
    send(draft || "Photo of the actual part", shrunk.dataUrl);
  };

  return (
    <>
      <div className="mw-dealer-head">
        <div>
          <h1>Photo requests &amp; chat</h1>
          <p>
            Shoppers ask for real photos of your quick-listed parts. Reply with text or a photo —
            both reach the customer instantly.
          </p>
        </div>
      </div>

      {flash ? (
        <p className="mw-dealer-flash" role="status" data-testid="photo-requests-flash">
          <CheckCircle2 size={15} /> {flash}
        </p>
      ) : null}
      {error ? (
        <p className="mw-dealer-error" role="alert" data-testid="photo-requests-error">
          {error}
        </p>
      ) : null}

      {threads.length === 0 ? (
        <section className="mw-dealer-panel">
          <p className="mw-dealer-empty" data-testid="photo-requests-empty">
            No chats yet. When a shopper asks for photos on one of your listings, the conversation
            appears here.
          </p>
        </section>
      ) : (
        <div className="mw-partchat-desk">
          <section className="mw-dealer-panel">
            <div className="mw-dealer-panel-head">
              <div>
                <h2>
                  <MessageSquare size={15} /> Shopper chats
                </h2>
                <p>{threads.length} conversation(s) on this shop&apos;s listings.</p>
              </div>
            </div>
            <ul className="mw-dealer-feed" data-testid="photo-requests-list">
              {threads.map((thread) => (
                <li key={thread.id}>
                  <button
                    type="button"
                    className={thread.id === activeId ? "is-active" : ""}
                    onClick={() => setActiveId(thread.id)}
                    data-testid={`photo-request-${thread.id}`}
                  >
                    <div>
                      <strong>{thread.customerName}</strong>
                      <div className="is-meta">{thread.listingName}</div>
                    </div>
                    <span className="is-meta">{relativeTime(thread.updatedAt)}</span>
                  </button>
                </li>
              ))}
            </ul>
          </section>

          <section className="mw-dealer-panel is-wide">
            {active ? (
              <>
                <div className="mw-dealer-panel-head">
                  <div>
                    <h2>
                      <MessageSquare size={15} /> {active.listingName}
                    </h2>
                    <p>
                      {active.customerName}
                      {active.customerMobile ? ` · ${active.customerMobile}` : ""}
                    </p>
                  </div>
                </div>

                <div className="mw-partchat-thread" data-testid="photo-request-thread">
                  {messages.length === 0 ? (
                    <p className="mw-partchat-empty">No messages in this conversation yet.</p>
                  ) : (
                    messages.map((message) => (
                      <div
                        key={message.id}
                        className={`mw-partchat-row ${message.from === "partner" ? "is-out" : "is-in"}`}
                        data-from={message.from}
                      >
                        <div className="mw-partchat-bubble">
                          {message.photoUrl ? (
                            <img src={message.photoUrl} alt="Part photo" loading="lazy" />
                          ) : null}
                          {message.text ? <p>{message.text}</p> : null}
                          <span>
                            {new Date(message.createdAt).toLocaleTimeString("en-IN", {
                              hour: "2-digit",
                              minute: "2-digit",
                            })}
                          </span>
                        </div>
                      </div>
                    ))
                  )}
                </div>

                <form
                  className="mw-partchat-composer"
                  onSubmit={(event) => {
                    event.preventDefault();
                    if (draft.trim()) send(draft);
                  }}
                >
                  <textarea
                    rows={2}
                    value={draft}
                    maxLength={1000}
                    placeholder="Reply to the shopper…"
                    onChange={(event) => setDraft(event.target.value)}
                    data-testid="photo-request-input"
                  />
                  <input
                    ref={fileRef}
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    hidden
                    onChange={(event) => void attach(event.target.files?.[0] ?? null)}
                    data-testid="photo-request-photo"
                  />
                  <button
                    type="button"
                    className="mw-dealer-btn is-small is-quiet"
                    onClick={() => fileRef.current?.click()}
                    disabled={busy}
                  >
                    <Camera size={13} /> {busy ? "Preparing…" : "Send photo"}
                  </button>
                  <button
                    type="submit"
                    className="mw-dealer-btn is-small is-primary"
                    disabled={!draft.trim()}
                    data-testid="photo-request-send"
                  >
                    <Send size={13} /> Send
                  </button>
                </form>
              </>
            ) : (
              <p className="mw-dealer-empty">Pick a conversation to reply.</p>
            )}
          </section>
        </div>
      )}
    </>
  );
}
