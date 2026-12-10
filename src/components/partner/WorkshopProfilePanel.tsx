import { useEffect, useState } from "react";
import { AlertTriangle, BadgeCheck, Save, ShieldCheck } from "lucide-react";

import type { PartnerSession } from "@/lib/partner-session";
import {
  HEAVY_SKILLS,
  SERVICES,
  isWorkshopApproved,
  levelFromCapacity,
  listWorkshopProfiles,
  saveWorkshopProfile,
  workshopProfile,
  type WorkshopLevel,
  type WorkshopProfile,
  type WorkshopType,
} from "@/lib/workshop-services";
import { workTypeNames } from "@/lib/work-types";

const SKILLS = workTypeNames().length ? workTypeNames() : ["Engine", "Transmission", "Denting", "Painting", "Brakes", "Suspension", "Clutch", "Electrical", "AC", "Car Wash", "Detailing"];

const VEHICLE_CATEGORIES = [
  "Cars",
  "Bikes",
  "3-Wheelers",
  "SCV / Mini Trucks",
  "Trucks",
  "Buses",
  "Tractors",
  "Taxi / Commercial Cars",
];

const SERVICE_NAMES = SERVICES.map((service) => service.name);

const toggle = (list: string[], value: string) =>
  list.includes(value) ? list.filter((item) => item !== value) : [...list, value];

/**
 * Workshop registration: level, type, skills, vehicle categories and service
 * types. The saved profile decides which service jobs reach this desk and is
 * what the admin verification queue reviews.
 */
