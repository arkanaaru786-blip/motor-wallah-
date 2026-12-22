import { useEffect, useMemo, useRef, useState } from "react";
import { Link2, Play, Trash2, Upload, Video } from "lucide-react";
import {
  checkVehicleVideoFile,
  checkVehicleVideoDuration,
  formatSeconds,
  MAX_VEHICLE_VIDEO_BYTES,
  MAX_VEHICLE_VIDEO_SECONDS,
  normalizeVideoLink,
  probeVideoDuration,
  videoSourceLabel,
  videoThumbnailUrl,
} from "@/lib/vehicle-video";

/**
 * "Video Walkaround" field used by the Sell Vehicle wizard and the dealer
 * listing form. The seller either picks one short clip (max 60 seconds, max
 * 50 MB) or pastes a YouTube / Instagram video link. The upload itself happens
 * on save; this field validates the choice and shows a preview.
 */
export function VideoWalkaroundField({
  file,
  onFileChange,
  link,
  onLinkChange,
  savedUrl,
  error,
  onError,
  testId = "vehicle-video",
  hint,
}: {
  file: File | null;
  onFileChange: (file: File | null) => void;
  link: string;
  onLinkChange: (link: string) => void;
  /** Existing saved video (dealer edit). Shown until a new file/link is chosen. */
  savedUrl?: string | undefined;
  error?: string | null | undefined;
  onError?: ((message: string | null) => void) | undefined;
  testId?: string | undefined;
  hint?: string | undefined;
}) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [filePreview, setFilePreview] = useState<string | null>(null);
  const [duration, setDuration] = useState<number | null>(null);
  const [checking, setChecking] = useState(false);

  useEffect(() => {
    if (!file) {
      setFilePreview(null);
      setDuration(null);
      return;
    }
    const url = URL.createObjectURL(file);
    setFilePreview(url);
    let alive = true;
    void probeVideoDuration(file).then((seconds) => {
      if (alive) setDuration(seconds);
    });
    return () => {
      alive = false;
      URL.revokeObjectURL(url);
    };
  }, [file]);

  const linkCheck = useMemo(() => {
    const text = link.trim();
    if (!text) return null;
    return normalizeVideoLink(text);
  }, [link]);

  const linkInvalid = linkCheck && !linkCheck.ok ? linkCheck.error : null;

  const pickFile = async (chosen: File | undefined) => {
    if (!chosen) return;
    onError?.(null);
    const problem = checkVehicleVideoFile(chosen);
    if (problem) {
      onError?.(problem);
      return;
    }
    setChecking(true);
    const durationProblem = await checkVehicleVideoDuration(chosen);
    setChecking(false);
    if (durationProblem) {
      onError?.(durationProblem);
      return;
    }
    onLinkChange("");
    onFileChange(chosen);
  };

  const clear = () => {
    onFileChange(null);
    onLinkChange("");
    onError?.(null);
  };

  const hasNew = Boolean(file || link.trim());
  const effectiveSaved = !hasNew ? (savedUrl ?? "").trim() : "";
  const savedThumb = effectiveSaved ? videoThumbnailUrl(effectiveSaved) : null;

  return (
    <div className="mw-video-field" data-testid={testId}>
      <div className="mw-video-field-head">
        <span className="mw-video-field-title">
          <Video size={15} aria-hidden="true" /> Video Walkaround{" "}
          <small>optional</small>
        </span>
        <span className="mw-video-field-hint">
          {hint ??
            `1 short video · max ${MAX_VEHICLE_VIDEO_SECONDS} seconds · max ${Math.round(
              MAX_VEHICLE_VIDEO_BYTES / (1024 * 1024),
            )} MB — or paste a YouTube / Instagram link. AI adds Key Highlights after upload.`}
        </span>
      </div>

      <div className="mw-video-field-actions">
        <button
          type="button"
          className="mw-video-pick"
          onClick={() => fileRef.current?.click()}
          data-testid={`${testId}-pick`}
        >
          <Upload size={14} aria-hidden="true" /> {file ? "Change video" : "Upload video"}
        </button>
        <input
          ref={fileRef}
          type="file"
          accept="video/mp4,video/webm,video/quicktime,video/*"
          hidden
          onChange={(event) => {
            void pickFile(event.target.files?.[0]);
            event.target.value = "";
          }}
          data-testid={`${testId}-file`}
        />
        <span className="mw-video-or">or</span>
        <label className="mw-video-link-wrap">
          <Link2 size={14} aria-hidden="true" />
          <input
            type="url"
            inputMode="url"
            className="mw-video-link"
            placeholder="Paste YouTube or Instagram video link"
            value={link}
            onChange={(event) => {
              const value = event.target.value;
              onLinkChange(value);
              if (value.trim()) onFileChange(null);
              onError?.(null);
            }}
            data-testid={`${testId}-link`}
          />
        </label>
        {hasNew || filePreview ? (
          <button
            type="button"
            className="mw-video-clear"
            onClick={clear}
            data-testid={`${testId}-clear`}
          >
            <Trash2 size={13} aria-hidden="true" /> Remove
          </button>
        ) : null}
      </div>

      {checking ? (
        <p className="mw-video-note" role="status">
          Checking video length…
        </p>
      ) : null}

      {linkInvalid ? (
        <p className="mw-video-error" role="alert" data-testid={`${testId}-link-error`}>
          {linkInvalid}
        </p>
      ) : null}
      {error ? (
        <p className="mw-video-error" role="alert" data-testid={`${testId}-error`}>
          {error}
        </p>
      ) : null}

      {filePreview ? (
        <div className="mw-video-preview" data-testid={`${testId}-preview`}>
          <video src={filePreview} muted playsInline controls preload="metadata" />
          <div className="mw-video-preview-meta">
            <strong>{file?.name}</strong>
            <span>
              {file ? `${(file.size / (1024 * 1024)).toFixed(1)} MB` : ""}
              {duration !== null ? ` · ${formatSeconds(duration)} long` : ""}
            </span>
            <span className="mw-video-chip">
              <Play size={11} aria-hidden="true" /> Ready — uploaded when you save
            </span>
          </div>
        </div>
      ) : linkCheck?.ok ? (
        <div className="mw-video-preview" data-testid={`${testId}-preview`}>
          <div className="mw-video-preview-thumb">
            {videoThumbnailUrl(linkCheck.url) ? (
              <img src={videoThumbnailUrl(linkCheck.url) ?? ""} alt="Video link preview" />
            ) : (
              <span className="mw-video-preview-glyph" aria-hidden="true">
                <Play size={22} />
              </span>
            )}
          </div>
          <div className="mw-video-preview-meta">
            <strong>{videoSourceLabel(linkCheck.url)}</strong>
            <span className="mw-video-break">{linkCheck.url}</span>
            <span className="mw-video-chip">
              <Play size={11} aria-hidden="true" /> Ready — AI summary is added when you save
            </span>
          </div>
        </div>
      ) : effectiveSaved ? (
        <div className="mw-video-preview" data-testid={`${testId}-saved`}>
          {savedThumb ? (
            <div className="mw-video-preview-thumb">
              <img src={savedThumb} alt="Saved video thumbnail" />
            </div>
          ) : (
            <div className="mw-video-preview-thumb">
              <video src={effectiveSaved} muted playsInline preload="metadata" />
            </div>
          )}
          <div className="mw-video-preview-meta">
            <strong>Current listing video</strong>
            <span>{videoSourceLabel(effectiveSaved)}</span>
            <span className="mw-video-chip">Pick a file or paste a link to replace it</span>
          </div>
        </div>
      ) : null}
    </div>
  );
}
