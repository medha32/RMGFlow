import {
  useEffect,
  useState,
  type FormEvent,
} from "react";
import {
  Activity,
  ArrowRight,
  Building2,
  CheckCircle2,
  Eye,
  EyeOff,
  Factory,
  LockKeyhole,
  Mail,
  Package,
  ScanLine,
  ShieldCheck,
  Truck,
  UserRound,
  Users,
} from "lucide-react";
import type { Session } from "@supabase/supabase-js";

import { supabase } from "./lib/supabase";
import Dashboard from "./pages/Dashboard";
import MerchandiserDashboard from "./pages/MerchandiserDashboard";
import AdminDashboard from "./pages/AdminDashboard";
import SupervisorDashboard from "./pages/SupervisorDashboard";
import "./App.css";

/**
 * Roles that can be requested during public registration.
 * Admin accounts must be created/approved separately by an authorized admin.
 */
type AppRole =
  | "admin"
  | "production_manager"
  | "supervisor"
  | "qc_inspector"
  | "merchandiser"
  | "hr"
  | "operator"
  | "freight_forwarder"
  | "c_and_f_agent";

type Profile = {
  id: string;
  full_name: string | null;
  requested_role: string | null;
  role: string;
  is_active: boolean;
  approval_status: string;
};

const ROLE_OPTIONS: Array<{ value: Exclude<AppRole, "admin">; label: string }> = [
  { value: "merchandiser", label: "Merchandiser" },
  { value: "production_manager", label: "Production Manager" },
  { value: "supervisor", label: "Supervisor" },
  { value: "qc_inspector", label: "QC Inspector" },
  { value: "hr", label: "HR / Payroll" },
  { value: "operator", label: "Operator / Worker" },
  { value: "freight_forwarder", label: "Freight Forwarder" },
  { value: "c_and_f_agent", label: "C&F Agent" },
];

const ROLE_LABELS: Record<AppRole, string> = {
  admin: "Administrator",
  production_manager: "Production Manager",
  supervisor: "Supervisor",
  qc_inspector: "QC Inspector",
  merchandiser: "Merchandiser",
  hr: "HR / Payroll",
  operator: "Operator / Worker",
  freight_forwarder: "Freight Forwarder",
  c_and_f_agent: "C&F Agent",
};

const FLOW_STEPS = [
  {
    code: "ORD",
    title: "ORDER MANAGEMENT",
    description: "Purchase orders and buyer requirements",
    status: "ORDER",
    tone: "green",
    Icon: Package,
  },
  {
    code: "PRD",
    title: "PRODUCTION TRACKING",
    description: "QR bundles, operations and hourly output",
    status: "FACTORY",
    tone: "orange",
    Icon: Factory,
  },
  {
    code: "QLT",
    title: "QUALITY CONTROL",
    description: "Defect recording, DHU and RFT",
    status: "INSPECTION",
    tone: "blue",
    Icon: ShieldCheck,
  },
  {
    code: "WRK",
    title: "WORKFORCE",
    description: "Worker skills and incentive records",
    status: "PEOPLE",
    tone: "green",
    Icon: Users,
  },
  {
    code: "LOG",
    title: "EXPORT LOGISTICS",
    description: "Freight booking and customs updates",
    status: "LOGISTICS",
    tone: "orange",
    Icon: Truck,
  },
  {
    code: "DLV",
    title: "FINAL DELIVERY",
    description: "Shipment confirmation and OTIF",
    status: "DELIVERY",
    tone: "blue",
    Icon: CheckCircle2,
  },
];

function isKnownRole(value: string): value is AppRole {
  return Object.prototype.hasOwnProperty.call(ROLE_LABELS, value);
}

