import { useEffect, useMemo, useState } from "react";
import {
  CheckCircle2,
  Image as ImageIcon,
  Loader2,
  Package,
  Plus,
  RefreshCw,
  ShieldCheck,
  Trash2,
} from "lucide-react";

import type { AdminSession } from "@/lib/admin-auth";
import { actorFromSession, isSuperAdmin } from "@/lib/admin-rbac";
import { PART_CATEGORY_LIST, rupees } from "@/lib/parts-store";
import {
  PARTS_SETUP_HINT,
  addShopPart,
  deleteShopPart,
  loadShopParts,
  partCategoryLabel,
  partPhotoProblem,
  setShopPartActive,
  uploadPartPhoto,
  useShopParts,
  type PartCondition,
} from "@/lib/parts-listings";
import { currentStaff, staffSignIn, staffSignOut, type StaffState } from "@/lib/staff-auth";

/**
 * Parts inventory — the quick-add desk for auto parts shops.
 *
 * One form, six fields: photo, name, brand, category, condition (New / Used) and
 * price, plus the shop it belongs to. The part is written to the `parts` table
 * and appears on the public parts store immediately, under its category and the
 * New Parts / Used Parts filter.
 *
 * Publishing needs a staff database session, so the screen offers the same
 * Supabase sign-in the Banners and Site Settings screens use.
 */

