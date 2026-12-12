import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { ArrowRight, Crown, Timer, Trophy } from "lucide-react";
import { allWorkshopEnquiries } from "@/lib/workshop-enquiries";
import {
  fastestServiceLeaderboard,
  listWorkshopProfiles,
  serviceDefinition,
  type WorkshopLevel,
} from "@/lib/workshop-services";

type LeaderboardEntry = {
  partnerId: string;
  name: string;
  specialization: string;
  level: WorkshopLevel;
  serviceType: string;
  standardTat: string;
  onTimeShare: number;
  averageHours: number;
  jobs: number;
  /** True until a workshop has completed a job on this device. */
  starter: boolean;
};

const specialty = (skills: string[], fallback: string) =>
  skills.length ? skills.slice(0, 2).join(" · ") : fallback;

/**
 * Workshops with delivered jobs, ranked by on-time share and then by the
 * fastest average turnaround against the service TAT.
 */
function liveEntries(): LeaderboardEntry[] {
  const board = fastestServiceLeaderboard(allWorkshopEnquiries(), 5);
  const profiles = listWorkshopProfiles();
  const best = new Map<string, LeaderboardEntry>();

  for (const rows of Object.values(board)) {
    for (const row of rows) {
      const profile = profiles.find((item) => item.partnerId === row.partnerId) ?? null;
      const entry: LeaderboardEntry = {
        partnerId: row.partnerId,
        name: row.name,
        specialization: specialty(profile?.skills ?? [], row.serviceType),
        level: profile?.level ?? 1,
        serviceType: row.serviceType,
        standardTat: row.standardTat,
        onTimeShare: row.onTimeShare,
        averageHours: row.averageHours,
        jobs: row.jobs,
        starter: false,
      };
      const previous = best.get(row.partnerId);
      const better =
        !previous ||
        entry.onTimeShare > previous.onTimeShare ||
        (entry.onTimeShare === previous.onTimeShare && entry.averageHours < previous.averageHours);
      if (better) best.set(row.partnerId, entry);
    }
  }

  return [...best.values()]
    .sort(
      (a, b) =>
        b.onTimeShare - a.onTimeShare || a.averageHours - b.averageHours || b.jobs - a.jobs,
    )
    .slice(0, 5);
}

/**
 * Before the first job is delivered there is no live time to rank, so verified
 * workshop profiles are listed by their service TAT promise and marked Starter.
 */
function starterEntries(): LeaderboardEntry[] {
  return listWorkshopProfiles()
    .filter((profile) => profile.serviceTypes.length > 0)
    .sort(
      (a, b) =>
        Number(b.verificationStatus === "verified") -
          Number(a.verificationStatus === "verified") ||
        b.level - a.level ||
        a.name.localeCompare(b.name),
    )
    .slice(0, 5)
    .map((profile) => {
      const service = serviceDefinition(profile.serviceTypes[0]!);
      return {
        partnerId: profile.partnerId,
        name: profile.name,
        specialization: specialty(profile.skills, service.name),
        level: profile.level,
        serviceType: service.name,
        standardTat: service.standardTat,
        onTimeShare: 0,
        averageHours: service.tatHours,
        jobs: 0,
        starter: true,
      };
    });
}

export function LiveLeaderboard({
  id = "live-leaderboard-title",
  compact = false,
}: {
  id?: string;
  compact?: boolean;
}) {
  const [rows, setRows] = useState<LeaderboardEntry[]>([]);

  // The job book lives on the device, so rows are read after mount.
  useEffect(() => {
    const load = () => {
      const live = liveEntries();
      setRows(live.length ? live : starterEntries());
    };
    load();
    window.addEventListener("storage", load);
    const timer = window.setInterval(load, 60_000);
    return () => {
      window.removeEventListener("storage", load);
      window.clearInterval(timer);
    };
  }, []);

  if (rows.length === 0) return null;

  const starter = rows.every((row) => row.starter);

  return (
    <section className="mw-leaderboard" aria-labelledby={id} data-testid="live-leaderboard">
      <div className="home-container">
        <div className="mw-leaderboard-head">
          <p className="mw-sell-kicker">
            <span aria-hidden="true" /> Live leaderboard
          </p>
          <h2 id={id} className="mw-leaderboard-title">
            Motor Wallah <span>Live Leaderboard</span>
          </h2>
          <p className="mw-leaderboard-text">
            Real delivery times from workshop jobs. A workshop climbs the list when it finishes on
            time — the fastest one wears the crown.
          </p>
        </div>

        <div className={compact ? "mw-leaderboard-grid is-compact" : "mw-leaderboard-grid"}>
          {rows.map((row, index) => (
            // Every card opens the workshop's public profile page.
            <Link
              key={row.partnerId}
              to="/workshop/$id"
              params={{ id: row.partnerId }}
              className={`mw-leaderboard-card${index === 0 ? " is-first" : ""} is-link`}
              data-testid="leaderboard-entry"
              aria-label={`Open ${row.name} workshop profile`}
            >
              <div className="mw-leaderboard-top">
                <span className="mw-leaderboard-rank" aria-label={`Rank ${index + 1}`}>
                  {index === 0 ? (
                    <Crown size={18} aria-hidden="true" />
                  ) : (
                    <Trophy size={15} aria-hidden="true" />
                  )}
                  <b>#{index + 1}</b>
                </span>
                <span className="mw-leaderboard-level">Level {row.level}</span>
              </div>

              <h3 className="mw-leaderboard-name">{row.name}</h3>
              <p className="mw-leaderboard-specialty">{row.specialization}</p>

              <span className="mw-leaderboard-badge">
                <Timer size={12} aria-hidden="true" /> Fastest Service · {row.standardTat}
              </span>

              <dl className="mw-leaderboard-stats">
                <div>
                  <dt>On time</dt>
                  <dd>{row.starter ? "Starter" : `${row.onTimeShare}%`}</dd>
                </div>
                <div>
                  <dt>Avg time</dt>
                  <dd>{row.averageHours}h</dd>
                </div>
                <div>
                  <dt>Jobs</dt>
                  <dd>{row.jobs}</dd>
                </div>
              </dl>

              <p className="mw-leaderboard-service">{row.serviceType}</p>

              <span className="mw-leaderboard-open">
                View workshop <ArrowRight size={12} aria-hidden="true" />
              </span>
            </Link>
          ))}
        </div>

        <div className="mw-leaderboard-foot">
          <p>
            {starter
              ? "Starter ranking — built from workshop TAT profiles. Live job times replace it as workshops deliver."
              : "Ranked from delivered jobs on record. Updated as each job closes."}
          </p>
          <Link to="/services" className="mw-leaderboard-link">
            Book a service <ArrowRight size={14} aria-hidden="true" />
          </Link>
        </div>
      </div>
    </section>
  );
}
