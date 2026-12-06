import { useCallback, useEffect, useMemo, useState, type FormEvent, type ReactNode } from "react";
import {
  AlertCircle,
  ArrowUpRight,
  BadgeCheck,
  CheckCircle2,
  ClipboardCheck,
  Factory,
  FileCheck2,
  FileClock,
  FileSearch,
  FileText,
  History,
  Landmark,
  RefreshCw,
  Search,
  Ship,
  ShieldCheck,
  X,
} from "lucide-react";
import { supabase } from "../lib/supabase";
import AccountMenu from "../components/AccountMenu";
import "./CFandDashboard.css";

type CFandDashboardProps = {
  userId: string;
  userEmail: string;
  userName?: string;
  onLogout: () => void;
};

type TabKey = "overview" | "cases" | "documents" | "activity";
type ClearanceStatus =
  | "documents_pending"
  | "documents_under_review"
  | "declaration_submitted"
  | "customs_query_raised"
  | "under_authority_review"
  | "authority_cleared"
  | "authority_held";
type AuthorityDecision = "pending" | "cleared" | "held" | "query_raised";
type CFStage = "documents_pending" | "documents_under_review" | "declaration_submitted" | "query_response_in_progress";

type Shipment = {
  id: string;
  po_id: string;
  status: string;
  transport_mode: string | null;
  carrier_name: string | null;
  booking_ref: string | null;
  etd: string | null;
  eta: string | null;
  bl_number: string | null;
};
type PurchaseOrder = {
  id: string;
  po_number: string;
  buyer_id: string;
  quantity: number | string;
  ex_factory_date: string;
  status: string;
};
type Buyer = { id: string; name: string; country: string | null };
type ShipmentDocument = {
  id: string;
  shipment_id: string;
  doc_type: string;
  status: string;
  due_date: string | null;
  file_path: string | null;
};
type ClearanceCase = {
  id: string;
  shipment_id: string;
  status: ClearanceStatus;
  cf_stage: CFStage;
  declaration_reference: string | null;
  customs_office: string | null;
  authority_decision: AuthorityDecision;
  authority_reference: string | null;
  authority_decision_date: string | null;
  authority_notes: string | null;
  notes: string | null;
  updated_by: string | null;
  updated_at: string;
  created_at: string;
};
type ClearanceEvent = {
  id: string;
  case_id: string;
  shipment_id: string;
  actor_id: string;
  event_type: string;
  previous_status: string | null;
  new_status: string | null;
  reference: string | null;
  notes: string | null;
  created_at: string;
};
type ClearanceForm = {
  cf_stage: CFStage;
  declaration_reference: string;
  customs_office: string;
  notes: string;
};

type ShipmentView = Shipment & {
  order: PurchaseOrder | null;
  buyer: Buyer | null;
  clearance: ClearanceCase | null;
  docs: ShipmentDocument[];
};

const CF_STAGE_OPTIONS: Array<{ value: CFStage; label: string }> = [
  { value: "documents_pending", label: "Documents pending" },
  { value: "documents_under_review", label: "Documents under review" },
  { value: "declaration_submitted", label: "Declaration submitted" },
  { value: "query_response_in_progress", label: "Preparing response to Authority query" },
];
const DOC_LABELS: Record<string, string> = {
  export_lc: "Export LC / Sales Contract",
  back_to_back_lc: "Back-to-back LC",
  proforma_invoice: "Proforma Invoice",
  consumption_report: "Consumption Report",
  ud: "Utilization Declaration (UD)",
  commercial_invoice: "Commercial Invoice",
  packing_list: "Packing List",
  aql_report: "Inspection / AQL Report",
  exp_form: "EXP Form",
  bill_of_export: "Bill of Export",
  certificate_of_origin: "Certificate of Origin",
  bill_of_lading: "Bill of Lading",
};

const emptyForm = (): ClearanceForm => ({
  cf_stage: "documents_pending",
  declaration_reference: "",
  customs_office: "",
  notes: "",
});

const titleCase = (value: string | null | undefined) => (value || "unknown")
  .replaceAll("_", " ")
  .replaceAll("-", " ")
  .replace(/\b\w/g, (letter) => letter.toUpperCase());
