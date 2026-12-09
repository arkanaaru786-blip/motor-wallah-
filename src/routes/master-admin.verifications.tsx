import { useMemo, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { BadgeCheck, ShieldCheck } from "lucide-react";

import { useAdminSession } from "@/lib/admin-auth";
import {
  listWorkshopProfiles,
  setVerificationStatus,
  type WorkshopProfile,
} from "@/lib/workshop-services";

export const Route = createFileRoute("/master-admin/verifications")({
  head: () => ({
    meta: [
      { title: "Workshop KYC | Motor Wallah Master Control" },
      { name: "robots", content: "noindex, nofollow" },
    ],
  }),
  component: VerificationsRoute,
});

function VerificationsRoute() {
  const { session } = useAdminSession();
  const [version, setVersion] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [flash, setFlash] = useState<string | null>(null);

  const profiles = useMemo(() => listWorkshopProfiles(), [version]);
  if (!session) return null;

  const decide = (profile: WorkshopProfile, status: "verified" | "pending") => {
    const result = setVerificationStatus(profile.partnerId, status);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setError(null);
    setFlash(`${profile.name} is now ${status}.`);
    setVersion((value) => value + 1);
  };

  const pending = profiles.filter((profile) => profile.verificationStatus === "pending");
  const verified = profiles.filter((profile) => profile.verificationStatus === "verified");

  return (
    <>
      {flash ? (
        <p className="mw-dealer-flash" role="status" data-testid="verify-flash">
          <BadgeCheck size={15} /> {flash}
        </p>
      ) : null}
      {error ? (
        <p className="mw-dealer-error" role="alert" data-testid="verify-error">
          {error}
        </p>
      ) : null}

      <section className="mw-dealer-panel">
        <div className="mw-dealer-panel-head">
          <div>
            <h2>
              <ShieldCheck size={15} /> Workshop KYC queue
            </h2>
            <p>
              Pending workshops are checked here. Only a verified workshop should be shown to
              customers as available for a service.
            </p>
          </div>
        </div>

        {pending.length === 0 ? (
          <p className="mw-dealer-empty" data-testid="verify-empty">
            No workshop is waiting for verification.
          </p>
        ) : (
          <div className="mw-dealer-tablewrap">
            <table className="mw-dealer-table" data-testid="verify-pending-table">
              <thead>
                <tr>
                  <th scope="col">Workshop</th>
                  <th scope="col">Level</th>
                  <th scope="col">Type</th>
                  <th scope="col">City</th>
                  <th scope="col">Skills</th>
                  <th scope="col" />
                </tr>
              </thead>
              <tbody>
                {pending.map((profile) => (
                  <tr key={profile.partnerId} data-testid={`verify-row-${profile.partnerId}`}>
                    <td>
                      <strong>{profile.name}</strong>
                      <div className="is-muted">{profile.partnerId}</div>
                    </td>
                    <td>{profile.level}</td>
                    <td>{profile.type}</td>
                    <td>
                      {profile.city} {profile.pincode}
                    </td>
                    <td>{profile.skills.join(", ") || "—"}</td>
                    <td>
                      <button
                        type="button"
                        className="mw-dealer-btn is-small is-primary"
                        onClick={() => decide(profile, "verified")}
                        data-testid={`verify-approve-${profile.partnerId}`}
                      >
                        Verify
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="mw-dealer-panel">
        <div className="mw-dealer-panel-head">
          <div>
            <h2>Verified workshops</h2>
            <p>{verified.length} workshop{verified.length === 1 ? "" : "s"} cleared for customer jobs.</p>
          </div>
        </div>

        {verified.length === 0 ? (
          <p className="mw-dealer-empty">No verified workshop yet.</p>
        ) : (
          <div className="mw-dealer-tablewrap">
            <table className="mw-dealer-table" data-testid="verify-verified-table">
              <thead>
                <tr>
                  <th scope="col">Workshop</th>
                  <th scope="col">Level</th>
                  <th scope="col">City</th>
                  <th scope="col">Service types</th>
                  <th scope="col" />
                </tr>
              </thead>
              <tbody>
                {verified.map((profile) => (
                  <tr key={profile.partnerId}>
                    <td>
                      <strong>{profile.name}</strong>
                      <div className="is-muted">{profile.partnerId}</div>
                    </td>
                    <td>{profile.level}</td>
                    <td>{profile.city}</td>
                    <td>{profile.serviceTypes.join(", ") || "—"}</td>
                    <td>
                      <button
                        type="button"
                        className="mw-dealer-btn is-small"
                        onClick={() => decide(profile, "pending")}
                      >
                        Move back to pending
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  );
}
