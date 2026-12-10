import { useEffect, useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import { Camera, Plus, Video, X } from "lucide-react";
import { approvedStories, type Story } from "@/lib/stories";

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
            {story.media.kind === "video" ? <Video size={11} aria-hidden="true" /> : <Camera size={11} aria-hidden="true" />}
          </span>
        </span>
      </span>
      <span className="mw-stories-name">{story.name.split(" ")[0]}</span>
    </button>
  );
}

export function HomeStoriesRail() {
  const [stories, setStories] = useState<Story[]>([]);
  const [viewing, setViewing] = useState<Story | null>(null);

  useEffect(() => {
    setStories(approvedStories());
  }, []);

  const when = useMemo(
    () => (iso: string) => {
      const date = new Date(iso);
      return Number.isNaN(date.getTime())
        ? ""
        : date.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });
    },
    [],
  );

  return (
    <section className="mw-stories-home" aria-label="Community stories" data-testid="home-stories-rail">
      <div className="home-container">
        <div className="mw-stories-head">
          <p className="mw-stories-kicker">
            <Camera size={13} aria-hidden="true" /> Community
          </p>
          <h2 className="mw-stories-title" style={{ fontSize: "clamp(1.3rem, 2.6vw, 1.8rem)" }}>
            Motor Wallah <em>Stories</em>
          </h2>
          <p className="mw-stories-text">
            Real vehicles, real parts, real owners. Tap a circle to view, or share yours.
          </p>
        </div>

        <div className="mw-stories-rail">
          <Link to="/stories" className="mw-stories-circle mw-stories-circle--add">
            <span className="mw-stories-ring mw-stories-ring--add">
              <span className="mw-stories-face mw-stories-face--add">
                <Plus size={24} aria-hidden="true" />
              </span>
            </span>
            <span className="mw-stories-name">Your story</span>
          </Link>

          {stories.map((story) => (
            <StoryCircle key={story.id} story={story} onOpen={setViewing} />
          ))}

          {stories.length === 0 ? (
            <p className="mw-stories-empty" data-testid="home-stories-empty">
              No approved story yet. Yours can be the first.
            </p>
          ) : null}
        </div>
      </div>

      {viewing ? (
        <div className="mw-stories-modal" role="dialog" aria-modal="true" aria-label="Story">
          <div className="mw-stories-viewer">
            <button type="button" className="mw-stories-close" onClick={() => setViewing(null)} aria-label="Close">
              <X size={16} aria-hidden="true" />
            </button>
            {viewing.media.url ? (
              viewing.media.kind === "video" ? (
                <video src={viewing.media.url} controls playsInline />
              ) : (
                <img src={viewing.media.url} alt={viewing.caption || `Story from ${viewing.name}`} />
              )
            ) : (
              <div className="mw-stories-viewer-fallback">
                <Video size={28} aria-hidden="true" />
                <p>{viewing.media.name}</p>
                <span>A {viewing.media.kind} was checked and approved by the team.</span>
              </div>
            )}
            <div className="mw-stories-viewer-foot">
              <strong>{viewing.name}</strong>
              <p>{viewing.caption || "Motor Wallah community story"}</p>
              <span>{when(viewing.createdAt)}</span>
            </div>
          </div>
        </div>
      ) : null}
    </section>
  );
}
