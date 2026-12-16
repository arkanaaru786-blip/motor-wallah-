import { useEffect, useState } from "react";
import { CheckCircle2, Pencil, Plus, Save, Trash2, X } from "lucide-react";

import type { AdminSession } from "@/lib/admin-auth";
import { actorFromSession, isSuperAdmin } from "@/lib/admin-rbac";
import {
  PRICING_TYPES,
  SERVICE_CATEGORIES,
  SERVICES_MASTER_SETUP_HINT,
  addService,
  deleteService,
  listServices,
  loadServicesMaster,
  updateService,
  type ServiceAddOn,
  type ServiceMasterEntry,
} from "@/lib/service-master";

type Draft = {
  serviceName: string;
  category: string;
  pricingType: string;
  basePrice: string;
  addOns: ServiceAddOn[];
};

const EMPTY: Draft = {
  serviceName: "",
  category: SERVICE_CATEGORIES[0],
  pricingType: "Fixed",
  basePrice: "",
  addOns: [],
};

const money = (value: number) =>
  value > 0 ? `₹${value.toLocaleString("en-IN")}` : "On request";

const toDraft = (row: ServiceMasterEntry): Draft => ({
  serviceName: row.serviceName,
  category: row.category,
  pricingType: row.pricingType,
  basePrice: String(row.basePrice),
  addOns: row.addOns.map((item) => ({ ...item })),
});

