import { useEffect, useMemo, useState } from "react";
import { Camera, Check, Images, Trash2, Video, X } from "lucide-react";
import {
  deleteStory,
  listStories,
  loadStories,
  reviewStory,
  storyCounts,
  type Story,
  type StoryStatus,
} from "@/lib/stories";

const when = (iso: string): string => {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
};

const FILTERS: { id: StoryStatus | "all"; label: string }[] = [
  { id: "pending", label: "Pending" },
  { id: "approved", label: "Approved" },
  { id: "rejected", label: "Rejected" },
  { id: "all", label: "All" },
];

/**
 * Stories Moderation in the Master Control Room.
 *
 * Reads the same `mw_stories_v1` collection the public /stories page writes to,
 * so an approval is visible on the public page immediately. The case table and
 * every other admin panel are untouched.
 */
export function StoriesModeration({
  initialFilter = "approved",
}: {
  initialFilter?: StoryStatus | "all";
} = {}) {
  const [rows, setRows] = useState<Story[]>([]);
  const [filter, setFilter] = useState<StoryStatus | "all">(initialFilter);

  useEffect(() => {
    setFilter(initialFilter);
  }, [initialFilter]);
  const [note, setNote] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const refresh = () => setRows(listStories());

  useEffect(() => {
    refresh();
    let active = true;
    void loadStories().then((stories) => {
      if (active) setRows(stories);
    });
    return () => {
      active = false;
    };
  }, []);

  const counts = useMemo(() => storyCounts(), [rows]);

  const visible = rows.filter((story) => filter === "all" || story.status === filter);

  const remove = (story: Story) => {
    const result = deleteStory(story.id);
    if (!result.ok) {
      setError(result.error ?? "The story was not deleted.");
      setMessage(null);
      return;
    }
    setError(null);
    setMessage(`${story.id} was deleted from the platform.`);
    refresh();
  };

  const decide = (story: Story, status: "approved" | "rejected") => {
    const result = reviewStory(story.id, status, note);
    if (!result.ok) {
      setError(result.error ?? "The decision was not saved.");
      setMessage(null);
      return;
    }
    setError(null);
    setNote("");
    setMessage(`${story.id} is now ${status}.`);
    refresh();
  };

  return (
    <section className="mw-admin-tablewrap" aria-label="Stories moderation" data-testid="stories-moderation">
      <div className="mw-admin-counters">
        <span>
          <Images size={14} /> <strong data-testid="stories-pending-count">{counts.pending}</strong>{" "}
          pending
        </span>
        <span>
          <strong>{counts.approved}</strong> approved
        </span>
        <span>
          <strong>{counts.rejected}</strong> rejected
        </span>
      </div>

      <div className="mw-stories-mod-filters" role="group" aria-label="Story status">
        {FILTERS.map((item) => (
          <button
            key={item.id}
            type="button"
            className="mw-stories-mod-filter"
            data-active={filter === item.id || undefined}
            aria-pressed={filter === item.id}
            onClick={() => setFilter(item.id)}
            data-testid={`stories-filter-${item.id}`}
          >
            {item.label}
          </button>
        ))}
      </div>

      <label className="mw-stories-mod-note">
        <span>Note for the record (optional)</span>
        <input
          value={note}
          onChange={(event) => setNote(event.target.value)}
          placeholder="Reason for the decision"
          data-testid="stories-review-note"
        />
      </label>

      {message ? (
        <p className="mw-stories-mod-message" role="status">
          {message}
        </p>
      ) : null}
      {error ? (
        <p className="mw-stories-mod-error" role="alert">
          {error}
        </p>
      ) : null}

      <div className="mw-stories-mod-grid">
        {visible.length === 0 ? (
          <p className="mw-stories-mod-empty" data-testid="stories-mod-empty">
            No story with this status. Uploads from /stories go live at once; delete any story
            that breaks the rules.
          </p>
        ) : (
          visible.map((story) => (
            <article
              key={story.id}
              className="mw-stories-mod-card"
              data-status={story.status}
              data-testid={`stories-row-${story.id}`}
            >
              <div className="mw-stories-mod-media">
                {story.media.url ? (
                  <img src={story.media.url} alt={story.caption || `Story from ${story.name}`} />
                ) : (
                  <span className="mw-stories-mod-fallback">
                    {story.media.kind === "video" ? (
                      <Video size={22} aria-hidden="true" />
                    ) : (
                      <Camera size={22} aria-hidden="true" />
                    )}
                  </span>
                )}
              </div>
              <div className="mw-stories-mod-body">
                <p className="mw-stories-mod-name">
                  {story.name}
                  <small>{story.mobile}</small>
                </p>
                <p className="mw-stories-mod-caption">{story.caption || "No caption"}</p>
                <p className="mw-stories-mod-meta">
                  {story.id} · {story.media.kind} · {when(story.createdAt)}
                </p>
                <span className="mw-stories-mod-status">{story.status}</span>
                <button
                  type="button"
                  className="mw-stories-mod-delete"
                  onClick={() => remove(story)}
                  data-testid={`stories-delete-${story.id}`}
                >
                  <Trash2 size={13} aria-hidden="true" /> Delete
                </button>
                {story.status === "pending" ? (
                  <div className="mw-stories-mod-actions">
                    <button
                      type="button"
                      className="mw-stories-mod-approve"
                      onClick={() => decide(story, "approved")}
                      data-testid={`stories-approve-${story.id}`}
                    >
                      <Check size={13} aria-hidden="true" /> Approve
                    </button>
                    <button
                      type="button"
                      className="mw-stories-mod-reject"
                      onClick={() => decide(story, "rejected")}
                      data-testid={`stories-reject-${story.id}`}
                    >
                      <X size={13} aria-hidden="true" /> Reject
                    </button>
                  </div>
                ) : story.status === "approved" ? (
                  <div className="mw-stories-mod-actions">
                    <button
                      type="button"
                      className="mw-stories-mod-reject"
                      onClick={() => decide(story, "rejected")}
                      data-testid={`stories-hide-${story.id}`}
                    >
                      <X size={13} aria-hidden="true" /> Hide
                    </button>
                  </div>
                ) : (
                  <div className="mw-stories-mod-actions">
                    <button
                      type="button"
                      className="mw-stories-mod-approve"
                      onClick={() => decide(story, "approved")}
                      data-testid={`stories-restore-${story.id}`}
                    >
                      <Check size={13} aria-hidden="true" /> Show again
                    </button>
                  </div>
                )}
                {story.status !== "pending" ? (
                  <p className="mw-stories-mod-meta">
                    {story.reviewedAt ? `Reviewed ${when(story.reviewedAt)}` : "Reviewed"}
                    {story.reviewNote ? ` — ${story.reviewNote}` : ""}
                  </p>
                ) : null}
              </div>
            </article>
          ))
        )}
      </div>
    </section>
  );
}