const dateLabel = (value: string | null | undefined) => {
  if (!value) return "—";
  const parsed = new Date(`${value.slice(0, 10)}T12:00:00+06:00`);
  if (Number.isNaN(parsed.getTime())) return value;
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Dhaka", day: "2-digit", month: "short", year: "numeric",
  }).format(parsed);
};
const dateTimeLabel = (value: string | null | undefined) => {
  if (!value) return "—";
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return value;
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Dhaka", day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit",
  }).format(parsed);
};
const isVerified = (status: string) => ["verified", "complete", "completed"].includes(status.toLowerCase());
const isClosed = (status: string | null | undefined) => ["delivered", "cancelled", "successfully_delivered"].includes((status || "").toLowerCase());
const statusTone = (status: string | null | undefined) => {
  const value = (status || "").toLowerCase();
  if (["authority_cleared", "cleared", "verified", "complete", "completed", "delivered"].includes(value)) return "success";
  if (["authority_held", "held", "customs_query_raised", "query_raised", "rejected"].includes(value)) return "danger";
  if (["documents_pending", "documents_under_review", "declaration_submitted", "under_authority_review", "booking_requested"].includes(value)) return "warning";
  return "neutral";
};

function StatusPill({ value }: { value: string | null | undefined }) {
  return <span className={`cf-status cf-status--${statusTone(value)}`}>{titleCase(value)}</span>;
}

