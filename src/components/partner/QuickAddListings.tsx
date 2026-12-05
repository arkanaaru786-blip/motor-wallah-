import { useEffect, useMemo, useState } from "react";
import {
  CheckCircle2,
  Image as ImageIcon,
  ImageOff,
  Loader2,
  Package,
  Plus,
  Search,
  Trash2,
  X,
} from "lucide-react";

import { rupees, relativeTime } from "@/lib/dealer-format";
import { partCategoryLabel } from "@/lib/parts-listings";
import { PART_CATEGORY_LIST } from "@/lib/parts-store";
import {
  LISTING_CONDITIONS,
  addPartnerListing,
  conditionLabel,
  googleImageSearchUrl,
  isNewCondition,
  listingPhotoFromFile,
  readPartnerListings,
  removePartnerListing,
  stockLabel,
  updatePartnerListing,
  type ListingCondition,
  type PartnerListing,
} from "@/lib/partner-listings";
import type { PartnerSession } from "@/lib/partner-session";

/**
 * Quick Add — the photo-optional listing desk for parts shops.
 *
 * Four required fields (name, price, condition, category) and nothing else. A
 * used part is one unit and shows "1 Available" on the storefront until it is
 * sold; a new part carries a stock count that goes down with every sale. When
 * no photo is uploaded the storefront shows a generic part icon with a
 * "Photo not available" label, and the vendor can still look one up on Google
 * Images from here.
 */

type Draft = {
  name: string;
  price: string;
  condition: ListingCondition;
  categoryId: string;
  stock: string;
  mrp: string;
  fits: string;
};

const emptyDraft = (): Draft => ({
  name: "",
  price: "",
  condition: "Good",
  categoryId: PART_CATEGORY_LIST[0]!.id,
  stock: "10",
  mrp: "",
  fits: "",
});

const SHORT_DATE = (iso: string) => {
  const at = Date.parse(iso);
  return Number.isFinite(at)
    ? new Date(at).toLocaleDateString("en-IN", { day: "numeric", month: "short" })
    : "—";
};

