"use client";
/** Admin overview: website visitors right now (Google Analytics, last 30 minutes), refreshed every 30 seconds. */
import { useEffect, useState } from "react";
import { getJson, messageOf } from "@/components/admin/api";
import type { Realtime } from "@/lib/ga-realtime";

const EVERY = 30_000;
const REPORT_URL = "https://analytics.google.com/analytics/web/#/a422192971p571963250/realtime/overview";

type Answer = Realtime | { configured: false };

export default function AdminRealtime() {
  const [data, setData] = useState<Answer | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let live = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const load = async () => {
      clearTimeout(timer);
      if (document.visibilityState === "visible") {
        try {
          const d = await getJson<Answer>("realtime");
          if (!live) return;
          setData(d);
          setError("");
          if (!d.configured) return; // nothing to refresh
        } catch (e) {
          if (live) setError(messageOf(e));
        }
      }
      if (live) timer = setTimeout(load, EVERY);
    };
    load();
    const onShow = () => document.visibilityState === "visible" && load();
    document.addEventListener("visibilitychange", onShow);
    return () => {
      live = false;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", onShow);
    };
  }, []);

  return (
    <section className="account-card adm-live">
      <div className="adm-live-head">
        <h2>
          <span className="adm-live-dot" aria-hidden /> Website right now
        </h2>
        <a className="adm-link" href={REPORT_URL} target="_blank" rel="noreferrer">
          Open in Google Analytics
        </a>
      </div>
      {error && (
        <p className="account-message error" role="alert">
          {error}
        </p>
      )}
      {!data && !error && <p className="muted">Loading…</p>}
      {data && !data.configured && (
        <p className="muted">
          Not connected yet: set GA_SERVICE_ACCOUNT on the server to the JSON key of a Google Cloud service account with Viewer access to the
          Analytics property (see START-HERE.md).
        </p>
      )}
      {data?.configured && <Live d={data} />}
    </section>
  );
}

function Live({ d }: { d: Realtime }) {
  const max = Math.max(1, ...d.perMinute);
  return (
    <>
      <div className="adm-live-top">
        <div>
          <b className="adm-live-count">{d.active}</b>
          <span className="muted">active {d.active === 1 ? "visitor" : "visitors"} in the last 30 minutes</span>
        </div>
        <div className="adm-live-bars" role="img" aria-label="Active visitors per minute, last 30 minutes">
          {d.perMinute.map((n, i) => (
            <span key={i} style={{ height: `${Math.max(n ? 8 : 2, (n / max) * 100)}%` }} title={`${29 - i} min ago: ${n}`} />
          ))}
        </div>
      </div>
      <p className="muted adm-live-note">Only visitors who accepted analytics cookies are counted. Updated {new Date(d.at).toLocaleTimeString()}.</p>
      <div className="adm-live-lists">
        <Top title="Pages" rows={d.pages} />
        <Top title="Countries" rows={d.countries} />
        <Top title="Devices" rows={d.devices} />
      </div>
    </>
  );
}

function Top({ title, rows }: { title: string; rows: { name: string; users: number }[] }) {
  return (
    <div>
      <h3>{title}</h3>
      {rows.length === 0 ? (
        <p className="muted">None</p>
      ) : (
        <ul>
          {rows.map((r) => (
            <li key={r.name}>
              <span>{r.name}</span>
              <b>{r.users}</b>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
