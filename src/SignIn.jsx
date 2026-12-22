import { useEffect, useRef, useState } from "react";
import { request } from "./api.js";

// The native dialog provides the focus trap, the Escape key and the backdrop.
export default function SignIn({ onDone, onClose }) {
  const dialog = useRef(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => dialog.current.showModal(), []);

  async function submit(event) {
    event.preventDefault();
    const password = new FormData(event.currentTarget).get("password");
    setBusy(true);
    setError("");
    try {
      await request("/api/session", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password }),
      });
      onDone();
    } catch (failure) {
      setError(failure.message);
      setBusy(false);
    }
  }

  return (
    <dialog ref={dialog} onClose={onClose} aria-labelledby="sign-in-title">
      <form onSubmit={submit}>
        <h2 id="sign-in-title">Sign in</h2>
        <p>The dashboard is open to everyone. Exporting the raw data and asking Claude need a password.</p>
        {/* Tells password managers which account this is. */}
        <input type="text" name="username" autoComplete="username" defaultValue="Burger Town" hidden readOnly />
        <label>
          <span>Password</span>
          <input type="password" name="password" autoComplete="current-password" required maxLength={200} autoFocus aria-describedby="sign-in-error" />
        </label>
        <p id="sign-in-error" className="error" role="alert">{error}</p>
        <footer>
          <button type="button" className="quiet" onClick={() => dialog.current.close()}>Cancel</button>
          <button className="button" disabled={busy}>{busy ? "Signing in…" : "Sign in"}</button>
        </footer>
      </form>
    </dialog>
  );
}
