import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Loader2, Plus } from "lucide-react";

import { useCustomerSession } from "@/lib/account-store";
import { instantStoryUpload, type Story } from "@/lib/stories";

/**
 * One-click story upload.
 *
 * The button opens the device file picker at once — no form, no extra fields.
 * The file is checked (type, size, banned words), uploaded, and published live,
 * so the new circle shows in the rail straight away. A blocked file shows a red
 * popup and is never saved.
 */
export function StoryQuickAdd({
  onPublished,
  testId = "story-add",
  variant = "stories",
}: {
  onPublished: (story: Story) => void;
  testId?: string;
  /** "home" uses the homepage rail classes, "stories" the /stories rail. */
  variant?: "stories" | "home";
}) {
  const { customer } = useCustomerSession();
  const inputRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [blocked, setBlocked] = useState<string | null>(null);
  const [failed, setFailed] = useState<string | null>(null);

  useEffect(() => {
    if (!blocked) return;
    const timer = window.setTimeout(() => setBlocked(null), 8000);
    return () => window.clearTimeout(timer);
  }, [blocked]);

  /** The rails sit in transformed boxes, so the notices go on <body>. */
  const layer = (node: ReactNode) =>
    typeof document === "undefined" ? node : createPortal(node, document.body);

  const pick = async (file: File | undefined) => {
    if (!file) return;
    setBlocked(null);
    setFailed(null);
    setUploading(true);
    try {
      const result = await instantStoryUpload(file, {
        name: customer?.name ?? "",
        mobile: customer?.mobile ?? "",
      });
      if (!result.ok) {
        if (result.blocked) setBlocked(result.error);
        else setFailed(result.error);
        return;
      }
      onPublished(result.story);
    } catch {
      setFailed("The file could not be uploaded. Please try another one.");
    } finally {
      setUploading(false);
    }
  };

  return (
    <>
      {variant === "home" ? (
        <button
          type="button"
          className="mwh-story"
          onClick={() => inputRef.current?.click()}
          disabled={uploading}
          aria-label={uploading ? "Uploading your story" : "Upload your story"}
          data-testid={testId}
        >
          <span className="mwh-story-ring mwh-story-ring--add">
            {uploading ? (
              <Loader2 size={20} className="mw-stories-spinner" aria-hidden="true" />
            ) : (
              <Plus size={22} aria-hidden="true" />
            )}
          </span>
          <span className="mwh-story-name">{uploading ? "Uploading…" : "Your Story"}</span>
        </button>
      ) : (
        <button
          type="button"
          className="mw-stories-circle mw-stories-circle--add"
          onClick={() => inputRef.current?.click()}
          disabled={uploading}
          aria-label={uploading ? "Uploading your story" : "Upload your story"}
          data-testid={testId}
        >
          <span className="mw-stories-ring mw-stories-ring--add">
            <span className="mw-stories-face mw-stories-face--add">
              {uploading ? (
                <Loader2 size={22} className="mw-stories-spinner" aria-hidden="true" />
              ) : (
                <Plus size={24} aria-hidden="true" />
              )}
            </span>
          </span>
          <span className="mw-stories-name">{uploading ? "Uploading…" : "Your story"}</span>
        </button>
      )}

      <input
        ref={inputRef}
        type="file"
        className="mw-stories-file"
        accept="image/jpeg,image/png,image/webp,image/avif,image/gif,video/mp4,video/webm,video/quicktime"
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = "";
          void pick(file);
        }}
        data-testid={`${testId}-file`}
        aria-hidden="true"
        tabIndex={-1}
      />

      {uploading
        ? layer(
            <div className="mw-stories-uploading" role="status" data-testid="story-uploading">
              <Loader2 size={14} className="mw-stories-spinner" aria-hidden="true" /> Uploading
              your story…
            </div>,
          )
        : null}

      {blocked
        ? layer(
            <div className="mw-stories-blocked" role="alert" data-testid="story-blocked">
              <p>{blocked}</p>
              <button
                type="button"
                onClick={() => setBlocked(null)}
                data-testid="story-blocked-close"
              >
                Close
              </button>
            </div>,
          )
        : null}

      {failed
        ? layer(
            <div
              className="mw-stories-blocked mw-stories-blocked--soft"
              role="alert"
              data-testid="story-error"
            >
              <p>{failed}</p>
              <button type="button" onClick={() => setFailed(null)} data-testid="story-error-close">
                Close
              </button>
            </div>,
          )
        : null}
    </>
  );
}
