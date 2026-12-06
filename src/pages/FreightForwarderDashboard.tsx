import { useCallback, useEffect, useMemo, useState, type FormEvent, type ReactNode } from "react";
import {
  ArrowUpRight, CalendarClock, CheckCircle2, Clock3, FileText,
  PackageCheck, RefreshCw, Search, Ship, Truck, X,
  AlertCircle, ClipboardList, Route, CalendarDays,
  Factory,
} from "lucide-react";
import { supabase } from "../lib/supabase";
import AccountMenu from "../components/AccountMenu";
import "./FreightForwarderDashboard.css";

type Props = { userId: string; userEmail: string; userName?: string; onLogout: () => void };
type TabKey = "overview" | "booking-queue" | "shipments" | "documents" | "milestones";
type TransportMode = "sea" | "air";
type ShipmentStatus = string;
type Shipment = {
  id: string;
  po_id: string;
  status: ShipmentStatus;
  transport_mode: string | null;
  carrier_name: string | null;
  booking_ref: string | null;
  etd: string | null;
  eta: string | null;
  bl_number: string | null;
  created_at?: string;
};
type PurchaseOrder = {
  id: string;
  po_number: string;
  buyer_id: string;
  quantity: number | string;
  ex_factory_date: string;
  status: string;
};
type Buyer = { id: string; name: string; country?: string | null };
type ShipmentDocument = {
  id: string;
  shipment_id: string;
  doc_type: string;
  status: string;
  due_date: string | null;
  file_path: string | null;
};
type FreightEvent = {
  id: string;
  shipment_id: string;
  actor_id: string;
  event_type: string;
  event_at: string;
  location: string | null;
  reference: string | null;
  notes: string | null;
  created_at: string;
};
type BookingForm = {
  transport_mode: TransportMode;
  carrier_name: string;
  booking_ref: string;
  etd: string;
  eta: string;
  bl_number: string;
};
type MilestoneForm = {
  event_type: string;
  event_at: string;
  location: string;
  reference: string;
  notes: string;
};
type ShipmentView = Shipment & { order: PurchaseOrder | null; buyer: Buyer | null; docs: ShipmentDocument[] };

const TABS: Array<{ id: TabKey; label: string; icon: typeof Ship}> = [
  { id: "overview", label: "Overview", icon: Route},
  { id: "booking-queue", label: "Booking queue", icon: ClipboardList},
  { id: "shipments", label: "Shipment tracking", icon: Ship},
  { id: "documents", label: "Documents", icon: FileText},
  { id: "milestones", label: "Milestones", icon: CalendarClock},
];
const MILESTONE_OPTIONS = [
  { value: "cargo_received", label: "Cargo received" },
  { value: "gate_in", label: "Gate-in completed" },
  { value: "departed", label: "Departed from origin" },
  { value: "transshipment", label: "Transshipment" },
  { value: "arrived", label: "Arrived at destination" },
  { value: "delivered", label: "Delivery confirmed" },
];
const DOC_LABELS: Record<string, string> = {
  export_lc: "Export LC / Sales Contract", back_to_back_lc: "Back-to-back LC",
  proforma_invoice: "Proforma Invoice", consumption_report: "Consumption Report",
  ud: "Utilization Declaration (UD)", commercial_invoice: "Commercial Invoice",
  packing_list: "Packing List", aql_report: "Inspection / AQL Report",
  exp_form: "EXP Form", bill_of_export: "Bill of Export",
  certificate_of_origin: "Certificate of Origin", bill_of_lading: "Bill of Lading",
};
const n = (value: number | string | null | undefined) => {
  const result = Number(value ?? 0);
  return Number.isFinite(result) ? result : 0;
};
const dhakaToday = () => new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Dhaka", year: "numeric", month: "2-digit", day: "2-digit",
}).format(new Date());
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
const human = (value: string | null | undefined) => (value || "pending").replaceAll("_", " ").replaceAll("-", " ").replace(/\b\w/g, (c) => c.toUpperCase());
const statusTone = (value: string | null | undefined) => {
  const status = (value || "").toLowerCase();
  if (["booked", "booking_confirmed", "customs_cleared", "loaded", "in_transit", "delivered", "complete", "verified"].includes(status)) return "success";
  if (["cancelled", "on_hold", "held", "failed", "delayed"].includes(status)) return "danger";
  if (["booking_requested", "pending", "customs_clearance", "documents_pending"].includes(status)) return "warning";
  return "neutral";
};
const emptyBooking = (): BookingForm => ({ transport_mode: "sea", carrier_name: "", booking_ref: "", etd: "", eta: "", bl_number: "" });
const emptyMilestone = (): MilestoneForm => ({
  event_type: "cargo_received", event_at: new Date().toISOString().slice(0, 16),
  location: "", reference: "", notes: "",
});
// Keep shipment.status within the values allowed by the shipments_status_check
// constraint. Cargo receipt and gate-in remain detailed events; they do not
// change the high-level shipment status. Arrival enters the customs-clearance stage.
const milestoneShipmentStatus: Record<string, string | null> = {
  cargo_received: null,
  gate_in: null,
  departed: "in_transit",
  transshipment: "in_transit",
  arrived: "customs_clearance",
  delivered: "delivered",
};

