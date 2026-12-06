import { useCallback, useEffect, useMemo, useState, type FormEvent, type ReactNode } from "react";
import {
  AlertCircle,
  ArrowUpRight,
  BadgeCheck,
  CheckCircle2,
  ClipboardCheck,
  FileSearch,
  FileText,
  Factory,
  History,
  Landmark,
  RefreshCw,
  Search,
  ShieldCheck,
  Ship,
  X,
} from "lucide-react";
import { supabase } from "../lib/supabase";
import AccountMenu from "../components/AccountMenu";
import "./FreightForwarderDashboard.css";
import "./CustomsAuthorityDashboard.css";

type Props = { userId: string; userEmail: string; userName?: string; onLogout: () => void };
type TabKey = "overview" | "review-queue" | "all-cases" | "history";
type AuthorityStatus = "under_authority_review" | "customs_query_raised" | "authority_cleared" | "authority_held";
type AuthorityDecision = "pending" | "query_raised" | "cleared" | "held";
type Shipment = {
  id: string; po_id: string; status: string; transport_mode: string | null;
  carrier_name: string | null; booking_ref: string | null; etd: string | null; eta: string | null; bl_number: string | null;
};
type PurchaseOrder = { id: string; po_number: string; buyer_id: string; quantity: number | string; ex_factory_date: string; status: string };
type Buyer = { id: string; name: string; country: string | null };
type ShipmentDocument = { id: string; shipment_id: string; doc_type: string; status: string; due_date: string | null; file_path: string | null };
type ClearanceCase = {
  id: string; shipment_id: string; status: string; cf_stage: string;
  declaration_reference: string | null; customs_office: string | null;
  authority_decision: AuthorityDecision; authority_reference: string | null;
  authority_decision_date: string | null; authority_notes: string | null;
  updated_by: string | null; updated_at: string; created_at: string;
};
type ClearanceEvent = {
  id: string; case_id: string; shipment_id: string; actor_id: string;
  event_type: string; previous_status: string | null; new_status: string | null;
  reference: string | null; notes: string | null; created_at: string;
};
type ShipmentView = Shipment & {
  order: PurchaseOrder | null; buyer: Buyer | null;
  clearance: ClearanceCase | null; docs: ShipmentDocument[];
};
type AuthorityForm = {
  status: AuthorityStatus; authority_reference: string;
  authority_decision_date: string; authority_notes: string;
};

const TABS: Array<{ id: TabKey; label: string; icon: typeof Landmark; emoji: string }> = [
  { id: "overview", label: "Overview", icon: Landmark, emoji: "📊" },
  { id: "review-queue", label: "Review queue", icon: ClipboardCheck, emoji: "🛃" },
  { id: "all-cases", label: "All cases", icon: FileSearch, emoji: "📁" },
  { id: "history", label: "Decision history", icon: History, emoji: "🕘" },
];
const DOC_LABELS: Record<string, string> = {
  export_lc: "Export LC / Sales Contract", back_to_back_lc: "Back-to-back LC",
  proforma_invoice: "Proforma Invoice", consumption_report: "Consumption Report",
  ud: "Utilization Declaration (UD)", commercial_invoice: "Commercial Invoice",
  packing_list: "Packing List", aql_report: "Inspection / AQL Report", exp_form: "EXP Form",
  bill_of_export: "Bill of Export", certificate_of_origin: "Certificate of Origin", bill_of_lading: "Bill of Lading",
};
const STATUS_OPTIONS: Array<{ value: AuthorityStatus; label: string; description: string }> = [
  { value: "under_authority_review", label: "Under Authority review", description: "The declaration is being reviewed." },
  { value: "customs_query_raised", label: "Query raised", description: "Additional information or documents are required." },
  { value: "authority_cleared", label: "Cleared by Authority", description: "The Authority has officially cleared the shipment." },
  { value: "authority_held", label: "Held by Authority", description: "The Authority has placed the shipment on hold." },
];
const emptyForm = (): AuthorityForm => ({
  status: "under_authority_review", authority_reference: "", authority_decision_date: "", authority_notes: "",
});
const human = (value: string | null | undefined) => (value || "pending").replaceAll("_", " ").replaceAll("-", " ").replace(/\b\w/g, (part) => part.toUpperCase());
const dateLabel = (value: string | null | undefined) => {
  if (!value) return "—";
  const parsed = new Date(`${value.slice(0, 10)}T12:00:00+06:00`);
  return Number.isNaN(parsed.getTime()) ? value : new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Dhaka", day: "2-digit", month: "short", year: "numeric",
  }).format(parsed);
};
const dateTimeLabel = (value: string | null | undefined) => {
  if (!value) return "—";
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? value : new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Dhaka", day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit",
  }).format(parsed);
};
const isFinal = (status: string) => status === "authority_cleared" || status === "authority_held";
const decisionFor = (status: AuthorityStatus): AuthorityDecision => {
  if (status === "authority_cleared") return "cleared";
  if (status === "authority_held") return "held";
  if (status === "customs_query_raised") return "query_raised";
  return "pending";
};
const toneFor = (status: string | null | undefined) => {
  if (["authority_cleared", "cleared", "verified", "delivered"].includes((status || "").toLowerCase())) return "success";
  if (["authority_held", "held", "customs_query_raised", "query_raised"].includes((status || "").toLowerCase())) return "danger";
  if (["declaration_submitted", "under_authority_review", "documents_under_review"].includes((status || "").toLowerCase())) return "warning";
  return "neutral";
};

