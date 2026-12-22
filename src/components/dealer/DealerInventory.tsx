import { useState } from "react";
import { CheckCircle2, Loader2, Pencil, Trash2, Video, X } from "lucide-react";

import { dealerCategoryLabel } from "@/lib/dealer-categories";
import {
  deleteVehicle,
  setVehicleVideo,
  updateVehicle,
  type DealerVehicle,
  type VehicleInput,
} from "@/lib/dealer-data";
import { rupees, shortDate } from "@/lib/dealer-format";
import type { DealerSession } from "@/lib/dealer-session";
import { actionLabel, pricingReport } from "@/lib/pricing-suggestions";
import { syncDealerVideoToQueue } from "@/lib/vehicle-approvals";
import { resolveVehicleVideoDraft } from "@/lib/vehicle-video";
import { VideoWalkaroundField } from "@/components/site/VideoWalkaroundField";
import { VehicleForm } from "./VehicleForm";

const CHIP: Record<DealerVehicle["status"], string> = {
  Pending: "is-pending",
  Active: "is-active",
  Sold: "is-sold",
};

export function DealerInventory({
  session,
  vehicles,
  refresh,
}: {
  session: DealerSession;
  vehicles: DealerVehicle[];
  refresh: () => void;
}) {
  const [editing, setEditing] = useState<DealerVehicle | null>(null);
  const [confirming, setConfirming] = useState<string | null>(null);
  const [flash, setFlash] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // "Add Video" panel: upload or replace the walkaround video of one listing.
  const [videoFor, setVideoFor] = useState<DealerVehicle | null>(null);
  const [videoFile, setVideoFile] = useState<File | null>(null);
  const [videoLink, setVideoLink] = useState("");
  const [videoFieldError, setVideoFieldError] = useState<string | null>(null);
  const [videoBusy, setVideoBusy] = useState(false);

  const pricing = pricingReport(vehicles);
  const suggestionFor = new Map(pricing.suggestions.map((item) => [item.vehicleId, item]));

  const save = async (input: VehicleInput) => {
    if (!editing) return { ok: false as const, error: "Choose a listing first." };
    const facts = {
      title: `${input.brand} ${input.model}`,
      brand: input.brand,
      model: input.model,
      year: input.year,
      fuel: input.fuel,
      km: input.km,
    };

    let videoPayload:
      | {
          videoUrl: string;
          videoSummary: string;
          videoHighlights: string[];
          videoAiStatus: string;
        }
      | undefined;
    const draft = input.video;
    if (draft && (draft.file || (draft.link ?? "").trim())) {
      const resolved = await resolveVehicleVideoDraft(draft, facts);
      if (!resolved.ok) return resolved;
      if (resolved.changed && resolved.url) {
        videoPayload = {
          videoUrl: resolved.url,
          videoSummary: resolved.summary ?? "",
          videoHighlights: resolved.highlights ?? [],
          videoAiStatus: resolved.aiStatus || "done",
        };
      }
    }

    const result = updateVehicle(session, editing.id, { ...input, video: videoPayload });
    if (!result.ok) return result;

    if (videoPayload) {
      const sync = await syncDealerVideoToQueue(
        editing.approvalId,
        session.dealerId,
        result.value.name,
        videoPayload,
      );
      if (!sync.ok) {
        setError(`Video saved in your portal, but the public listing was not updated: ${sync.error}`);
      }
    }

    setFlash(`${result.value.name} updated${videoPayload ? " with the new walkaround video" : ""}.`);
    setEditing(null);
    refresh();
    return { ok: true as const };
  };

  const remove = (vehicle: DealerVehicle) => {
    const result = deleteVehicle(session, vehicle.id);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setConfirming(null);
    setFlash(`${vehicle.name} deleted from your inventory.`);
    refresh();
  };

  const openVideo = (vehicle: DealerVehicle) => {
    setVideoFor(vehicle);
    setVideoFile(null);
    setVideoLink("");
    setVideoFieldError(null);
    setError(null);
    setFlash(null);
  };

  const saveVideo = async () => {
    if (!videoFor) return;
    if (!videoFile && !videoLink.trim()) {
      setVideoFieldError("Choose a video file or paste a YouTube / Instagram link.");
      return;
    }
    setVideoBusy(true);
    setVideoFieldError(null);
    setError(null);
    try {
      const resolved = await resolveVehicleVideoDraft(
        { file: videoFile, link: videoLink.trim(), url: videoFor.videoUrl ?? "" },
        {
          title: videoFor.name,
          brand: videoFor.brand,
          model: videoFor.model,
          year: videoFor.year,
          fuel: videoFor.fuel,
          km: videoFor.km,
        },
      );
      if (!resolved.ok) {
        setVideoFieldError(resolved.error);
        return;
      }
      if (!resolved.changed || !resolved.url) {
        setVideoFieldError("Choose a video file or paste a YouTube / Instagram link.");
        return;
      }
      const payload = {
        videoUrl: resolved.url,
        videoSummary: resolved.summary ?? "",
        videoHighlights: resolved.highlights ?? [],
        videoAiStatus: resolved.aiStatus || "done",
      };
      const saved = setVehicleVideo(session, videoFor.id, payload);
      if (!saved.ok) {
        setError(saved.error);
        return;
      }
      const sync = await syncDealerVideoToQueue(
        videoFor.approvalId,
        session.dealerId,
        saved.value.name,
        payload,
      );
      if (!sync.ok) {
        setError(`Video saved in your inventory, but the public listing was not updated: ${sync.error}`);
      }
      setFlash(
        `${saved.value.name}: walkaround video saved${
          sync.ok ? " and updated in the Motor Wallah approval queue." : "."
        }`,
      );
      setVideoFor(null);
      refresh();
    } finally {
      setVideoBusy(false);
    }
  };

  return (
    <>
      <div className="mw-dealer-head">
        <div>
          <h1>My {dealerCategoryLabel(session.category)} Inventory</h1>
          <p>
            Every listing you own, with its live views, leads and status. Only{" "}
            {dealerCategoryLabel(session.category).toLowerCase()} rows can exist here.
          </p>
        </div>
      </div>

      {flash ? (
        <p className="mw-dealer-flash" role="status" data-testid="inventory-flash">
          <CheckCircle2 size={15} /> {flash}
        </p>
      ) : null}
      {error ? (
        <p className="mw-dealer-error" role="alert">
          {error}
        </p>
      ) : null}

      {editing ? (
        <section className="mw-dealer-panel is-wide">
          <div className="mw-dealer-panel-head">
            <div>
              <h2>
                <Pencil size={15} /> Edit {editing.name}
              </h2>
              <p>The category stays fixed; brand and model come from your own catalogue.</p>
            </div>
          </div>
          <VehicleForm
            session={session}
            initial={editing}
            submitLabel="Save changes"
            onSubmit={save}
            onCancel={() => setEditing(null)}
          />
        </section>
      ) : null}

      {videoFor ? (
        <section className="mw-dealer-panel is-wide" data-testid="inventory-video-panel">
          <div className="mw-dealer-panel-head">
            <div>
              <h2>
                <Video size={15} /> {videoFor.videoUrl ? "Replace video" : "Add Video"} —{" "}
                {videoFor.name}
              </h2>
              <p>
                Upload one short clip (max 60 seconds, max 50 MB) or paste a YouTube / Instagram
                link. AI adds the summary and Key Highlights.
              </p>
            </div>
            <button
              type="button"
              className="mw-dealer-btn is-quiet"
              onClick={() => setVideoFor(null)}
            >
              <X size={14} /> Close
            </button>
          </div>
          <VideoWalkaroundField
            file={videoFile}
            onFileChange={setVideoFile}
            link={videoLink}
            onLinkChange={setVideoLink}
            savedUrl={videoFor.videoUrl}
            error={videoFieldError}
            onError={setVideoFieldError}
            testId="inventory-video-field"
          />
          <div className="mw-dealer-form-actions" style={{ marginTop: 12 }}>
            <button
              type="button"
              className="mw-dealer-btn is-primary"
              disabled={videoBusy}
              onClick={() => void saveVideo()}
              data-testid="inventory-video-save"
            >
              {videoBusy ? <Loader2 size={15} /> : <Video size={15} />}{" "}
              {videoBusy ? "Uploading & analysing…" : "Save video"}
            </button>
            <button
              type="button"
              className="mw-dealer-btn"
              onClick={() => setVideoFor(null)}
              disabled={videoBusy}
            >
              Cancel
            </button>
          </div>
        </section>
      ) : null}

      <section className="mw-dealer-panel is-wide">
        <div className="mw-dealer-panel-head">
          <div>
            <h2>Listings ({vehicles.length})</h2>
            <p>Vehicle name, views, leads and status. Edit or delete from the last column.</p>
          </div>
        </div>

        {vehicles.length === 0 ? (
          <p className="mw-dealer-empty">No vehicles listed yet. Add your first vehicle!</p>
        ) : (
          <div className="mw-dealer-tablewrap">
            <table className="mw-dealer-table" data-testid="inventory-table">
              <thead>
                <tr>
                  <th scope="col">Vehicle name</th>
                  <th scope="col">Views</th>
                  <th scope="col">Leads</th>
                  <th scope="col">Status</th>
                  <th scope="col">Added</th>
                  <th scope="col">Actions</th>
                </tr>
              </thead>
              <tbody>
                {vehicles.map((vehicle) => {
                  const suggestion = suggestionFor.get(vehicle.id);
                  return (
                    <tr key={vehicle.id} data-testid={`inventory-row-${vehicle.id}`}>
                      <td>
                        <strong>{vehicle.name}</strong>
                        <div className="is-muted">
                          {vehicle.year} · {vehicle.km.toLocaleString("en-IN")} km · {vehicle.fuel}{" "}
                          · {rupees(vehicle.price)}
                        </div>
                        {vehicle.videoUrl ? (
                          <span className="mw-dealer-chip is-active" data-testid={`inventory-video-chip-${vehicle.id}`}>
                            <Video size={10} /> Video walkaround
                          </span>
                        ) : null}
                        {suggestion && suggestion.action !== "hold" ? (
                          <span className={`mw-dealer-price-chip is-${suggestion.action}`}>
                            {actionLabel(suggestion.action)} to {rupees(suggestion.suggestedPrice)}
                          </span>
                        ) : null}
                      </td>
                      <td className="is-num">{vehicle.views.toLocaleString("en-IN")}</td>
                      <td className="is-num">{vehicle.leads}</td>
                      <td>
                        <span className={`mw-dealer-chip ${CHIP[vehicle.status]}`}>
                          {vehicle.status}
                        </span>
                      </td>
                      <td className="is-muted">{shortDate(vehicle.createdAt)}</td>
                      <td>
                        <div className="mw-dealer-actions">
                          <button
                            type="button"
                            className="mw-dealer-btn is-small"
                            onClick={() => openVideo(vehicle)}
                            data-testid={`inventory-video-${vehicle.id}`}
                          >
                            <Video size={13} /> {vehicle.videoUrl ? "Replace video" : "Add Video"}
                          </button>
                          <button
                            type="button"
                            className="mw-dealer-btn is-small"
                            onClick={() => {
                              setEditing(vehicle);
                              setFlash(null);
                            }}
                          >
                            <Pencil size={13} /> Edit
                          </button>
                          {confirming === vehicle.id ? (
                            <>
                              <button
                                type="button"
                                className="mw-dealer-btn is-small is-danger"
                                onClick={() => remove(vehicle)}
                                data-testid="inventory-delete-confirm"
                              >
                                Confirm
                              </button>
                              <button
                                type="button"
                                className="mw-dealer-btn is-small is-quiet"
                                onClick={() => setConfirming(null)}
                              >
                                <X size={13} />
                              </button>
                            </>
                          ) : (
                            <button
                              type="button"
                              className="mw-dealer-btn is-small is-danger"
                              onClick={() => {
                                setConfirming(vehicle.id);
                                setError(null);
                              }}
                              data-testid="inventory-delete"
                            >
                              <Trash2 size={13} /> Delete
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  );
}
