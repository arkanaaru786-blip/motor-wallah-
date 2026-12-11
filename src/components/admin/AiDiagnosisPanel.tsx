import { useEffect, useMemo, useState } from "react";
import { Camera, Mic, Stethoscope, Video } from "lucide-react";
import {
  VEHICLE_TYPE_LABEL,
  inr,
  listDiagnoses,
  type AiDiagnosis,
} from "@/lib/ai-diagnoses";

const MEDIA_ICON = { photo: Camera, video: Video, audio: Mic } as const;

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

/**
 * AI Mechanic diagnoses in the Master Tracker.
 *
 * Rendered under the case table as its own section, so the tracker's table and
 * filters are untouched. Records come from the `mw_ai_diagnoses_v1` collection,
 * which is the same store the wizard writes to.
 */
export function AiDiagnosisPanel({ refreshKey = 0 }: { refreshKey?: number }) {
  const [rows, setRows] = useState<AiDiagnosis[]>([]);

  useEffect(() => {
    setRows(listDiagnoses());
  }, [refreshKey]);

  const stats = useMemo(() => {
    const total = rows.length;
    const level3 = rows.filter((row) => row.result.workshopLevel === 3).length;
    return { total, level3 };
  }, [rows]);

  return (
    <section className="mw-admin-tablewrap" aria-label="AI Mechanic diagnoses" data-testid="ai-diagnoses">
      <div className="mw-admin-counters">
        <span>
          <Stethoscope size={14} /> <strong data-testid="ai-diagnosis-total">{stats.total}</strong> AI
          diagnoses
        </span>
        <span>
          <strong>{stats.level3}</strong> need a Level 3 workshop
        </span>
      </div>

      <table className="mw-admin-table">
        <thead>
          <tr>
            <th scope="col">Reference</th>
            <th scope="col">Vehicle</th>
            <th scope="col">Reported issue</th>
            <th scope="col">Detected</th>
            <th scope="col">Cost range</th>
            <th scope="col">Level</th>
            <th scope="col">Skill</th>
            <th scope="col">Media</th>
            <th scope="col">Customer</th>
            <th scope="col">Created</th>
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 ? (
            <tr>
              <td colSpan={10}>
                No AI Mechanic diagnosis yet. Every submission from /ai-mechanic appears here.
              </td>
            </tr>
          ) : (
            rows.map((row) => (
              <tr key={row.id} data-testid={`ai-diagnosis-${row.id}`}>
                <td data-label="Reference">
                  <strong className="mw-admin-caseid">{row.id}</strong>
                </td>
                <td data-label="Vehicle">
                  {VEHICLE_TYPE_LABEL[row.vehicleType] ?? row.vehicleType}
                  {row.brand ? <small className="mw-admin-vehicle">{`${row.brand} ${row.model}`.trim()}</small> : null}
                </td>
                <td data-label="Reported issue">{row.issue}</td>
                <td data-label="Detected">{row.result.issue}</td>
                <td data-label="Cost range">
                  {inr(row.result.costLow)} – {inr(row.result.costHigh)}
                </td>
                <td data-label="Level">{row.result.workshopLevel}</td>
                <td data-label="Skill">{row.result.skill}</td>
                <td data-label="Media">
                  <span className="mw-ai-media-icons">
                    {row.media.length === 0 ? "—" : null}
                    {row.media.map((item) => {
                      const Icon = MEDIA_ICON[item.kind];
                      return (
                        <span key={`${row.id}-${item.kind}`} title={item.name}>
                          <Icon size={13} />
                        </span>
                      );
                    })}
                  </span>
                </td>
                <td data-label="Customer">
                  {row.customerName || "Guest"}
                  {row.customerMobile ? <small className="mw-admin-vehicle">{row.customerMobile}</small> : null}
                </td>
                <td data-label="Created">{when(row.createdAt)}</td>
              </tr>
            ))
          )}
        </tbody>
      </table>
    </section>
  );
}
