"use client";
/**
 * Website sync, shown in the desktop app's Projects window: upload the open
 * project to the online studio, or download projects from it. Uses the
 * account this computer is signed in with.
 */
import { useEffect, useState } from "react";
import { CloudDownload, CloudUpload } from "lucide-react";

import { msg, useT } from "@/lib/i18n";
type Status = { available: boolean; connected?: boolean; url?: string | null; email?: string | null };
type Remote = { id: string; name: string; updated: string };

/** `ask` is shown when both copies may hold changes; null when the user keeps things as they are. */
async function call(body: object, ask?: string): Promise<Record<string, unknown> | null> {
  const r = await fetch("/api/sync", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const data = (await r.json().catch(() => ({}))) as { error?: string; conflict?: boolean } & Record<string, unknown>;
  if (data.conflict && ask) return confirm(ask) ? call({ ...body, force: true }) : null;
  if (!r.ok || data.error) throw Error(data.error ?? msg("Something went wrong. Please try again."));
  return data;
}

export default function SyncPanel({
  saveCurrent,
  onDownloaded,
  notify,
}: {
  /** Save the open project locally and return its id (null if saving failed). */
  saveCurrent: () => Promise<string | null>;
  /** Open a project that was just downloaded. */
  onDownloaded: (id: string) => void;
  notify: (kind: "success" | "error", text: string) => void;
}) {
  const t = useT();
  const [status, setStatus] = useState<Status | null>(null);
  const [remote, setRemote] = useState<Remote[] | null>(null);
  const [busy, setBusy] = useState("");

  useEffect(() => {
    fetch("/api/sync")
      .then((r) => r.json() as Promise<Status>)
      .then(setStatus)
      .catch(() => setStatus({ available: false }));
  }, []);
  if (!status?.available) return null;

  const run = async (label: string, fn: () => Promise<void>) => {
    setBusy(label);
    try {
      await fn();
    } catch (e) {
      notify("error", e instanceof Error ? e.message : String(e));
    } finally {
      setBusy("");
    }
  };
  const refresh = () => run("list", async () => setRemote((await call({ action: "list" })) as unknown as Remote[]));

  return (
    <section className="sync">
      <h3>{t("Website sync")}</h3>
      {!status.connected ? (
        <p className="hint">{t("Sign in to the app with your account to upload projects to the online studio.")}</p>
      ) : (
        <>
          <p className="sync-status">
            {t("Online studio of")} <b>{status.email ?? t("your account")}</b>
          </p>
          <div className="sync-actions">
            <button
              disabled={!!busy}
              onClick={() =>
                run("push", async () => {
                  const id = await saveCurrent();
                  if (!id) return;
                  const r = await call({ action: "push", id }, t("The website has a different version of this project. Replace it with the one on this computer?"));
                  if (!r) return;
                  notify("success", t("Uploaded to the website with its photos ({n}).", { n: r.photos as number }));
                })
              }
            >
              <CloudUpload size={16} /> {busy === "push" ? t("Uploading…") : t("Upload this project")}
            </button>
            <button disabled={!!busy} onClick={refresh}>
              <CloudDownload size={16} /> {busy === "list" ? t("Loading…") : remote ? t("Refresh website projects") : t("Show website projects")}
            </button>
          </div>
          {remote && (
            <ul className="sync-list">
              {remote.length === 0 && <li className="hint">{t("No projects on the website yet.")}</li>}
              {remote.map((p) => (
                <li key={p.id}>
                  <span>
                    <b>{p.name}</b>
                    <small>{new Date(p.updated).toLocaleString()}</small>
                  </span>
                  <button
                    disabled={!!busy}
                    onClick={() =>
                      run("pull:" + p.id, async () => {
                        const r = await call({ action: "pull", id: p.id }, t("This computer has a different version of “{name}”. Replace it with the one from the website?", { name: p.name }));
                        if (!r) return;
                        notify("success", t("Downloaded “{name}”.", { name: p.name }));
                        onDownloaded(p.id);
                      })
                    }
                  >
                    <CloudDownload size={15} /> {busy === "pull:" + p.id ? t("Downloading…") : t("Download")}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </section>
  );
}