function CFandDashboard({ userId, userEmail, userName, onLogout }: CFandDashboardProps) {
  const [activeTab, setActiveTab] = useState<TabKey>("overview");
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
  const [selectedShipment, setSelectedShipment] = useState<ShipmentView | null>(null);
  const [form, setForm] = useState<ClearanceForm>(emptyForm);
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);

  const loadData = useCallback(async (quiet = false) => {
    if (quiet) setRefreshing(true);
    else setLoading(true);
    setLoadError("");

    try {
      const [shipmentResult, orderResult, buyerResult, documentResult, caseResult, eventResult] = await Promise.all([
        supabase.from("shipments")
          .select("id, po_id, status, transport_mode, carrier_name, booking_ref, etd, eta, bl_number")
          .order("created_at", { ascending: false }),
        supabase.from("purchase_orders")
          .select("id, po_number, buyer_id, quantity, ex_factory_date, status")
          .order("ex_factory_date", { ascending: true }),
        supabase.from("buyers").select("id, name, country").order("name"),
        supabase.from("shipment_documents")
          .select("id, shipment_id, doc_type, status, due_date, file_path")
          .order("due_date", { ascending: true }),
        supabase.from("cf_clearance_cases")
          .select("id, shipment_id, status, cf_stage, declaration_reference, customs_office, authority_decision, authority_reference, authority_decision_date, authority_notes, notes, updated_by, updated_at, created_at")
          .order("updated_at", { ascending: false }),
        supabase.from("cf_clearance_events")
          .select("id, case_id, shipment_id, actor_id, event_type, previous_status, new_status, reference, notes, created_at")
          .order("created_at", { ascending: false })
          .limit(200),
      ]);

      const queryErrors = [
        shipmentResult.error && `Shipments: ${shipmentResult.error.message}`,
        orderResult.error && `Purchase orders: ${orderResult.error.message}`,
        buyerResult.error && `Buyers: ${buyerResult.error.message}`,
        documentResult.error && `Shipment documents: ${documentResult.error.message}`,
        caseResult.error && `C&F clearance cases: ${caseResult.error.message}`,
        eventResult.error && `C&F event history: ${eventResult.error.message}`,
      ].filter(Boolean);

      if (queryErrors.length) {
        setLoadError(`${queryErrors.join(" · ")} — Run supabase/cf_agent_setup.sql and confirm this account is an active, approved C&F Agent.`);
      }

      setShipments((shipmentResult.data ?? []) as Shipment[]);
      setOrders((orderResult.data ?? []) as PurchaseOrder[]);
      setBuyers((buyerResult.data ?? []) as Buyer[]);
      setDocuments((documentResult.data ?? []) as ShipmentDocument[]);
      setCases((caseResult.data ?? []) as ClearanceCase[]);
      setEvents((eventResult.data ?? []) as ClearanceEvent[]);
      setLastUpdated(new Date());
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : "Unable to load the C&F workspace.");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    // Load the C&F workspace data on entry.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void loadData();
  }, [loadData]);

  useEffect(() => {
    const channel = supabase
      .channel("rmgflow-cf-clearance-workspace")
      .on("postgres_changes", { event: "*", schema: "public", table: "shipments" }, () => void loadData(true))
      .on("postgres_changes", { event: "*", schema: "public", table: "shipment_documents" }, () => void loadData(true))
      .on("postgres_changes", { event: "*", schema: "public", table: "cf_clearance_cases" }, () => void loadData(true))
      .on("postgres_changes", { event: "*", schema: "public", table: "cf_clearance_events" }, () => void loadData(true))
      .subscribe();
    return () => { void supabase.removeChannel(channel); };
  }, [loadData]);

  const caseByShipment = useMemo(() => new Map(cases.map((item) => [item.shipment_id, item])), [cases]);
  const orderById = useMemo(() => new Map(orders.map((item) => [item.id, item])), [orders]);
  const buyerById = useMemo(() => new Map(buyers.map((item) => [item.id, item])), [buyers]);
  const docsByShipment = useMemo(() => {
    const result = new Map<string, ShipmentDocument[]>();
    for (const document of documents) {
      const current = result.get(document.shipment_id) ?? [];
      current.push(document);
      result.set(document.shipment_id, current);
    }
    return result;
  }, [documents]);

  const shipmentViews = useMemo<ShipmentView[]>(() => shipments.map((shipment) => {
    const order = orderById.get(shipment.po_id) ?? null;
    return {
      ...shipment,
      order,
      buyer: order ? buyerById.get(order.buyer_id) ?? null : null,
      clearance: caseByShipment.get(shipment.id) ?? null,
      docs: docsByShipment.get(shipment.id) ?? [],
    };
  }), [shipments, orderById, buyerById, caseByShipment, docsByShipment]);

  const activeShipments = shipmentViews.filter((shipment) => !isClosed(shipment.status));
  const documentPendingCount = shipmentViews.reduce((sum, shipment) =>
    sum + shipment.docs.filter((document) => !isVerified(document.status)).length, 0);
  const declarationCount = cases.filter((item) => ["declaration_submitted", "customs_query_raised", "under_authority_review"].includes(item.status)).length;
  const clearedCount = cases.filter((item) => item.status === "authority_cleared").length;
  const waitingCases = activeShipments.filter((shipment) =>
    !shipment.clearance || !["authority_cleared", "authority_held"].includes(shipment.clearance.status)
  );

  const filteredShipments = shipmentViews.filter((shipment) => {
    const term = search.trim().toLowerCase();
    if (!term) return true;
    return [
      shipment.order?.po_number,
      shipment.buyer?.name,
      shipment.booking_ref,
      shipment.bl_number,
      shipment.carrier_name,
      shipment.clearance?.declaration_reference,
      shipment.clearance?.authority_reference,
      shipment.status,
      shipment.clearance?.status,
    ].some((value) => (value ?? "").toLowerCase().includes(term));
  });

  const filteredDocuments = documents.filter((document) => {
    const term = search.trim().toLowerCase();
    if (!term) return true;
    const shipment = shipments.find((item) => item.id === document.shipment_id);
    const order = shipment ? orderById.get(shipment.po_id) : undefined;
    return [DOC_LABELS[document.doc_type] ?? document.doc_type, document.status, order?.po_number]
      .some((value) => (value ?? "").toLowerCase().includes(term));
  });

  const openCaseEditor = (shipment: ShipmentView) => {
    setSelectedShipment(shipment);
    const current = shipment.clearance;
    setForm(current ? {
      cf_stage: current.cf_stage ?? (current.status === "customs_query_raised" ? "query_response_in_progress" : (["documents_pending", "documents_under_review", "declaration_submitted"].includes(current.status) ? current.status as CFStage : "declaration_submitted")),
      declaration_reference: current.declaration_reference ?? "",
      customs_office: current.customs_office ?? "",
      notes: current.notes ?? "",
    } : emptyForm());
    setPageError("");
    setSuccess("");
  };

  const closeCaseEditor = () => {
    if (saving) return;
    setSelectedShipment(null);
    setForm(emptyForm());
  };

  const saveClearanceCase = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!selectedShipment) return;
    setPageError("");
    setSuccess("");

    if (form.cf_stage === "declaration_submitted" && !form.declaration_reference.trim()) {
      setPageError("Enter the declaration reference before marking the declaration as submitted.");
      return;
    }

    setSaving(true);
    const currentCase = selectedShipment.clearance;
    const editableDocumentationStatuses = ["documents_pending", "documents_under_review", "declaration_submitted", "customs_query_raised"];
    if (currentCase && !editableDocumentationStatuses.includes(currentCase.status)) {
      setPageError("The Customs Authority is reviewing this case or has recorded an outcome. C&F documentation is locked until the Authority raises a query.");
      return;
    }
    const previousStatus = currentCase?.status ?? null;
    const editableOverallStatuses = ["documents_pending", "documents_under_review", "declaration_submitted", "customs_query_raised"];
    const isCAndFStageEditable = !currentCase || editableOverallStatuses.includes(currentCase.status);
    const nextOverallStatus = isCAndFStageEditable
      ? (form.cf_stage === "query_response_in_progress" ? "documents_under_review" : form.cf_stage)
      : currentCase.status;
    const reference = form.declaration_reference.trim() || null;
    const payload: Record<string, unknown> = {
      shipment_id: selectedShipment.id,
      cf_stage: form.cf_stage,
      declaration_reference: reference,
      customs_office: form.customs_office.trim() || null,
      notes: form.notes.trim() || null,
      updated_by: userId,
      updated_at: new Date().toISOString(),
    };
    if (isCAndFStageEditable) payload.status = nextOverallStatus;

    try {
      const write = currentCase
        ? await supabase.from("cf_clearance_cases").update(payload).eq("id", currentCase.id).select("id").single()
        : await supabase.from("cf_clearance_cases").insert(payload).select("id").single();
      const savedCase = write.data;
      const saveError = write.error;

      if (saveError || !savedCase) {
        setPageError(saveError?.message ?? "The customs case could not be saved.");
        return;
      }

      const { error: eventError } = await supabase.from("cf_clearance_events").insert({
        case_id: savedCase.id,
        shipment_id: selectedShipment.id,
        actor_id: userId,
        event_type: "cf_documentation_updated",
        previous_status: previousStatus,
        new_status: nextOverallStatus,
        reference,
        notes: form.notes.trim() || null,
      });

      setSelectedShipment(null);
      setForm(emptyForm());
      await loadData(true);
      if (eventError) {
        setSuccess("C&F documentation update saved. Its activity-history entry could not be added: " + eventError.message);
      } else {
        setSuccess("C&F documentation update saved. Any Customs Authority decision remains separate and read-only here.");
      }
    } catch (error) {
      setPageError(error instanceof Error ? error.message : "Unable to save the C&F case update.");
    } finally {
      setSaving(false);
    }
  };

  const tabs: Array<{ key: TabKey; label: string; icon: React.ReactNode; emoji: string }> = [
    { key: "overview", label: "Overview", icon: <Landmark size={15} />, emoji: "📊" },
    { key: "cases", label: "Customs cases", icon: <ClipboardCheck size={15} />, emoji: "🛃" },
    { key: "documents", label: "Documents", icon: <FileSearch size={15} />, emoji: "📄" },
    { key: "activity", label: "Activity history", icon: <History size={15} />, emoji: "🕘" },
  ];

  const pageTitle: Record<TabKey, { title: string; subtitle: string }> = {
    overview: { title: "C&F overview", subtitle: "Review export paperwork, declarations and Customs Authority outcomes." },
    cases: { title: "Customs clearance cases", subtitle: "Prepare declarations, follow queries and record official Customs Authority decisions." },
    documents: { title: "Export document review", subtitle: "Check shipment documents and identify missing or unverified paperwork." },
    activity: { title: "Clearance activity history", subtitle: "Audit trail of updates recorded by C&F agents." },
  };

  const renderOverview = () => (
    <>
      <section className="cf-intro-card">
        <div className="cf-intro-icon"><Landmark size={22} /></div>
        <div>
          <span className="cf-eyebrow">CUSTOMS &amp; FORWARDING OPERATIONS</span>
          <h2>Keep export clearance moving.</h2>
          <p>Review paperwork, record declaration references, track customs queries and update the factory when an official authority outcome is received.</p>
        </div>
        <div className="cf-intro-chip"><BadgeCheck size={15} /> Role-restricted workspace</div>
      </section>

      <div className="cf-metric-grid">
        <Metric icon={<Ship size={18} />} label="Active shipments" value={activeShipments.length} note="Not delivered or cancelled" tone="blue" />
        <Metric icon={<FileSearch size={18} />} label="Documents to review" value={documentPendingCount} note="Not yet verified or complete" tone="amber" />
        <Metric icon={<FileCheck2 size={18} />} label="Declarations in progress" value={declarationCount} note="Submitted, queried or under review" tone="purple" />
        <Metric icon={<BadgeCheck size={18} />} label="Authority cleared" value={clearedCount} note="Official clearance recorded" tone="green" />
      </div>
      <div className="cf-grid-two">
        <section className="cf-panel">
          <PanelHeading title="Cases requiring attention" subtitle="Shipments that have not reached a recorded Customs Authority outcome." action="View cases" onAction={() => setActiveTab("cases")} />
          {waitingCases.length === 0 ? <EmptyState icon={<CheckCircle2 size={20} />} title="No outstanding customs cases" detail="New booking requests and shipments will appear here." /> : (
            <div className="cf-list">
              {waitingCases.slice(0, 6).map((shipment) => (
                <div className="cf-list-row" key={shipment.id}>
                  <div className="cf-list-icon"><FileClock size={17} /></div>
                  <div className="cf-list-copy"><strong>{shipment.order?.po_number ?? "PO unavailable"}</strong><span>{shipment.buyer?.name ?? "Buyer unavailable"} · {shipment.booking_ref || "No booking reference"}</span></div>
                  <StatusPill value={shipment.clearance?.status ?? "documents_pending"} />
                  <button className="cf-text-action" type="button" onClick={() => openCaseEditor(shipment)}>Open</button>
                </div>
              ))}
            </div>
          )}
        </section>
        <section className="cf-panel">
          <PanelHeading title="Document readiness" subtitle="Shipment paperwork that may require follow-up." action="Review documents" onAction={() => setActiveTab("documents")} />
          <div className="cf-summary-line"><span>Total document entries</span><strong>{documents.length.toLocaleString("en-BD")}</strong></div>
          <div className="cf-summary-line"><span>Verified / complete</span><strong>{documents.filter((item) => isVerified(item.status)).length.toLocaleString("en-BD")}</strong></div>
          <div className="cf-summary-line"><span>Pending / other status</span><strong>{documentPendingCount.toLocaleString("en-BD")}</strong></div>
          <div className="cf-summary-line"><span>Shipments without a document entry</span><strong>{shipmentViews.filter((item) => item.docs.length === 0).length.toLocaleString("en-BD")}</strong></div>
          <p className="cf-note">C&amp;F agents can review the document register here. Document uploads and verification ownership remain with the responsible workflow role.</p>
        </section>
      </div>
      <section className="cf-panel">
        <PanelHeading title="Recent shipment requests" subtitle="Latest shipment records received from the logistics workflow." action="View all cases" onAction={() => setActiveTab("cases")} />
        <ShipmentTable rows={shipmentViews.slice(0, 8)} onOpen={openCaseEditor} />
      </section>
    </>
  );

  const renderCases = () => (
    <section className="cf-panel">
      <div className="cf-toolbar">
        <div className="cf-search"><Search size={15} /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search PO, buyer, booking or declaration reference" /></div>
        <span>{filteredShipments.length} shipment cases</span>
      </div>
      <ShipmentTable rows={filteredShipments} onOpen={openCaseEditor} />
    </section>
  );

  const renderDocuments = () => (
    <section className="cf-panel">
      <div className="cf-toolbar">
        <div className="cf-search"><Search size={15} /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search document, status or PO number" /></div>
        <span>{filteredDocuments.length} documents</span>
      </div>
      <div className="cf-table-wrap"><table className="cf-table"><thead><tr><th>Document</th><th>Purchase order</th><th>Buyer</th><th>Due date</th><th>Attachment</th><th>Status</th></tr></thead><tbody>
        {filteredDocuments.map((document) => {
          const shipment = shipmentViews.find((item) => item.id === document.shipment_id);
          return <tr key={document.id}>
            <td className="cf-strong">{DOC_LABELS[document.doc_type] ?? titleCase(document.doc_type)}</td>
            <td>{shipment?.order?.po_number ?? "—"}</td>
            <td>{shipment?.buyer?.name ?? "—"}</td>
            <td>{dateLabel(document.due_date)}</td>
            <td><span className={`cf-attachment ${document.file_path ? "is-attached" : "is-missing"}`}>{document.file_path ? "Attached" : "Not attached"}</span></td>
            <td><StatusPill value={document.status} /></td>
          </tr>;
        })}
        {filteredDocuments.length === 0 && <tr><td colSpan={6}><EmptyState icon={<FileText size={20} />} title="No shipment documents found" detail="Documents will appear when they are added to shipment records." /></td></tr>}
      </tbody></table></div>
    </section>
  );

  const renderActivity = () => (
    <section className="cf-panel">
      <PanelHeading title="Recent customs activity" subtitle="Updates recorded by authenticated C&F agents." />
      {events.length === 0 ? <EmptyState icon={<History size={20} />} title="No clearance activity yet" detail="Saving a customs case update will create an audit entry here." /> : (
        <div className="cf-timeline">
          {events.map((event) => {
            const shipment = shipmentViews.find((item) => item.id === event.shipment_id);
            return <div className="cf-timeline-item" key={event.id}>
              <span className="cf-timeline-dot" />
              <div className="cf-timeline-main">
                <div className="cf-timeline-top"><strong>{shipment?.order?.po_number ?? "Shipment case"}</strong><time>{dateTimeLabel(event.created_at)}</time></div>
                <p>{event.previous_status ? `${titleCase(event.previous_status)} → ` : "New case → "}{titleCase(event.new_status)}</p>
                {event.reference && <span>Reference: {event.reference}</span>}
                {event.notes && <small>{event.notes}</small>}
              </div>
            </div>;
          })}
        </div>
      )}
    </section>
  );

  return (
    <div className="cf-app-shell">
      <header className="cf-topbar">
        <div className="cf-brand">
          <div className="cf-brand-mark"><Factory size={20} /></div>
          <div><strong>RMGFLOW</strong><span>C&amp;F AGENT WORKSPACE</span></div>
        </div>
        <nav className="cf-navigation" aria-label="C&F navigation">
          {tabs.map((tab) => <button key={tab.key} type="button" className={activeTab === tab.key ? "is-active" : ""} onClick={() => { setActiveTab(tab.key); setSearch(""); setPageError(""); setSuccess(""); }}>{tab.icon}<span className="rmg-nav-emoji">{tab.emoji}</span>{tab.label}</button>)}
        </nav>
        <div className="cf-topbar-actions">
          <span className="cf-user-email">{userEmail}</span>
          <AccountMenu userId={userId} userEmail={userEmail} userName={userName ?? userEmail.split("@")[0]} userRole="c_and_f_agent" onLogout={onLogout} className="cf-account" emailClassName="cf-account-email" buttonClassName="cf-avatar" />
        </div>
      </header>

      <main className="cf-main">
        <div className="cf-breadcrumb">RMGFlow <span>/</span> Export logistics <span>/</span> C&amp;F Agent</div>
        <div className="cf-heading-row">
          <div><span className="cf-eyebrow">CUSTOMS CLEARANCE WORKSPACE</span><h1>{pageTitle[activeTab].title}</h1><p>{pageTitle[activeTab].subtitle}</p></div>
          <button className="cf-refresh" type="button" onClick={() => void loadData(true)} disabled={refreshing}><RefreshCw size={15} className={refreshing ? "cf-spin" : ""} />Refresh</button>
        </div>

        {loadError && <div className="cf-alert cf-alert--warning"><AlertCircle size={17} /><div><strong>Some C&amp;F data could not be loaded.</strong><span>{loadError}</span></div></div>}
        {pageError && <div className="cf-alert cf-alert--error"><AlertCircle size={17} /><span>{pageError}</span><button type="button" onClick={() => setPageError("")} aria-label="Dismiss error"><X size={14} /></button></div>}
        {success && <div className="cf-alert cf-alert--success"><CheckCircle2 size={17} /><span>{success}</span><button type="button" onClick={() => setSuccess("")} aria-label="Dismiss message"><X size={14} /></button></div>}

        {loading ? <div className="cf-loading"><RefreshCw size={18} className="cf-spin" /> Loading C&amp;F workspace…</div> : (
          <>
            {activeTab === "overview" && renderOverview()}
            {activeTab === "cases" && renderCases()}
            {activeTab === "documents" && renderDocuments()}
            {activeTab === "activity" && renderActivity()}
          </>
        )}
        <footer className="cf-footer"><span>RMGFLOW · CUSTOMS &amp; FORWARDING</span><span>Signed in as {userName || userEmail}</span>{lastUpdated && <span>Updated {dateTimeLabel(lastUpdated.toISOString())}</span>}</footer>
      </main>

      {selectedShipment && (
        <div className="cf-modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) closeCaseEditor(); }}>
          <section className="cf-modal" role="dialog" aria-modal="true" aria-labelledby="cf-modal-title">
            <div className="cf-modal-header">
              <div className="cf-modal-heading-copy">
                <span className="cf-eyebrow">CUSTOMS CASE UPDATE</span>
                <h2 id="cf-modal-title">{selectedShipment.order?.po_number ?? "Shipment"}</h2>
                <p>{selectedShipment.buyer?.name ?? "Buyer unavailable"} <span aria-hidden="true">·</span> {selectedShipment.booking_ref || "No freight booking reference"}</p>
              </div>
              <div className="cf-modal-header-actions">
                <StatusPill value={selectedShipment.clearance?.status ?? "documents_pending"} />
                <button className="cf-icon-button" type="button" onClick={closeCaseEditor} aria-label="Close case update"><X size={18} /></button>
              </div>
            </div>

            <div className="cf-authority-notice">
              <div className="cf-authority-notice-icon"><FileCheck2 size={18} /></div>
              <div>
                <strong>Customs Authority – separate responsibility</strong>
                <p>The C&amp;F agent prepares and submits documentation. The Customs Authority records its own query, clearance or hold decision in the separate Authority workspace. This C&amp;F account cannot issue or change that decision.</p>
              </div>
            </div>

            {selectedShipment.clearance && !["documents_pending", "documents_under_review", "declaration_submitted", "customs_query_raised"].includes(selectedShipment.clearance.status) && (
              <div className="cf-authority-notice cf-authority-notice--locked">
                <div className="cf-authority-notice-icon"><ShieldCheck size={18} /></div>
                <div><strong>Documentation updates are temporarily locked</strong><p>The Customs Authority is reviewing this case or has already recorded an outcome. C&amp;F can update the declaration again if the Authority raises a query.</p></div>
              </div>
            )}
            <form className="cf-form cf-case-form" onSubmit={(event) => void saveClearanceCase(event)}>
              <section className="cf-case-section">
                <div className="cf-section-heading">
                  <span className="cf-section-number">01</span>
                  <div><h3>Case progress</h3><p>Track where the declaration currently stands.</p></div>
                </div>
                <label className="cf-field cf-field--full">
                  <span>C&amp;F documentation stage</span>
                  <select value={form.cf_stage} disabled={saving || (!!selectedShipment.clearance && !["documents_pending", "documents_under_review", "declaration_submitted", "customs_query_raised"].includes(selectedShipment.clearance.status))} onChange={(event) => setForm((current) => ({ ...current, cf_stage: event.target.value as CFStage }))}>
                    {CF_STAGE_OPTIONS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
                  </select>
                  <small>The C&amp;F agent controls documentation progress only. Customs Authority outcomes are set in the separate Authority workspace.</small>
                </label>
              </section>

              <section className="cf-case-section">
                <div className="cf-section-heading">
                  <span className="cf-section-number">02</span>
                  <div><h3>Declaration details</h3><p>Enter the submitted declaration and the responsible customs office.</p></div>
                </div>
                <div className="cf-form-grid">
                  <label className="cf-field"><span>Declaration reference</span><input value={form.declaration_reference} disabled={saving || (!!selectedShipment.clearance && !["documents_pending", "documents_under_review", "declaration_submitted", "customs_query_raised"].includes(selectedShipment.clearance.status))} onChange={(event) => setForm((current) => ({ ...current, declaration_reference: event.target.value }))} placeholder="e.g. EXP / declaration number" /></label>
                  <label className="cf-field"><span>Customs office</span><input value={form.customs_office} disabled={saving || (!!selectedShipment.clearance && !["documents_pending", "documents_under_review", "declaration_submitted", "customs_query_raised"].includes(selectedShipment.clearance.status))} onChange={(event) => setForm((current) => ({ ...current, customs_office: event.target.value }))} placeholder="e.g. Chattogram Custom House" /></label>
                </div>
              </section>

              <section className="cf-case-section cf-authority-section">
                <div className="cf-section-heading">
                  <span className="cf-section-number">03</span>
                  <div><h3>Customs Authority outcome</h3><p>Official outcomes are recorded by the separate Customs Authority workspace.</p></div>
                </div>
                <div className="cf-readonly-authority">
                  <div><span>Authority decision</span><strong>{titleCase(selectedShipment.clearance?.authority_decision ?? "pending")}</strong></div>
                  <div><span>Official reference</span><strong>{selectedShipment.clearance?.authority_reference || "Not received"}</strong></div>
                  <div><span>Decision date</span><strong>{dateLabel(selectedShipment.clearance?.authority_decision_date)}</strong></div>
                  {selectedShipment.clearance?.authority_notes && <p>{selectedShipment.clearance.authority_notes}</p>}
                  <small>C&amp;F agents cannot issue, change or override a clearance or hold decision.</small>
                </div>
              </section>

              <section className="cf-case-section cf-notes-section">
                <div className="cf-section-heading">
                  <span className="cf-section-number">04</span>
                  <div><h3>Case notes</h3><p>Keep a concise record for the next person handling this shipment.</p></div>
                </div>
                <label className="cf-field cf-field--full"><span>Notes and communication log</span><textarea rows={4} value={form.notes} disabled={saving || (!!selectedShipment.clearance && !["documents_pending", "documents_under_review", "declaration_submitted", "customs_query_raised"].includes(selectedShipment.clearance.status))} onChange={(event) => setForm((current) => ({ ...current, notes: event.target.value }))} placeholder="Add declaration details, missing documents or a response being prepared for the Customs Authority…" /></label>
              </section>

              <div className="cf-modal-actions">
                <button className="cf-secondary-button" type="button" onClick={closeCaseEditor} disabled={saving}>Cancel</button>
                <button className="cf-primary-button" type="submit" disabled={saving || (!!selectedShipment.clearance && !["documents_pending", "documents_under_review", "declaration_submitted", "customs_query_raised"].includes(selectedShipment.clearance.status))}>{saving ? "Saving update…" : "Save documentation update"}<ArrowUpRight size={15} /></button>
              </div>
            </form>
          </section>
        </div>
      )}
    </div>
  );
}