function StatusPill({ value }: { value: string | null | undefined }) {
  return <span className={`ff-status ff-status--${statusTone(value)}`}>{human(value)}</span>;
}
function Metric({ icon, label, value, note, tone }: { icon: ReactNode; label: string; value: string; note: string; tone: string }) {
  return <article className="ff-kpi"><div className={`ff-kpi-icon ff-kpi-icon--${tone}`}>{icon}</div><span>{label}</span><strong>{value}</strong><small>{note}</small></article>;
}
function Empty({ title, detail, icon = <Ship size={21} /> }: { title: string; detail: string; icon?: ReactNode }) {
  return <div className="ff-empty"><div>{icon}</div><strong>{title}</strong><span>{detail}</span></div>;
}
function PanelHeading({ title, subtitle, action, onAction }: { title: string; subtitle: string; action?: string; onAction?: () => void }) {
  return <div className="ff-panel-heading"><div><h2>{title}</h2><p>{subtitle}</p></div>{action && onAction && <button type="button" className="ff-link" onClick={onAction}>{action}<ArrowUpRight size={14} /></button>}</div>;
}

export default function FreightForwarderDashboard({ userId, userEmail, userName, onLogout }: Props) {
  const [tab, setTab] = useState<TabKey>("overview");
  const [shipments, setShipments] = useState<Shipment[]>([]);
  const [orders, setOrders] = useState<PurchaseOrder[]>([]);
  const [buyers, setBuyers] = useState<Buyer[]>([]);
  const [documents, setDocuments] = useState<ShipmentDocument[]>([]);
  const [events, setEvents] = useState<FreightEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [pageError, setPageError] = useState("");
  const [success, setSuccess] = useState("");
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [selectedShipment, setSelectedShipment] = useState<ShipmentView | null>(null);
  const [bookingForm, setBookingForm] = useState<BookingForm>(emptyBooking);
  const [milestoneForm, setMilestoneForm] = useState<MilestoneForm>(emptyMilestone);
  const [milestoneShipment, setMilestoneShipment] = useState<ShipmentView | null>(null);
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);

  const loadData = useCallback(async (quiet = false) => {
    if (quiet) setRefreshing(true); else setLoading(true);
    setLoadError("");
    try {
      const [shipmentR, orderR, buyerR, docR, eventR] = await Promise.all([
        supabase.from("shipments")
          .select("id, po_id, status, transport_mode, carrier_name, booking_ref, etd, eta, bl_number, created_at")
          .order("created_at", { ascending: false }).limit(1000),
        supabase.from("purchase_orders")
          .select("id, po_number, buyer_id, quantity, ex_factory_date, status")
          .order("ex_factory_date", { ascending: true }).limit(1000),
        supabase.from("buyers").select("id, name, country").order("name").limit(1000),
        supabase.from("shipment_documents")
          .select("id, shipment_id, doc_type, status, due_date, file_path")
          .order("due_date", { ascending: true }).limit(2000),
        supabase.from("freight_shipment_events")
          .select("id, shipment_id, actor_id, event_type, event_at, location, reference, notes, created_at")
          .order("event_at", { ascending: false }).limit(500),
      ]);
      const errors = [
        shipmentR.error && `Shipments: ${shipmentR.error.message}`,
        orderR.error && `Purchase orders: ${orderR.error.message}`,
        buyerR.error && `Buyers: ${buyerR.error.message}`,
        docR.error && `Shipment documents: ${docR.error.message}`,
        eventR.error && `Freight milestones: ${eventR.error.message}`,
      ].filter(Boolean);
      setShipments((shipmentR.data ?? []) as Shipment[]);
      setOrders((orderR.data ?? []) as PurchaseOrder[]);
      setBuyers((buyerR.data ?? []) as Buyer[]);
      setDocuments((docR.data ?? []) as ShipmentDocument[]);
      setEvents((eventR.data ?? []) as FreightEvent[]);
      if (errors.length) setLoadError(`${errors.join(" · ")} — run supabase/freight_forwarder_setup.sql and confirm this account is active and approved as Freight Forwarder.`);
      setLastUpdated(new Date());
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : "Unable to load the Freight Forwarder workspace.");
    } finally {
      setLoading(false); setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    // Initial read from Supabase; loadData updates state when the request resolves.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void loadData();
  }, [loadData]);
  useEffect(() => {
    const channel = supabase.channel("rmgflow-freight-forwarder-live")
      .on("postgres_changes", { event: "*", schema: "public", table: "shipments" }, () => void loadData(true))
      .on("postgres_changes", { event: "*", schema: "public", table: "purchase_orders" }, () => void loadData(true))
      .on("postgres_changes", { event: "*", schema: "public", table: "freight_shipment_events" }, () => void loadData(true))
      .subscribe();
    return () => { void supabase.removeChannel(channel); };
  }, [loadData]);

  const orderMap = useMemo(() => new Map(orders.map((order) => [order.id, order])), [orders]);
  const buyerMap = useMemo(() => new Map(buyers.map((buyer) => [buyer.id, buyer])), [buyers]);
  const docsByShipment = useMemo(() => {
    const map = new Map<string, ShipmentDocument[]>();
    documents.forEach((doc) => map.set(doc.shipment_id, [...(map.get(doc.shipment_id) ?? []), doc]));
    return map;
  }, [documents]);
  const shipmentViews = useMemo<ShipmentView[]>(() => shipments.map((shipment) => {
    const order = orderMap.get(shipment.po_id) ?? null;
    return {
      ...shipment, order, buyer: order ? buyerMap.get(order.buyer_id) ?? null : null,
      docs: docsByShipment.get(shipment.id) ?? [],
    };
  }), [shipments, orderMap, buyerMap, docsByShipment]);
  const today = dhakaToday();
  const openShipments = shipmentViews.filter((s) => !["delivered", "cancelled"].includes((s.status || "").toLowerCase()));
  const bookingQueue = shipmentViews.filter((s) => {
    const readyOrder = s.order?.status === "ready_for_shipment";
    return readyOrder && (!s.booking_ref || ["booking_requested", "pending"].includes((s.status || "").toLowerCase()));
  });
  const inTransit = shipmentViews.filter((s) => ["loaded", "in_transit"].includes((s.status || "").toLowerCase()));
  const pendingDocs = documents.filter((doc) => !["verified", "complete", "completed"].includes(doc.status.toLowerCase()));

  const filteredShipments = useMemo(() => shipmentViews.filter((s) => {
    const term = search.trim().toLowerCase();
    const matchesTerm = !term || [s.order?.po_number, s.buyer?.name, s.carrier_name, s.booking_ref, s.bl_number, s.status]
      .some((value) => (value ?? "").toLowerCase().includes(term));
    const matchesStatus = statusFilter === "all" || s.status === statusFilter;
    return matchesTerm && matchesStatus;
  }), [shipmentViews, search, statusFilter]);
  const filteredEvents = useMemo(() => events.filter((event) => {
    const shipment = shipmentViews.find((s) => s.id === event.shipment_id);
    const order = shipment?.order;
    const term = search.trim().toLowerCase();
    return !term || [order?.po_number, shipment?.buyer?.name, event.event_type, event.location, event.reference, event.notes]
      .some((value) => (value ?? "").toLowerCase().includes(term));
  }), [events, shipmentViews, search]);

  const openBooking = (shipment: ShipmentView) => {
    setSelectedShipment(shipment);
    setBookingForm({
      transport_mode: shipment.transport_mode === "air" ? "air" : "sea",
      carrier_name: shipment.carrier_name ?? "", booking_ref: shipment.booking_ref ?? "",
      etd: shipment.etd ?? "", eta: shipment.eta ?? "", bl_number: shipment.bl_number ?? "",
    });
    setPageError(""); setSuccess("");
  };
  const openMilestone = (shipment: ShipmentView) => {
    setMilestoneShipment(shipment); setMilestoneForm(emptyMilestone()); setPageError(""); setSuccess("");
  };

  const saveBooking = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!selectedShipment) return;
    if (!bookingForm.carrier_name.trim() || !bookingForm.booking_ref.trim() || !bookingForm.etd || !bookingForm.eta) {
      setPageError("Enter carrier, booking reference, ETD and ETA before saving the booking."); return;
    }
    if (bookingForm.eta < bookingForm.etd) { setPageError("ETA cannot be earlier than ETD."); return; }
    setSaving(true); setPageError(""); setSuccess("");
    const payload = {
      transport_mode: bookingForm.transport_mode,
      carrier_name: bookingForm.carrier_name.trim(), booking_ref: bookingForm.booking_ref.trim(),
      etd: bookingForm.etd, eta: bookingForm.eta,
      // The database check constraint accepts booking_confirmed (not "booked").
      bl_number: bookingForm.bl_number.trim() || null, status: "booking_confirmed",
    };
    const { error } = await supabase.from("shipments").update(payload).eq("id", selectedShipment.id);
    if (error) {
      setPageError(`Booking could not be saved: ${error.message}`); setSaving(false); return;
    }
    const eventResult = await supabase.from("freight_shipment_events").insert({
      shipment_id: selectedShipment.id, actor_id: userId, event_type: "booking_confirmed",
      event_at: new Date().toISOString(), location: null, reference: bookingForm.booking_ref.trim(),
      notes: `${bookingForm.transport_mode.toUpperCase()} booking confirmed with ${bookingForm.carrier_name.trim()}.`,
    });
    setSaving(false); setSelectedShipment(null);
    setSuccess(eventResult.error
      ? `Booking saved. Milestone history could not be written: ${eventResult.error.message}`
      : `Booking ${bookingForm.booking_ref.trim()} saved for ${selectedShipment.order?.po_number ?? "the shipment"}.`);
    await loadData(true);
  };

  const saveMilestone = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!milestoneShipment) return;
    const eventOption = MILESTONE_OPTIONS.find((item) => item.value === milestoneForm.event_type);
    if (!eventOption) return;
    const nextStatus = milestoneShipmentStatus[milestoneForm.event_type];
    if (milestoneForm.event_type === "delivered" && !window.confirm(`Confirm delivery for ${milestoneShipment.order?.po_number ?? "this shipment"}?`)) return;
    setSaving(true); setPageError(""); setSuccess("");
    const { error: eventError } = await supabase.from("freight_shipment_events").insert({
      shipment_id: milestoneShipment.id, actor_id: userId, event_type: milestoneForm.event_type,
      event_at: new Date(milestoneForm.event_at).toISOString(), location: milestoneForm.location.trim() || null,
      reference: milestoneForm.reference.trim() || null, notes: milestoneForm.notes.trim() || null,
    });
    if (eventError) {
      setPageError(`Milestone could not be recorded: ${eventError.message}`); setSaving(false); return;
    }
    let shipmentError: { message: string } | null = null;
    if (nextStatus) {
      const result = await supabase.from("shipments").update({ status: nextStatus }).eq("id", milestoneShipment.id);
      shipmentError = result.error;
    }
    setSaving(false); setMilestoneShipment(null);
    if (shipmentError) {
      setPageError(`Milestone saved, but shipment status could not be updated: ${shipmentError.message}`);
    } else {
      setSuccess(`${eventOption.label} recorded for ${milestoneShipment.order?.po_number ?? "the shipment"}.`);
    }
    await loadData(true);
  };

  const pageTitle: Record<TabKey, { title: string; subtitle: string }> = {
    overview: { title: "Freight overview", subtitle: "Coordinate carrier bookings and track export cargo from factory dispatch to delivery." },
    "booking-queue": { title: "Booking queue", subtitle: "Review shipments awaiting freight booking and enter carrier details." },
    shipments: { title: "Shipment tracking", subtitle: "Monitor transport mode, booking references, departure and arrival dates." },
    documents: { title: "Shipment documents", subtitle: "Track the availability and verification status of documents linked to freight shipments." },
    milestones: { title: "Milestone history", subtitle: "Record and review shipment movement updates and delivery confirmation." },
  };

  const renderOverview = () => (
    <>
      <div className="ff-kpi-grid">
        <Metric icon={<Ship size={18} />} label="Open shipments" value={String(openShipments.length)} note="Not yet delivered" tone="blue" />
        <Metric icon={<ClipboardList size={18} />} label="Awaiting booking" value={String(bookingQueue.length)} note="Ready orders without confirmed bookings" tone="amber" />
        <Metric icon={<Truck size={18} />} label="In transit" value={String(inTransit.length)} note="Cargo departed from origin" tone="green" />
        <Metric icon={<FileText size={18} />} label="Documents pending" value={String(pendingDocs.length)} note="Awaiting document verification" tone="violet" />
      </div>
      <div className="ff-two-col">
        <section className="ff-panel">
          <PanelHeading title="Booking requests" subtitle="Ready-for-shipment orders that need a carrier booking." action="View queue" onAction={() => setTab("booking-queue")} />
          {bookingQueue.length === 0 ? <Empty title="No booking requests" detail="New requests appear when Merchandisers mark orders ready for shipment." icon={<PackageCheck size={22} />} /> : (
            <div className="ff-list">{bookingQueue.slice(0, 6).map((s) => <div className="ff-list-row" key={s.id}>
              <div><strong>{s.order?.po_number ?? "Unknown PO"}</strong><span>{s.buyer?.name ?? "Buyer unavailable"} · {n(s.order?.quantity).toLocaleString()} pcs</span></div>
              <div className="ff-row-actions"><StatusPill value={s.status} /><button className="ff-small-button" type="button" onClick={() => openBooking(s)}>Enter booking</button></div>
            </div>)}</div>
          )}
        </section>
        <section className="ff-panel">
          <PanelHeading title="Upcoming departures" subtitle="Shipments with an ETD scheduled today or later." action="Track shipments" onAction={() => setTab("shipments")} />
          {shipmentViews.filter((s) => s.etd && s.etd.slice(0, 10) >= today && !["delivered", "cancelled"].includes(s.status)).length === 0
            ? <Empty title="No scheduled departures" detail="Add an ETD when confirming a carrier booking." icon={<CalendarDays size={22} />} />
            : <div className="ff-list">{shipmentViews.filter((s) => s.etd && s.etd.slice(0, 10) >= today && !["delivered", "cancelled"].includes(s.status)).sort((a, b) => (a.etd || "").localeCompare(b.etd || "")).slice(0, 6).map((s) => <div className="ff-list-row" key={s.id}>
              <div><strong>{s.order?.po_number ?? "Unknown PO"}</strong><span>{s.carrier_name || "Carrier not assigned"} · ETD {dateLabel(s.etd)}</span></div>
              <StatusPill value={s.status} />
            </div>)}</div>}
        </section>
      </div>
      <section className="ff-panel">
        <PanelHeading title="Recent freight activity" subtitle="Latest carrier bookings and shipment milestones." action="View milestones" onAction={() => setTab("milestones")} />
        {events.length === 0 ? <Empty title="No freight updates yet" detail="Booking confirmations and movement milestones will appear here." icon={<Clock3 size={22} />} /> : (
          <div className="ff-event-list">{events.slice(0, 7).map((event) => {
            const shipment = shipmentViews.find((s) => s.id === event.shipment_id);
            return <div className="ff-event-row" key={event.id}><span className="ff-event-dot" /><div><strong>{human(event.event_type)}</strong><span>{shipment?.order?.po_number ?? "Shipment"} · {event.location || "Location not entered"}</span><small>{dateTimeLabel(event.event_at)}</small></div><StatusPill value={shipment?.status} /></div>;
          })}</div>
        )}
      </section>
    </>
  );

  const renderBookingQueue = () => (
    <section className="ff-panel">
      <PanelHeading title="Shipment booking queue" subtitle="Only orders already marked ready for shipment are shown here." />
      {bookingQueue.length === 0 ? <Empty title="Booking queue is clear" detail="When a Merchandiser marks a PO ready for shipment, it will appear here." icon={<PackageCheck size={22} />} /> : (
        <div className="ff-table-wrap"><table className="ff-table"><thead><tr><th>PO / Buyer</th><th>Quantity</th><th>Ex-factory</th><th>Transport</th><th>Status</th><th>Action</th></tr></thead><tbody>
          {bookingQueue.map((s) => <tr key={s.id}><td><strong>{s.order?.po_number ?? "—"}</strong><small>{s.buyer?.name ?? "—"}</small></td><td>{n(s.order?.quantity).toLocaleString()} pcs</td><td>{dateLabel(s.order?.ex_factory_date)}</td><td>{s.transport_mode ? human(s.transport_mode) : "Not selected"}</td><td><StatusPill value={s.status} /></td><td><button className="ff-small-button" type="button" onClick={() => openBooking(s)}>Manage booking</button></td></tr>)}
        </tbody></table></div>
      )}
    </section>
  );

  const renderShipments = () => (
    <section className="ff-panel">
      <PanelHeading title="All shipments" subtitle="Search and filter transport bookings and shipment progress." />
      <div className="ff-table-tools"><label className="ff-search"><Search size={16} /><input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search PO, buyer, carrier, booking or B/L" /></label>
        <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}><option value="all">All statuses</option>{[...new Set(shipments.map((s) => s.status))].filter(Boolean).sort().map((status) => <option key={status} value={status}>{human(status)}</option>)}</select>
      </div>
      {filteredShipments.length === 0 ? <Empty title="No matching shipments" detail="Try changing the search term or status filter." /> : (
        <div className="ff-table-wrap"><table className="ff-table"><thead><tr><th>PO / Buyer</th><th>Carrier / Mode</th><th>Booking reference</th><th>ETD</th><th>ETA</th><th>Status</th><th>Actions</th></tr></thead><tbody>
          {filteredShipments.map((s) => <tr key={s.id}><td><strong>{s.order?.po_number ?? "—"}</strong><small>{s.buyer?.name ?? "—"}</small></td><td>{s.carrier_name || "—"}<small>{s.transport_mode ? human(s.transport_mode) : "Mode not set"}</small></td><td>{s.booking_ref || "—"}<small>{s.bl_number ? `B/L: ${s.bl_number}` : "B/L pending"}</small></td><td>{dateLabel(s.etd)}</td><td>{dateLabel(s.eta)}</td><td><StatusPill value={s.status} /></td><td><div className="ff-action-group"><button type="button" className="ff-small-button ff-small-button--secondary" onClick={() => openBooking(s)}>Booking</button><button type="button" className="ff-small-button" onClick={() => openMilestone(s)}>Update</button></div></td></tr>)}
        </tbody></table></div>
      )}
    </section>
  );

  const renderDocuments = () => (
    <section className="ff-panel">
      <PanelHeading title="Documents linked to shipments" subtitle="Read the current attachment and verification status. Customs document review remains with the C&F Agent." />
      {documents.length === 0 ? <Empty title="No shipment documents" detail="Documents will appear here when they are attached to shipment records." icon={<FileText size={22} />} /> : (
        <div className="ff-table-wrap"><table className="ff-table"><thead><tr><th>Document</th><th>PO / Buyer</th><th>Due date</th><th>Attachment</th><th>Verification</th></tr></thead><tbody>
          {documents.map((doc) => {
            const shipment = shipmentViews.find((item) => item.id === doc.shipment_id);
            return <tr key={doc.id}><td><strong>{DOC_LABELS[doc.doc_type] ?? human(doc.doc_type)}</strong></td><td>{shipment?.order?.po_number ?? "—"}<small>{shipment?.buyer?.name ?? "Shipment not available"}</small></td><td>{dateLabel(doc.due_date)}</td><td>{doc.file_path ? "Attached" : "Not attached"}</td><td><StatusPill value={doc.status} /></td></tr>;
          })}
        </tbody></table></div>
      )}
    </section>
  );

  const renderMilestones = () => (
    <div className="ff-two-col ff-two-col--wide-left">
      <section className="ff-panel">
        <PanelHeading title="Recent milestone updates" subtitle="Movement updates recorded by the Freight Forwarder." />
        {filteredEvents.length === 0 ? <Empty title="No milestone history" detail="Use Update on a shipment to record its movement." icon={<CalendarClock size={22} />} /> : <div className="ff-event-list">{filteredEvents.map((event) => {
          const shipment = shipmentViews.find((s) => s.id === event.shipment_id);
          return <div className="ff-event-row" key={event.id}><span className="ff-event-dot" /><div><strong>{human(event.event_type)}</strong><span>{shipment?.order?.po_number ?? "Shipment"} · {shipment?.buyer?.name ?? "Buyer unavailable"}</span><small>{dateTimeLabel(event.event_at)} · {event.location || "Location not entered"}{event.reference ? ` · ${event.reference}` : ""}</small>{event.notes && <p>{event.notes}</p>}</div><StatusPill value={shipment?.status} /></div>;
        })}</div>}
      </section>
      <section className="ff-panel">
        <PanelHeading title="Active shipment shortcuts" subtitle="Record the next movement update." />
        {openShipments.length === 0 ? <Empty title="No open shipments" detail="There are no active shipments to update." /> : <div className="ff-list">{openShipments.slice(0, 8).map((s) => <div className="ff-list-row" key={s.id}><div><strong>{s.order?.po_number ?? "Unknown PO"}</strong><span>{s.carrier_name || "Carrier not assigned"} · {human(s.status)}</span></div><button className="ff-small-button" type="button" onClick={() => openMilestone(s)}>Record update</button></div>)}</div>}
      </section>
    </div>
  );

  return (
    <div className="ff-shell">
      <header className="ff-topbar">
        <div className="ff-brand"><div className="ff-brand-icon"><Factory size={20} /></div><div><strong>RMGFLOW</strong><span>FREIGHT FORWARDER</span></div></div>
        <nav className="ff-nav" aria-label="Freight Forwarder navigation">
          {TABS.map(({ id, label, icon: Icon}) => <button key={id} type="button" className={tab === id ? "is-active" : ""} onClick={() => { setTab(id); setPageError(""); setSuccess(""); }}><Icon size={15} /><span className="rmg-nav-emoji"></span>{label}</button>)}
        </nav>
        <div className="ff-account"><AccountMenu userId={userId} userEmail={userEmail} userName={userName?.trim() || userEmail.split("@")[0]} userRole="freight_forwarder" onLogout={onLogout} className="ff-account-menu" emailClassName="ff-account-email" buttonClassName="ff-avatar" /></div>
      </header>
      <main className="ff-main">
        <div className="ff-breadcrumb"><span>RMGFlow</span><b>/</b><span>Freight Forwarder</span><b>/</b><strong>{pageTitle[tab].title}</strong><span className="ff-live"><i /> LIVE WORKSPACE</span></div>
        <div className="ff-heading"><div><span className="ff-eyebrow">FREIGHT & EXPORT LOGISTICS</span><h1>{pageTitle[tab].title}</h1><p>{pageTitle[tab].subtitle}</p></div><button type="button" className="ff-refresh" onClick={() => void loadData(true)} disabled={refreshing}><RefreshCw size={15} className={refreshing ? "ff-spin" : ""} /> Refresh data</button></div>
        {loadError && <div className="ff-notice ff-notice--warning"><AlertCircle size={16} /><span>{loadError}</span></div>}
        {pageError && <div className="ff-notice ff-notice--error"><AlertCircle size={16} /><span>{pageError}</span><button type="button" onClick={() => setPageError("")}><X size={14} /></button></div>}
        {success && <div className="ff-notice ff-notice--success"><CheckCircle2 size={16} /><span>{success}</span><button type="button" onClick={() => setSuccess("")}><X size={14} /></button></div>}
        {lastUpdated && <div className="ff-updated">Last refreshed {dateTimeLabel(lastUpdated.toISOString())}</div>}
        {loading ? <div className="ff-loading"><RefreshCw size={18} className="ff-spin" /> Loading Freight Forwarder workspace...</div> : (
          <>{tab === "overview" ? renderOverview() : tab === "booking-queue" ? renderBookingQueue() : tab === "shipments" ? renderShipments() : tab === "documents" ? renderDocuments() : renderMilestones()}</>
        )}
        <footer className="ff-footer"><span>RMGFLOW · FREIGHT & EXPORT LOGISTICS</span><span>Signed in as {userName?.trim() || userEmail}</span></footer>
      </main>

      {selectedShipment && (
        <div className="ff-modal-backdrop" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget && !saving) setSelectedShipment(null); }}>
          <section className="ff-modal" role="dialog" aria-modal="true" aria-labelledby="ff-booking-title">
            <div className="ff-modal-heading"><div><span className="ff-eyebrow">FREIGHT BOOKING</span><h2 id="ff-booking-title">Manage booking · {selectedShipment.order?.po_number ?? "Shipment"}</h2><p>{selectedShipment.buyer?.name ?? "Buyer not available"} · {n(selectedShipment.order?.quantity).toLocaleString()} pieces</p></div><button className="ff-icon-button" type="button" onClick={() => setSelectedShipment(null)} disabled={saving} aria-label="Close"><X size={18} /></button></div>
            <form className="ff-form" onSubmit={(e) => void saveBooking(e)}>
              <label>TRANSPORT MODE<select value={bookingForm.transport_mode} onChange={(e) => setBookingForm((f) => ({ ...f, transport_mode: e.target.value as TransportMode }))}><option value="sea">Sea freight</option><option value="air">Air freight</option></select></label>
              <div className="ff-form-row"><label>CARRIER NAME<input value={bookingForm.carrier_name} onChange={(e) => setBookingForm((f) => ({ ...f, carrier_name: e.target.value }))} placeholder="e.g. Maersk / DHL Aviation" required /></label><label>BOOKING REFERENCE<input value={bookingForm.booking_ref} onChange={(e) => setBookingForm((f) => ({ ...f, booking_ref: e.target.value }))} placeholder="e.g. BK-2027-001" required /></label></div>
              <div className="ff-form-row"><label>ETD<input type="date" value={bookingForm.etd} onChange={(e) => setBookingForm((f) => ({ ...f, etd: e.target.value }))} required /></label><label>ETA<input type="date" value={bookingForm.eta} onChange={(e) => setBookingForm((f) => ({ ...f, eta: e.target.value }))} required /></label></div>
              <label>BILL OF LADING / AIR WAYBILL<input value={bookingForm.bl_number} onChange={(e) => setBookingForm((f) => ({ ...f, bl_number: e.target.value }))} placeholder="Enter B/L or AWB number when issued" /></label>
              <div className="ff-modal-actions"><button className="ff-secondary-button" type="button" onClick={() => setSelectedShipment(null)} disabled={saving}>Cancel</button><button className="ff-primary-button" type="submit" disabled={saving}>{saving ? "Saving..." : "Save freight booking"}</button></div>
            </form>
          </section>
        </div>
      )}

      {milestoneShipment && (
        <div className="ff-modal-backdrop" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget && !saving) setMilestoneShipment(null); }}>
          <section className="ff-modal" role="dialog" aria-modal="true" aria-labelledby="ff-milestone-title">
            <div className="ff-modal-heading"><div><span className="ff-eyebrow">SHIPMENT MOVEMENT</span><h2 id="ff-milestone-title">Record milestone · {milestoneShipment.order?.po_number ?? "Shipment"}</h2><p>{milestoneShipment.carrier_name || "Carrier not assigned"} · {milestoneShipment.booking_ref || "No booking reference"}</p></div><button className="ff-icon-button" type="button" onClick={() => setMilestoneShipment(null)} disabled={saving} aria-label="Close"><X size={18} /></button></div>
            <form className="ff-form" onSubmit={(e) => void saveMilestone(e)}>
              <label>MILESTONE<select value={milestoneForm.event_type} onChange={(e) => setMilestoneForm((f) => ({ ...f, event_type: e.target.value }))}>{MILESTONE_OPTIONS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}</select></label>
              <div className="ff-form-row"><label>DATE & TIME<input type="datetime-local" value={milestoneForm.event_at} onChange={(e) => setMilestoneForm((f) => ({ ...f, event_at: e.target.value }))} required /></label><label>LOCATION<input value={milestoneForm.location} onChange={(e) => setMilestoneForm((f) => ({ ...f, location: e.target.value }))} placeholder="Port, airport or warehouse" /></label></div>
              <label>REFERENCE (OPTIONAL)<input value={milestoneForm.reference} onChange={(e) => setMilestoneForm((f) => ({ ...f, reference: e.target.value }))} placeholder="Tracking / gate pass reference" /></label>
              <label>NOTES<textarea rows={3} value={milestoneForm.notes} onChange={(e) => setMilestoneForm((f) => ({ ...f, notes: e.target.value }))} placeholder="Add a short movement update" /></label>
              <div className="ff-modal-actions"><button className="ff-secondary-button" type="button" onClick={() => setMilestoneShipment(null)} disabled={saving}>Cancel</button><button className="ff-primary-button" type="submit" disabled={saving}>{saving ? "Saving..." : "Record milestone"}</button></div>
            </form>
          </section>
        </div>
      )}
    </div>
  );
}
