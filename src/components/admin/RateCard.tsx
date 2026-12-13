import { useState } from "react";
import { CheckCircle2, Pencil, Plus, Save, Trash2, X } from "lucide-react";

import type { AdminSession } from "@/lib/admin-auth";
import { actorFromSession, isSuperAdmin } from "@/lib/admin-rbac";
import {
  RATE_CARD_CATEGORIES,
  addRate,
  deleteRate,
  listRates,
  updateRate,
  type RateAddOn,
  type RateCardEntry,
} from "@/lib/rate-card";

type Draft = {
  category: string;
  serviceName: string;
  price: string;
  addOns: RateAddOn[];
};

const EMPTY: Draft = {
  category: RATE_CARD_CATEGORIES[0],
  serviceName: "",
  price: "",
  addOns: [],
};

const money = (value: number) =>
  value > 0 ? `₹${value.toLocaleString("en-IN")}` : "On request";

const toDraft = (row: RateCardEntry): Draft => ({
  category: row.category,
  serviceName: row.serviceName,
  price: String(row.price),
  addOns: row.addOns.map((item) => ({ ...item })),
});

export function RateCardPanel({ session }: { session: AdminSession }) {
  const allowed = isSuperAdmin(actorFromSession(session));
  const [version, setVersion] = useState(0);
  const [draft, setDraft] = useState<Draft>(EMPTY);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [filter, setFilter] = useState<string>("all");
  const [flash, setFlash] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const all = listRates();
  const rows = filter === "all" ? all : all.filter((row) => row.category === filter);
  void version;

  if (!allowed) {
    return (
      <section className="mw-admin-panel" data-testid="rate-card-locked">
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

  const setAddOn = (index: number, patch: Partial<RateAddOn>) => {
    setDraft((prev) => ({
      ...prev,
      addOns: prev.addOns.map((item, i) => (i === index ? { ...item, ...patch } : item)),
    }));
  };

  const handleSave = (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);
    setFlash(null);
    const input = {
      category: draft.category,
      serviceName: draft.serviceName,
      price: draft.price.trim() === "" ? 0 : Number(draft.price),
      addOns: draft.addOns.filter((item) => item.name.trim().length > 0),
    };
    const result = editingId ? updateRate(editingId, input) : addRate(input);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setFlash(editingId ? "Rate updated." : "Rate added.");
    reset();
    refresh();
  };

  const startEdit = (row: RateCardEntry) => {
    setDraft(toDraft(row));
    setEditingId(row.id);
    setError(null);
    setFlash(null);
  };

  const handleDelete = (row: RateCardEntry) => {
    const result = deleteRate(row.id);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    if (editingId === row.id) reset();
    setFlash(`Deleted ${row.serviceName} (${row.category}).`);
    refresh();
  };

  return (
    <div className="mw-admin-dash" data-testid="rate-card-page">
      {flash ? (
        <p className="mw-admin-flash" role="status">
          <CheckCircle2 size={14} /> {flash}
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
            <p className="mw-admin-eyebrow">Rate card</p>
            <h2>{editingId ? "Edit rate" : "Add a rate"}</h2>
            <p>
              A rate sets the price a customer sees on the booking form for one service in one
              vehicle category. Add-ons are optional extras, such as Teflon coating.
            </p>
          </div>
        </div>

        <form className="mw-admin-form" onSubmit={handleSave} data-testid="rate-card-form">
          <div className="mw-admin-formgrid">
            <label className="mw-admin-field">
              <span>Vehicle Category *</span>
              <select
                value={draft.category}
                onChange={(e) => setDraft((prev) => ({ ...prev, category: e.target.value }))}
                data-testid="rate-category"
              >
                {RATE_CARD_CATEGORIES.map((item) => (
                  <option key={item} value={item}>
                    {item}
                  </option>
                ))}
              </select>
            </label>

            <label className="mw-admin-field">
              <span>Service Name *</span>
              <input
                value={draft.serviceName}
                onChange={(e) => setDraft((prev) => ({ ...prev, serviceName: e.target.value }))}
                placeholder="e.g. Denting, Painting"
                maxLength={80}
                data-testid="rate-service-name"
              />
            </label>

            <label className="mw-admin-field">
              <span>Price (₹) *</span>
              <input
                type="number"
                min={0}
                step={1}
                value={draft.price}
                onChange={(e) => setDraft((prev) => ({ ...prev, price: e.target.value }))}
                placeholder="e.g. 2499"
                data-testid="rate-price"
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
                  data-testid={`rate-addon-name-${index}`}
                />
                <input
                  className="mw-admin-input"
                  type="number"
                  min={0}
                  step={1}
                  value={item.price === 0 ? "" : String(item.price)}
                  onChange={(e) => setAddOn(index, { price: Number(e.target.value) || 0 })}
                  placeholder="Price ₹ (0 = on request)"
                  data-testid={`rate-addon-price-${index}`}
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
              data-testid="rate-addon-add"
            >
              <Plus size={12} /> Add add-on
            </button>
          </div>
          <div className="mw-admin-inline">
            <button type="submit" className="mw-admin-primary" data-testid="rate-save">
              {editingId ? <Save size={14} /> : <Plus size={14} />}
              {editingId ? " Save changes" : " Add rate"}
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
            <p className="mw-admin-eyebrow">Published rates</p>
            <h2>Rate Card ({all.length})</h2>
            <p>These prices show on the booking form when a customer picks the matching service.</p>
          </div>
          <label className="mw-admin-field" style={{ minWidth: 170 }}>
            <span>Filter</span>
            <select
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              data-testid="rate-filter"
            >
              <option value="all">All categories</option>
              {RATE_CARD_CATEGORIES.map((item) => (
                <option key={item} value={item}>
                  {item}
                </option>
              ))}
            </select>
          </label>
        </div>

        {rows.length === 0 ? (
          <p className="mw-admin-hint" data-testid="rate-card-empty">
            No rates yet. Add the first rate above.
          </p>
        ) : (
          <div className="mw-dealer-tablewrap">
            <table className="mw-dealer-table" data-testid="rate-card-table">
              <thead>
                <tr>
                  <th>Category</th>
                  <th>Service</th>
                  <th>Price</th>
                  <th>Add-ons</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.id} data-testid={`rate-row-${row.id}`}>
                    <td>{row.category}</td>
                    <td>{row.serviceName}</td>
                    <td>{money(row.price)}</td>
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
                          data-testid={`rate-edit-${row.id}`}
                        >
                          <Pencil size={12} /> Edit
                        </button>
                        <button
                          type="button"
                          className="mw-dealer-btn is-small is-danger"
                          onClick={() => handleDelete(row)}
                          data-testid={`rate-delete-${row.id}`}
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