export function WorkshopProfilePanel({ session }: { session: PartnerSession }) {
  const existing = workshopProfile(session.partnerId);
  const [draft, setDraft] = useState<WorkshopProfile>({
    partnerId: session.partnerId,
    name: existing?.name ?? session.business ?? session.partnerId,
    level: existing?.level ?? 1,
    type: existing?.type ?? "Quick",
    skills: existing?.skills ?? [],
    vehicleCategories: existing?.vehicleCategories ?? [],
    serviceTypes: existing?.serviceTypes ?? [],
    city: existing?.city ?? "",
    pincode: existing?.pincode ?? "",
    verificationStatus: existing?.verificationStatus ?? "pending",
    approvalStatus: existing?.approvalStatus ?? "pending",
    areaSqft: existing?.areaSqft ?? 0,
    parkingCapacity: existing?.parkingCapacity ?? 0,
    updatedAt: existing?.updatedAt ?? new Date().toISOString(),
  });
  const [flash, setFlash] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const level = levelFromCapacity(draft.areaSqft, draft.parkingCapacity);
    if (level !== draft.level) setDraft((prev) => ({ ...prev, level }));
  }, [draft.areaSqft, draft.parkingCapacity]);

  const save = (event: React.FormEvent) => {
    event.preventDefault();
    const result = saveWorkshopProfile(draft);
    if (!result.ok) {
      setError(result.error);
      setFlash(null);
      return;
    }
    setError(null);
    setFlash("Workshop profile saved. Matching jobs will now reach this desk.");
  };

  const verified = listWorkshopProfiles().find(
    (row) => row.partnerId === session.partnerId,
  )?.verificationStatus;

  return (
    <form className="mw-dealer-panel" onSubmit={save} data-testid="workshop-profile-form">
      <div className="mw-dealer-panel-head">
        <div>
          <h2>
            <ShieldCheck size={15} /> Workshop profile &amp; skills
          </h2>
          <p>
            Your level and skills decide which jobs you can accept. The delivery time (TAT) always
            comes from the service, never from your level.
          </p>
        </div>
        {verified ? (
          <span className={`mw-dealer-chip ${verified === "verified" ? "is-delivered" : "is-pending"}`}>
            <BadgeCheck size={13} /> KYC {verified}
          </span>
        ) : null}
      </div>

      {flash ? (
        <p className="mw-dealer-flash" role="status" data-testid="workshop-profile-flash">
          {flash}
        </p>
      ) : null}
      {error ? (
        <p className="mw-dealer-error" role="alert" data-testid="workshop-profile-error">
          {error}
        </p>
      ) : null}

      <div className="mw-sell-fields">
        <label className="mw-dealer-field">
          <span>Workshop level</span>
          <select
            value={draft.level}
            onChange={(event) =>
              setDraft({ ...draft, level: Number(event.target.value) as WorkshopLevel })
            }
            data-testid="workshop-level"
          >
            <option value={1}>Level 1 — quick service</option>
            <option value={2}>Level 2 — advanced repair</option>
            <option value={3}>Level 3 — full workshop</option>
          </select>
        </label>

        <label className="mw-dealer-field">
          <span>Workshop type</span>
          <select
            value={draft.type}
            onChange={(event) =>
              setDraft({ ...draft, type: event.target.value as WorkshopType })
            }
            data-testid="workshop-type"
          >
            <option value="Quick">Quick</option>
            <option value="Advanced">Advanced</option>
          </select>
        </label>

        <label className="mw-dealer-field">
          <span>City</span>
          <input
            value={draft.city}
            onChange={(event) => setDraft({ ...draft, city: event.target.value })}
            placeholder="Indore"
            data-testid="workshop-city"
          />
        </label>

        <label className="mw-dealer-field">
          <span>Pincode</span>
          <input
            value={draft.pincode}
            inputMode="numeric"
            maxLength={6}
            onChange={(event) =>
              setDraft({ ...draft, pincode: event.target.value.replace(/\D/g, "").slice(0, 6) })
            }
            placeholder="452001"
            data-testid="workshop-pincode"
          />
        </label>

        <label className="mw-dealer-field">
          <span>Shop Area (sqft)</span>
          <input
            value={draft.areaSqft}
            type="number"
            min={0}
            onChange={(event) =>
              setDraft({ ...draft, areaSqft: Number(event.target.value) || 0 })
            }
            placeholder="500"
            data-testid="workshop-area"
          />
        </label>

        <label className="mw-dealer-field">
          <span>Parking Space (vehicles)</span>
          <input
            value={draft.parkingCapacity}
            type="number"
            min={0}
            onChange={(event) =>
              setDraft({ ...draft, parkingCapacity: Number(event.target.value) || 0 })
            }
            placeholder="2"
            data-testid="workshop-parking"
          />
        </label>
      </div>

      <fieldset className="mw-dealer-field" data-testid="workshop-skills">
        <legend>Skills</legend>
        <div className="mw-admin-chips">
          {SKILLS.map((skill) => (
            <label key={skill} className="mw-parts-check">
              <input
                type="checkbox"
                checked={draft.skills.includes(skill)}
                onChange={() => setDraft({ ...draft, skills: toggle(draft.skills, skill) })}
              />
              <span>{skill}</span>
            </label>
          ))}
        </div>
      </fieldset>

      <fieldset className="mw-dealer-field" data-testid="workshop-categories">
        <legend>Vehicle categories</legend>
        <div className="mw-admin-chips">
          {VEHICLE_CATEGORIES.map((category) => (
            <label key={category} className="mw-parts-check">
              <input
                type="checkbox"
                checked={draft.vehicleCategories.includes(category)}
                onChange={() =>
                  setDraft({
                    ...draft,
                    vehicleCategories: toggle(draft.vehicleCategories, category),
                  })
                }
              />
              <span>{category}</span>
            </label>
          ))}
        </div>
      </fieldset>

      <fieldset className="mw-dealer-field" data-testid="workshop-service-types">
        <legend>Service types</legend>
        <div className="mw-admin-chips">
          {SERVICE_NAMES.map((service) => (
            <label key={service} className="mw-parts-check">
              <input
                type="checkbox"
                checked={draft.serviceTypes.includes(service)}
                onChange={() =>
                  setDraft({ ...draft, serviceTypes: toggle(draft.serviceTypes, service) })
                }
              />
              <span>{service}</span>
            </label>
          ))}
        </div>
      </fieldset>

      {draft.skills.some((skill) => HEAVY_SKILLS.includes(skill)) &&
      levelFromCapacity(draft.areaSqft, draft.parkingCapacity) < 3 ? (
        <p className="mw-dealer-error" role="alert" data-testid="heavy-skill-warning">
          <AlertTriangle size={14} /> Your area/parking is low for heavy jobs (Engine, Denting,
          Painting need Level 3).
        </p>
      ) : null}

      <button type="submit" className="mw-dealer-btn is-primary" data-testid="workshop-profile-save">
        <Save size={14} /> Save workshop profile
      </button>
    </form>
  );
}