function StatusPill({ value }: { value: string | null | undefined }) {
  return <span className={`ff-status ff-status--${toneFor(value)}`}>{human(value)}</span>;
}
function Metric({ icon, label, value, note, tone }: { icon: ReactNode; label: string; value: number; note: string; tone: string }) {
  return <article className={`ff-kpi ca-kpi ca-kpi--${tone}`}><div className="ff-kpi-icon">{icon}</div><span>{label}</span><strong>{value.toLocaleString("en-BD")}</strong><small>{note}</small></article>;
}
function Empty({ title, detail, icon = <Ship size={21} /> }: { title: string; detail: string; icon?: ReactNode }) {
  return <div className="ff-empty"><div>{icon}</div><strong>{title}</strong><span>{detail}</span></div>;
}

export default function CustomsAuthorityDashboard({ userId, userEmail, userName, onLogout }: Props) {
  const [tab, setTab] = useState<TabKey>("overview");
  const [shipments, setShipments] = useState<Shipment[]>([]);
  const [orders, setOrders] = useState<PurchaseOrder[]>([]);
  const [buyers, setBuyers] = useState<Buyer[]>([]);
  const [documents, setDocuments] = useState<ShipmentDocument[]>([]);
  const [cases, setCases] = useState<ClearanceCase[]>([]);
  const [events, setEvents] = useState<ClearanceEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [pageError, setPageError] = useState("");
  const [success, setSuccess] = useState("");
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState<ShipmentView | null>(null);
  const [form, setForm] = useState<AuthorityForm>(emptyForm);
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);

  const loadData = useCallback(async (quiet = false) => {
    if (quiet) setRefreshing(true); else setLoading(true);
    setLoadError("");
    try {
      const [shipmentResult, orderResult, buyerResult, docResult, caseResult, eventResult] = await Promise.all([
        supabase.from("shipments").select("id, po_id, status, transport_mode, carrier_name, booking_ref, etd, eta, bl_number").order("created_at", { ascending: false }),
        supabase.from("purchase_orders").select("id, po_number, buyer_id, quantity, ex_factory_date, status").order("ex_factory_date", { ascending: true }),
        supabase.from("buyers").select("id, name, country").order("name"),
        supabase.from("shipment_documents").select("id, shipment_id, doc_type, status, due_date, file_path").order("due_date", { ascending: true }),
        supabase.from("cf_clearance_cases").select("id, shipment_id, status, cf_stage, declaration_reference, customs_office, authority_decision, authority_reference, authority_decision_date, authority_notes, updated_by, updated_at, created_at").order("updated_at", { ascending: false }),
        supabase.from("cf_clearance_events").select("id, case_id, shipment_id, actor_id, event_type, previous_status, new_status, reference, notes, created_at").order("created_at", { ascending: false }).limit(250),
      ]);
      const errors = [
        shipmentResult.error && `Shipments: ${shipmentResult.error.message}`,
        orderResult.error && `Purchase orders: ${orderResult.error.message}`,
        buyerResult.error && `Buyers: ${buyerResult.error.message}`,
        docResult.error && `Documents: ${docResult.error.message}`,
        caseResult.error && `Customs cases: ${caseResult.error.message}`,
        eventResult.error && `Decision history: ${eventResult.error.message}`,
      ].filter(Boolean);
      if (errors.length) setLoadError(`${errors.join(" · ")} — Run supabase/customs_authority_setup.sql and confirm the signed-in account is an active, approved Customs Authority user.`);
      setShipments((shipmentResult.data ?? []) as Shipment[]);
      setOrders((orderResult.data ?? []) as PurchaseOrder[]);
      setBuyers((buyerResult.data ?? []) as Buyer[]);
      setDocuments((docResult.data ?? []) as ShipmentDocument[]);
      setCases((caseResult.data ?? []) as ClearanceCase[]);
      setEvents((eventResult.data ?? []) as ClearanceEvent[]);
      setLastUpdated(new Date());
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : "Unable to load the Customs Authority workspace.");
    } finally {
      setLoading(false); setRefreshing(false);
    }
  }, []);

  useEffect(() => { void loadData(); }, [loadData]);
  useEffect(() => {
    const channel = supabase.channel("rmgflow-customs-authority-workspace")
      .on("postgres_changes", { event: "*", schema: "public", table: "cf_clearance_cases" }, () => void loadData(true))
      .on("postgres_changes", { event: "*", schema: "public", table: "cf_clearance_events" }, () => void loadData(true))
      .on("postgres_changes", { event: "*", schema: "public", table: "shipment_documents" }, () => void loadData(true))
      .subscribe();
    return () => { void supabase.removeChannel(channel); };
  }, [loadData]);

  const orderById = useMemo(() => new Map(orders.map((item) => [item.id, item])), [orders]);
  const buyerById = useMemo(() => new Map(buyers.map((item) => [item.id, item])), [buyers]);
  const caseByShipment = useMemo(() => new Map(cases.map((item) => [item.shipment_id, item])), [cases]);
  const docsByShipment = useMemo(() => {
    const map = new Map<string, ShipmentDocument[]>();
    for (const doc of documents) map.set(doc.shipment_id, [...(map.get(doc.shipment_id) ?? []), doc]);
    return map;
  }, [documents]);
  const views = useMemo<ShipmentView[]>(() => shipments.map((shipment) => {
    const order = orderById.get(shipment.po_id) ?? null;
    return { ...shipment, order, buyer: order ? buyerById.get(order.buyer_id) ?? null : null, clearance: caseByShipment.get(shipment.id) ?? null, docs: docsByShipment.get(shipment.id) ?? [] };
  }), [shipments, orderById, buyerById, caseByShipment, docsByShipment]);

  const submitted = views.filter((item) => item.clearance && ["declaration_submitted", "under_authority_review"].includes(item.clearance.status));
  const awaitingReview = cases.filter((item) => item.status === "declaration_submitted" || item.status === "under_authority_review").length;
  const queryCount = cases.filter((item) => item.status === "customs_query_raised").length;
  const clearedCount = cases.filter((item) => item.status === "authority_cleared").length;
  const heldCount = cases.filter((item) => item.status === "authority_held").length;
  const reviewable = submitted.filter((item) => !isFinal(item.clearance?.status ?? ""));
  const filtered = views.filter((item) => {
    const term = search.trim().toLowerCase();
    if (!term) return true;
    return [item.order?.po_number, item.buyer?.name, item.booking_ref, item.bl_number, item.clearance?.declaration_reference, item.clearance?.authority_reference, item.clearance?.status]
      .some((value) => (value ?? "").toLowerCase().includes(term));
  });
  const queueFiltered = filtered.filter((item) => item.clearance && ["declaration_submitted", "under_authority_review"].includes(item.clearance.status));

  const openReview = (shipment: ShipmentView) => {
    const current = shipment.clearance;
    const initialStatus: AuthorityStatus = current && STATUS_OPTIONS.some((option) => option.value === current.status)
      ? current.status as AuthorityStatus : "under_authority_review";
    setSelected(shipment);
    setForm({
      status: initialStatus,
      authority_reference: current?.authority_reference ?? "",
      authority_decision_date: current?.authority_decision_date ?? "",
      authority_notes: current?.authority_notes ?? "",
    });
    setPageError(""); setSuccess("");
  };
  const closeReview = () => { if (!saving) { setSelected(null); setForm(emptyForm()); } };

  const saveDecision = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!selected?.clearance) return;
    setPageError(""); setSuccess("");
    if ((form.status === "authority_cleared" || form.status === "authority_held" || form.status === "customs_query_raised") && !form.authority_reference.trim()) {
      setPageError("Enter the official Customs Authority reference for this outcome."); return;
    }
    if ((form.status === "authority_cleared" || form.status === "authority_held" || form.status === "customs_query_raised") && !form.authority_decision_date) {
      setPageError("Enter the date on which the Customs Authority issued this outcome."); return;
    }
    setSaving(true);
    const previousStatus = selected.clearance.status;
    const decision = decisionFor(form.status);
    const reference = form.authority_reference.trim() || null;
    try {
      const { error: updateError } = await supabase.from("cf_clearance_cases").update({
        status: form.status,
        authority_decision: decision,
        authority_reference: reference,
        authority_decision_date: form.authority_decision_date || null,
        authority_notes: form.authority_notes.trim() || null,
        updated_by: userId,
        updated_at: new Date().toISOString(),
      }).eq("id", selected.clearance.id);
      if (updateError) { setPageError(updateError.message); return; }

      const { error: eventError } = await supabase.from("cf_clearance_events").insert({
        case_id: selected.clearance.id,
        shipment_id: selected.id,
        actor_id: userId,
        event_type: "authority_decision_recorded",
        previous_status: previousStatus,
        new_status: form.status,
        reference,
        notes: form.authority_notes.trim() || null,
      });
      setSelected(null); setForm(emptyForm()); await loadData(true);
      if (eventError) setSuccess(`Authority outcome saved, but the history entry could not be added: ${eventError.message}`);
      else setSuccess("Customs Authority update recorded and added to the decision history.");
    } catch (error) {
      setPageError(error instanceof Error ? error.message : "Unable to save the Customs Authority update.");
    } finally { setSaving(false); }
  };

  const pageMeta: Record<TabKey, { title: string; subtitle: string }> = {
    overview: { title: "Customs overview", subtitle: "Review declarations awaiting an official Customs Authority assessment." },
    "review-queue": { title: "Declaration review queue", subtitle: "Assess submissions and record official query, clearance or hold outcomes." },
    "all-cases": { title: "All customs cases", subtitle: "Search the full customs case register and review previously recorded outcomes." },
    history: { title: "Decision history", subtitle: "Audit trail of Customs Authority review actions recorded in RMGFlow." },
  };

  const renderOverview = () => (
    <>
      <div className="ca-intro">
        <div className="ca-intro-icon"><Landmark size={22} /></div>
        <div><span className="ca-kicker">AUTHORITY REVIEW WORKSPACE</span><h2>Declaration assessment</h2><p>Review documentation submitted by the C&amp;F Agent and record the Customs Authority outcome. This is a simulated project workspace, not a live government connection.</p></div>
        <span className="ca-demo-chip"><ShieldCheck size={14} /> DEMO WORKSPACE</span>
      </div>
      <div className="ff-kpi-grid ca-metrics">
        <Metric icon={<FileSearch size={18} />} label="Submitted / in review" value={awaitingReview} note="Cases awaiting authority action" tone="blue" />
        <Metric icon={<AlertCircle size={18} />} label="Queries raised" value={queryCount} note="Awaiting additional information" tone="amber" />
        <Metric icon={<BadgeCheck size={18} />} label="Cleared by Authority" value={clearedCount} note="Official clearance recorded" tone="green" />
        <Metric icon={<ShieldCheck size={18} />} label="Held by Authority" value={heldCount} note="Official hold recorded" tone="red" />
      </div>
      <div className="ff-two-col ca-overview-grid">
        <section className="ff-panel"><div className="ff-panel-heading"><div><h2>Priority review queue</h2><p>Declarations submitted by the C&amp;F workspace.</p></div><button className="ff-link" type="button" onClick={() => setTab("review-queue")}>Open queue <ArrowUpRight size={14} /></button></div>
          {reviewable.length ? <div className="ff-list">{reviewable.slice(0, 6).map((item) => <div className="ff-list-row" key={item.id}><div><strong>{item.order?.po_number ?? "PO unavailable"}</strong><span>{item.buyer?.name ?? "Buyer unavailable"} · {item.clearance?.declaration_reference || "No declaration reference"}</span></div><button className="ff-small-button" type="button" onClick={() => openReview(item)}>Review case</button></div>)}</div> : <Empty title="No declarations awaiting review" detail="Cases will appear after a C&amp;F Agent submits their declaration." icon={<CheckCircle2 size={21} />} />}
        </section>
        <section className="ff-panel"><div className="ff-panel-heading"><div><h2>Latest official outcomes</h2><p>Recently updated decision records.</p></div></div>
          {cases.filter((item) => isFinal(item.status) || item.status === "customs_query_raised").slice(0, 6).length ? <div className="ff-list">{cases.filter((item) => isFinal(item.status) || item.status === "customs_query_raised").slice(0, 6).map((item) => { const view = views.find((v) => v.id === item.shipment_id); return <div className="ff-list-row" key={item.id}><div><strong>{view?.order?.po_number ?? "PO unavailable"}</strong><span>{item.authority_reference || "No official reference"} · {dateLabel(item.authority_decision_date)}</span></div><StatusPill value={item.status} /></div>; })}</div> : <Empty title="No outcomes recorded" detail="Recorded queries, clearances and holds will appear here." icon={<History size={21} />} />}
        </section>
      </div>
      <section className="ff-panel"><div className="ff-panel-heading"><div><h2>Authority workflow</h2><p>Decision ownership remains separate from the C&amp;F documentation process.</p></div></div>
        <div className="ca-workflow"><div><span>01</span><strong>C&amp;F submits documents</strong><small>Declaration reference and supporting files are entered by the C&amp;F Agent.</small></div><div><span>02</span><strong>Authority reviews</strong><small>Customs Authority checks the declaration and supporting information.</small></div><div><span>03</span><strong>Authority records outcome</strong><small>Query, clearance or hold is recorded with an official reference.</small></div><div><span>04</span><strong>Logistics sees the result</strong><small>The recorded case status is visible to the relevant RMGFlow teams.</small></div></div>
      </section>
    </>
  );

  const renderTable = (rows: ShipmentView[], title: string, subtitle: string) => (
    <section className="ff-panel"><div className="ff-panel-heading"><div><h2>{title}</h2><p>{subtitle}</p></div><span className="ca-count">{rows.length} case{rows.length === 1 ? "" : "s"}</span></div>
      <div className="ff-table-tools"><label className="ff-search"><Search size={15} /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search PO, buyer or declaration reference" /></label></div>
      {rows.length ? <div className="ff-table-wrap"><table className="ff-table ca-table"><thead><tr><th>PO / Buyer</th><th>Declaration</th><th>Customs office</th><th>Documents</th><th>Case status</th><th>Authority reference</th><th>Action</th></tr></thead><tbody>
        {rows.map((item) => { const c = item.clearance; const attached = item.docs.filter((doc) => doc.file_path || ["attached", "verified"].includes(doc.status)).length; return <tr key={item.id}>
          <td><strong>{item.order?.po_number ?? "PO unavailable"}</strong><small>{item.buyer?.name ?? "Buyer unavailable"} · {Number(item.order?.quantity ?? 0).toLocaleString("en-BD")} pcs</small></td>
          <td>{c?.declaration_reference || "Not entered"}</td><td>{c?.customs_office || "—"}</td>
          <td>{attached}/{item.docs.length} attached / verified</td><td><StatusPill value={c?.status} /></td>
          <td>{c?.authority_reference || "—"}</td>
          <td>{c && ["declaration_submitted", "under_authority_review"].includes(c.status)
            ? <button className="ff-small-button" type="button" onClick={() => openReview(item)}>Review case</button>
            : <span className="ca-readonly">{c?.status === "customs_query_raised" ? "Awaiting C&F response" : isFinal(c?.status ?? "") ? "Decision recorded" : "Awaiting declaration"}</span>}</td>
        </tr>; })}
      </tbody></table></div> : <Empty title="No customs cases found" detail="Submitted declarations will appear here once created by the C&amp;F Agent." icon={<ClipboardCheck size={22} />} />}
    </section>
  );

  const renderHistory = () => (
    <section className="ff-panel"><div className="ff-panel-heading"><div><h2>Recorded authority activity</h2><p>Each decision is stored with the signed-in actor and case reference.</p></div></div>
      {events.length ? <div className="ca-history">{events.filter((event) => event.event_type === "authority_decision_recorded").map((event) => { const view = views.find((item) => item.id === event.shipment_id); return <article key={event.id} className="ca-history-row"><span className="ca-history-icon"><Landmark size={16} /></span><div><strong>{human(event.event_type)}</strong><span>{view?.order?.po_number ?? "Shipment"} · {view?.buyer?.name ?? "Buyer unavailable"}</span><small>{event.reference || "No authority reference"} · {dateTimeLabel(event.created_at)}</small>{event.notes && <p>{event.notes}</p>}</div><StatusPill value={event.new_status} /></article>; })}</div> : <Empty title="No authority decisions recorded" detail="Once a case is reviewed, its decision history will appear here." icon={<History size={22} />} />}
    </section>
  );

  return (
    <div className="ff-shell ca-shell">
      <header className="ff-topbar">
        <div className="ff-brand"><div className="ff-brand-icon"><Factory size={20} /></div><div><strong>RMGFLOW</strong><span>CUSTOMS AUTHORITY</span></div></div>
        <nav className="ff-nav" aria-label="Customs Authority navigation">
          {TABS.map(({ id, label, icon: Icon, emoji }) => <button key={id} type="button" className={tab === id ? "is-active" : ""} onClick={() => { setTab(id); setPageError(""); setSuccess(""); }}><Icon size={15} /><span className="rmg-nav-emoji">{emoji}</span>{label}</button>)}
        </nav>
        <div className="ff-account"><AccountMenu userId={userId} userEmail={userEmail} userName={userName?.trim() || userEmail.split("@")[0]} userRole="customs_authority" onLogout={onLogout} className="ff-account-menu" emailClassName="ff-account-email" buttonClassName="ff-avatar" /></div>
      </header>
      <main className="ff-main">
        <div className="ff-breadcrumb"><span>RMGFlow</span><b>/</b><span>Export logistics</span><b>/</b><strong>Customs Authority</strong><span className="ff-live"><i /> AUTHORITY WORKSPACE</span></div>
        <div className="ff-heading"><div><span className="ff-eyebrow">CUSTOMS REVIEW &amp; DECLARATION CONTROL</span><h1>{pageMeta[tab].title}</h1><p>{pageMeta[tab].subtitle}</p></div><button className="ff-refresh" type="button" onClick={() => void loadData(true)} disabled={refreshing}><RefreshCw size={15} className={refreshing ? "ff-spin" : ""} />Refresh data</button></div>
        {loadError && <div className="ca-alert ca-alert--error"><AlertCircle size={17} /><span>{loadError}</span></div>}
        {pageError && <div className="ca-alert ca-alert--error"><AlertCircle size={17} /><span>{pageError}</span><button type="button" onClick={() => setPageError("")} aria-label="Dismiss error"><X size={14} /></button></div>}
        {success && <div className="ca-alert ca-alert--success"><CheckCircle2 size={17} /><span>{success}</span><button type="button" onClick={() => setSuccess("")} aria-label="Dismiss message"><X size={14} /></button></div>}
        {loading ? <div className="ff-panel"><Empty title="Loading customs records" detail="Retrieving declarations, shipment documents and decision history." icon={<RefreshCw size={21} />} /></div> : <>
          {tab === "overview" && renderOverview()}
          {tab === "review-queue" && renderTable(queueFiltered, "Declarations awaiting review", "Submitted declarations ready for review. Cases with open queries are shown as awaiting a C&F response.")}
          {tab === "all-cases" && renderTable(filtered.filter((item) => item.clearance), "Customs case register", "All shipments that have a linked customs clearance case.")}
          {tab === "history" && renderHistory()}
        </>}
        <footer className="ff-footer"><span>RMGFLOW · CUSTOMS AUTHORITY DEMO WORKSPACE</span><span>Signed in as {userName || userEmail}</span>{lastUpdated && <span>Updated {dateTimeLabel(lastUpdated.toISOString())}</span>}</footer>
      </main>

      {selected?.clearance && <div className="ff-modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) closeReview(); }}>
        <section className="ff-modal ca-modal" role="dialog" aria-modal="true" aria-labelledby="ca-modal-title">
          <div className="ff-modal-heading"><div><span className="ca-kicker">OFFICIAL CASE REVIEW · DEMO</span><h2 id="ca-modal-title">{selected.order?.po_number ?? "Customs case"}</h2><p>{selected.buyer?.name ?? "Buyer unavailable"} · {selected.clearance.declaration_reference || "Declaration reference not provided"}</p></div><button className="ff-icon-button" type="button" onClick={closeReview} aria-label="Close review"><X size={17} /></button></div>
          <div className="ca-case-facts"><div><small>Customs office</small><strong>{selected.clearance.customs_office || "Not specified"}</strong></div><div><small>Booking reference</small><strong>{selected.booking_ref || "—"}</strong></div><div><small>Documents attached / verified</small><strong>{selected.docs.filter((doc) => doc.file_path || ["attached", "verified"].includes(doc.status)).length} / {selected.docs.length}</strong></div></div>
          <div className="ca-document-checklist"><h3><FileText size={15} /> Submitted document checklist</h3>{selected.docs.length ? selected.docs.map((doc) => <div key={doc.id}><span>{DOC_LABELS[doc.doc_type] ?? human(doc.doc_type)}</span><StatusPill value={doc.status} /></div>) : <p>No document checklist records were found for this shipment.</p>}</div>
          <form className="ff-form" onSubmit={(event) => void saveDecision(event)}>
            <label>Authority review outcome<select value={form.status} onChange={(event) => setForm((current) => ({ ...current, status: event.target.value as AuthorityStatus }))}>{STATUS_OPTIONS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}</select><small>{STATUS_OPTIONS.find((option) => option.value === form.status)?.description}</small></label>
            <div className="ff-form-row"><label>Official authority reference{form.status !== "under_authority_review" && <em className="ca-required"> Required</em>}<input value={form.authority_reference} onChange={(event) => setForm((current) => ({ ...current, authority_reference: event.target.value }))} placeholder="Enter official reference" required={form.status !== "under_authority_review"} /></label><label>Decision / query date{form.status !== "under_authority_review" && <em className="ca-required"> Required</em>}<input type="date" value={form.authority_decision_date} onChange={(event) => setForm((current) => ({ ...current, authority_decision_date: event.target.value }))} required={form.status !== "under_authority_review"} /></label></div>
            <label>Authority comments / query details<textarea rows={4} value={form.authority_notes} onChange={(event) => setForm((current) => ({ ...current, authority_notes: event.target.value }))} placeholder="Record review notes, query details or the official decision communication…" /></label>
            <div className="ca-authority-reminder"><ShieldCheck size={16} /><span>In this project, this role simulates the external Customs Authority. Do not represent demo decisions as real government approvals.</span></div>
            <div className="ff-modal-actions"><button className="ff-secondary-button" type="button" onClick={closeReview} disabled={saving}>Cancel</button><button className="ff-primary-button" type="submit" disabled={saving}>{saving ? "Saving outcome…" : "Record authority outcome"}<ArrowUpRight size={15} /></button></div>
          </form>
        </section>
      </div>}
    </div>
  );
}
