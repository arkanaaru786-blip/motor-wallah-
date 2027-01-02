import { useEffect, useRef, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import {
  ArrowLeft,
  ArrowRight,
  BadgeCheck,
  CheckCircle2,
  Circle,
  ClipboardList,
  Clock,
  FileText,
  Landmark,
  Loader2,
  MessageCircle,
  Phone,
  Search,
  Send,
} from "lucide-react";
import { SiteHeader } from "@/components/site/SiteHeader";
import { SiteFooter } from "@/components/site/SiteFooter";
import { StickyActions } from "@/components/site/StickyActions";
import { rupees } from "@/lib/buy-catalog";
import {
  FINANCE_STATUSES,
  FINANCE_STATUS_STEPS,
  findFinanceApplication,
  isFinanceTrackingId,
  type FinanceApplication,
} from "@/lib/finance-applications";
import { FINANCE_DOC_FIELDS, openFinanceDocument } from "@/lib/finance-documents";
import { PHONE_DISPLAY, PHONE_HREF, whatsappLink } from "@/lib/site";

const TITLE = "Track Your Finance Application | Motor Wallah";
const DESCRIPTION =
  "Enter your Motor Wallah Finance Tracking ID to see your application status: Submitted, Under Review, Bank Approved or Disbursed.";

export const Route = createFileRoute("/finance_/track")({
  validateSearch: (search: Record<string, unknown>): TrackSearch => {
    const id = search["id"];
    return {
      id:
        typeof id === "string" && id.trim()
          ? id.trim().toUpperCase().replace(/[^A-Z0-9-]/g, "").slice(0, 20)
          : undefined,
    };
  },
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
  component: FinanceTrackPage,
});

type TrackSearch = { id?: string | undefined };

const shortWhen = (iso: string): string => {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
};

function FinanceTrackPage() {
  const search = Route.useSearch();
  const [query, setQuery] = useState(search.id ?? "");
  const [application, setApplication] = useState<FinanceApplication | null>(null);
  const [searching, setSearching] = useState(false);
  const [searched, setSearched] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const autoRan = useRef(false);

  const runSearch = async (raw: string) => {
    const id = raw.trim().toUpperCase();
    setError(null);
    setSearched(false);
    if (!id) {
      setError("Enter your Tracking ID, for example MW-FIN-12345.");
      setApplication(null);
      return;
    }
    if (!isFinanceTrackingId(id)) {
      setError("A Tracking ID looks like MW-FIN-12345.");
      setApplication(null);
      return;
    }
    setSearching(true);
    const found = await findFinanceApplication(id);
    setSearching(false);
    setApplication(found);
    setSearched(true);
  };

  useEffect(() => {
    if (autoRan.current || !search.id) return;
    autoRan.current = true;
    void runSearch(search.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search.id]);

  const activeIndex = application ? FINANCE_STATUSES.indexOf(application.status) : -1;
  const whatsapp = whatsappLink(
    application
      ? `Hi Motor Wallah, I want an update on my finance application ${application.trackingId}.`
      : "Hi Motor Wallah, I want an update on my finance application.",
  );

  return (
    <div id="top" className="mw-sell mw-fin min-h-screen pb-14 md:pb-0">
      <SiteHeader />
      <main>
        <section className="mw-sell-hero">
          <div className="home-container">
            <p className="mw-sell-hero-kicker">
              <span aria-hidden="true" /> Finance · Application tracking
            </p>
            <h1 className="mw-sell-hero-title">
              Track Your <em>Finance Application</em>
            </h1>
            <p className="mw-sell-hero-text">
              Enter the Tracking ID you received after submitting the finance form. Follow your
              application from Submitted to Disbursed.
            </p>
            <div className="mw-sell-hero-actions">
              <Link to="/finance" className="mw-sell-ghost-btn">
                <ArrowLeft size={14} /> Back to Finance
              </Link>
              <a
                className="mw-sell-ghost-btn"
                href={whatsapp}
                target="_blank"
                rel="noopener noreferrer"
              >
                <MessageCircle size={14} /> WhatsApp Us
              </a>
            </div>
          </div>
        </section>

        <section className="mw-sell-section">
          <div className="home-container mw-fin-track">
            <form
              className="mw-fin-track-form"
              onSubmit={(event) => {
                event.preventDefault();
                void runSearch(query);
              }}
            >
              <label className="mw-fin-track-field">
                <span className="mw-fin-label">
                  <ClipboardList size={13} aria-hidden="true" /> Finance Tracking ID
                </span>
                <input
                  className="mw-sell-input"
                  type="text"
                  value={query}
                  placeholder="MW-FIN-12345"
                  maxLength={20}
                  autoComplete="off"
                  data-testid="finance-track-input"
                  onChange={(event) => setQuery(event.target.value.toUpperCase())}
                />
              </label>
              <button
                type="submit"
                className="mw-sell-submit"
                disabled={searching}
                data-testid="finance-track-submit"
              >
                {searching ? <Loader2 size={15} /> : <Search size={15} />}
                {searching ? "Checking…" : "Track Application"}
              </button>
            </form>

            {error && (
              <p className="mw-sell-error" role="alert" data-testid="finance-track-error">
                {error}
              </p>
            )}

            {searched && !application && !searching && (
              <div className="mw-fin-track-empty" data-testid="finance-track-notfound">
                <p>
                  No application found for <strong>{query.trim().toUpperCase()}</strong>. Check the
                  Tracking ID and try again.
                </p>
                <Link to="/finance" className="mw-sell-ghost-btn">
                  Start a finance application <ArrowRight size={14} />
                </Link>
              </div>
            )}

            {application && (
              <div className="mw-fin-track-result" data-testid="finance-track-result">
                <div className="mw-fin-track-head">
                  <div>
                    <span className="mw-fin-label">Tracking ID</span>
                    <h2>
                      <ClipboardList size={18} aria-hidden="true" /> {application.trackingId}
                    </h2>
                    <p className="mw-fin-note">
                      Submitted {shortWhen(application.createdAt)} · {application.name || "Customer"}
                    </p>
                  </div>
                  <span
                    className="mw-fin-status-chip"
                    data-testid="finance-track-status"
                    data-status={application.status}
                  >
                    {application.status}
                  </span>
                </div>

                <ol className="mw-fin-timeline" aria-label="Application status">
                  {FINANCE_STATUS_STEPS.map((step, index) => {
                    const done = index < activeIndex;
                    const active = index === activeIndex;
                    return (
                      <li
                        key={step.status}
                        className={`mw-fin-step${done ? " is-done" : ""}${active ? " is-active" : ""}`}
                        data-testid={`finance-track-step-${index}`}
                        data-done={done || active ? "true" : "false"}
                        data-current={active ? "true" : "false"}
                      >
                        <span className="mw-fin-step-icon" aria-hidden="true">
                          {done ? (
                            <CheckCircle2 size={18} />
                          ) : active ? (
                            <Clock size={18} />
                          ) : (
                            <Circle size={18} />
                          )}
                        </span>
                        <div>
                          <strong>{step.status}</strong>
                          <p>{step.text}</p>
                        </div>
                      </li>
                    );
                  })}
                </ol>

                <div className="mw-fin-track-grid">
                  <div className="mw-fin-track-card">
                    <span className="mw-fin-label">
                      <Landmark size={13} aria-hidden="true" /> Application
                    </span>
                    <dl>
                      <div>
                        <dt>Vehicle</dt>
                        <dd>{application.vehicleName || "—"}</dd>
                      </div>
                      <div>
                        <dt>Category</dt>
                        <dd>{application.categoryLabel || "—"}</dd>
                      </div>
                      <div>
                        <dt>Loan amount</dt>
                        <dd>{rupees(application.loanAmount)}</dd>
                      </div>
                      <div>
                        <dt>Expected price</dt>
                        <dd>{rupees(application.expectedPrice)}</dd>
                      </div>
                      <div>
                        <dt>Down payment</dt>
                        <dd>{rupees(application.downPayment)}</dd>
                      </div>
                      <div>
                        <dt>CIBIL</dt>
                        <dd>
                          {application.cibil}
                          {application.cibilScore ? ` (${application.cibilScore})` : ""}
                        </dd>
                      </div>
                    </dl>
                  </div>

                  <div className="mw-fin-track-card">
                    <span className="mw-fin-label">
                      <FileText size={13} aria-hidden="true" /> Documents
                    </span>
                    <ul className="mw-fin-doc-list" data-testid="finance-track-docs">
                      {FINANCE_DOC_FIELDS.map(({ field, label }) => {
                        const url = application.documents?.[field];
                        return (
                          <li key={field}>
                            <span>{label}</span>
                            {url ? (
                              <a
                                href={`#finance-doc-${field}`}
                                onClick={(event) => {
                                  event.preventDefault();
                                  void openFinanceDocument(url);
                                }}
                              >
                                Uploaded <ArrowRight size={12} />
                              </a>
                            ) : (
                              <em>Not uploaded</em>
                            )}
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                </div>

                {application.eligibility && (
                  <div className="mw-fin-track-card" data-testid="finance-track-eligibility">
                    <span className="mw-fin-label">
                      <BadgeCheck size={13} aria-hidden="true" /> Eligibility snapshot
                    </span>
                    <p>{application.eligibility.message}</p>
                    <p className="mw-fin-note">{application.eligibility.note}</p>
                  </div>
                )}

                {application.bankResponse && (
                  <div className="mw-fin-track-card" data-testid="finance-track-bank-response">
                    <span className="mw-fin-label">
                      <Landmark size={13} aria-hidden="true" /> Bank API response
                    </span>
                    <p>
                      <span
                        className={`mw-fin-status-chip is-${application.bankResponse.status}`}
                        data-testid="finance-track-bank-status"
                      >
                        {application.bankResponse.status}
                      </span>{" "}
                      <small>{shortWhen(application.bankResponse.at)}</small>
                    </p>
                    <p className="mw-fin-note">{application.bankResponse.detail}</p>
                  </div>
                )}

                {application.forwards && application.forwards.length > 0 && (
                  <div className="mw-fin-track-card" data-testid="finance-track-forwards">
                    <span className="mw-fin-label">
                      <Send size={13} aria-hidden="true" /> Bank forwarding
                    </span>
                    <ul className="mw-fin-doc-list">
                      {application.forwards.map((log, index) => (
                        <li key={`${log.at}-${log.channel}-${index}`}>
                          <span>
                            {log.channel} → {log.bank || "Bank"} · {log.status}
                          </span>
                          <em>{shortWhen(log.at)}</em>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                <div className="mw-fin-track-actions">
                  <a className="mw-sell-ghost-btn" href={PHONE_HREF}>
                    <Phone size={14} /> Call {PHONE_DISPLAY}
                  </a>
                  <a
                    className="mw-sell-ghost-btn"
                    href={whatsapp}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    <MessageCircle size={14} /> Ask on WhatsApp
                  </a>
                </div>
              </div>
            )}
          </div>
        </section>
      </main>
      <SiteFooter />
      <StickyActions />
    </div>
  );
}
