import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
} from "react";
import {
  Camera,
  CheckCircle2,
  ChevronDown,
  LockKeyhole,
  LogOut,
  Mail,
  Moon,
  Phone,
  Settings,
  Sun,
  Upload,
  UserRound,
  X,
} from "lucide-react";

import { supabase } from "../lib/supabase";
import {
  formatShortDhakaDate,
  getDhakaDateKey,
  getRecentDhakaDateKeys,
  type ProductionRecord,
} from "../lib/production";
import Production from "./Production";
import "./Dashboard.css";
import "./Dashboard.css";

type DashboardPage =
  | "overview"
  | "production"
  | "quality"
  | "workforce"
  | "shipments"
  | "export"
  | "inventory"
  | "downtime";

type DashboardProps = {
  userEmail: string;
  userRole: string;
  onLogout: () => void;
  /** Optional: when provided by App.tsx, avoids an extra auth lookup. */
  userId?: string;
  userName?: string;
};

type OpenMenu = "control" | "logistics" | "profile" | null;
type ProfileModal = "account" | "settings" | null;
type ThemeMode = "dark" | "light";

type ProfileSettings = {
  full_name: string | null;
  phone_number: string | null;
  avatar_url: string | null;
};

type NavigationItem = {
  id: DashboardPage;
  label: string;
  emoji: string;
};

const controlItems: NavigationItem[] = [
  { id: "overview", label: "Overview", emoji: "📊" },
  { id: "production", label: "Production", emoji: "🏭" },
  { id: "quality", label: "Quality", emoji: "✅" },
  { id: "workforce", label: "Workforce", emoji: "👥" },
];

const logisticsItems: NavigationItem[] = [
  { id: "shipments", label: "Shipments", emoji: "🚢" },
  { id: "export", label: "C&F / Export", emoji: "🛃" },
  { id: "inventory", label: "Inventory", emoji: "📦" },
  { id: "downtime", label: "Downtime", emoji: "⏱️" },
];

function getInitialTheme(): ThemeMode {
  if (typeof window === "undefined") return "dark";

  try {
    return window.localStorage.getItem("rmgflow-theme") === "light"
      ? "light"
      : "dark";
  } catch {
    return "dark";
  }
}

