import { useEffect, useMemo, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { Camera, CheckCircle2, Video, X } from "lucide-react";
import { SiteHeader } from "@/components/site/SiteHeader";
import { SiteFooter } from "@/components/site/SiteFooter";
import { StickyActions } from "@/components/site/StickyActions";
import { StoryQuickAdd } from "@/components/site/StoryQuickAdd";
import { approvedStories, loadStories, pendingStories, type Story } from "@/lib/stories";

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
  const [stories, setStories] = useState<Story[]>([]);
  const [pending, setPending] = useState(0);
  const [viewing, setViewing] = useState<Story | null>(null);

  useEffect(() => {
    setStories(approvedStories());
    setPending(pendingStories().length);
    let active = true;
    void loadStories().then(() => {
      if (!active) return;
      setStories(approvedStories());
      setPending(pendingStories().length);
    });
    return () => {
      active = false;
    };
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
              Real vehicles, real parts, real owners. Press “Your story”, pick a photo or a clip, and
              it goes live.
            </p>
          </header>

          <section className="mw-stories-rail" aria-label="Approved stories" data-testid="stories-rail">
            <StoryQuickAdd
              onPublished={(story) => setStories((current) => [story, ...current])}
            />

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
              Show your car, bike or the part you just fitted. Press “Your story” and pick a photo up
              to 5 MB or a video up to 25 MB. Bad words, wrong file types and adult files are blocked
              before upload. You can post up to 5 stories in 24 hours.
            </p>
          </section>
        </div>
      </main>
      <SiteFooter />
      <StickyActions />

      {viewing ? <StoryViewer story={viewing} onClose={() => setViewing(null)} /> : null}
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
