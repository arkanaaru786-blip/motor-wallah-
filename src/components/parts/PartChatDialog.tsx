import { useRef, useState } from "react";
import { Camera, ImageOff, MessageCircle, Send, X } from "lucide-react";

import { useCustomerSession } from "@/lib/account-store";
import { listingPhotoFromFile, type PartnerListing } from "@/lib/partner-listings";
import {
  PHOTO_REQUEST_TEXT,
  messagesForThread,
  openPartThread,
  sendPartMessage,
  type PartChatMessage,
  type PartChatThread,
} from "@/lib/parts-chat";

/**
 * WhatsApp-style parts chat, opened from a storefront card.
 *
 * Shoppers ask for actual photos before paying — especially on a "Photo not
 * available" quick listing — and the shop replies with text or pictures. Both
 * sides see the same thread (`lib/parts-chat.ts`), so the shop's reply lands
 * here and on the partner's Photo requests desk.
 */
export function PartChatDialog({
  listing,
  onClose,
}: {
  listing: PartnerListing;
  onClose: () => void;
}) {
  const { customer } = useCustomerSession();
  const [thread, setThread] = useState<PartChatThread | null>(null);
  const [messages, setMessages] = useState<PartChatMessage[]>([]);
  const [draft, setDraft] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const ensureThread = (): PartChatThread => {
    if (thread) return thread;
    const created = openPartThread({
      listingId: listing.id,
      listingName: listing.name,
      partnerId: listing.partnerId,
      shopName: listing.shopName || "Partner parts shop",
      ...(customer?.name ? { customerName: customer.name } : {}),
      ...(customer?.mobile ? { customerMobile: customer.mobile } : {}),
    });
    setThread(created);
    setMessages(messagesForThread(created.id));
    return created;
  };

  const refresh = (threadId: string) => setMessages(messagesForThread(threadId));

  const send = (text: string, photoUrl: string | null = null) => {
    setError(null);
    const target = ensureThread();
    const result = sendPartMessage({ threadId: target.id, from: "customer", text, photoUrl });
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setDraft("");
    refresh(target.id);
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
    send(draft, shrunk.dataUrl);
  };

  return (
    <div
      className="mw-partchat-overlay"
      role="dialog"
      aria-modal="true"
      aria-label={`Chat with ${listing.shopName || "the shop"}`}
      data-testid="part-chat"
    >
      <div className="mw-partchat">
        <header className="mw-partchat-head">
          <div>
            <strong>{listing.shopName || "Partner parts shop"}</strong>
            <span>{listing.name}</span>
          </div>
          <button
            type="button"
            className="mw-dealer-btn is-small is-quiet"
            onClick={onClose}
            aria-label="Close chat"
            data-testid="part-chat-close"
          >
            <X size={14} />
          </button>
        </header>

        <p className="mw-partchat-note">
          <MessageCircle size={13} aria-hidden="true" /> Ask for actual photos of this part before
          you buy — the shop replies here.
        </p>

        <div className="mw-partchat-thread" data-testid="part-chat-messages" aria-live="polite">
          {messages.length === 0 ? (
            <p className="mw-partchat-empty">
              No messages yet. Ask for a photo, or confirm the part fits your vehicle.
            </p>
          ) : (
            messages.map((message) => (
              <div
                key={message.id}
                className={`mw-partchat-row ${message.from === "customer" ? "is-out" : "is-in"}`}
                data-from={message.from}
                data-testid="part-chat-bubble"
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

        {error ? (
          <p className="mw-dealer-error" role="alert" data-testid="part-chat-error">
            {error}
          </p>
        ) : null}

        {messages.length === 0 ? (
          <button
            type="button"
            className="mw-chat-chip"
            onClick={() => send(PHOTO_REQUEST_TEXT)}
            data-testid="part-chat-photo-request"
          >
            <Camera size={12} /> {PHOTO_REQUEST_TEXT}
          </button>
        ) : null}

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
            placeholder="Ask about condition, fitment or photos…"
            onChange={(event) => setDraft(event.target.value)}
            data-testid="part-chat-input"
          />
          <input
            ref={fileRef}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            hidden
            onChange={(event) => void attach(event.target.files?.[0] ?? null)}
            data-testid="part-chat-photo"
          />
          <button
            type="button"
            className="mw-dealer-btn is-small is-quiet"
            onClick={() => fileRef.current?.click()}
            disabled={busy}
            aria-label="Attach a photo"
          >
            {busy ? <ImageOff size={13} /> : <Camera size={13} />}
          </button>
          <button
            type="submit"
            className="mw-dealer-btn is-small is-primary"
            disabled={!draft.trim()}
            data-testid="part-chat-send"
          >
            <Send size={13} /> Send
          </button>
        </form>
      </div>
    </div>
  );
}