const SHORT_DATE = (iso: string) => {
  const at = Date.parse(iso);
  if (!Number.isFinite(at)) return "—";
  return new Date(at).toLocaleDateString("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
};

type Draft = {
  name: string;
  brand: string;
  category: string;
  condition: PartCondition;
  price: string;
  mrp: string;
  shopName: string;
  fits: string;
};

const EMPTY_DRAFT: Draft = {
  name: "",
  brand: "",
  category: PART_CATEGORY_LIST[0]!.id,
  condition: "New",
  price: "",
  mrp: "",
  shopName: "",
  fits: "",
};

export function PartsInventory({ session }: { session: AdminSession }) {
  const actor = actorFromSession(session);
  const allowed = isSuperAdmin(actor);

  const { parts, status, error } = useShopParts();
  const [draft, setDraft] = useState<Draft>(EMPTY_DRAFT);
  const [photo, setPhoto] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [flash, setFlash] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const [staff, setStaff] = useState<StaffState | null>(null);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [signingIn, setSigningIn] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    void currentStaff().then((state) => {
      if (alive) setStaff(state);
    });
    return () => {
      alive = false;
    };
  }, []);

  // Local preview of the chosen file, released when it changes.
  useEffect(() => {
    if (!photo) {
      setPreview(null);
      return;
    }
    const url = URL.createObjectURL(photo);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [photo]);

  const update = (patch: Partial<Draft>) => setDraft((current) => ({ ...current, ...patch }));

  const counts = useMemo(
    () => ({
      total: parts.length,
      newParts: parts.filter((part) => part.condition === "New").length,
      used: parts.filter((part) => part.condition === "Used").length,
      live: parts.filter((part) => part.isActive).length,
    }),
    [parts],
  );

  const signedIn = Boolean(staff?.email);

  async function handleSignIn() {
    setAuthError(null);
    setSigningIn(true);
    const result = await staffSignIn(email, password);
    setSigningIn(false);
    if (!result.ok) {
      setAuthError(result.error ?? "Could not sign in.");
      return;
    }
    setPassword("");
    setStaff(await currentStaff());
    if (!result.isStaff) {
      setAuthError(
        "Signed in, but this user id is not in public.staff, so the database will refuse the part. Add the user id to the staff table and sign in again.",
      );
    }
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError(null);
    setFlash(null);

    const price = Number(draft.price);
    if (!draft.name.trim())
      return setFormError("Give the part a name, e.g. “Front Brake Pad Set”.");
    if (!draft.brand.trim()) return setFormError("Add the brand, e.g. Bosch.");
    if (!Number.isFinite(price) || price <= 0)
      return setFormError("Enter the selling price in rupees.");
    if (!draft.category) return setFormError("Choose a parts category.");

    const mrp = draft.mrp.trim() ? Number(draft.mrp) : null;
    if (mrp !== null && (!Number.isFinite(mrp) || mrp < price)) {
      return setFormError("The MRP must be a number at least as large as the selling price.");
    }

    setSaving(true);
    let photoUrl = "";
    if (photo) {
      const problem = partPhotoProblem(photo);
      if (problem) {
        setSaving(false);
        return setFormError(problem);
      }
      const uploaded = await uploadPartPhoto(photo);
      if (!uploaded.ok || !uploaded.url) {
        setSaving(false);
        return setFormError(uploaded.error ?? "Could not upload that photo.");
      }
      photoUrl = uploaded.url;
    }

    const result = await addShopPart({
      name: draft.name,
      brand: draft.brand,
      category: draft.category,
      condition: draft.condition,
      price,
      mrp,
      photoUrl,
      shopName: draft.shopName,
      fits: draft.fits,
    });
    setSaving(false);

    if (!result.ok) {
      setFormError(result.error ?? "Could not add this part.");
      return;
    }

    setFlash(
      `“${draft.name.trim()}” is live on the parts store under ${partCategoryLabel(draft.category)} → ${draft.condition} Parts.`,
    );
    // Keep the category and shop so adding the next part of the same lot is fast.
    setDraft({
      ...EMPTY_DRAFT,
      category: draft.category,
      condition: draft.condition,
      shopName: draft.shopName,
      brand: draft.brand,
      fits: draft.fits,
    });
    setPhoto(null);
  }

  async function toggle(partId: string, next: boolean) {
    setBusyId(partId);
    setFlash(null);
    const result = await setShopPartActive(partId, next);
    setBusyId(null);
    if (!result.ok) setFormError(result.error ?? "Could not update that part.");
    else setFlash(next ? "Part is live again." : "Part hidden from the storefront.");
  }

  async function remove(partId: string, name: string) {
    setBusyId(partId);
    setFlash(null);
    const result = await deleteShopPart(partId);
    setBusyId(null);
    if (!result.ok) setFormError(result.error ?? "Could not delete that part.");
    else setFlash(`“${name}” was deleted.`);
  }

  if (!allowed) {
    return (
      <section className="mw-admin-panel" data-testid="parts-locked">
        <header className="mw-admin-panel-head">
          <div>
            <p className="mw-admin-eyebrow">Parts inventory</p>
            <h2>Super admin only</h2>
          </div>
        </header>
        <p className="mw-admin-hint">
          Parts listings and prices appear on the public store, so only a super admin can add or
          change them.
        </p>
      </section>
    );
  }

  return (
    <div className="mw-admin-dash" data-testid="parts-page">
      <section className="mw-admin-bento">
        <article className="mw-admin-kpi is-hero">
          <header>
            <span className="mw-admin-kpi-icon">
              <Package size={16} />
            </span>
            <span className="mw-admin-kpi-label">Listed parts</span>
          </header>
          <strong className="mw-admin-kpi-value">{counts.total}</strong>
          <footer>
            <span>{counts.live} live on the public store</span>
            <span className="mw-admin-kpi-sub">
              Every part added from this screen, newest first.
            </span>
          </footer>
        </article>
        <article className="mw-admin-kpi">
          <header>
            <span className="mw-admin-kpi-icon">
              <Package size={16} />
            </span>
            <span className="mw-admin-kpi-label">New parts</span>
          </header>
          <strong className="mw-admin-kpi-value">{counts.newParts}</strong>
          <footer>
            <span className="mw-admin-kpi-sub">Shown under the New Parts filter on the store.</span>
          </footer>
        </article>
        <article className="mw-admin-kpi">
          <header>
            <span className="mw-admin-kpi-icon">
              <Package size={16} />
            </span>
            <span className="mw-admin-kpi-label">Used parts</span>
          </header>
          <strong className="mw-admin-kpi-value">{counts.used}</strong>
          <footer>
            <span className="mw-admin-kpi-sub">Second-hand stock, shown under Used Parts.</span>
          </footer>
        </article>
      </section>

      {status === "missing" ? (
        <p className="mw-admin-error" data-testid="parts-setup">
          {error ?? PARTS_SETUP_HINT}
        </p>
      ) : null}
      {status === "error" && error ? <p className="mw-admin-error">{error}</p> : null}
      {flash ? (
        <p className="mw-admin-flash" data-testid="parts-flash">
          <CheckCircle2 size={14} /> {flash}
        </p>
      ) : null}
      {formError ? (
        <p className="mw-admin-error" role="alert" data-testid="parts-error">
          {formError}
        </p>
      ) : null}

      <section className="mw-admin-panel" aria-labelledby="parts-add-title">
        <header className="mw-admin-panel-head">
          <div>
            <p className="mw-admin-eyebrow">Quick add</p>
            <h2 id="parts-add-title">
              <Plus size={15} /> Add a part
            </h2>
            <p>
              Photo, name, brand, category, condition and price — one form, then it is live under
              that category on the parts store.
            </p>
          </div>
        </header>

        <form className="mw-admin-form" onSubmit={handleSubmit} data-testid="parts-add-form">
          <div className="mw-admin-formgrid">
            <label className="mw-admin-field">
              <span>Part name *</span>
              <input
                className="mw-admin-input"
                value={draft.name}
                onChange={(event) => update({ name: event.target.value })}
                placeholder="Front Brake Pad Set"
                maxLength={120}
                data-testid="part-name"
              />
            </label>
            <label className="mw-admin-field">
              <span>Brand *</span>
              <input
                className="mw-admin-input"
                value={draft.brand}
                onChange={(event) => update({ brand: event.target.value })}
                placeholder="Bosch"
                maxLength={80}
                data-testid="part-brand"
              />
            </label>
          </div>

          <div className="mw-admin-formgrid">
            <label className="mw-admin-field">
              <span>Category *</span>
              <select
                className="mw-admin-input"
                value={draft.category}
                onChange={(event) => update({ category: event.target.value })}
                data-testid="part-category"
              >
                {PART_CATEGORY_LIST.map((category) => (
                  <option key={category.id} value={category.id}>
                    {category.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="mw-admin-field">
              <span>Condition *</span>
              <select
                className="mw-admin-input"
                value={draft.condition}
                onChange={(event) =>
                  update({ condition: event.target.value === "Used" ? "Used" : "New" })
                }
                data-testid="part-condition"
              >
                <option value="New">New part</option>
                <option value="Used">Used / second-hand part</option>
              </select>
            </label>
          </div>

          <div className="mw-admin-formgrid">
            <label className="mw-admin-field">
              <span>Price (₹) *</span>
              <input
                className="mw-admin-input"
                type="number"
                inputMode="numeric"
                min={1}
                value={draft.price}
                onChange={(event) => update({ price: event.target.value })}
                placeholder="1499"
                data-testid="part-price"
              />
            </label>
            <label className="mw-admin-field">
              <span>MRP (₹, optional)</span>
              <input
                className="mw-admin-input"
                type="number"
                inputMode="numeric"
                min={0}
                value={draft.mrp}
                onChange={(event) => update({ mrp: event.target.value })}
                placeholder="1999"
                data-testid="part-mrp"
              />
            </label>
          </div>

          <div className="mw-admin-formgrid">
            <label className="mw-admin-field">
              <span>Shop name (optional)</span>
              <input
                className="mw-admin-input"
                value={draft.shopName}
                onChange={(event) => update({ shopName: event.target.value })}
                placeholder="Sharma Auto Parts, Pune"
                maxLength={120}
                data-testid="part-shop"
              />
            </label>
            <label className="mw-admin-field">
              <span>Fits (optional)</span>
              <input
                className="mw-admin-input"
                value={draft.fits}
                onChange={(event) => update({ fits: event.target.value })}
                placeholder="Hyundai i20 (2015-2019)"
                maxLength={160}
                data-testid="part-fits"
              />
            </label>
          </div>

          <label className="mw-admin-field">
            <span>
              <ImageIcon size={13} /> Photo (JPG, PNG or WebP)
            </span>
            <input
              className="mw-admin-input mw-admin-file"
              type="file"
              accept="image/jpeg,image/png,image/webp"
              onChange={(event) => setPhoto(event.target.files?.[0] ?? null)}
              data-testid="part-photo"
            />
            <small className="mw-admin-hint">
              Up to 3 MB. A real photo of the part makes the storefront card look shop-ready.
            </small>
          </label>

          {preview ? (
            <div data-testid="part-photo-preview">
              <img
                src={preview}
                alt="Selected part photo"
                style={{ maxWidth: 220, borderRadius: 12, display: "block" }}
              />
            </div>
          ) : null}

          <div className="mw-admin-inline">
            <button
              type="submit"
              className="mw-admin-primary"
              disabled={!signedIn || saving}
              data-testid="part-submit"
            >
              {saving ? <Loader2 size={15} /> : <Plus size={15} />}{" "}
              {saving ? "Publishing…" : "Add part"}
            </button>
            <button
              type="button"
              className="mw-admin-ghost"
              onClick={() => {
                setDraft(EMPTY_DRAFT);
                setPhoto(null);
                setFormError(null);
              }}
              disabled={saving}
              data-testid="part-reset"
            >
              Clear
            </button>
          </div>
          {!signedIn ? (
            <p className="mw-admin-hint" data-testid="parts-signin-needed">
              Sign in below with a staff account to publish parts.
            </p>
          ) : null}
        </form>
      </section>

      <section className="mw-admin-panel" aria-labelledby="parts-list-title">
        <header className="mw-admin-panel-head">
          <div>
            <p className="mw-admin-eyebrow">Catalogue</p>
            <h2 id="parts-list-title">
              <Package size={15} /> Listed parts
            </h2>
            <p>
              {counts.total} part{counts.total === 1 ? "" : "s"} added so far.
            </p>
          </div>
          <div className="mw-admin-inline">
            <button
              type="button"
              className="mw-admin-ghost"
              onClick={() => {
                setRefreshing(true);
                void loadShopParts().finally(() => setRefreshing(false));
              }}
              data-testid="parts-refresh"
            >
              {refreshing ? <Loader2 size={14} /> : <RefreshCw size={14} />} Refresh
            </button>
          </div>
        </header>

        {status === "loading" ? (
          <p className="mw-admin-hint" aria-busy="true">
            <Loader2 size={14} /> Loading parts…
          </p>
        ) : parts.length === 0 ? (
          <p className="mw-admin-empty" data-testid="parts-empty">
            No parts yet. Add the first one with the form above — it appears on the parts store as
            soon as you press Add part.
          </p>
        ) : (
          <div className="mw-dealer-tablewrap">
            <table className="mw-dealer-table" data-testid="parts-table">
              <thead>
                <tr>
                  <th scope="col">Photo</th>
                  <th scope="col">Part</th>
                  <th scope="col">Category</th>
                  <th scope="col">Condition</th>
                  <th scope="col">Price</th>
                  <th scope="col">Shop</th>
                  <th scope="col">Added</th>
                  <th scope="col">Status</th>
                  <th scope="col">Actions</th>
                </tr>
              </thead>
              <tbody>
                {parts.map((part) => (
                  <tr key={part.id} data-testid={`part-row-${part.id}`}>
                    <td>
                      {part.photoUrl ? (
                        <img
                          src={part.photoUrl}
                          alt=""
                          width={48}
                          height={48}
                          style={{ borderRadius: 8, objectFit: "cover" }}
                        />
                      ) : (
                        <span className="is-muted">—</span>
                      )}
                    </td>
                    <td>
                      <strong>{part.name}</strong>
                      <br />
                      <small className="is-muted">
                        {part.brand}
                        {part.fits ? ` · ${part.fits}` : ""}
                      </small>
                    </td>
                    <td>{partCategoryLabel(part.category)}</td>
                    <td>
                      <span className={`mw-admin-chip${part.condition === "New" ? " is-ok" : ""}`}>
                        {part.condition}
                      </span>
                    </td>
                    <td>
                      {rupees(part.price)}
                      {part.mrp && part.mrp > part.price ? (
                        <>
                          {" "}
                          <del className="is-muted">{rupees(part.mrp)}</del>
                        </>
                      ) : null}
                    </td>
                    <td>{part.shopName || "—"}</td>
                    <td className="is-muted">
                      {part.createdAt ? SHORT_DATE(part.createdAt) : "—"}
                    </td>
                    <td>
                      <span className={`mw-admin-chip${part.isActive ? " is-ok" : ""}`}>
                        {part.isActive ? "Live" : "Hidden"}
                      </span>
                    </td>
                    <td>
                      <div className="mw-admin-inline">
                        <button
                          type="button"
                          className="mw-admin-ghost"
                          onClick={() => void toggle(part.id, !part.isActive)}
                          disabled={!signedIn || busyId === part.id}
                          data-testid={`part-toggle-${part.id}`}
                        >
                          {busyId === part.id ? <Loader2 size={13} /> : null}
                          {part.isActive ? "Hide" : "Show"}
                        </button>
                        <button
                          type="button"
                          className="mw-admin-ghost"
                          onClick={() => void remove(part.id, part.name)}
                          disabled={!signedIn || busyId === part.id}
                          data-testid={`part-delete-${part.id}`}
                        >
                          <Trash2 size={13} /> Delete
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="mw-admin-panel" aria-labelledby="parts-auth-title">
        <header className="mw-admin-panel-head">
          <div>
            <p className="mw-admin-eyebrow">Database access</p>
            <h2 id="parts-auth-title">
              <ShieldCheck size={16} />{" "}
              {signedIn ? "Staff session active" : "Staff sign-in required"}
            </h2>
          </div>
          {signedIn ? (
            <button
              type="button"
              className="mw-admin-ghost"
              onClick={() => {
                void staffSignOut().then(() => setStaff(null));
              }}
              data-testid="parts-staff-signout"
            >
              Sign out
            </button>
          ) : null}
        </header>

        {signedIn ? (
          <p className="mw-admin-hint" data-testid="parts-staff-state">
            Signed in as <strong>{staff?.email}</strong>.{" "}
            {staff?.isStaff
              ? "Staff access confirmed — adding, hiding and deleting parts is allowed."
              : "This user id is not in public.staff, so the database will refuse the write."}
          </p>
        ) : (
          <div className="mw-admin-form" data-testid="parts-signin">
            <p className="mw-admin-hint">
              Parts rows are staff-writable and photos go to Supabase Storage, so sign in with a
              staff account first. The panel stays open on this device.
            </p>
            <div className="mw-admin-formgrid">
              <label className="mw-admin-field">
                <span>Staff email</span>
                <input
                  className="mw-admin-input"
                  type="email"
                  autoComplete="username"
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  data-testid="parts-staff-email"
                />
              </label>
              <label className="mw-admin-field">
                <span>Password</span>
                <input
                  className="mw-admin-input"
                  type="password"
                  autoComplete="current-password"
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") void handleSignIn();
                  }}
                  data-testid="parts-staff-password"
                />
              </label>
            </div>
            {authError ? <p className="mw-admin-error">{authError}</p> : null}
            <div className="mw-admin-inline">
              <button
                type="button"
                className="mw-admin-primary"
                onClick={() => void handleSignIn()}
                disabled={signingIn || !email.trim() || !password}
                data-testid="parts-staff-submit"
              >
                {signingIn ? <Loader2 size={15} /> : <ShieldCheck size={15} />}
                {signingIn ? "Signing in…" : "Sign in to publish"}
              </button>
            </div>
          </div>
        )}

        <p className="mw-admin-setup-hint">
          First time here? Run <code>supabase/parts.sql</code> in the Supabase SQL editor — it
          creates the <code>parts</code> table, its policies and the public photo bucket.
        </p>
      </section>
    </div>
  );
}
