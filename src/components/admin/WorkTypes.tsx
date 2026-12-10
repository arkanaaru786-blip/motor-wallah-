import { useState } from "react";
import { CheckCircle2, Plus, Save, Trash2, X } from "lucide-react";

import type { AdminSession } from "@/lib/admin-auth";
import { actorFromSession, isSuperAdmin } from "@/lib/admin-rbac";
import {
  addWorkType,
  deleteWorkType,
  listWorkTypes,
  updateWorkType,
  type WorkType,
} from "@/lib/work-types";

export function WorkTypesPanel({ session }: { session: AdminSession }) {
  const allowed = isSuperAdmin(actorFromSession(session));
  const [version, setVersion] = useState(0);
  const [newName, setNewName] = useState("");
  const [editing, setEditing] = useState<string | null>(null);
  const [editName, setEditName] = useState("");
  const [flash, setFlash] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const rows = listWorkTypes();
  void version;

  if (!allowed) {
    return (
      <section className="mw-admin-panel" data-testid="work-types-locked">
        <p className="mw-admin-hint">Super admin only.</p>
      </section>
    );
  }

  const refresh = () => setVersion((v) => v + 1);

  const handleAdd = (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);
    const result = addWorkType(newName);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setNewName("");
    setFlash("Work type added.");
    refresh();
  };

  const startEdit = (row: WorkType) => {
    setEditing(row.id);
    setEditName(row.name);
    setError(null);
    setFlash(null);
  };

  const handleSaveEdit = (id: string) => {
    const result = updateWorkType(id, editName);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setEditing(null);
    setEditName("");
    setFlash("Work type updated.");
    refresh();
  };

  const handleDelete = (id: string) => {
    const result = deleteWorkType(id);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setFlash("Work type deleted.");
    refresh();
  };

  return (
    <div className="mw-admin-dash" data-testid="work-types-page">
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
            <p className="mw-admin-eyebrow">Work types</p>
            <h2>Manage Work Types / Skills</h2>
            <p>These appear as checkboxes on the workshop registration form.</p>
          </div>
        </div>

        <form className="mw-admin-inline" onSubmit={handleAdd} data-testid="work-type-add-form">
          <input
            className="mw-admin-input"
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            placeholder="New work type"
            data-testid="work-type-new-name"
          />
          <button type="submit" className="mw-admin-primary" data-testid="work-type-add">
            <Plus size={14} /> Add
          </button>
        </form>

        <div className="mw-dealer-tablewrap">
          <table className="mw-dealer-table" data-testid="work-types-table">
            <thead>
              <tr>
                <th>Name</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.id} data-testid={`work-type-row-${row.id}`}>
                  <td>
                    {editing === row.id ? (
                      <input
                        className="mw-admin-input"
                        value={editName}
                        onChange={(e) => setEditName(e.target.value)}
                        data-testid={`work-type-edit-input-${row.id}`}
                      />
                    ) : (
                      row.name
                    )}
                  </td>
                  <td>
                    <div className="mw-dealer-actions">
                      {editing === row.id ? (
                        <>
                          <button
                            type="button"
                            className="mw-dealer-btn is-small is-primary"
                            onClick={() => handleSaveEdit(row.id)}
                            data-testid={`work-type-save-${row.id}`}
                          >
                            <Save size={12} /> Save
                          </button>
                          <button
                            type="button"
                            className="mw-dealer-btn is-small"
                            onClick={() => setEditing(null)}
                          >
                            <X size={12} /> Cancel
                          </button>
                        </>
                      ) : (
                        <>
                          <button
                            type="button"
                            className="mw-dealer-btn is-small"
                            onClick={() => startEdit(row)}
                            data-testid={`work-type-edit-${row.id}`}
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            className="mw-dealer-btn is-small is-danger"
                            onClick={() => handleDelete(row.id)}
                            data-testid={`work-type-delete-${row.id}`}
                          >
                            <Trash2 size={12} /> Delete
                          </button>
                        </>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