function App() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [selectedRole, setSelectedRole] =
    useState<Exclude<AppRole, "admin">>("supervisor");

  const [showPassword, setShowPassword] = useState(false);
  const [isRegistering, setIsRegistering] = useState(false);
  const [isRecoveryMode, setIsRecoveryMode] = useState(false);
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");

  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [profileLoading, setProfileLoading] = useState(false);
  const [busy, setBusy] = useState(false);

  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [profileError, setProfileError] = useState("");

  // Restore an existing session and listen for sign-in, sign-out and recovery events.
  useEffect(() => {
    let mounted = true;

    const loadSession = async () => {
      const { data, error: sessionError } = await supabase.auth.getSession();

      if (!mounted) return;

      if (sessionError) {
        setError(sessionError.message);
      }

      setSession(data.session);
      setAuthReady(true);
    };

    void loadSession();

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, nextSession) => {
      setSession(nextSession);
      setError("");

      if (event === "PASSWORD_RECOVERY") {
        setIsRecoveryMode(true);
        setNotice("Choose a new password for your account.");
      }

      if (event === "SIGNED_OUT") {
        setProfile(null);
        setIsRecoveryMode(false);
        setNewPassword("");
        setConfirmPassword("");
      }
    });

    return () => {
      mounted = false;
      subscription.unsubscribe();
    };
  }, []);

  // Load the approved role from the protected profiles table for the signed-in user.
  useEffect(() => {
    if (!authReady) return;

    if (!session?.user.id) {
      setProfile(null);
      setProfileError("");
      setProfileLoading(false);
      return;
    }

    let cancelled = false;

    const loadProfile = async () => {
      setProfileLoading(true);
      setProfileError("");

      const { data, error: queryError } = await supabase
        .from("profiles")
        .select("id, full_name, requested_role, role, is_active, approval_status")
        .eq("id", session.user.id)
        .maybeSingle();

      if (cancelled) return;

      if (queryError) {
        setProfile(null);
        setProfileError(queryError.message);
      } else if (!data) {
        setProfile(null);
        setProfileError(
          "Your profile was not found. Please contact the RMGFlow administrator."
        );
      } else {
        setProfile(data as Profile);
      }

      setProfileLoading(false);
    };

    void loadProfile();

    return () => {
      cancelled = true;
    };
  }, [authReady, session?.user.id]);

  const clearMessages = () => {
    setError("");
    setNotice("");
    setProfileError("");
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    clearMessages();

    const cleanEmail = email.trim().toLowerCase();

    if (!cleanEmail) {
      setError("Please enter your email address.");
      return;
    }

    if (password.length < 6) {
      setError("Your password must contain at least 6 characters.");
      return;
    }

    if (isRegistering && !name.trim()) {
      setError("Please enter your full name.");
      return;
    }

    setBusy(true);

    try {
      if (isRegistering) {
        const { data, error: signUpError } = await supabase.auth.signUp({
          email: cleanEmail,
          password,
          options: {
            data: {
              name: name.trim(),
              requested_role: selectedRole,
            },
            emailRedirectTo: window.location.origin,
          },
        });

        if (signUpError) {
          setError(signUpError.message);
          return;
        }

        setPassword("");
        setName("");

        if (data.session) {
          setNotice(
            "Registration submitted. Your account will be available after an administrator verifies and approves your requested position."
          );
        } else {
          setIsRegistering(false);
          setNotice(
            "Registration submitted. Please check your email if verification is required. Your requested position must be approved by an administrator before you can access RMGFlow."
          );
        }
      } else {
        const { error: signInError } = await supabase.auth.signInWithPassword({
          email: cleanEmail,
          password,
        });

        if (signInError) {
          setError(signInError.message);
        }
      }
    } catch (unexpectedError) {
      setError(
        unexpectedError instanceof Error
          ? unexpectedError.message
          : "Something went wrong. Please try again."
      );
    } finally {
      setBusy(false);
    }
  };

  const handleForgotPassword = async () => {
    clearMessages();
    const cleanEmail = email.trim().toLowerCase();

    if (!cleanEmail) {
      setError("Enter your email address first, then select Forgot password.");
      return;
    }

    setBusy(true);

    try {
      const { error: resetError } = await supabase.auth.resetPasswordForEmail(
        cleanEmail,
        { redirectTo: window.location.origin }
      );

      if (resetError) {
        setError(resetError.message);
      } else {
        setNotice(
          "If an account exists for this email, a password reset link will be sent. Check your inbox."
        );
      }
    } catch (unexpectedError) {
      setError(
        unexpectedError instanceof Error
          ? unexpectedError.message
          : "Unable to request a password reset. Please try again."
      );
    } finally {
      setBusy(false);
    }
  };

  const handlePasswordUpdate = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    clearMessages();

    if (newPassword.length < 6) {
      setError("Your new password must contain at least 6 characters.");
      return;
    }

    if (newPassword !== confirmPassword) {
      setError("The passwords do not match.");
      return;
    }

    setBusy(true);

    try {
      const { error: updateError } = await supabase.auth.updateUser({
        password: newPassword,
      });

      if (updateError) {
        setError(updateError.message);
        return;
      }

      await supabase.auth.signOut();
      setIsRecoveryMode(false);
      setNewPassword("");
      setConfirmPassword("");
      setNotice("Password updated successfully. You can now sign in.");
    } catch (unexpectedError) {
      setError(
        unexpectedError instanceof Error
          ? unexpectedError.message
          : "Unable to update your password. Please try again."
      );
    } finally {
      setBusy(false);
    }
  };

  const handleLogout = async () => {
    setBusy(true);
    const { error: signOutError } = await supabase.auth.signOut();
    setBusy(false);

    if (signOutError) {
      setError(signOutError.message);
    } else {
      setSession(null);
      setProfile(null);
      setIsRegistering(false);
      setIsRecoveryMode(false);
      setPassword("");
      setNotice("You have been signed out.");
    }
  };

  // Initial session check.
  if (!authReady) {
    return (
      <main className="auth-loading-screen">
        <div className="auth-loading-card">
          <div className="loading-mark"><Factory size={24} /></div>
          <strong>RMGFLOW</strong>
          <span>Checking your secure session...</span>
          <div className="loading-bar"><span /></div>
        </div>
      </main>
    );
  }

  // A password-reset link opens this dedicated password update screen.
  if (isRecoveryMode && session) {
    return (
      <main className="auth-page auth-page--single">
        <section className="auth-panel auth-panel--center">
          <div className="auth-card">
            <BrandHeader />
            <div className="welcome-block">
              <span className="eyebrow">ACCOUNT SECURITY</span>
              <h2>Set a new password</h2>
              <p>Choose a new password for your RMGFlow account.</p>
            </div>

            <form className="auth-form" onSubmit={handlePasswordUpdate}>
              <label htmlFor="new-password">NEW PASSWORD</label>
              <div className="input-wrap">
                <LockKeyhole size={17} aria-hidden="true" />
                <input
                  id="new-password"
                  type="password"
                  autoComplete="new-password"
                  value={newPassword}
                  onChange={(event) => setNewPassword(event.target.value)}
                  placeholder="Enter a new password"
                  minLength={6}
                  required
                />
              </div>

              <label htmlFor="confirm-password">CONFIRM NEW PASSWORD</label>
              <div className="input-wrap">
                <LockKeyhole size={17} aria-hidden="true" />
                <input
                  id="confirm-password"
                  type="password"
                  autoComplete="new-password"
                  value={confirmPassword}
                  onChange={(event) => setConfirmPassword(event.target.value)}
                  placeholder="Re-enter your new password"
                  minLength={6}
                  required
                />
              </div>

              {error && <div className="form-message form-message--error">{error}</div>}
              {notice && <div className="form-message form-message--success">{notice}</div>}

              <button className="primary-button" type="submit" disabled={busy}>
                {busy ? "UPDATING..." : "UPDATE PASSWORD"}
                <ArrowRight size={17} />
              </button>
            </form>
          </div>
        </section>
      </main>
    );
  }

  // A signed-in account must have a valid, approved profile before entering the app.
  if (session) {
    if (profileLoading) {
      return (
        <main className="auth-loading-screen">
          <div className="auth-loading-card">
            <div className="loading-mark"><ShieldCheck size={24} /></div>
            <strong>VERIFYING ACCESS</strong>
            <span>Loading your approved RMGFlow role...</span>
            <div className="loading-bar"><span /></div>
          </div>
        </main>
      );
    }

    if (profileError) {
      return (
        <PendingAccessScreen
          title="Profile unavailable"
          description={profileError}
          detail="Please contact the RMGFlow administrator. Your access will remain blocked until your profile is configured correctly."
          onLogout={handleLogout}
          busy={busy}
        />
      );
    }

    if (profile?.approval_status === "rejected") {
      const requestedLabel = profile.requested_role
        ? ROLE_OPTIONS.find((role) => role.value === profile.requested_role)?.label ?? profile.requested_role
        : "Not specified";
      return (
        <PendingAccessScreen
          title="Access request declined"
          description={`Your requested position: ${requestedLabel}.`}
          detail="Your account request was not approved. Please contact the RMGFlow administrator if you believe this decision needs review."
          onLogout={handleLogout}
          busy={busy}
        />
      );
    }

    if (!profile || !profile.is_active || profile.role === "pending") {
      const requestedLabel = profile?.requested_role
        ? ROLE_OPTIONS.find((role) => role.value === profile.requested_role)?.label ??
          profile.requested_role
        : "Not specified";

      return (
        <PendingAccessScreen
          title="Account awaiting approval"
          description={`Your requested position: ${requestedLabel}.`}
          detail="Your account has been created, but an administrator must verify your employment or partner details and approve your role before you can access the system."
          onLogout={handleLogout}
          busy={busy}
        />
      );
    }

    if (!isKnownRole(profile.role)) {
      return (
        <PendingAccessScreen
          title="Role not recognized"
          description="Your account has an unrecognized role configuration."
          detail="Please contact the RMGFlow administrator. Access is blocked until the role is corrected."
          onLogout={handleLogout}
          busy={busy}
        />
      );
    }

    if (profile.role === "admin") {
      return (
        <AdminDashboard
          userEmail={session.user.email ?? email}
          userName={profile.full_name ?? undefined}
          userId={session.user.id}
          onLogout={() => void handleLogout()}
        />
      );
    }

    if (profile.role === "merchandiser") {
      return (
        <MerchandiserDashboard
          userEmail={session.user.email ?? email}
          userName={profile.full_name ?? undefined}
          onLogout={() => void handleLogout()}
        />
      );
    }

    if (profile.role === "supervisor") {
      return (
        <SupervisorDashboard
          userEmail={session.user.email ?? email}
          userName={profile.full_name ?? undefined}
          userId={session.user.id}
          onLogout={() => void handleLogout()}
        />
      );
    }

    return (
      <Dashboard
        userEmail={session.user.email ?? email}
        userRole={profile.role}
        onLogout={() => void handleLogout()}
      />
    );
  }

  return (
    <main className="auth-page">
      <section className="operations-panel" aria-label="RMGFlow workflow overview">
        <div className="operations-inner">
          <div className="brand-lockup">
            <div className="brand-symbol"><Factory size={19} /></div>
            <div>
              <div className="brand-name">RMGFLOW</div>
              <div className="brand-subtitle">PRODUCTION &amp; EXPORT CONTROL</div>
            </div>
          </div>

          <div className="operations-intro">
            <span className="eyebrow">ONE CONNECTED WORKFLOW</span>
            <h1>From the factory floor to final delivery.</h1>
            <p>
              Connect production, workforce, quality and export logistics
              through one role-based workspace.
            </p>
          </div>

          <div className="pipeline-heading">
            <span>ORDER-TO-DELIVERY PIPELINE</span>
            <span className="pipeline-heading-line" />
          </div>

          <div className="pipeline-list">
            {FLOW_STEPS.map(({ code, title, description, status, tone, Icon }) => (
              <div className="pipeline-card" key={code}>
                <span className={`pipeline-node ${tone}`} aria-hidden="true" />
                <div className="pipeline-card-main">
                  <div className="pipeline-card-heading">
                    <span className="pipeline-code">{code}</span>
                    <Icon size={15} aria-hidden="true" />
                    <strong>{title}</strong>
                  </div>
                  <span className="pipeline-description">{description}</span>
                </div>
                <span className={`pipeline-status ${tone}`}>{status}</span>
              </div>
            ))}
          </div>

          <div className="operations-footer">
            <div className="footer-chip">
              <Activity size={14} />
              <span>PRODUCTION VISIBILITY</span>
            </div>
            <div className="footer-chip">
              <ScanLine size={14} />
              <span>QR BUNDLE TRACKING</span>
            </div>
            <div className="footer-chip">
              <Building2 size={14} />
              <span>ROLE-BASED ACCESS</span>
            </div>
          </div>
          <div className="panel-version">RMGFLOW · FACTORY OPERATIONS PLATFORM</div>
        </div>
      </section>

      <section className="auth-panel">
        <div className="auth-card">
          <BrandHeader />

          <div className="welcome-block">
            <span className="eyebrow">{isRegistering ? "JOIN YOUR WORKSPACE" : "SECURE WORKSPACE ACCESS"}</span>
            <h2>{isRegistering ? "Create your account" : "Welcome back"}</h2>
            <p>
              {isRegistering
                ? "Request access using your factory or logistics position."
                : "Sign in to access your RMGFlow operations workspace."}
            </p>
          </div>

          <form className="auth-form" onSubmit={handleSubmit}>
            {isRegistering && (
              <>
                <label htmlFor="employee-name">FULL NAME</label>
                <div className="input-wrap">
                  <UserRound size={17} aria-hidden="true" />
                  <input
                    id="employee-name"
                    type="text"
                    autoComplete="name"
                    value={name}
                    onChange={(event) => setName(event.target.value)}
                    placeholder="Enter your full name"
                    required
                  />
                </div>

                <label htmlFor="requested-role">YOUR POSITION</label>
                <div className="input-wrap select-wrap">
                  <Users size={17} aria-hidden="true" />
                  <select
                    id="requested-role"
                    value={selectedRole}
                    onChange={(event) =>
                      setSelectedRole(
                        event.target.value as Exclude<AppRole, "admin">
                      )
                    }
                    required
                  >
                    {ROLE_OPTIONS.map((role) => (
                      <option key={role.value} value={role.value}>
                        {role.label}
                      </option>
                    ))}
                  </select>
                </div>
                <p className="field-hint">
                  Your position is a request. An administrator must verify and approve it.
                </p>
              </>
            )}

            <label htmlFor="email-address">EMAIL ADDRESS</label>
            <div className="input-wrap">
              <Mail size={17} aria-hidden="true" />
              <input
                id="email-address"
                type="email"
                autoComplete="email"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                placeholder="name@company.com"
                required
              />
            </div>

            <label htmlFor="account-password">PASSWORD</label>
            <div className="input-wrap password-wrap">
              <LockKeyhole size={17} aria-hidden="true" />
              <input
                id="account-password"
                type={showPassword ? "text" : "password"}
                autoComplete={isRegistering ? "new-password" : "current-password"}
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                placeholder={isRegistering ? "Create a password" : "Enter your password"}
                minLength={6}
                required
              />
              <button
                className="password-toggle"
                type="button"
                onClick={() => setShowPassword((current) => !current)}
                aria-label={showPassword ? "Hide password" : "Show password"}
              >
                {showPassword ? <EyeOff size={17} /> : <Eye size={17} />}
              </button>
            </div>

            {!isRegistering && (
              <div className="form-utility-row">
                <span className="secure-note"><ShieldCheck size={14} /> Role-based access</span>
                <button
                  className="text-button"
                  type="button"
                  onClick={() => void handleForgotPassword()}
                  disabled={busy}
                >
                  Forgot password?
                </button>
              </div>
            )}

            {error && <div className="form-message form-message--error">{error}</div>}
            {notice && <div className="form-message form-message--success">{notice}</div>}

            <button className="primary-button" type="submit" disabled={busy}>
              {busy
                ? "PLEASE WAIT..."
                : isRegistering
                  ? "REQUEST ACCOUNT"
                  : "SIGN IN"}
              <ArrowRight size={17} />
            </button>

            <div className="register-option">
              {isRegistering ? "Already have an account?" : "Need access to RMGFlow?"}
              <button
                type="button"
                onClick={() => {
                  setIsRegistering((current) => !current);
                  setShowPassword(false);
                  clearMessages();
                }}
              >
                {isRegistering ? "SIGN IN" : "REQUEST AN ACCOUNT"}
              </button>
            </div>
          </form>

          <div className="auth-security-note">
            <LockKeyhole size={14} />
            Access is granted according to your approved position and permissions.
          </div>
        </div>
      </section>
    </main>
  );
}

function BrandHeader() {
  return (
    <div className="auth-brand">
      <div className="auth-brand-mark"><Factory size={22} /></div>
      <div>
        <div className="auth-brand-name">RMGFLOW</div>
        <span>PRODUCTION &amp; EXPORT CONTROL</span>
      </div>
    </div>
  );
}

type PendingAccessScreenProps = {
  title: string;
  description: string;
  detail: string;
  onLogout: () => void;
  busy: boolean;
};

function PendingAccessScreen({
  title,
  description,
  detail,
  onLogout,
  busy,
}: PendingAccessScreenProps) {
  return (
    <main className="auth-page auth-page--single">
      <section className="auth-panel auth-panel--center">
        <div className="pending-card">
          <div className="pending-icon"><ShieldCheck size={28} /></div>
          <BrandHeader />
          <span className="eyebrow">ACCOUNT ACCESS</span>
          <h2>{title}</h2>
          <p className="pending-description">{description}</p>
          <p className="pending-detail">{detail}</p>
          <button className="primary-button" type="button" onClick={onLogout} disabled={busy}>
            {busy ? "PLEASE WAIT..." : "SIGN OUT"}
            <ArrowRight size={17} />
          </button>
        </div>
      </section>
    </main>
  );
}

export default App;