function formatRole(role: string): string {
  return role
    .split("_")
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

function Dashboard({
  userEmail,
  userRole,
  onLogout,
  userId,
  userName,
}: DashboardProps) {
  const [activePage, setActivePage] = useState<DashboardPage>("overview");
  const [openMenu, setOpenMenu] = useState<OpenMenu>(null);
  const [activeModal, setActiveModal] = useState<ProfileModal>(null);
  const [theme, setTheme] = useState<ThemeMode>(getInitialTheme);

  const [records, setRecords] = useState<ProductionRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  // The signed-in user's ID is read from App.tsx when available, or from Supabase.
  const [resolvedUserId, setResolvedUserId] = useState(userId ?? "");
  const [profile, setProfile] = useState<ProfileSettings>({
    full_name: userName ?? null,
    phone_number: null,
    avatar_url: null,
  });
  const [profileLoading, setProfileLoading] = useState(false);
  const [profileSaving, setProfileSaving] = useState(false);
  const [emailSaving, setEmailSaving] = useState(false);
  const [passwordSaving, setPasswordSaving] = useState(false);
  const [settingsError, setSettingsError] = useState("");
  const [settingsMessage, setSettingsMessage] = useState("");

  const [fullName, setFullName] = useState(userName ?? "");
  const [phoneNumber, setPhoneNumber] = useState("");
  const [avatarFile, setAvatarFile] = useState<File | null>(null);
  const [newEmail, setNewEmail] = useState(userEmail);
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");

  const headerProfileRef = useRef<HTMLDivElement | null>(null);
  const avatarInputRef = useRef<HTMLInputElement | null>(null);

  const avatarPreview = useMemo(() => {
    if (avatarFile) return URL.createObjectURL(avatarFile);
    return profile.avatar_url;
  }, [avatarFile, profile.avatar_url]);

  // Apply the theme globally so other RMGFlow pages can use the same setting.
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    document.body.dataset.theme = theme;
    document.documentElement.style.colorScheme = theme;

    try {
      window.localStorage.setItem("rmgflow-theme", theme);
    } catch {
      // The current page still changes theme if local storage is unavailable.
    }
  }, [theme]);

  // Release temporary browser URLs used for avatar previews.
  useEffect(() => {
    return () => {
      if (avatarPreview?.startsWith("blob:")) {
        URL.revokeObjectURL(avatarPreview);
      }
    };
  }, [avatarPreview]);

  // Resolve the authenticated user's ID if the parent did not pass it.
  useEffect(() => {
    let cancelled = false;

    if (userId) {
      setResolvedUserId(userId);
      return;
    }

    const loadAuthUser = async () => {
      const { data, error: authError } = await supabase.auth.getUser();
      if (cancelled) return;

      if (authError) {
        console.error("Could not identify the signed-in user:", authError);
        setSettingsError(authError.message);
        return;
      }

      setResolvedUserId(data.user?.id ?? "");
    };

    void loadAuthUser();
    return () => {
      cancelled = true;
    };
  }, [userId]);

  // Keep the displayed name and email aligned with App.tsx props.
  useEffect(() => {
    if (userName) {
      setFullName(userName);
      setProfile((current) => ({ ...current, full_name: userName }));
    }
  }, [userName]);

  useEffect(() => {
    setNewEmail(userEmail);
  }, [userEmail]);

  // Load profile details once the authenticated user is known.
  const loadProfile = useCallback(async () => {
    if (!resolvedUserId) return;

    setProfileLoading(true);
    const { data, error: profileError } = await supabase
      .from("profiles")
      .select("full_name, phone_number, avatar_url")
      .eq("id", resolvedUserId)
      .maybeSingle();

    if (profileError) {
      console.error("Profile settings could not be loaded:", profileError);
      setSettingsError(
        `Could not load profile details: ${profileError.message}`
      );
    } else if (data) {
      const nextProfile = data as ProfileSettings;
      setProfile(nextProfile);
      setFullName(nextProfile.full_name ?? userName ?? "");
      setPhoneNumber(nextProfile.phone_number ?? "");
    }

    setProfileLoading(false);
  }, [resolvedUserId, userName]);

  useEffect(() => {
    if (resolvedUserId) void loadProfile();
  }, [resolvedUserId, loadProfile]);

  // Close menus/dialogs with Escape and close dropdowns when clicking outside.
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpenMenu(null);
        setActiveModal(null);
      }
    };

    const handlePointerDown = (event: PointerEvent) => {
      if (
        headerProfileRef.current &&
        !headerProfileRef.current.contains(event.target as Node)
      ) {
        setOpenMenu(null);
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    document.addEventListener("pointerdown", handlePointerDown);

    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      document.removeEventListener("pointerdown", handlePointerDown);
    };
  }, []);

  // Navigate to a page and close the dropdown.
  const selectPage = (page: DashboardPage) => {
    setActivePage(page);
    setOpenMenu(null);
  };

  // Fetch Supabase production data.
  const fetchDashboardData = useCallback(async () => {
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
    } catch (fetchError) {
      console.error("Dashboard data error:", fetchError);
      setError(
        fetchError instanceof Error
          ? fetchError.message
          : "Unable to load production records."
      );
      setRecords([]);
    } finally {
      setLoading(false);
    }
  }, []);

  // Initial fetch and realtime refresh.
  useEffect(() => {
    void fetchDashboardData();

    const channel = supabase
      .channel("rmgflow-dashboard-production")
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "production_records",
        },
        () => void fetchDashboardData()
      )
      .subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [fetchDashboardData]);

  // Bangladesh date and daily production metrics.
  const today = getDhakaDateKey();

  const todayRecords = useMemo(
    () => records.filter((record) => record.production_date === today),
    [records, today]
  );

  const todayTarget = todayRecords.reduce(
    (total, record) => total + Number(record.target_quantity || 0),
    0
  );
  const todayOutput = todayRecords.reduce(
    (total, record) => total + Number(record.actual_quantity || 0),
    0
  );

  const targetAchievement =
    todayTarget > 0
      ? `${((todayOutput / todayTarget) * 100).toFixed(1)}%`
      : "—";

  const activeLines = new Set(
    todayRecords
      .filter((record) => ["RUNNING", "WARNING"].includes(record.status))
      .map((record) => record.line)
  ).size;

  // Seven-day production chart.
  const dailyData = useMemo(
    () =>
      getRecentDhakaDateKeys(7).map((date) => {
        const dayRecords = records.filter(
          (record) => record.production_date === date
        );

        return {
          date,
          actual: dayRecords.reduce(
            (total, record) => total + Number(record.actual_quantity || 0),
            0
          ),
        };
      }),
    [records]
  );

  const maxDailyOutput = Math.max(
    1,
    ...dailyData.map((item) => item.actual)
  );

  // Group production records by purchase order.
  const orders = useMemo(() => {
    const grouped = new Map<
      string,
      {
        po: string;
        style: string;
        line: string;
        target: number;
        actual: number;
      }
    >();

    records.forEach((record) => {
      if (!record.po_number) return;

      const existing = grouped.get(record.po_number);
      if (existing) {
        existing.target += Number(record.target_quantity || 0);
        existing.actual += Number(record.actual_quantity || 0);
      } else {
        grouped.set(record.po_number, {
          po: record.po_number,
          style: record.style || "—",
          line: record.line,
          target: Number(record.target_quantity || 0),
          actual: Number(record.actual_quantity || 0),
        });
      }
    });

    return Array.from(grouped.values())
      .map((order) => ({
        ...order,
        progress:
          order.target > 0
            ? Math.min(100, Math.round((order.actual / order.target) * 100))
            : 0,
      }))
      .sort((a, b) => a.po.localeCompare(b.po))
      .slice(0, 5);
  }, [records]);

  const chooseAvatar = (event: ChangeEvent<HTMLInputElement>) => {
    const selectedFile = event.currentTarget.files?.[0] ?? null;
    event.currentTarget.value = "";
    if (!selectedFile) return;

    const allowedTypes = ["image/jpeg", "image/png", "image/webp", "image/gif"];
    if (!allowedTypes.includes(selectedFile.type)) {
      setSettingsError("Choose a JPG, PNG, WebP or GIF image.");
      return;
    }
    if (selectedFile.size > 5 * 1024 * 1024) {
      setSettingsError("The profile picture must be 5 MB or smaller.");
      return;
    }

    setSettingsError("");
    setSettingsMessage("");
    setAvatarFile(selectedFile);
  };

  const handleSaveProfile = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSettingsError("");
    setSettingsMessage("");

    if (!resolvedUserId) {
      setSettingsError("Your signed-in account could not be identified. Please sign in again.");
      return;
    }
    if (!fullName.trim()) {
      setSettingsError("Please enter your full name.");
      return;
    }

    setProfileSaving(true);

    try {
      let nextAvatarUrl = profile.avatar_url;

      if (avatarFile) {
        const fileExtension = avatarFile.name.split(".").pop()?.toLowerCase() || "jpg";
        const safeExtension = /^[a-z0-9]+$/.test(fileExtension)
          ? fileExtension
          : "jpg";
        const objectPath = `${resolvedUserId}/${Date.now()}.${safeExtension}`;

        const { error: uploadError } = await supabase.storage
          .from("profile-avatars")
          .upload(objectPath, avatarFile, {
            cacheControl: "3600",
            contentType: avatarFile.type,
            upsert: true,
          });

        if (uploadError) throw uploadError;

        const { data: publicUrlData } = supabase.storage
          .from("profile-avatars")
          .getPublicUrl(objectPath);
        nextAvatarUrl = publicUrlData.publicUrl;
      }

      const { error: updateError } = await supabase.rpc(
        "update_own_profile_settings",
        {
          p_full_name: fullName.trim(),
          p_phone_number: phoneNumber.trim() || null,
          p_avatar_url: nextAvatarUrl,
        }
      );

      if (updateError) throw updateError;

      setProfile({
        full_name: fullName.trim(),
        phone_number: phoneNumber.trim() || null,
        avatar_url: nextAvatarUrl,
      });
      setAvatarFile(null);
      setSettingsMessage("Your profile has been updated successfully.");
    } catch (saveError) {
      console.error("Profile update error:", saveError);
      setSettingsError(
        saveError instanceof Error
          ? saveError.message
          : "Unable to save your profile. Please try again."
      );
    } finally {
      setProfileSaving(false);
    }
  };

  const handleChangeEmail = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSettingsError("");
    setSettingsMessage("");

    const cleanEmail = newEmail.trim().toLowerCase();
    if (!cleanEmail) {
      setSettingsError("Enter the new email address.");
      return;
    }
    if (cleanEmail === userEmail.trim().toLowerCase()) {
      setSettingsError("The new email address is the same as your current email.");
      return;
    }

    setEmailSaving(true);
    try {
      const { error: emailError } = await supabase.auth.updateUser(
        { email: cleanEmail },
        { emailRedirectTo: window.location.origin }
      );

      if (emailError) throw emailError;
      setSettingsMessage(
        "A confirmation link has been requested. Check your email and complete the confirmation before signing in with the new address."
      );
    } catch (emailError) {
      setSettingsError(
        emailError instanceof Error
          ? emailError.message
          : "Unable to request the email change."
      );
    } finally {
      setEmailSaving(false);
    }
  };

  const handleChangePassword = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSettingsError("");
    setSettingsMessage("");

    if (newPassword.length < 6) {
      setSettingsError("Your new password must contain at least 6 characters.");
      return;
    }
    if (newPassword !== confirmPassword) {
      setSettingsError("The new passwords do not match.");
      return;
    }

    setPasswordSaving(true);
    try {
      const { error: passwordError } = await supabase.auth.updateUser({
        password: newPassword,
      });
      if (passwordError) throw passwordError;

      setNewPassword("");
      setConfirmPassword("");
      setSettingsMessage("Your password has been updated successfully.");
    } catch (passwordError) {
      setSettingsError(
        passwordError instanceof Error
          ? passwordError.message
          : "Unable to update your password."
      );
    } finally {
      setPasswordSaving(false);
    }
  };

  const openAccountModal = (modal: ProfileModal) => {
    setOpenMenu(null);
    setSettingsError("");
    setSettingsMessage("");
    setActiveModal(modal);

    if (modal === "settings") {
      setAvatarFile(null);
      setFullName(profile.full_name ?? userName ?? "");
      setPhoneNumber(profile.phone_number ?? "");
      setNewEmail(userEmail);
      void loadProfile();
    }
  };

  const displayName =
    profile.full_name?.trim() ||
    userName?.trim() ||
    userEmail.split("@")[0] ||
    "RMGFlow user";

  const renderPlaceholder = (label: string) => (
    <section className="dashboard-card module-placeholder">
      <span className="section-code">// MODULE NOT CONNECTED YET</span>
      <h2>{label}</h2>
      <p>
        The {label.toLowerCase()} module is planned for a future RMGFlow
        development increment. Its database functionality has not been
        implemented yet.
      </p>
      <button
        type="button"
        className="refresh-button"
        onClick={() => selectPage("overview")}
      >
        BACK TO OVERVIEW
      </button>
    </section>
  );

  const isControlActive = controlItems.some(
    (item) => item.id === activePage
  );
  const isLogisticsActive = logisticsItems.some(
    (item) => item.id === activePage
  );

  return (
    <div className="dashboard-page">
      <header className="dashboard-topbar">
        <div className="dashboard-brand">
          <span className="dashboard-brand-dot" />
          <div>
            <strong>RMGFLOW</strong>
            <span>PRODUCTION &amp; EXPORT CONTROL</span>
          </div>
        </div>

        <div className="header-profile" ref={headerProfileRef}>
          <nav className="top-navigation" aria-label="Main navigation">
            <div className="top-nav-item">
              <button
                type="button"
                className={`top-nav-button ${isControlActive ? "active" : ""} ${openMenu === "control" ? "menu-open" : ""}`}
                onClick={() =>
                  setOpenMenu((current) =>
                    current === "control" ? null : "control"
                  )
                }
                aria-expanded={openMenu === "control"}
                aria-haspopup="true"
              >
                🧭 CONTROL
                <ChevronDown size={15} />
              </button>

              {openMenu === "control" && (
                <div className="top-dropdown">
                  <span className="dropdown-heading">CONTROL CENTER</span>
                  {controlItems.map((item) => (
                    <button
                      type="button"
                      key={item.id}
                      className={
                        activePage === item.id
                          ? "dropdown-option selected"
                          : "dropdown-option"
                      }
                      onClick={() => selectPage(item.id)}
                    >
                      <span className="rmg-nav-emoji">{item.emoji}</span>{item.label}
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className="top-nav-item">
              <button
                type="button"
                className={`top-nav-button ${isLogisticsActive ? "active" : ""} ${openMenu === "logistics" ? "menu-open" : ""}`}
                onClick={() =>
                  setOpenMenu((current) =>
                    current === "logistics" ? null : "logistics"
                  )
                }
                aria-expanded={openMenu === "logistics"}
                aria-haspopup="true"
              >
                🚚 LOGISTICS
                <ChevronDown size={15} />
              </button>

              {openMenu === "logistics" && (
                <div className="top-dropdown">
                  <span className="dropdown-heading">LOGISTICS CENTER</span>
                  {logisticsItems.map((item) => (
                    <button
                      type="button"
                      key={item.id}
                      className={
                        activePage === item.id
                          ? "dropdown-option selected"
                          : "dropdown-option"
                      }
                      onClick={() => selectPage(item.id)}
                    >
                      <span className="rmg-nav-emoji">{item.emoji}</span>{item.label}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </nav>

          <span className="header-user-email" title={userEmail}>
            {userEmail}
          </span>

          <div className="profile-menu-container">
            <button
              type="button"
              className={`profile-icon-button ${openMenu === "profile" ? "menu-open" : ""}`}
              aria-label="Open account menu"
              aria-expanded={openMenu === "profile"}
              aria-haspopup="true"
              onClick={() =>
                setOpenMenu((current) =>
                  current === "profile" ? null : "profile"
                )
              }
            >
              {profile.avatar_url ? (
                <img src={profile.avatar_url} alt="Profile" />
              ) : (
                <UserRound size={20} />
              )}
              <ChevronDown size={12} className="profile-trigger-chevron" />
            </button>

            {openMenu === "profile" && (
              <div className="profile-dropdown" role="menu">
                <div className="profile-dropdown-header">
                  <strong>{displayName}</strong>
                  <span>{formatRole(userRole)}</span>
                  <small>{userEmail}</small>
                </div>

                <button
                  type="button"
                  className="theme-toggle"
                  role="menuitem"
                  onClick={() =>
                    setTheme((current) =>
                      current === "dark" ? "light" : "dark"
                    )
                  }
                >
                  {theme === "dark" ? <Sun size={16} /> : <Moon size={16} />}
                  <span>
                    {theme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
                  </span>
                  <span
                    className={`rmg-theme-switch ${theme === "light" ? "is-light" : ""}`}
                    aria-hidden="true"
                  >
                    <i />
                  </span>
                </button>

                <div className="profile-dropdown-divider" />

                <button
                  type="button"
                  role="menuitem"
                  onClick={() => openAccountModal("account")}
                >
                  <UserRound size={16} />
                  ACCOUNT
                </button>

                <button
                  type="button"
                  role="menuitem"
                  onClick={() => openAccountModal("settings")}
                >
                  <Settings size={16} />
                  SETTINGS
                </button>

                <div className="profile-dropdown-divider" />

                <button
                  type="button"
                  role="menuitem"
                  className="profile-signout"
                  onClick={() => {
                    setOpenMenu(null);
                    onLogout();
                  }}
                >
                  <LogOut size={16} />
                  SIGN OUT
                </button>
              </div>
            )}
          </div>
        </div>
      </header>

      <main className="dashboard-content">
        {activePage === "production" ? (
          <Production />
        ) : activePage !== "overview" ? (
          renderPlaceholder(
            [...controlItems, ...logisticsItems].find(
              (item) => item.id === activePage
            )?.label ?? "Module"
          )
        ) : (
          <>
            <div className="page-heading">
              <div>
                <h1>Operations Control Center</h1>
                <p>
                  Production overview based on saved production records.
                </p>
              </div>

              <div className="dashboard-heading-actions">
                <span className="live-indicator">
                  <span />
                  {error ? "CONNECTION ERROR" : "DATABASE DATA"}
                </span>
                <button
                  type="button"
                  className="refresh-button"
                  onClick={() => void fetchDashboardData()}
                  disabled={loading}
                >
                  {loading ? "LOADING..." : "REFRESH"}
                </button>
              </div>
            </div>

            {error && (
              <div className="dashboard-error" role="alert">
                Supabase error: {error}
              </div>
            )}

            <section className="kpi-grid">
              <div className="kpi-card">
                <span className="kpi-label">TODAY&apos;S TARGET ACHIEVEMENT</span>
                <strong>{loading ? "…" : targetAchievement}</strong>
                <small>Actual output ÷ target</small>
              </div>

              <div className="kpi-card">
                <span className="kpi-label">DHU</span>
                <strong>—</strong>
                <small>Requires QC defect records</small>
              </div>

              <div className="kpi-card">
                <span className="kpi-label">OTIF</span>
                <strong>—</strong>
                <small>Requires shipment records</small>
              </div>

              <div className="kpi-card">
                <span className="kpi-label">ACTIVE LINES TODAY</span>
                <strong>
                  {loading ? "…" : String(activeLines).padStart(2, "0")}
                </strong>
                <small>{todayRecords.length} production records today</small>
              </div>
            </section>

            <section className="dashboard-grid">
              <div className="dashboard-card production-card">
                <div className="card-header">
                  <h2>Daily Output · Last 7 Days</h2>
                  <span className="card-status">SUPABASE</span>
                </div>

                <div className="chart-placeholder">
                  {loading ? (
                    <p className="dashboard-empty">
                      Loading production data...
                    </p>
                  ) : (
                    <div className="chart-bars">
                      {dailyData.map((item) => (
                        <span
                          key={item.date}
                          title={`${item.date}: ${item.actual.toLocaleString()} pieces`}
                          style={{
                            height:
                              item.actual > 0
                                ? `${Math.max(4, (item.actual / maxDailyOutput) * 100)}%`
                                : "0%",
                          }}
                        />
                      ))}
                    </div>
                  )}

                  <div className="chart-labels">
                    {dailyData.map((item) => (
                      <span key={item.date}>
                        {formatShortDhakaDate(item.date)}
                      </span>
                    ))}
                  </div>
                </div>
              </div>

              <div className="dashboard-card">
                <div className="card-header">
                  <h2>Production Status by PO</h2>
                  <span>{orders.length} ORDERS</span>
                </div>

                {loading ? (
                  <p className="dashboard-empty">
                    Loading purchase orders...
                  </p>
                ) : orders.length === 0 ? (
                  <p className="dashboard-empty">
                    No PO data yet. Add a PO number to a production record.
                  </p>
                ) : (
                  <div className="order-list">
                    {orders.map((order) => (
                      <div className="order-row" key={order.po}>
                        <div>
                          <strong>{order.po}</strong>
                          <span>
                            {order.style} / {order.line}
                          </span>
                        </div>
                        <div
                          className="progress"
                          title={`${order.actual} of ${order.target} pieces`}
                        >
                          <span style={{ width: `${order.progress}%` }} />
                        </div>
                        <strong>{order.progress}%</strong>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </section>

            <section className="dashboard-card export-card module-placeholder">
              <div className="card-header">
                <h2>Production → Shipment</h2>
                <span>INCREMENT 3C</span>
              </div>
              <p>
                Shipment counts and export status will appear here after the
                shipments and shipment_documents tables are implemented.
              </p>
            </section>
          </>
        )}
      </main>

      {/* ACCOUNT AND SETTINGS DIALOGS */}
      {activeModal && (
        <div
          className="rmg-settings-overlay"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setActiveModal(null);
          }}
        >
          <section
            className="rmg-settings-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="rmg-settings-title"
          >
            <header className="rmg-settings-header">
              <div>
                <span className="rmg-settings-eyebrow">RMGFLOW ACCOUNT</span>
                <h2 id="rmg-settings-title">
                  {activeModal === "account" ? "Account" : "Settings"}
                </h2>
                <p>Manage your profile and sign-in information.</p>
              </div>
              <button
                type="button"
                className="rmg-settings-close"
                aria-label="Close settings"
                onClick={() => setActiveModal(null)}
              >
                <X size={19} />
              </button>
            </header>

            {activeModal === "account" ? (
              <div className="rmg-settings-body">
                <section className="rmg-settings-section rmg-account-details">
                  <div className="rmg-avatar-preview rmg-account-avatar">
                    {profile.avatar_url ? (
                      <img src={profile.avatar_url} alt="Profile" />
                    ) : (
                      <UserRound size={30} />
                    )}
                  </div>
                  <h3>{displayName}</h3>
                  <p>{userEmail}</p>
                  <span>{formatRole(userRole)}</span>
                </section>
              </div>
            ) : (
              <div className="rmg-settings-body">
                {profileLoading ? (
                  <div className="rmg-settings-loading">
                    Loading account details…
                  </div>
                ) : (
                  <>
                    <section className="rmg-settings-section">
                      <div className="rmg-settings-section-heading">
                        <div>
                          <h3>Personal information</h3>
                          <p>
                            Change your display name, profile photo and phone
                            number.
                          </p>
                        </div>
                      </div>

                      <form
                        onSubmit={handleSaveProfile}
                        className="rmg-settings-form"
                      >
                        <div className="rmg-avatar-editor">
                          <div className="rmg-avatar-preview">
                            {avatarPreview ? (
                              <img src={avatarPreview} alt="Profile preview" />
                            ) : (
                              <UserRound size={30} />
                            )}
                          </div>
                          <div className="rmg-avatar-upload-copy">
                            <strong>Profile picture</strong>
                            <span>JPG, PNG, WebP or GIF · up to 5 MB</span>
                            <input
                              ref={avatarInputRef}
                              type="file"
                              accept="image/jpeg,image/png,image/webp,image/gif"
                              onChange={chooseAvatar}
                              hidden
                            />
                            <button
                              type="button"
                              className="rmg-secondary-button"
                              onClick={() => avatarInputRef.current?.click()}
                            >
                              <Camera size={15} />
                              {avatarFile ? "Choose another" : "Upload photo"}
                            </button>
                          </div>
                        </div>

                        <label className="rmg-settings-field">
                          <span>Full name</span>
                          <div className="rmg-settings-input-wrap">
                            <UserRound size={16} />
                            <input
                              value={fullName}
                              onChange={(event) => setFullName(event.target.value)}
                              placeholder="Enter your full name"
                              autoComplete="name"
                              required
                            />
                          </div>
                        </label>

                        <label className="rmg-settings-field">
                          <span>Phone number</span>
                          <div className="rmg-settings-input-wrap">
                            <Phone size={16} />
                            <input
                              value={phoneNumber}
                              onChange={(event) => setPhoneNumber(event.target.value)}
                              placeholder="Enter your phone number"
                              autoComplete="tel"
                            />
                          </div>
                        </label>

                        <button
                          className="rmg-primary-button"
                          type="submit"
                          disabled={profileSaving || !resolvedUserId}
                        >
                          {profileSaving ? "Saving profile…" : "Save profile"}
                          <Upload size={15} />
                        </button>
                      </form>
                    </section>

                    <section className="rmg-settings-section">
                      <div className="rmg-settings-section-heading">
                        <div>
                          <h3>Email address</h3>
                          <p>
                            Supabase may ask you to confirm the new email before
                            it becomes active.
                          </p>
                        </div>
                      </div>
                      <form
                        onSubmit={handleChangeEmail}
                        className="rmg-settings-form"
                      >
                        <label className="rmg-settings-field">
                          <span>Current email</span>
                          <div className="rmg-settings-input-wrap is-readonly">
                            <Mail size={16} />
                            <input value={userEmail} readOnly />
                          </div>
                        </label>
                        <label className="rmg-settings-field">
                          <span>New email address</span>
                          <div className="rmg-settings-input-wrap">
                            <Mail size={16} />
                            <input
                              type="email"
                              value={newEmail}
                              onChange={(event) => setNewEmail(event.target.value)}
                              placeholder="name@company.com"
                              autoComplete="email"
                              required
                            />
                          </div>
                        </label>
                        <button
                          className="rmg-secondary-button"
                          type="submit"
                          disabled={emailSaving}
                        >
                          {emailSaving ? "Requesting change…" : "Update email"}
                        </button>
                      </form>
                    </section>

                    <section className="rmg-settings-section">
                      <div className="rmg-settings-section-heading">
                        <div>
                          <h3>Password</h3>
                          <p>Choose a new password for your account.</p>
                        </div>
                      </div>
                      <form
                        onSubmit={handleChangePassword}
                        className="rmg-settings-form"
                      >
                        <label className="rmg-settings-field">
                          <span>New password</span>
                          <div className="rmg-settings-input-wrap">
                            <LockKeyhole size={16} />
                            <input
                              type="password"
                              value={newPassword}
                              onChange={(event) => setNewPassword(event.target.value)}
                              placeholder="At least 6 characters"
                              autoComplete="new-password"
                              minLength={6}
                              required
                            />
                          </div>
                        </label>
                        <label className="rmg-settings-field">
                          <span>Confirm new password</span>
                          <div className="rmg-settings-input-wrap">
                            <LockKeyhole size={16} />
                            <input
                              type="password"
                              value={confirmPassword}
                              onChange={(event) => setConfirmPassword(event.target.value)}
                              placeholder="Re-enter your new password"
                              autoComplete="new-password"
                              minLength={6}
                              required
                            />
                          </div>
                        </label>
                        <button
                          className="rmg-secondary-button"
                          type="submit"
                          disabled={passwordSaving}
                        >
                          {passwordSaving ? "Updating password…" : "Update password"}
                        </button>
                      </form>
                    </section>
                  </>
                )}

                {settingsError && (
                  <div className="rmg-settings-message is-error" role="alert">
                    {settingsError}
                  </div>
                )}
                {settingsMessage && (
                  <div className="rmg-settings-message is-success" role="status">
                    <CheckCircle2 size={16} />
                    {settingsMessage}
                  </div>
                )}
              </div>
            )}

            <footer className="rmg-settings-footer">
              <span>Signed in as {userEmail}</span>
              <button
                type="button"
                className="rmg-secondary-button"
                onClick={() => setActiveModal(null)}
              >
                Close
              </button>
            </footer>
          </section>
        </div>
      )}
    </div>
  );
}

export default Dashboard;