export function ServiceMasterPanel({ session }: { session: AdminSession }) {
  const allowed = isSuperAdmin(actorFromSession(session));
  const [version, setVersion] = useState(0);
  const [draft, setDraft] = useState<Draft>(EMPTY);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [filter, setFilter] = useState<string>("all");
  const [flash, setFlash] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const all = listServices();
  const rows = filter === "all" ? all : all.filter((row) => row.category === filter);
  void version;

  useEffect(() => {
    if (!allowed) return;
    let alive = true;
    void loadServicesMaster().then((result) => {
      if (!alive) return;
      if (result.missing) setNotice(SERVICES_MASTER_SETUP_HINT);
      else if (result.warning) setNotice(result.warning);
      if (result.migrated > 0) {
        setFlash(
          `Merged ${result.migrated} old Rate Card ${result.migrated === 1 ? "entry" : "entries"} into Service Master.`,
        );
      }
      setVersion((v) => v + 1);
    });
    return () => {
      alive = false;
    };
  }, [allowed]);

  if (!allowed) {
    return (
      <section className="mw-admin-panel" data-testid="service-master-locked">
        <p className="mw-admin-hint">Super admin only.</p>
      </section>
    );
  }

  const refresh = () => setVersion((v) => v + 1);

  const reset = () => {
    setDraft(EMPTY);
    setEditingId(null);
    setError(null);
  };

  const setAddOn = (index: number, patch: Partial<ServiceAddOn>) => {
    setDraft((prev) => ({
      ...prev,
      addOns: prev.addOns.map((item, i) => (i === index ? { ...item, ...patch } : item)),
    }));
  };

  const handleSave = async (event: React.FormEvent) => {
    event.preventDefault();
    if (busy) return;
    setError(null);
    setFlash(null);
    setBusy(true);
    const input = {
      serviceName: draft.serviceName,
      category: draft.category,
      pricingType: draft.pricingType,
      basePrice: draft.basePrice.trim() === "" ? 0 : Number(draft.basePrice),
      addOns: draft.addOns.filter((item) => item.name.trim().length > 0),
    };
    const result = editingId
      ? await updateService(editingId, input)
      : await addService(input);
    setBusy(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setNotice(("warning" in result && result.warning) || null);
    setFlash(
      editingId
        ? `Service "${result.entry.serviceName}" updated.`
        : `Service "${result.entry.serviceName}" added. It shows on the booking form now.`,
    );
    reset();
    refresh();
  };

  const startEdit = (row: ServiceMasterEntry) => {
    setDraft(toDraft(row));
    setEditingId(row.id);
    setError(null);
    setFlash(null);
  };

  const handleDelete = async (row: ServiceMasterEntry) => {
    if (busy) return;
    setError(null);
    setFlash(null);
    setBusy(true);
    const result = await deleteService(row.id);
    setBusy(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    if (editingId === row.id) reset();
    setNotice(("warning" in result && result.warning) || null);
    setFlash(`Deleted ${row.serviceName} (${row.category}).`);
    refresh();
  };

  return (
    <div className="mw-admin-dash" data-testid="service-master-page">
      {flash ? (
        <p className="mw-admin-flash" role="status">
          <CheckCircle2 size={14} /> {flash}
        </p>
      ) : null}
      {notice ? (
        <p className="mw-admin-hint" role="status" data-testid="service-master-notice">
          {notice}
        </p>
      ) : null}
      {error ? (
        <p className="mw-admin-error" role="alert">
          {error}
        </p>
      ) : null}

      <section className="mw-admin-panel">
        <div className="mw-admin-panel-head">
          <div>
            <p className="mw-admin-eyebrow">Service &amp; rate master</p>
            <h2>{editingId ? "Edit service" : "Add any service"}</h2>
            <p>
              Type the service name yourself, for example Sunroof Repair or ECU Tuning. Pick the
              vehicle category, the pricing type and the base price in rupees. Add-ons are optional
              extras, such as Teflon Coating. This page is the only rate list: the booking form and
              the workshop estimate read every price from here.
            </p>
          </div>
        </div>

        <form className="mw-admin-form" onSubmit={handleSave} data-testid="service-master-form">
          <div className="mw-admin-formgrid">
            <label className="mw-admin-field">
              <span>Service Name *</span>
              <input
                value={draft.serviceName}
                onChange={(e) => setDraft((prev) => ({ ...prev, serviceName: e.target.value }))}
                placeholder="e.g. Sunroof Repair, ECU Tuning"
                maxLength={80}
                data-testid="service-master-name"
              />
            </label>

            <label className="mw-admin-field">
              <span>Vehicle Category *</span>
              <select
                value={draft.category}
                onChange={(e) => setDraft((prev) => ({ ...prev, category: e.target.value }))}
                data-testid="service-master-category"
              >
                {SERVICE_CATEGORIES.map((item) => (
                  <option key={item} value={item}>
                    {item}
                  </option>
                ))}
              </select>
            </label>

            <label className="mw-admin-field">
              <span>Pricing Type *</span>
              <select
                value={draft.pricingType}
                onChange={(e) => setDraft((prev) => ({ ...prev, pricingType: e.target.value }))}
                data-testid="service-master-pricing"
              >
                {PRICING_TYPES.map((item) => (
                  <option key={item} value={item}>
                    {item}
                  </option>
                ))}
              </select>
            </label>

            <label className="mw-admin-field">
              <span>Base Price (₹) *</span>
              <input
                type="number"
                min={0}
                step={1}
                value={draft.basePrice}
                onChange={(e) => setDraft((prev) => ({ ...prev, basePrice: e.target.value }))}
                placeholder="e.g. 5000"
                data-testid="service-master-price"
              />
            </label>
          </div>

          <div className="mw-admin-field is-wide">
            <span>Add-ons — optional, leave blank for none</span>
            {draft.addOns.map((item, index) => (
              <div className="mw-admin-inline" key={`add-on-${index}`}>
                <input
                  className="mw-admin-input"
                  value={item.name}
                  onChange={(e) => setAddOn(index, { name: e.target.value })}
                  placeholder="Add-on name, e.g. Teflon Coating"
                  maxLength={60}
                  data-testid={`service-master-addon-name-${index}`}
                />
                <input
                  className="mw-admin-input"
                  type="number"
                  min={0}
                  step={1}
                  value={item.price === 0 ? "" : String(item.price)}
                  onChange={(e) => setAddOn(index, { price: Number(e.target.value) || 0 })}
                  placeholder="Price ₹ (0 = on request)"
                  data-testid={`service-master-addon-price-${index}`}
                />
                <button
                  type="button"
                  className="mw-dealer-btn is-small is-danger"
                  onClick={() =>
                    setDraft((prev) => ({
                      ...prev,
                      addOns: prev.addOns.filter((_, i) => i !== index),
                    }))
                  }
                  aria-label={`Remove add-on ${item.name || index + 1}`}
                >
                  <Trash2 size={12} /> Remove
                </button>
              </div>
            ))}
            <button
              type="button"
              className="mw-dealer-btn is-small"
              onClick={() =>
                setDraft((prev) => ({ ...prev, addOns: [...prev.addOns, { name: "", price: 0 }] }))
              }
              data-testid="service-master-addon-add"
            >
              <Plus size={12} /> Add add-on
            </button>
          </div>

          <div className="mw-admin-inline">
            <button
              type="submit"
              className="mw-admin-primary"
              disabled={busy}
              data-testid="service-master-save"
            >
              {editingId ? <Save size={14} /> : <Plus size={14} />}
              {busy
                ? " Saving…"
                : editingId
                  ? " Save changes"
                  : " Add service"}
            </button>
            {editingId ? (
              <button type="button" className="mw-dealer-btn is-small" onClick={reset}>
                <X size={12} /> Cancel
              </button>
            ) : null}
          </div>
        </form>
      </section>

      <section className="mw-admin-panel">
        <div className="mw-admin-panel-head">
          <div>
            <p className="mw-admin-eyebrow">Published services</p>
            <h2>Service Master ({all.length})</h2>
            <p>
              These services show on the customer booking form and in the workshop estimate
              checklist for the matching vehicle category.
            </p>
          </div>
          <label className="mw-admin-field" style={{ minWidth: 170 }}>
            <span>Filter</span>
            <select
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              data-testid="service-master-filter"
            >
              <option value="all">All categories</option>
              {SERVICE_CATEGORIES.map((item) => (
                <option key={item} value={item}>
                  {item}
                </option>
              ))}
            </select>
          </label>
        </div>

        {rows.length === 0 ? (
          <p className="mw-admin-hint" data-testid="service-master-empty">
            No services yet. Type the first service above.
          </p>
        ) : (
          <div className="mw-dealer-tablewrap">
            <table className="mw-dealer-table" data-testid="service-master-table">
              <thead>
                <tr>
                  <th>Service</th>
                  <th>Category</th>
                  <th>Pricing</th>
                  <th>Base price</th>
                  <th>Add-ons</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.id} data-testid={`service-master-row-${row.id}`}>
                    <td>{row.serviceName}</td>
                    <td>{row.category}</td>
                    <td>{row.pricingType}</td>
                    <td>{money(row.basePrice)}</td>
                    <td>
                      {row.addOns.length === 0
                        ? "—"
                        : row.addOns
                            .map((item) => `${item.name} (${money(item.price)})`)
                            .join(", ")}
                    </td>
                    <td>
                      <div className="mw-dealer-actions">
                        <button
                          type="button"
                          className="mw-dealer-btn is-small"
                          onClick={() => startEdit(row)}
                          data-testid={`service-master-edit-${row.id}`}
                        >
                          <Pencil size={12} /> Edit
                        </button>
                        <button
                          type="button"
                          className="mw-dealer-btn is-small is-danger"
                          disabled={busy}
                          onClick={() => void handleDelete(row)}
                          data-testid={`service-master-delete-${row.id}`}
                        >
                          <Trash2 size={12} /> Delete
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
    </div>
  );
}
