
import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type FormEvent,
} from "react";
import { supabase } from "../lib/supabase";
import {
  formatDhakaDate,
  formatShortDhakaDate,
  getDhakaDateKey,
  getRecentDhakaDateKeys,
  type ProductionRecord,
} from "../lib/production";
import "./Production.css";

type ProductionForm = {
  production_date: string;
  line: string;
  style: string;
  buyer: string;
  po_number: string;
  target_quantity: string;
  actual_quantity: string;
  operators: string;
  status: string;
};

const emptyForm = (): ProductionForm => ({
  production_date: getDhakaDateKey(),
  line: "LINE 01",
  style: "",
  buyer: "",
  po_number: "",
  target_quantity: "",
  actual_quantity: "",
  operators: "",
  status: "RUNNING",
});

function Production() {
  const [records, setRecords] = useState<ProductionRecord[]>([]);
  const [form, setForm] = useState<ProductionForm>(emptyForm);
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [error, setError] = useState("");

  const fetchRecords = useCallback(async () => {
    setLoading(true);
    setError("");

    try {
      const { data, error: fetchError } = await supabase
        .from("production_records")
        .select("*")
        .order("production_date", { ascending: false })
        .order("created_at", { ascending: false });

      if (fetchError) throw fetchError;

      setRecords((data ?? []) as ProductionRecord[]);
    } catch (err) {
      console.error("Production fetch error:", err);
      setError(
        err instanceof Error ? err.message : "Could not load production records."
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    // Initial database load.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void fetchRecords();

    const channel = supabase
      .channel("production-records")
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "production_records",
        },
        () => void fetchRecords()
      )
      .subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [fetchRecords]);

  const today = getDhakaDateKey();

  const todayRecords = useMemo(
    () => records.filter((r) => r.production_date === today),
    [records, today]
  );

  const todayTarget = todayRecords.reduce(
    (sum, r) => sum + Number(r.target_quantity || 0),
    0
  );

  const todayOutput = todayRecords.reduce(
    (sum, r) => sum + Number(r.actual_quantity || 0),
    0
  );

  const achievement =
    todayTarget > 0
      ? ((todayOutput / todayTarget) * 100).toFixed(1)
      : "0.0";

  const activeLines = new Set(
    todayRecords
      .filter((r) => ["RUNNING", "WARNING"].includes(r.status))
      .map((r) => r.line)
  ).size;

  const lines = ["LINE 01", "LINE 02", "LINE 03", "LINE 04"].map(
    (lineName) => {
      const data = todayRecords.filter((r) => r.line === lineName);

      const target = data.reduce(
        (sum, r) => sum + Number(r.target_quantity || 0),
        0
      );

      const actual = data.reduce(
        (sum, r) => sum + Number(r.actual_quantity || 0),
        0
      );

      return {
        line: lineName,
        style: data[0]?.style || "—",
        target,
        actual,
        achievement:
          target > 0 ? ((actual / target) * 100).toFixed(1) : "0.0",
        status: data[0]?.status || "NO DATA",
      };
    }
  );

  const dailyData = getRecentDhakaDateKeys(7).map((date) => {
    const data = records.filter((r) => r.production_date === date);

    return {
      date,
      target: data.reduce(
        (sum, r) => sum + Number(r.target_quantity || 0),
        0
      ),
      actual: data.reduce(
        (sum, r) => sum + Number(r.actual_quantity || 0),
        0
      ),
    };
  });

  const chartMaximum = Math.max(
    1,
    ...dailyData.map((d) => Math.max(d.target, d.actual))
  );

  const orders = useMemo(() => {
    const grouped = new Map<
      string,
      {
        po: string;
        buyer: string;
        style: string;
        lines: Set<string>;
        target: number;
        produced: number;
      }
    >();

    records.forEach((r) => {
      if (!r.po_number) return;

      let order = grouped.get(r.po_number);

      if (!order) {
        order = {
          po: r.po_number,
          buyer: r.buyer || "—",
          style: r.style || "—",
          lines: new Set<string>(),
          target: 0,
          produced: 0,
        };
      }

      order.lines.add(r.line);
      order.target += Number(r.target_quantity || 0);
      order.produced += Number(r.actual_quantity || 0);

      grouped.set(r.po_number, order);
    });

    return Array.from(grouped.values())
      .map((o) => ({
        ...o,
        line: Array.from(o.lines).join(", "),
        progress:
          o.target > 0
            ? Math.min(100, Math.round((o.produced / o.target) * 100))
            : 0,
      }))
      .sort((a, b) => a.po.localeCompare(b.po));
  }, [records]);

  const updateField = <K extends keyof ProductionForm,>(
    key: K,
    value: ProductionForm[K]
  ) => {
    setForm((current) => ({
      ...current,
      [key]: value,
    }));
  };

  const openNewForm = () => {
    setEditingId(null);
    setForm(emptyForm());
    setError("");
    setShowForm(true);
  };

  const openEditForm = (record: ProductionRecord) => {
    setEditingId(record.id);

    setForm({
      production_date: record.production_date,
      line: record.line,
      style: record.style,
      buyer: record.buyer ?? "",
      po_number: record.po_number ?? "",
      target_quantity: String(record.target_quantity),
      actual_quantity: String(record.actual_quantity),
      operators: String(record.operators),
      status: record.status,
    });

    setError("");
    setShowForm(true);
  };

  const handleSave = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSaving(true);
    setError("");

    const target = Number(form.target_quantity);
    const actual = Number(form.actual_quantity);
    const operators = Number(form.operators || 0);

    if (!form.style.trim()) {
      setError("Please enter a style.");
      setSaving(false);
      return;
    }

    if (!Number.isFinite(target) || target <= 0) {
      setError("Target must be greater than zero.");
      setSaving(false);
      return;
    }

    if (!Number.isFinite(actual) || actual < 0) {
      setError("Actual output cannot be negative.");
      setSaving(false);
      return;
    }

    if (!Number.isFinite(operators) || operators < 0) {
      setError("Operators must be zero or greater.");
      setSaving(false);
      return;
    }

    const payload = {
      production_date: form.production_date,
      line: form.line,
      style: form.style.trim(),
      buyer: form.buyer.trim() || null,
      po_number: form.po_number.trim() || null,
      target_quantity: target,
      actual_quantity: actual,
      operators,
      efficiency: Number(((actual / target) * 100).toFixed(2)),
      status: form.status,
    };

    try {
      const result = editingId
        ? await supabase
            .from("production_records")
            .update(payload)
            .eq("id", editingId)
        : await supabase
            .from("production_records")
            .insert(payload);

      if (result.error) throw result.error;

      setShowForm(false);
      setEditingId(null);
      setForm(emptyForm());

      await fetchRecords();
    } catch (err) {
      console.error("Production save error:", err);
      setError(
        err instanceof Error ? err.message : "Could not save the record."
      );
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (record: ProductionRecord) => {
    const confirmed = window.confirm(
      `Delete the record for ${record.line} dated ${record.production_date}?`
    );

    if (!confirmed) return;

    setDeletingId(record.id);
    setError("");

    try {
      const { error: deleteError } = await supabase
        .from("production_records")
        .delete()
        .eq("id", record.id);

      if (deleteError) throw deleteError;

      await fetchRecords();
    } catch (err) {
      console.error("Production delete error:", err);
      setError(
        err instanceof Error ? err.message : "Could not delete the record."
      );
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <div className="production-page">
      <div className="production-heading">
        <div>
         
          <h1>Production Control</h1>
          <p>Production output, target achievement and line performance.</p>
        </div>
      </div>

      <div className="production-actions">
        <div className="production-date">
          <span>PRODUCTION DATE · ASIA/DHAKA</span>
          <strong>{formatDhakaDate(today).toUpperCase()}</strong>
        </div>

        <button
          type="button"
          className="add-production-button"
          onClick={openNewForm}
        >
          + ADD PRODUCTION RECORD
        </button>
      </div>

      {error && !showForm && (
        <div className="production-error">{error}</div>
      )}

      {showForm && (
        <div className="production-form-overlay">
          <div className="production-form-card">
            <div className="production-form-header">
              <div>
                <span>
                  // {editingId ? "EDIT RECORD" : "NEW PRODUCTION ENTRY"}
                </span>
                <h2>
                  {editingId ? "Edit Production Record" : "Add Production Record"}
                </h2>
              </div>

              <button
                type="button"
                className="form-close"
                onClick={() => setShowForm(false)}
                aria-label="Close form"
              >
                ×
              </button>
            </div>

            <form onSubmit={handleSave}>
              <div className="form-grid">
                <div className="form-field">
                  <label htmlFor="production-date">PRODUCTION DATE</label>
                  <input
                    id="production-date"
                    type="date"
                    value={form.production_date}
                    onChange={(e) =>
                      updateField("production_date", e.target.value)
                    }
                    required
                  />
                </div>

                <div className="form-field">
                  <label htmlFor="production-line">PRODUCTION LINE</label>
                  <select
                    id="production-line"
                    value={form.line}
                    onChange={(e) => updateField("line", e.target.value)}
                  >
                    <option>LINE 01</option>
                    <option>LINE 02</option>
                    <option>LINE 03</option>
                    <option>LINE 04</option>
                  </select>
                </div>

                <div className="form-field">
                  <label htmlFor="production-style">STYLE</label>
                  <input
                    id="production-style"
                    value={form.style}
                    onChange={(e) => updateField("style", e.target.value)}
                    placeholder="e.g. BASIC T-SHIRT"
                    required
                  />
                </div>

                <div className="form-field">
                  <label htmlFor="production-buyer">BUYER</label>
                  <input
                    id="production-buyer"
                    value={form.buyer}
                    onChange={(e) => updateField("buyer", e.target.value)}
                    placeholder="Buyer name"
                  />
                </div>

                <div className="form-field">
                  <label htmlFor="production-po">PURCHASE ORDER</label>
                  <input
                    id="production-po"
                    value={form.po_number}
                    onChange={(e) => updateField("po_number", e.target.value)}
                    placeholder="e.g. PO-2041"
                  />
                </div>

                <div className="form-field">
                  <label htmlFor="production-target">TARGET QUANTITY</label>
                  <input
                    id="production-target"
                    type="number"
                    min="1"
                    value={form.target_quantity}
                    onChange={(e) =>
                      updateField("target_quantity", e.target.value)
                    }
                    required
                  />
                </div>

                <div className="form-field">
                  <label htmlFor="production-actual">ACTUAL OUTPUT</label>
                  <input
                    id="production-actual"
                    type="number"
                    min="0"
                    value={form.actual_quantity}
                    onChange={(e) =>
                      updateField("actual_quantity", e.target.value)
                    }
                    required
                  />
                </div>

                <div className="form-field">
                  <label htmlFor="production-operators">OPERATORS</label>
                  <input
                    id="production-operators"
                    type="number"
                    min="0"
                    value={form.operators}
                    onChange={(e) =>
                      updateField("operators", e.target.value)
                    }
                  />
                </div>

                <div className="form-field">
                  <label htmlFor="production-status">STATUS</label>
                  <select
                    id="production-status"
                    value={form.status}
                    onChange={(e) => updateField("status", e.target.value)}
                  >
                    <option>RUNNING</option>
                    <option>WARNING</option>
                    <option>STOPPED</option>
                    <option>COMPLETED</option>
                  </select>
                </div>
              </div>

              {error && (
                <div className="production-error">{error}</div>
              )}

              <div className="form-actions">
                <button
                  type="button"
                  className="cancel-button"
                  onClick={() => setShowForm(false)}
                >
                  CANCEL
                </button>

                <button
                  type="submit"
                  className="save-production-button"
                  disabled={saving}
                >
                  {saving
                    ? "SAVING..."
                    : editingId
                      ? "UPDATE RECORD"
                      : "SAVE RECORD"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <section className="production-kpis">
        <div className="production-kpi">
          <span>TODAY'S OUTPUT</span>
          <strong>{todayOutput.toLocaleString()}</strong>
          <small>PIECES PRODUCED</small>
        </div>

        <div className="production-kpi">
          <span>TODAY'S TARGET</span>
          <strong>{todayTarget.toLocaleString()}</strong>
          <small>PIECES TARGETED</small>
        </div>

        <div className="production-kpi">
          <span>TARGET ACHIEVEMENT</span>
          <strong>{achievement}%</strong>
          <small>ACTUAL OUTPUT ÷ TARGET</small>
        </div>

        <div className="production-kpi">
          <span>ACTIVE LINES</span>
          <strong>{String(activeLines).padStart(2, "0")}</strong>
          <small>{todayRecords.length} RECORDS TODAY</small>
        </div>
      </section>

      <section className="production-card">
        <div className="production-card-header">
          <div>
            <span>// LINE PERFORMANCE</span>
            <h2>Today's Production Lines</h2>
          </div>
          <span className="live-status">SUPABASE DATA</span>
        </div>

        <div className="line-table production-scroll">
          <div className="line-table-header">
            <span>LINE</span>
            <span>STYLE</span>
            <span>TARGET</span>
            <span>OUTPUT</span>
            <span>TARGET ACHIEVEMENT</span>
            <span>STATUS</span>
          </div>

          {lines.map((line) => (
            <div className="line-row" key={line.line}>
              <strong>{line.line}</strong>
              <span>{line.style}</span>
              <span>{line.target.toLocaleString()}</span>
              <span>{line.actual.toLocaleString()}</span>
              <strong>{line.achievement}%</strong>
              <span
                className={
                  line.status === "RUNNING"
                    ? "status-running"
                    : line.status === "WARNING"
                      ? "status-warning"
                      : ""
                }
              >
                ● {line.status}
              </span>
            </div>
          ))}
        </div>
      </section>

      <section className="production-card">
        <div className="production-card-header">
          <div>
            <span>// PRODUCTION TREND</span>
            <h2>Daily Target vs Actual · Last 7 Days</h2>
          </div>

          <div className="chart-legend">
            <span><i className="legend-target" /> TARGET</span>
            <span><i className="legend-actual" /> ACTUAL</span>
          </div>
        </div>

        <div className="hourly-chart">
          {dailyData.map((item) => (
            <div className="hour-column" key={item.date}>
              <div
                className="bar-area"
                title={`${item.date}: target ${item.target}, actual ${item.actual}`}
              >
                <div
                  className="target-bar"
                  style={{
                    height: `${(item.target / chartMaximum) * 100}%`,
                  }}
                />
                <div
                  className="actual-bar"
                  style={{
                    height: `${(item.actual / chartMaximum) * 100}%`,
                  }}
                />
              </div>
              <span>{formatShortDhakaDate(item.date)}</span>
            </div>
          ))}
        </div>

        <p className="data-note">
          Daily data is displayed because the current database table does not
          contain an hour_slot.
        </p>
      </section>

      <section className="production-card">
        <div className="production-card-header">
          <div>
            <span>// PURCHASE ORDERS</span>
            <h2>Production Progress by PO</h2>
          </div>
          <span>{orders.length} ORDERS FOUND</span>
        </div>

        <div className="order-table production-scroll">
          <div className="order-table-header">
            <span>PO</span>
            <span>BUYER</span>
            <span>STYLE</span>
            <span>LINE(S)</span>
            <span>TARGET</span>
            <span>PRODUCED</span>
            <span>PROGRESS</span>
          </div>

          {orders.length === 0 ? (
            <p className="empty-state">No purchase orders found yet.</p>
          ) : (
            orders.map((order) => (
              <div className="production-order" key={order.po}>
                <strong>{order.po}</strong>
                <span>{order.buyer}</span>
                <span>{order.style}</span>
                <span>{order.line}</span>
                <span>{order.target.toLocaleString()}</span>
                <span>{order.produced.toLocaleString()}</span>

                <div className="order-progress">
                  <div className="order-progress-bar">
                    <span style={{ width: `${order.progress}%` }} />
                  </div>
                  <strong>{order.progress}%</strong>
                </div>
              </div>
            ))
          )}
        </div>
      </section>

      <section className="production-card">
        <div className="production-card-header">
          <div>
            <span>// RECORD MANAGEMENT</span>
            <h2>Production Records</h2>
          </div>

          <button
            type="button"
            className="refresh-button"
            onClick={() => void fetchRecords()}
            disabled={loading}
          >
            {loading ? "LOADING..." : "REFRESH"}
          </button>
        </div>

        {loading ? (
          <p className="empty-state">Loading production records...</p>
        ) : records.length === 0 ? (
          <p className="empty-state">
            No records yet. Select Add Production Record to create one.
          </p>
        ) : (
          <div className="records-table-wrap">
            <table className="records-table">
              <thead>
                <tr>
                  <th>DATE</th>
                  <th>LINE</th>
                  <th>STYLE</th>
                  <th>PO</th>
                  <th>TARGET</th>
                  <th>ACTUAL</th>
                  <th>ACHIEVEMENT</th>
                  <th>STATUS</th>
                  <th>ACTIONS</th>
                </tr>
              </thead>

              <tbody>
                {records.map((record) => (
                  <tr key={record.id}>
                    <td>{record.production_date}</td>
                    <td>{record.line}</td>
                    <td>{record.style}</td>
                    <td>{record.po_number || "—"}</td>
                    <td>{Number(record.target_quantity).toLocaleString()}</td>
                    <td>{Number(record.actual_quantity).toLocaleString()}</td>
                    <td>{Number(record.efficiency).toFixed(1)}%</td>
                    <td>{record.status}</td>
                    <td className="record-actions">
                      <button
                        type="button"
                        onClick={() => openEditForm(record)}
                      >
                        EDIT
                      </button>

                      <button
                        type="button"
                        disabled={deletingId === record.id}
                        onClick={() => void handleDelete(record)}
                      >
                        {deletingId === record.id ? "DELETING..." : "DELETE"}
                      </button>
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

export default Production;
