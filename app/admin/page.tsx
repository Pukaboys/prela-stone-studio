"use client";
/** Admin console: its own sign-in, then customers, activity, desktop app and security. */
import { useCallback, useEffect, useState } from "react";
import AdminActivity from "@/components/admin/activity";
import { SIGNED_OUT, getJson, messageOf, postJson, type AdminInfo, type AdminLog, type Customer } from "@/components/admin/api";
import AdminCustomers from "@/components/admin/customers";
import AdminOverview from "@/components/admin/overview";
import AdminReleases from "@/components/admin/releases";
import AdminSecurity from "@/components/admin/security";
import AdminSignIn from "@/components/admin/sign-in";
import { TwoStepSetup } from "@/components/admin/two-step-setup";

const TABS = [
  { id: "overview", label: "Overview" },
  { id: "customers", label: "Customers" },
  { id: "activity", label: "Activity" },
  { id: "app", label: "Desktop app" },
  { id: "security", label: "Security" },
] as const;
type Tab = (typeof TABS)[number]["id"];
const tabInUrl = (): Tab => TABS.find((t) => t.id === window.location.hash.slice(1))?.id ?? "overview";

export default function Admin() {
  const [info, setInfo] = useState<AdminInfo | null>(null);
  const [customers, setCustomers] = useState<Customer[] | null>(null);
  const [log, setLog] = useState<AdminLog[]>([]);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [tab, setTab] = useState<Tab>("overview");
  const [customer, setCustomer] = useState(""); // open in Customers
  const [watched, setWatched] = useState(""); // chosen in Activity
  const [tick, setTick] = useState(0);
  const reload = useCallback(() => setTick((t) => t + 1), []);

  useEffect(() => {
    let live = true;
    (async () => {
      try {
        const me = await getJson<AdminInfo>("session");
        if (!live) return;
        if (me.signedIn && me.twoStep) {
          const data = await getJson<{ accounts: Customer[]; activity: AdminLog[] }>("accounts");
          if (!live) return;
          setCustomers(data.accounts);
          setLog(data.activity);
        }
        setInfo(me);
        setError("");
      } catch (e) {
        if (live) setError(messageOf(e));
      }
    })();
    return () => {
      live = false;
    };
  }, [tick]);

  /** Back to the sign-in, with nothing left on the page. */
  const leave = useCallback((why: string) => {
    setInfo({ signedIn: false });
    setCustomers(null);
    setLog([]);
    setCustomer("");
    setWatched("");
    setError("");
    setNotice(why);
  }, []);

  useEffect(() => {
    const ended = () => leave("Your session has ended. Sign in again.");
    const moved = () => setTab(tabInUrl());
    Promise.resolve().then(moved);
    window.addEventListener(SIGNED_OUT, ended);
    window.addEventListener("hashchange", moved);
    return () => {
      window.removeEventListener(SIGNED_OUT, ended);
      window.removeEventListener("hashchange", moved);
    };
  }, [leave]);

  const go = (t: Tab) => {
    window.location.hash = t;
    window.scrollTo({ top: 0 });
  };

  if (!info)
    return (
      <main className="adm-gate" aria-busy={!error}>
        {error && (
          <div className="adm-gate-card">
            <p className="auth-error" role="alert">
              {error}
            </p>
            <button className="btn btn-primary auth-submit" onClick={reload}>
              Try again
            </button>
          </div>
        )}
      </main>
    );
  if (!info.signedIn)
    return (
      <AdminSignIn
        notice={notice}
        onDone={() => {
          setNotice("");
          reload();
        }}
      />
    );
  if (!info.twoStep || !customers)
    return (
      <main className="adm-gate">
        <TwoStepSetup onDone={reload} />
      </main>
    );

  return (
    <div className="adm-shell">
      <header className="adm-side">
        <div className="adm-brand">
          <img src="/favicon.svg" alt="" width={30} height={30} />
          <span>
            Jeo Stone Studio <small>Admin</small>
          </span>
        </div>
        <nav aria-label="Admin">
          {TABS.map((t) => (
            <a key={t.id} href={"#" + t.id} aria-current={tab === t.id ? "page" : undefined}>
              {t.label}
            </a>
          ))}
        </nav>
        <div className="adm-me">
          <small>{info.email}</small>
          <button
            className="adm-link"
            onClick={async () => {
              try {
                await postJson("session", { action: "logout" });
                leave("You are signed out.");
              } catch (e) {
                setError(messageOf(e));
              }
            }}
          >
            Sign out
          </button>
        </div>
      </header>
      <main className="adm-main">
        {error && (
          <p className="account-message error" role="alert">
            {error}
          </p>
        )}
        {tab === "overview" && (
          <AdminOverview
            customers={customers}
            onOpen={(id) => {
              setCustomer(id);
              go("customers");
            }}
          />
        )}
        {tab === "customers" && (
          <AdminCustomers
            customers={customers}
            open={customer}
            onOpen={setCustomer}
            onChanged={(c) => {
              setCustomers((all) => (all ?? []).map((x) => (x.id === c.id ? { ...c, recent: x.recent } : x)));
              reload();
            }}
            onActivity={(id) => {
              setWatched(id);
              go("activity");
            }}
          />
        )}
        {tab === "activity" && <AdminActivity customers={customers} selected={watched} onSelect={setWatched} tick={tick} />}
        {tab === "app" && <AdminReleases onChanged={reload} />}
        {tab === "security" && <AdminSecurity info={info} log={log} onChanged={reload} />}
      </main>
    </div>
  );
}
