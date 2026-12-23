import { useState } from "react";
import { Plus, Trash2, UserRound } from "lucide-react";

import type { PartnerSession } from "@/lib/partner-session";
import {
  WORKSHOP_EMPLOYEE_ROLES,
  addWorkshopEmployee,
  deleteWorkshopEmployee,
  updateWorkshopEmployee,
  workshopEmployees,
  type WorkshopEmployee,
  type WorkshopEmployeeRole,
} from "@/lib/workshop-employees";

export function WorkshopEmployees({ session }: { session: PartnerSession }) {
  const [version, setVersion] = useState(0);
  const [editing, setEditing] = useState<WorkshopEmployee | null>(null);
  const [name, setName] = useState("");
  const [mobile, setMobile] = useState("");
  const [role, setRole] = useState<WorkshopEmployeeRole>("Mechanic");
  const [error, setError] = useState<string | null>(null);
  const [flash, setFlash] = useState<string | null>(null);

  const employees = workshopEmployees(session.partnerId);
  void version;

  const resetForm = () => {
    setEditing(null);
    setName("");
    setMobile("");
    setRole("Mechanic");
  };

  const save = () => {
    setError(null);
    const result = editing
      ? updateWorkshopEmployee(session.partnerId, editing.id, { name, mobile, role })
      : addWorkshopEmployee(session.partnerId, { name, mobile, role });
    if (!result.ok) {
      setError(result.error ?? "The employee could not be saved.");
      return;
    }
    setFlash(editing ? "Employee updated." : "Employee added.");
    resetForm();
    setVersion((value) => value + 1);
  };

  const remove = (employee: WorkshopEmployee) => {
    const result = deleteWorkshopEmployee(session.partnerId, employee.id);
    if (!result.ok) {
      setError(result.error ?? "The employee could not be deleted.");
      return;
    }
    setFlash("Employee deleted.");
    setVersion((value) => value + 1);
  };

  const startEdit = (employee: WorkshopEmployee) => {
    setEditing(employee);
    setName(employee.name);
    setMobile(employee.mobile);
    setRole(employee.role);
    setError(null);
    setFlash(null);
  };

  return (
    <div className="mw-dealer">
      <div className="mw-dealer-head">
        <div>
          <h1>Employees</h1>
          <p>Add, edit and delete workshop employees. Assign them to pickup and repair tasks.</p>
        </div>
      </div>

      {flash ? <p className="mw-dealer-flash" role="status">{flash}</p> : null}
      {error ? <p className="mw-dealer-error" role="alert">{error}</p> : null}

      <section className="mw-dealer-panel" data-testid="workshop-employees-form">
        <div className="mw-dealer-panel-head">
          <div>
            <h2>{editing ? "Edit employee" : "Add employee"}</h2>
          </div>
        </div>
        <div className="mw-partner-inline">
          <input
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder="Name"
            aria-label="Employee name"
            data-testid="employee-name"
          />
          <input
            value={mobile}
            onChange={(event) => setMobile(event.target.value)}
            placeholder="Mobile"
            aria-label="Employee mobile"
            data-testid="employee-mobile"
          />
          <select
            value={role}
            onChange={(event) => setRole(event.target.value as WorkshopEmployeeRole)}
            aria-label="Employee role"
            data-testid="employee-role"
          >
            {WORKSHOP_EMPLOYEE_ROLES.map((item) => (
              <option key={item} value={item}>
                {item}
              </option>
            ))}
          </select>
          <button
            type="button"
            className="mw-dealer-btn is-primary is-small"
            onClick={save}
            data-testid="employee-save"
          >
            <Plus size={13} /> {editing ? "Update" : "Add"}
          </button>
          {editing ? (
            <button
              type="button"
              className="mw-dealer-btn is-small"
              onClick={resetForm}
              data-testid="employee-cancel"
            >
              Cancel
            </button>
          ) : null}
        </div>
      </section>

      <section className="mw-dealer-panel" data-testid="workshop-employees-list">
        {employees.length === 0 ? (
          <p className="mw-dealer-empty">No employees added yet.</p>
        ) : (
          <ul className="mw-dealer-feed">
            {employees.map((employee) => (
              <li key={employee.id} data-testid={`employee-row-${employee.id}`}>
                <div>
                  <strong>{employee.name}</strong>
                  <div className="is-meta">
                    {employee.role} · {employee.mobile}
                  </div>
                </div>
                <div className="mw-dealer-actions">
                  <button
                    type="button"
                    className="mw-dealer-btn is-small"
                    onClick={() => startEdit(employee)}
                    data-testid={`employee-edit-${employee.id}`}
                  >
                    Edit
                  </button>
                  <button
                    type="button"
                    className="mw-dealer-btn is-small is-danger"
                    onClick={() => remove(employee)}
                    data-testid={`employee-delete-${employee.id}`}
                  >
                    <Trash2 size={12} /> Delete
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
