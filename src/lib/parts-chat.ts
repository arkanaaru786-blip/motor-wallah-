import { replicaRead, replicaWrite } from "@/lib/cloud-store";

/**
 * WhatsApp-style parts chat (text + photos).
 *
 * Shoppers often want to see the actual part before paying — a used bumper from
 * a photo-less quick listing especially. Each thread belongs to one listing and
 * one partner shop, and both sides can send text or a photo, so the shop can
 * answer "does it have a scratch?" with a picture.
 *
 * The thread is stored in the on-device replica (and the Supabase `app_records`
 * copy behind it) like the rest of this project's shop data, so a refresh does
 * not lose the conversation.
 */

const CHAT_KEY = "mw_parts_chat_v1";

export type PartChatParty = "customer" | "partner";

export type PartChatMessage = {
  id: string;
  threadId: string;
  from: PartChatParty;
  text: string;
  /** 640 px JPEG data URL of an attached photo, or null. */
  photoUrl: string | null;
  createdAt: string;
};

export type PartChatThread = {
  id: string;
  listingId: string;
  listingName: string;
  partnerId: string;
  shopName: string;
  customerName: string;
  customerMobile: string;
  createdAt: string;
  updatedAt: string;
};

type ChatStore = { threads: PartChatThread[]; messages: PartChatMessage[] };

const emptyStore = (): ChatStore => ({ threads: [], messages: [] });

function readStore(): ChatStore {
  const raw = replicaRead<unknown>(CHAT_KEY, emptyStore());
  const store = raw as ChatStore | null;
  if (!store || !Array.isArray(store.threads) || !Array.isArray(store.messages))
    return emptyStore();
  return { threads: store.threads, messages: store.messages };
}

const writeStore = (store: ChatStore): boolean =>
  replicaWrite(CHAT_KEY, {
    threads: store.threads.slice(0, 200),
    messages: store.messages.slice(-800),
  });

export const readPartThreads = (): PartChatThread[] =>
  readStore().threads.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));

/** Threads waiting on one partner shop's desk, newest activity first. */
export const threadsForPartner = (partnerId: string): PartChatThread[] =>
  readPartThreads().filter((thread) => !partnerId || thread.partnerId === partnerId);

export const messagesForThread = (threadId: string): PartChatMessage[] =>
  readStore()
    .messages.filter((message) => message.threadId === threadId)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));

export const lastMessageFor = (threadId: string): PartChatMessage | null =>
  messagesForThread(threadId).at(-1) ?? null;

/** Number of shopper messages on this shop's desk — the tab badge. */
export const unreadForPartner = (partnerId: string): number =>
  threadsForPartner(partnerId).filter((thread) => lastMessageFor(thread.id)?.from === "customer")
    .length;

/**
 * Open (or find) the conversation about one listing for this shopper, then
 * return its id so the dialog can post straight away.
 */
export function openPartThread(input: {
  listingId: string;
  listingName: string;
  partnerId: string;
  shopName: string;
  customerName?: string;
  customerMobile?: string;
}): PartChatThread {
  const store = readStore();
  const existing = store.threads.find(
    (thread) =>
      thread.listingId === input.listingId &&
      thread.partnerId === input.partnerId &&
      thread.customerMobile === (input.customerMobile ?? ""),
  );
  if (existing) return existing;

  const now = new Date().toISOString();
  const thread: PartChatThread = {
    id: `MW-CHT-${Date.now().toString(36).toUpperCase()}`,
    listingId: input.listingId,
    listingName: input.listingName.slice(0, 120),
    partnerId: input.partnerId,
    shopName: input.shopName.slice(0, 120),
    customerName: (input.customerName ?? "Customer").slice(0, 80),
    customerMobile: (input.customerMobile ?? "").slice(0, 20),
    createdAt: now,
    updatedAt: now,
  };
  writeStore({ ...store, threads: [thread, ...store.threads] });
  return thread;
}

export type PartChatResult = { ok: true; message: PartChatMessage } | { ok: false; error: string };

/** Send text, a photo, or both. Either one alone is a valid message. */
export function sendPartMessage(input: {
  threadId: string;
  from: PartChatParty;
  text?: string;
  photoUrl?: string | null;
}): PartChatResult {
  const text = (input.text ?? "").trim().slice(0, 1000);
  const photoUrl = input.photoUrl ?? null;
  if (!text && !photoUrl) return { ok: false, error: "Type a message or attach a photo first." };

  const store = readStore();
  const thread = store.threads.find((item) => item.id === input.threadId);
  if (!thread) return { ok: false, error: "This conversation is no longer available." };

  const now = new Date().toISOString();
  const message: PartChatMessage = {
    id: `MW-MSG-${Date.now().toString(36).toUpperCase()}-${Math.random()
      .toString(36)
      .slice(2, 5)
      .toUpperCase()}`,
    threadId: input.threadId,
    from: input.from,
    text,
    photoUrl,
    createdAt: now,
  };

  const saved = writeStore({
    threads: store.threads.map((item) =>
      item.id === thread.id ? { ...item, updatedAt: now } : item,
    ),
    messages: [...store.messages, message],
  });
  if (!saved)
    return { ok: false, error: "Storage is full or blocked, so the message did not send." };
  return { ok: true, message };
}

/** The opener both sides are offered, so a photo request is one tap. */
export const PHOTO_REQUEST_TEXT = "Please share 2–3 actual photos of this part before I buy.";
