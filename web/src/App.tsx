import { useEffect, useState } from "react";
import { Info } from "lucide-react";
import type { Profile } from "../../shared/contracts.ts";
import { request } from "./lib/api.ts";
import { Bowl, Logo } from "./components/ui/Brand.tsx";
import { Account } from "./features/auth/Account.tsx";
import { OrderingScreen } from "./OrderingScreen.tsx";

export function App() {
  const [profile, update] = useState<Profile | null>(),
    [error, set] = useState("");
  function open() {
    set("");
    request<Profile>("profile")
      .then(update)
      .catch(() => set("Check your connection, then try again."));
  }
  useEffect(() => {
    function expired() {
      update(null);
    }
    window.addEventListener("expired", expired);
    open();
    return () => window.removeEventListener("expired", expired);
  }, []);
  if (profile === undefined)
    return (
      <main className="opening">
        <Bowl />
        {error ? (
          <>
            <h1>Twiggy couldn’t connect</h1>
            <p role="alert">{error}</p>
            <button className="primary" onClick={open}>
              Try again
            </button>
          </>
        ) : (
          <p role="status">Opening Twiggy…</p>
        )}
      </main>
    );
  return profile ? (
    <OrderingScreen
      profile={profile}
      update={update}
      signout={() => update(null)}
    />
  ) : (
    <div className="entry">
      <header className="entry-brand">
        <Logo />
        <div className="meal-print" aria-hidden />
        <div className="entry-intro">
          <p>What are you craving?</p>
          <span>Find your next meal with Genie.</span>
        </div>
      </header>
      <main className="entry-main">
        <Account saved={update} />
        <p className="demo-note">
          <Info size={15} aria-hidden />
          <span>Simulated orders only.</span>
          <a className="mcp-link" href="/?mcp">
            MCP playground
          </a>
        </p>
      </main>
    </div>
  );
}
