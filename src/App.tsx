import { useState} from "react";
import { Eye, EyeOff } from "lucide-react";
import { supabase } from "./lib/supabase";
import "./App.css";
import "./App.css";

function App() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [isRegistering, setIsRegistering] = useState(false);
  const [name, setName] = useState("");
  const handleLogin = async (e: React.FormEvent) => {
  e.preventDefault();

  setError("");
  setLoading(true);

  if (isRegistering) {
    if (!name.trim()) {
      setError("Employee name is required");
      setLoading(false);
      return;
    }

    if (!email.trim()) {
      setError("Email is required");
      setLoading(false);
      return;
    }

    if (password.length < 6) {
      setError("Password must be at least 6 characters");
      setLoading(false);
      return;
    }

    const { data, error } = await supabase.auth.signUp({
      email: email.trim(),
      password: password,
      options: {
        data: {
          name: name.trim(),
        },
      },
    });

    setLoading(false);

    if (error) {
      setError(error.message);
      return;
    }

    console.log("Registered user:", data);

    alert("Account created successfully!");

    setIsRegistering(false);
    setPassword("");
    setName("");

    return;
  }

  // LOGIN
  const { error } = await supabase.auth.signInWithPassword({
    email: email.trim(),
    password,
  });

  setLoading(false);

  if (error) {
    setError(error.message);
    return;
  }

  alert("Login successful!");
};
  return (
    <div className="login-page">

      {/* LEFT SIDE */}
      <section className="operations-panel">

        <div className="brand">
          <span className="brand-dot"></span>
          <span>RMGFLOW</span>
        </div>

        <p className="brand-subtitle">
          PRODUCTION & EXPORT CONTROL
        </p>

        <div className="pipeline-title">
          <span>// PROCESS PIPELINE</span>
          <span>LIVE OPERATIONAL STATUS</span>
        </div>

        <div className="pipeline">

          <div className="pipeline-item">
            <span className="status-dot green"></span>
            <div>
              <div className="item-header">
                <span className="tag">FAC</span>
                <strong>FACTORY</strong>
              </div>
              <span className="item-description">
                Raw Material Intake
              </span>
            </div>

            <div className="item-status">
              <span className="green-text">● ACTIVE</span>
              <span>847 T/day</span>
            </div>
          </div>

          <div className="pipeline-item">
            <span className="status-dot orange"></span>
            <div>
              <div className="item-header">
                <span className="tag">PRD</span>
                <strong>PRODUCTION</strong>
              </div>
              <span className="item-description">
                Lines 1–4 Active
              </span>
            </div>

            <div className="item-status">
              <span className="orange-text">● PROCESSING</span>
              <span>94.2% EFF</span>
            </div>
          </div>

          <div className="pipeline-item">
            <span className="status-dot red"></span>
            <div>
              <div className="item-header">
                <span className="tag">QC</span>
                <strong>QC GATE</strong>
              </div>
              <span className="item-description">
                ISO 9001 Inspection
              </span>
            </div>

            <div className="item-status">
              <span className="red-text">● ALERT</span>
              <span>12 PENDING</span>
            </div>
          </div>

          <div className="pipeline-item">
            <span className="status-dot green"></span>
            <div>
              <div className="item-header">
                <span className="tag">CNF</span>
                <strong>C&F</strong>
              </div>
              <span className="item-description">
                Customs Clearance
              </span>
            </div>

            <div className="item-status">
              <span className="green-text">● ACTIVE</span>
              <span>3 DOCS</span>
            </div>
          </div>

          <div className="pipeline-item">
            <span className="status-dot blue"></span>
            <div>
              <div className="item-header">
                <span className="tag">PRT</span>
                <strong>PORT</strong>
              </div>
              <span className="item-description">
                JNPT Terminal 2
              </span>
            </div>

            <div className="item-status">
              <span className="blue-text">● STANDBY</span>
              <span>ETA 14:30</span>
            </div>
          </div>

          <div className="pipeline-item">
            <span className="status-dot gray"></span>
            <div>
              <div className="item-header">
                <span className="tag">SHP</span>
                <strong>SHIPMENT</strong>
              </div>
              <span className="item-description">
                Export Dispatch
              </span>
            </div>

            <div className="item-status">
              <span className="gray-text">● SCHEDULED</span>
              <span>SCHEDULED</span>
            </div>
          </div>

        </div>

        <div className="system-status">

          <div>
            <span>SYSTEM</span>
            <strong className="green-text">ONLINE</strong>
          </div>

          <div>
            <span>AUTH SVC</span>
            <strong className="green-text">READY</strong>
          </div>

          <div>
            <span>UPTIME</span>
            <strong className="orange-text">99.97%</strong>
          </div>

          <div>
            <span>SESSIONS</span>
            <strong className="blue-text">24 ACTIVE</strong>
          </div>

        </div>

        <div className="version">
          RMGFLOW OS v2.4.1 • BUILD 2024.08
        </div>

      </section>


      {/* RIGHT SIDE */}
      <section className="login-panel">

        <div className="login-container">

          <div className="login-logo">
            <div className="logo-box">▦</div>

            <div>
              <h1>RMGFLOW</h1>
              <span>PRODUCTION & EXPORT CONTROL</span>
            </div>
          </div>

          <div className="welcome">
            <h2>Welcome back</h2>
            <p>
              Sign in to access your operations control center.
            </p>
          </div>

          <form onSubmit={handleLogin}>

            <label>
              EMPLOYEE ID / EMAIL
            </label>
            {isRegistering && (
  <>
    <label>EMPLOYEE NAME</label>

    <input
      type="text"
      value={name}
      onChange={(e) => setName(e.target.value)}
      placeholder="Enter employee name"
    />
  </>
)}
            <input
  type="text"
  value={email}
  onChange={(e) => setEmail(e.target.value)}
  placeholder="EMP001 or user@rmgflow.com"
/>

            <label>
              PASSWORD
            </label>

            <div className="password-input">
  <input
    type={showPassword ? "text" : "password"}
    value={password}
    onChange={(e) => setPassword(e.target.value)}
    placeholder="Enter password"
    required
  />

  <button
    type="button"
    className="password-toggle"
    onClick={() => setShowPassword(!showPassword)}
    aria-label={showPassword ? "Hide password" : "Show password"}
  >
    {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
  </button>
</div>

            <div className="login-options">

              <label className="remember">
                <input type="checkbox" />
                <span>Remember me</span>
              </label>

              <button
                type="button"
                className="forgot"
              >
                Forgot password?
              </button>

            </div>
            {error && (
  <div className="login-error">
    {error}
  </div>
)}
            <button className="sign-in" type="submit" disabled={loading}>
  {loading
    ? "PROCESSING..."
    : isRegistering
    ? "CREATE ACCOUNT"
    : "SIGN IN"}
</button>
<div className="register-option">
  {isRegistering ? (
    <>
      Already have an account?
      <button
        type="button"
        onClick={() => {
          setIsRegistering(false);
          setError("");
        }}
      >
        SIGN IN
      </button>
    </>
  ) : (
    <>
      Don't have an account?
      <button
        type="button"
        onClick={() => {
          setIsRegistering(true);
          setError("");
        }}
      >
        CREATE ACCOUNT
      </button>
    </>
  )}
</div>

          </form>

         

        </div>

      </section>

    </div>
  );
}

export default App;