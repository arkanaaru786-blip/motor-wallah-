/**
 * "Become a Motor Wallah Authorized Workshop" — a lead form opened from the
 * services page. It sends one franchise enquiry through submitLead, the same
 * path every other partner application uses, so the desk sees it in the CRM.
 */
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { BadgeCheck, CheckCircle2, X } from "lucide-react";
import { submitLead } from "@/lib/leads";

const SKILLS = ["Denting", "Painting", "Mechanical", "Electrical", "Detailing", "Car Wash"];

const MOBILE_RE = /^[0-9+ ]{10,15}$/;

export function AuthorizedWorkshopCta() {
  const [open, setOpen] = useState(false);
  const [sent, setSent] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [mounted, setMounted] = useState(false);

  useEffect(() => setMounted(true), []);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  const close = () => {
    setOpen(false);
    setError(null);
    setSent(null);
  };

  const onSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const value = (key: string) =>
      String(data.get(key) ?? "")
        .trim()
        .slice(0, 200);

    const name = value("workshopName");
    const mobile = value("mobile");
    const city = value("city");
    const areaSqft = value("areaSqft");
    const parking = value("parking");
    const pincode = value("pincode");
    const skills = SKILLS.filter((skill) => data.get(`skill:${skill}`) === "on");

    if (!name || !mobile || !city || !areaSqft || !parking) {
      setError("Fill workshop name, mobile, city, area and parking space.");
      return;
    }
    if (!MOBILE_RE.test(mobile)) {
      setError("Enter a valid 10-digit mobile number.");
      return;
    }
    if (pincode && !/^\d{6}$/.test(pincode)) {
      setError("Enter the 6-digit pincode, or leave it blank.");
      return;
    }
    if (skills.length === 0) {
      setError("Choose at least one specialist skill.");
      return;
    }

    setError(null);
    setBusy(true);
    await submitLead({
      type: "franchise_enquiry",
      source: "workshop-authorized",
      name: value("ownerName") || name,
      mobile,
      location: city,
      fields: {
        kind: "authorized_workshop",
        workshopName: name,
        ownerName: value("ownerName"),
        mobile,
        city,
        pincode,
        areaSqft,
        parking,
        skills: skills.join(", "),
        note: value("note"),
      },
    });
    setBusy(false);
    setSent(name);
    form.reset();
  };

  return (
    <section className="mw-wp-cta" aria-labelledby="mw-wp-cta-title" data-testid="workshop-cta">
      <div className="home-container mw-wp-cta-inner">
        <div className="mw-wp-cta-copy">
          <p className="mw-wp-cta-kicker">
            <BadgeCheck size={13} aria-hidden="true" /> For workshop owners
          </p>
          <h2 id="mw-wp-cta-title" className="mw-wp-cta-title">
            Become a Motor Wallah Authorized Workshop
          </h2>
          <p className="mw-wp-cta-text">
            Get jobs with a fixed delivery time, a verified profile page, work gallery and customer
            reviews. Send your details and the workshop desk calls you back.
          </p>
        </div>
        <button
          type="button"
          className="mw-wp-cta-btn"
          onClick={() => setOpen(true)}
          data-testid="workshop-cta-open"
        >
          Become a Motor Wallah Authorized Workshop
        </button>
      </div>

      {mounted && open
        ? createPortal(
            <div className="mw-wp-modal" role="dialog" aria-modal="true" aria-labelledby="mw-wp-modal-title">
              <div className="mw-wp-modal-card">
                <button
                  type="button"
                  className="mw-wp-modal-close"
                  onClick={close}
                  aria-label="Close form"
                >
                  <X size={16} />
                </button>

                {sent ? (
                  <div className="mw-wp-modal-done" data-testid="workshop-cta-done">
                    <CheckCircle2 size={34} aria-hidden="true" />
                    <h3>Application received</h3>
                    <p>
                      Thanks — {sent} is in the workshop desk queue. Our team calls you on the
                      number you gave to check the area, parking and tools.
                    </p>
                    <button type="button" className="mw-wp-cta-btn" onClick={close}>
                      Close
                    </button>
                  </div>
                ) : (
                  <form className="mw-wp-form" onSubmit={onSubmit}>
                    <h3 id="mw-wp-modal-title">Apply for an authorized workshop</h3>
                    <p className="mw-wp-form-sub">
                      Fields marked * are required. The desk uses them to set your workshop level,
                      which decides the jobs you can accept.
                    </p>

                    <div className="mw-wp-fields">
                      <label>
                        <span>Workshop name *</span>
                        <input name="workshopName" required maxLength={80} placeholder="e.g. Shree Auto Care" />
                      </label>
                      <label>
                        <span>Owner name</span>
                        <input name="ownerName" maxLength={80} placeholder="Your full name" />
                      </label>
                      <label>
                        <span>Mobile number *</span>
                        <input
                          name="mobile"
                          type="tel"
                          required
                          maxLength={15}
                          pattern="[0-9+ ]{10,15}"
                          placeholder="10-digit mobile"
                        />
                      </label>
                      <label>
                        <span>City *</span>
                        <input name="city" required maxLength={60} placeholder="e.g. Indore" />
                      </label>
                      <label>
                        <span>Pincode</span>
                        <input name="pincode" inputMode="numeric" maxLength={6} placeholder="452010" />
                      </label>
                      <label>
                        <span>Area (sqft) *</span>
                        <input name="areaSqft" type="number" min={50} max={200000} required placeholder="2000" />
                      </label>
                      <label>
                        <span>Parking space (vehicles) *</span>
                        <input name="parking" type="number" min={0} max={500} required placeholder="10" />
                      </label>
                    </div>

                    <fieldset className="mw-wp-skills">
                      <legend>Specialist skills *</legend>
                      <div>
                        {SKILLS.map((skill) => (
                          <label key={skill} className="mw-wp-skill">
                            <input type="checkbox" name={`skill:${skill}`} />
                            <span>{skill}</span>
                          </label>
                        ))}
                      </div>
                    </fieldset>

                    <label className="mw-wp-note">
                      <span>Anything else</span>
                      <textarea
                        name="note"
                        rows={2}
                        maxLength={400}
                        placeholder="Tools, lifts, paint booth, staff count…"
                      />
                    </label>

                    {error ? (
                      <p className="mw-wp-form-error" role="alert">
                        {error}
                      </p>
                    ) : null}

                    <button type="submit" className="mw-wp-cta-btn" disabled={busy}>
                      {busy ? "Sending…" : "Send Application"}
                    </button>
                  </form>
                )}
              </div>
            </div>,
            document.body,
          )
        : null}
    </section>
  );
}
