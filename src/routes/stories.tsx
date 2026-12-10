import { useEffect, useMemo, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { Camera, CheckCircle2, Plus, Upload, Video, X } from "lucide-react";
import { SiteHeader } from "@/components/site/SiteHeader";
import { SiteFooter } from "@/components/site/SiteFooter";
import { StickyActions } from "@/components/site/StickyActions";
import { useCustomerSession } from "@/lib/account-store";
import {
  STORY_RULES,
  approvedStories,
  pendingStories,
  saveStory,
  toStoryMedia,
  uploadStoryMedia,
  type Story,
  type StoryMedia,
} from "@/lib/stories";

const TITLE = "Motor Wallah Stories — Real Cars, Bikes & Parts";
const DESCRIPTION =
  "See real photos and clips from the Motor Wallah community. Upload your own car, bike or spare part — every story is checked before it goes live.";

export const Route = createFileRoute("/stories")({
  head: () => ({
    meta: [
      { title: TITLE },
      { name: "description", content: DESCRIPTION },
      { property: "og:title", content: TITLE },
      { property: "og:description", content: DESCRIPTION },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: StoriesPage,
});

const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("") || "MW";

function StoryCircle({ story, onOpen }: { story: Story; onOpen: (story: Story) => void }) {
  return (
    <button type="button" className="mw-stories-circle" onClick={() => onOpen(story)}>
      <span className="mw-stories-ring">
        <span className="mw-stories-face">
          {story.media.kind === "photo" && story.media.url ? (
            <img src={story.media.url} alt={story.caption || `Story from ${story.name}`} loading="lazy" />
          ) : (
            <span className="mw-stories-initials">{initials(story.name)}</span>
          )}
          <span className="mw-stories-kind">
            {story.media.kind === "video" ? (
              <Video size={11} aria-hidden="true" />
            ) : (
              <Camera size={11} aria-hidden="true" />
            )}
          </span>
        </span>
      </span>
      <span className="mw-stories-name">{story.name.split(" ")[0]}</span>
    </button>
  );
}

function StoriesPage() {
  const { customer } = useCustomerSession();
  const [stories, setStories] = useState<Story[]>([]);
  const [pending, setPending] = useState(0);
  const [open, setOpen] = useState(false);
  const [viewing, setViewing] = useState<Story | null>(null);

  useEffect(() => {
    setStories(approvedStories());
    setPending(pendingStories().length);
  }, []);

  return (
    <div className="mw-stories-page min-h-screen">
      <SiteHeader pills />
      <main className="mw-stories-main">
        <div className="home-container">
          <header className="mw-stories-head">
            <p className="mw-stories-kicker">
              <Camera size={13} aria-hidden="true" /> Community
            </p>
            <h1 className="mw-stories-title">
              Motor Wallah <em>Stories</em>
            </h1>
            <p className="mw-stories-text">
              Real vehicles, real parts, real owners. Every story is checked by the team before it
              appears here.
            </p>
          </header>

          <section className="mw-stories-rail" aria-label="Approved stories" data-testid="stories-rail">
            <button
              type="button"
              className="mw-stories-circle mw-stories-circle--add"
              onClick={() => setOpen(true)}
              data-testid="story-add"
            >
              <span className="mw-stories-ring mw-stories-ring--add">
                <span className="mw-stories-face mw-stories-face--add">
                  <Plus size={24} aria-hidden="true" />
                </span>
              </span>
              <span className="mw-stories-name">Your story</span>
            </button>

            {stories.map((story) => (
              <StoryCircle key={story.id} story={story} onOpen={setViewing} />
            ))}

            {stories.length === 0 ? (
              <p className="mw-stories-empty" data-testid="stories-empty">
                No approved story yet. Yours can be the first — press “Your story”.
              </p>
            ) : null}
          </section>

          {pending > 0 ? (
            <p className="mw-stories-pending" data-testid="stories-pending-note">
              <CheckCircle2 size={14} aria-hidden="true" /> {pending} story
              {pending === 1 ? " is" : " are"} waiting for approval.
            </p>
          ) : null}

          <section className="mw-stories-board">
            <h2 className="mw-stories-board-title">Share a photo or a short clip</h2>
            <p className="mw-stories-board-text">
              Show your car, bike or the part you just fitted. Photos up to 8 MB, videos up to 25 MB.
              Your number stays private — the team only calls if a story needs a check.
            </p>
            <button
              type="button"
              className="mw-stories-open"
              onClick={() => setOpen(true)}
              data-testid="stories-open-upload"
            >
              <Upload size={15} aria-hidden="true" /> Upload your story
            </button>
          </section>
        </div>
      </main>
      <SiteFooter />
      <StickyActions />

      {open ? (
        <UploadDialog
          defaultName={customer?.name ?? ""}
          defaultMobile={customer?.mobile ?? ""}
          onClose={() => setOpen(false)}
          onSaved={() => {
            setOpen(false);
            setPending(pendingStories().length);
          }}
        />
      ) : null}

      {viewing ? <StoryViewer story={viewing} onClose={() => setViewing(null)} /> : null}
    </div>
  );
}

function UploadDialog({
  defaultName,
  defaultMobile,
  onClose,
  onSaved,
}: {
  defaultName: string;
  defaultMobile: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [name, setName] = useState(defaultName);
  const [mobile, setMobile] = useState(defaultMobile);
  const [caption, setCaption] = useState("");
  const [media, setMedia] = useState<StoryMedia | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const pickFile = async (file: File | undefined) => {
    if (!file) return;
    setError(null);
    setBusy(true);
    try {
      const checked = await toStoryMedia(file);
      if (!checked.ok) {
        setMedia(null);
        setError(checked.error);
        return;
      }
      const uploaded = await uploadStoryMedia(file);
      if (!uploaded.url) {
        setMedia(null);
        setError(uploaded.error ?? "The file could not be uploaded.");
        return;
      }
      setMedia({ ...checked.media, url: uploaded.url });
    } catch {
      setMedia(null);
      setError("The file could not be uploaded. Please try another one.");
    } finally {
      setBusy(false);
    }
  };

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    if (!media) {
      setError("Choose a photo or a video first.");
      return;
    }
    const result = saveStory({ name, mobile, caption, media });
    if (!result.ok) {
      setError(result.error);
      return;
    }
    onSaved();
  };

  return (
    <div className="mw-stories-modal" role="dialog" aria-modal="true" aria-label="Upload a story">
      <div className="mw-stories-modal-card">
        <button type="button" className="mw-stories-close" onClick={onClose} aria-label="Close">
          <X size={16} aria-hidden="true" />
        </button>
        <h2 className="mw-stories-modal-title">Upload your story</h2>
        <p className="mw-stories-modal-sub">It goes live after the team approves it.</p>

        <form className="mw-stories-form" onSubmit={submit} noValidate data-testid="story-form">
          <label className="mw-stories-field">
            <span>Your name</span>
            <input
              value={name}
              onChange={(event) => setName(event.target.value)}
              data-testid="story-name"
            />
          </label>
          <label className="mw-stories-field">
            <span>Mobile number</span>
            <input
              inputMode="numeric"
              maxLength={10}
              value={mobile}
              onChange={(event) => setMobile(event.target.value.replace(/\D/g, "").slice(0, 10))}
              data-testid="story-mobile"
            />
          </label>
          <label className="mw-stories-field">
            <span>Caption (optional)</span>
            <input
              maxLength={160}
              value={caption}
              placeholder="My 2019 Swift after the new alloys"
              onChange={(event) => setCaption(event.target.value)}
              data-testid="story-caption"
            />
          </label>
          <label className="mw-stories-field">
            <span>Photo or video</span>
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp,image/avif,image/gif,video/mp4,video/webm,video/quicktime"
              onChange={(event) => void pickFile(event.target.files?.[0])}
              data-testid="story-file"
            />
          </label>

          {media ? (
            <p className="mw-stories-picked" data-testid="story-picked">
              <CheckCircle2 size={13} aria-hidden="true" /> {media.name} · {media.kind}
            </p>
          ) : null}

          {error ? (
            <p className="mw-stories-error" role="alert" data-testid="story-error">
              {error}
            </p>
          ) : null}

          <button type="submit" className="mw-stories-submit" disabled={busy} data-testid="story-submit">
            {busy ? "Checking the file…" : "Submit for approval"}
          </button>
        </form>
      </div>
    </div>
  );
}

function StoryViewer({ story, onClose }: { story: Story; onClose: () => void }) {
  const when = useMemo(() => {
    const date = new Date(story.createdAt);
    return Number.isNaN(date.getTime())
      ? ""
      : date.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });
  }, [story.createdAt]);

  return (
    <div className="mw-stories-modal" role="dialog" aria-modal="true" aria-label="Story">
      <div className="mw-stories-viewer">
        <button type="button" className="mw-stories-close" onClick={onClose} aria-label="Close">
          <X size={16} aria-hidden="true" />
        </button>
        {story.media.url ? (
          <img src={story.media.url} alt={story.caption || `Story from ${story.name}`} />
        ) : (
          <div className="mw-stories-viewer-fallback">
            <Video size={28} aria-hidden="true" />
            <p>{story.media.name}</p>
            <span>A {story.media.kind} was checked and approved by the team.</span>
          </div>
        )}
        <div className="mw-stories-viewer-foot">
          <strong>{story.name}</strong>
          <p>{story.caption || "Motor Wallah community story"}</p>
          <span>{when}</span>
        </div>
      </div>
    </div>
  );
}