export function QuickAddListings({ session }: { session: PartnerSession }) {
  const [draft, setDraft] = useState<Draft>(emptyDraft);
  const [photoData, setPhotoData] = useState<string>("");
  const [photoBusy, setPhotoBusy] = useState(false);
  const [saving, setSaving] = useState(false);
  const [flash, setFlash] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [listings, setListings] = useState<PartnerListing[]>([]);

  const reload = () => setListings(readPartnerListings());
  useEffect(reload, []);

  const shopName = session.business || session.name;
  const categoryLabel = partCategoryLabel(draft.categoryId);
  const newPart = isNewCondition(draft.condition);

  const counts = useMemo(
    () => ({
      live: listings.filter((listing) => !listing.soldOut).length,
      soldOut: listings.filter((listing) => listing.soldOut).length,
      noPhoto: listings.filter((listing) => !listing.photoUrl).length,
    }),
    [listings],
  );

  const update = (patch: Partial<Draft>) => setDraft((current) => ({ ...current, ...patch }));

  async function handlePhoto(file: File | null) {
    if (!file) {
      setPhotoData("");
      return;
    }
    setPhotoBusy(true);
    setError(null);
    const result = await listingPhotoFromFile(file);
    setPhotoBusy(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    // Stored with the listing itself, so the storefront card shows the photo.
    setPhotoData(result.dataUrl);
  }

  function openGoogleImages() {
    const name = draft.name.trim() || categoryLabel;
    window.open(googleImageSearchUrl(name, categoryLabel), "_blank", "noopener,noreferrer");
  }

  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setFlash(null);

    const mrp = draft.mrp.trim() ? Number(draft.mrp) : null;
    setSaving(true);
    const result = addPartnerListing({
      name: draft.name,
      categoryId: draft.categoryId,
      condition: draft.condition,
      price: Number(draft.price),
      mrp,
      photoUrl: photoData,
      stock: newPart ? Number(draft.stock) : 1,
      partnerId: session.partnerId,
      shopName,
      fits: draft.fits,
    });
    setSaving(false);

    if (!result.ok) {
      setError(result.error);
      return;
    }

    setFlash(
      `“${draft.name.trim()}” is live on the parts store — ${categoryLabel} · ${draft.condition}${
        newPart ? ` · ${draft.stock || "1"} in stock` : " · 1 Available"
      }${photoData ? "" : " · placeholder photo"}.`,
    );
    // Keep the condition and category so the next part of the same lot is fast.
    setDraft({
      ...emptyDraft(),
      condition: draft.condition,
      categoryId: draft.categoryId,
      fits: draft.fits,
    });
    setPhotoData("");
    reload();
  }

  function adjustStock(listing: PartnerListing, delta: number) {
    const stock = Math.max(0, listing.stock + delta);
    const result = updatePartnerListing(listing.id, {
      stock,
      soldOut: stock <= 0 ? true : listing.soldOut,
    });
    if (!result.ok) setError(result.error);
    else {
      setFlash(`${listing.name} — ${stock <= 0 ? "Sold Out" : `${stock} in stock`}.`);
      reload();
    }
  }

  function toggleSoldOut(listing: PartnerListing) {
    const result = updatePartnerListing(listing.id, {
      soldOut: !listing.soldOut,
      stock: listing.soldOut ? 1 : 0,
    });
    if (!result.ok) setError(result.error);
    else {
      setFlash(
        listing.soldOut
          ? `${listing.name} is available again.`
          : `${listing.name} marked Sold Out.`,
      );
      reload();
    }
  }

  function remove(listing: PartnerListing) {
    const result = removePartnerListing(listing.id);
    if (!result.ok) setError(result.error);
    else {
      setFlash(`“${listing.name}” was deleted.`);
      reload();
    }
  }

  return (
    <>
      <div className="mw-dealer-head">
        <div>
          <h1>Quick Add listings</h1>
          <p>
            List a part in under a minute — name, price, condition and category. A photo is
            optional; used parts show as “1 Available” and new parts keep a stock count.
          </p>
        </div>
      </div>

      {flash ? (
        <p className="mw-dealer-flash" role="status" data-testid="quickadd-flash">
          <CheckCircle2 size={15} /> {flash}
        </p>
      ) : null}
      {error ? (
        <p className="mw-dealer-error" role="alert" data-testid="quickadd-error">
          {error}
        </p>
      ) : null}

      <section className="mw-dealer-kpis">
        <article className="mw-dealer-kpi is-hero">
          <header>
            <span className="mw-dealer-kpi-icon">
              <Package size={16} />
            </span>
            <span className="mw-dealer-kpi-label">Live listings</span>
          </header>
          <strong className="mw-dealer-kpi-value">{counts.live}</strong>
          <footer>Visible on the parts store right now.</footer>
        </article>
        <article className="mw-dealer-kpi">
          <header>
            <span className="mw-dealer-kpi-icon">
              <ImageOff size={16} />
            </span>
            <span className="mw-dealer-kpi-label">No photo</span>
          </header>
          <strong className="mw-dealer-kpi-value">{counts.noPhoto}</strong>
          <footer>Shown with the generic part icon and a “Photo not available” label.</footer>
        </article>
        <article className="mw-dealer-kpi">
          <header>
            <span className="mw-dealer-kpi-icon">
              <CheckCircle2 size={16} />
            </span>
            <span className="mw-dealer-kpi-label">Sold out</span>
          </header>
          <strong className="mw-dealer-kpi-value">{counts.soldOut}</strong>
          <footer>Kept on the shelf as Sold Out rather than hidden.</footer>
        </article>
      </section>

      <section className="mw-dealer-panel">
        <div className="mw-dealer-panel-head">
          <div>
            <h2>
              <Plus size={15} /> Quick Add a part
            </h2>
            <p>Required: name, price, condition and category. Everything else is optional.</p>
          </div>
        </div>

        <form className="mw-dealer-form" onSubmit={submit} data-testid="quickadd-form">
          <label className="mw-dealer-field is-span-2">
            <span>Part name *</span>
            <input
              value={draft.name}
              onChange={(event) => update({ name: event.target.value })}
              placeholder="Swift Headlight Assembly (Left)"
              maxLength={120}
              required
              data-testid="quickadd-name"
            />
          </label>

          <label className="mw-dealer-field">
            <span>Price (₹) *</span>
            <input
              value={draft.price}
              onChange={(event) => update({ price: event.target.value })}
              inputMode="numeric"
              placeholder="3200"
              required
              data-testid="quickadd-price"
            />
          </label>

          <label className="mw-dealer-field">
            <span>Condition *</span>
            <select
              value={draft.condition}
              onChange={(event) => update({ condition: event.target.value as ListingCondition })}
              data-testid="quickadd-condition"
            >
              {LISTING_CONDITIONS.map((condition) => (
                <option key={condition} value={condition}>
                  {condition === "New" ? "New part" : `Used · ${condition}`}
                </option>
              ))}
            </select>
          </label>

          <label className="mw-dealer-field">
            <span>Category *</span>
            <select
              value={draft.categoryId}
              onChange={(event) => update({ categoryId: event.target.value })}
              data-testid="quickadd-category"
            >
              {PART_CATEGORY_LIST.map((category) => (
                <option key={category.id} value={category.id}>
                  {category.label}
                </option>
              ))}
            </select>
          </label>

          {newPart ? (
            <label className="mw-dealer-field">
              <span>Stock quantity *</span>
              <input
                value={draft.stock}
                onChange={(event) => update({ stock: event.target.value })}
                inputMode="numeric"
                placeholder="10"
                required
                data-testid="quickadd-stock"
              />
            </label>
          ) : (
            <div className="mw-dealer-field">
              <span>Stock</span>
              <strong data-testid="quickadd-unique">1 Available — each used part is unique</strong>
            </div>
          )}

          <label className="mw-dealer-field">
            <span>MRP (₹, optional)</span>
            <input
              value={draft.mrp}
              onChange={(event) => update({ mrp: event.target.value })}
              inputMode="numeric"
              placeholder="4500"
            />
          </label>

          <label className="mw-dealer-field is-span-2">
            <span>Fits (optional)</span>
            <input
              value={draft.fits}
              onChange={(event) => update({ fits: event.target.value })}
              placeholder="Maruti Swift (2018-2023)"
              maxLength={160}
            />
          </label>

          <div className="mw-dealer-field is-span-3">
            <span>
              <ImageIcon size={13} /> Photo (optional — JPG, PNG or WebP)
            </span>
            <div className="mw-partner-inline">
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp"
                onChange={(event) => void handlePhoto(event.target.files?.[0] ?? null)}
                data-testid="quickadd-photo"
              />
              <button
                type="button"
                className="mw-dealer-btn is-small"
                onClick={openGoogleImages}
                data-testid="quickadd-google"
                title="Open Google Images in a new tab to find a catalogue photo"
              >
                <Search size={13} /> Search Image on Google
              </button>
            </div>
            <p className="mw-dealer-field-hint">
              No photo? The storefront shows a generic part icon with “Photo not available”, so the
              part still sells.
            </p>
          </div>

          {photoBusy ? (
            <p className="mw-dealer-field-hint" aria-busy="true">
              <Loader2 size={13} /> Preparing photo…
            </p>
          ) : null}
          {photoData ? (
            <div className="mw-dealer-field is-span-3" data-testid="quickadd-photo-preview">
              <img
                src={photoData}
                alt="Selected part"
                width={180}
                style={{ borderRadius: 12, display: "block" }}
              />
              <button
                type="button"
                className="mw-dealer-btn is-small is-quiet"
                onClick={() => setPhotoData("")}
              >
                <X size={13} /> Remove photo
              </button>
            </div>
          ) : null}

          <div className="mw-dealer-form-actions">
            <button
              type="submit"
              className="mw-dealer-btn is-primary"
              disabled={saving || photoBusy}
              data-testid="quickadd-submit"
            >
              {saving ? <Loader2 size={15} /> : <Plus size={15} />} List this part
            </button>
          </div>
        </form>
      </section>

      <section className="mw-dealer-panel">
        <div className="mw-dealer-panel-head">
          <div>
            <h2>
              <Package size={15} /> {shopName} listings
            </h2>
            <p>
              {listings.length} part{listings.length === 1 ? "" : "s"} listed from this desk. Stock
              updates as orders are paid.
            </p>
          </div>
        </div>

        {listings.length === 0 ? (
          <p className="mw-dealer-empty" data-testid="quickadd-empty">
            No quick listings yet — add the first part above, with or without a photo.
          </p>
        ) : (
          <div className="mw-dealer-tablewrap">
            <table className="mw-dealer-table" data-testid="quickadd-table">
              <thead>
                <tr>
                  <th scope="col">Photo</th>
                  <th scope="col">Part</th>
                  <th scope="col">Category</th>
                  <th scope="col">Condition</th>
                  <th scope="col">Price</th>
                  <th scope="col">Stock</th>
                  <th scope="col" />
                </tr>
              </thead>
              <tbody>
                {listings.map((listing) => (
                  <tr key={listing.id} data-testid={`quickadd-row-${listing.id}`}>
                    <td>
                      {listing.photoUrl ? (
                        <img
                          src={listing.photoUrl}
                          alt=""
                          width={48}
                          height={48}
                          style={{ borderRadius: 8, objectFit: "cover" }}
                        />
                      ) : (
                        <span className="mw-dealer-chip" title="Photo not available">
                          <ImageOff size={12} /> None
                        </span>
                      )}
                    </td>
                    <td>
                      <strong>{listing.name}</strong>
                      <div className="is-muted">
                        {listing.shopName} · {SHORT_DATE(listing.createdAt)} ·{" "}
                        {relativeTime(listing.updatedAt)}
                      </div>
                    </td>
                    <td>{partCategoryLabel(listing.categoryId)}</td>
                    <td>{conditionLabel(listing)}</td>
                    <td className="is-num">{rupees(listing.price)}</td>
                    <td>
                      <span
                        className={`mw-dealer-chip ${listing.soldOut ? "is-cancelled" : "is-active"}`}
                        data-testid={`quickadd-stock-${listing.id}`}
                      >
                        {stockLabel(listing)}
                      </span>
                    </td>
                    <td>
                      <div className="mw-dealer-actions">
                        {isNewCondition(listing.condition) && !listing.soldOut ? (
                          <>
                            <button
                              type="button"
                              className="mw-dealer-btn is-small"
                              onClick={() => adjustStock(listing, -1)}
                              title="Record one unit sold"
                            >
                              −1 sold
                            </button>
                            <button
                              type="button"
                              className="mw-dealer-btn is-small is-quiet"
                              onClick={() => adjustStock(listing, 1)}
                              title="Add one unit back to stock"
                            >
                              +1
                            </button>
                          </>
                        ) : (
                          <button
                            type="button"
                            className="mw-dealer-btn is-small"
                            onClick={() => toggleSoldOut(listing)}
                            data-testid={`quickadd-soldout-${listing.id}`}
                          >
                            {listing.soldOut ? "Available again" : "Mark Sold Out"}
                          </button>
                        )}
                        <button
                          type="button"
                          className="mw-dealer-btn is-small is-danger"
                          onClick={() => remove(listing)}
                          aria-label={`Delete ${listing.name}`}
                        >
                          <Trash2 size={12} />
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
    </>
  );
}