function Metric({ icon, label, value, note, tone }: { icon: ReactNode; label: string; value: number; note: string; tone: string }) {
  return <div className={`cf-metric cf-metric--${tone}`}><div className="cf-metric-icon">{icon}</div><span>{label}</span><strong>{value.toLocaleString("en-BD")}</strong><small>{note}</small></div>;
}
function PanelHeading({ title, subtitle, action, onAction }: { title: string; subtitle: string; action?: string; onAction?: () => void }) {
  return <div className="cf-panel-heading"><div><h2>{title}</h2><p>{subtitle}</p></div>{action && onAction && <button type="button" onClick={onAction}>{action}<ArrowUpRight size={14} /></button>}</div>;
}
function EmptyState({ icon, title, detail }: { icon: ReactNode; title: string; detail: string }) {
  return <div className="cf-empty"><div>{icon}</div><strong>{title}</strong><span>{detail}</span></div>;
}
function ShipmentTable({ rows, onOpen }: { rows: ShipmentView[]; onOpen: (shipment: ShipmentView) => void }) {
  return <div className="cf-table-wrap"><table className="cf-table"><thead><tr><th>Purchase order</th><th>Buyer</th><th>Transport</th><th>Booking / B/L</th><th>Documents</th><th>Customs status</th><th>Action</th></tr></thead><tbody>
    {rows.map((shipment) => {
      const verified = shipment.docs.filter((doc) => isVerified(doc.status)).length;
      return <tr key={shipment.id}>
        <td><strong className="cf-strong">{shipment.order?.po_number ?? "PO unavailable"}</strong><small className="cf-subcell">{Number(shipment.order?.quantity ?? 0).toLocaleString("en-BD")} pcs</small></td>
        <td>{shipment.buyer?.name ?? "—"}</td>
        <td>{(shipment.transport_mode || "—").toUpperCase()}</td>
        <td>{shipment.booking_ref || shipment.bl_number || "—"}</td>
        <td>{verified}/{shipment.docs.length} verified</td>
        <td><StatusPill value={shipment.clearance?.status ?? "documents_pending"} /></td>
        <td><button className="cf-row-button" type="button" onClick={() => onOpen(shipment)}>{shipment.clearance ? "Update case" : "Open case"}</button></td>
      </tr>;
    })}
    {rows.length === 0 && <tr><td colSpan={7}><EmptyState icon={<Ship size={20} />} title="No shipments available" detail="Shipment records will appear when orders enter the freight workflow." /></td></tr>}
  </tbody></table></div>;
}

export default CFandDashboard;
