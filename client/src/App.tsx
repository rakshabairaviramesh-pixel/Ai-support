import { useEffect, useState } from "react";
import { LoginView } from "./components/LoginView";
import { InboxView } from "./components/InboxView";
import { CustomerPortal } from "./components/CustomerPortal";
import type { AgentUser } from "./types";

function getStoredUser(): AgentUser | null {
  try {
    const raw = localStorage.getItem("agent_user");
    return raw ? (JSON.parse(raw) as AgentUser) : null;
  } catch {
    return null;
  }
}

export default function App() {
  const [route, setRoute] = useState<"inbox" | "portal">(() =>
    window.location.pathname.startsWith("/portal") ? "portal" : "inbox"
  );
  const [token, setToken] = useState<string | null>(() =>
    localStorage.getItem("token")
  );
  const [user, setUser] = useState<AgentUser | null>(getStoredUser);

  useEffect(() => {
    function handlePopState() {
      setRoute(
        window.location.pathname.startsWith("/portal") ? "portal" : "inbox"
      );
    }
    window.addEventListener("popstate", handlePopState);
    return () => window.removeEventListener("popstate", handlePopState);
  }, []);

  function navigate(target: "inbox" | "portal") {
    const path = target === "portal" ? "/portal" : "/";
    window.history.pushState({}, "", path);
    setRoute(target);
  }

  function handleLogin(newToken: string, newUser: AgentUser) {
    localStorage.setItem("token", newToken);
    localStorage.setItem("agent_user", JSON.stringify(newUser));
    setToken(newToken);
    setUser(newUser);
  }

  function handleLogout() {
    localStorage.removeItem("token");
    localStorage.removeItem("agent_user");
    setToken(null);
    setUser(null);
  }

  if (route === "portal") {
    return <CustomerPortal onOpenInbox={() => navigate("inbox")} />;
  }

  if (!token || !user) {
    return (
      <LoginView
        onLogin={handleLogin}
        onOpenPortal={() => navigate("portal")}
      />
    );
  }

  return (
    <InboxView
      token={token}
      user={user}
      onLogout={handleLogout}
      onOpenPortal={() => navigate("portal")}
    />
  );
}