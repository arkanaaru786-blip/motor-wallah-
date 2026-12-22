import { useState } from "react";
import { CheckCircle2, PlusCircle } from "lucide-react";

import { dealerCategoryLabel, dealerCategorySingular } from "@/lib/dealer-categories";
import { addVehicle, attachApprovalId, type VehicleInput } from "@/lib/dealer-data";
import { submitVehicleForApproval } from "@/lib/vehicle-approvals";
import { resolveVehicleVideoDraft } from "@/lib/vehicle-video";
import type { DealerSession } from "@/lib/dealer-session";
import { VehicleForm } from "./VehicleForm";

export function DealerAddVehicle({
  session,
  onAdded,
  goToInventory,
}: {
  session: DealerSession;
  onAdded: () => void;
  goToInventory: () => void;
}) {
  const [flash, setFlash] = useState<string | null>(null);
  const category = dealerCategoryLabel(session.category);
  const singular = dealerCategorySingular(session.category);

  const submit = async (input: VehicleInput) => {
    // Upload the walkaround clip (or validate the link) and get its AI summary
    // before the listing is saved, so the row goes to the queue complete.
    const resolved = await resolveVehicleVideoDraft(input.video, {
      title: `${input.brand} ${input.model}`,
      brand: input.brand,
      model: input.model,
      year: input.year,
      fuel: input.fuel,
      km: input.km,
    });
    if (!resolved.ok) return { ok: false as const, error: resolved.error };

    const video = resolved.url
      ? {
          videoUrl: resolved.url,
          videoSummary: resolved.summary ?? "",
          videoHighlights: resolved.highlights ?? [],
          videoAiStatus: resolved.aiStatus || "done",
        }
      : undefined;

    const result = addVehicle(session, { ...input, video });
    if (!result.ok) return result;
    // Every new listing also enters the Master Admin approval queue as Pending;
    // it only reaches the public marketplace once an admin approves it.
    void submitVehicleForApproval(
      { dealerId: session.dealerId, category: session.category, dealerName: session.name },
      result.value,
    ).then((approvalId) => {
      if (approvalId) attachApprovalId(session, result.value.id, approvalId);
    });
    setFlash(
      `${result.value.name} added to your ${category.toLowerCase()} inventory and sent for Motor Wallah approval.`,
    );
    onAdded();
    return { ok: true as const };
  };

  return (
    <>
      <div className="mw-dealer-head">
        <div>
          <h1>Add a {singular}</h1>
          <p>
            This form is pre-set to <strong>{category}</strong> — the only category your account can
            list. Brands and models below come from the {category.toLowerCase()} catalogue.
          </p>
        </div>
        <button type="button" className="mw-dealer-btn" onClick={goToInventory}>
          View inventory
        </button>
      </div>

      {flash ? (
        <p className="mw-dealer-flash" role="status" data-testid="add-vehicle-flash">
          <CheckCircle2 size={15} /> {flash}
        </p>
      ) : null}

      <section className="mw-dealer-panel is-wide">
        <div className="mw-dealer-panel-head">
          <div>
            <h2>
              <PlusCircle size={15} /> New {singular.toLowerCase()} listing
            </h2>
            <p>
              New listings start as Pending and go live on the marketplace after Motor Wallah
              review.
            </p>
          </div>
        </div>
        <VehicleForm session={session} submitLabel={`Add ${singular}`} onSubmit={submit} />
      </section>
    </>
  );
}
