"use client";
/**
 * Office: the business side of the studio. Orders (projects as jobs, with
 * customer, status and due date), customers, slab and remnant stock, and the
 * material price catalog. Same access as the studio.
 */
import { useCallback, useEffect, useState } from "react";
import { ArrowLeft, Boxes, ClipboardList, Tags, Users } from "lucide-react";
import StudioGate, { type StudioUser } from "@/components/studio/gate";
import { Toaster } from "@/components/ui/sonner";
import { toast } from "sonner";
import Orders from "@/components/office/orders";
import Customers from "@/components/office/customers";
import Stock from "@/components/office/stock";
import CatalogEditor from "@/components/office/catalog";
import { api, type ProjectRow } from "@/components/office/api";
import type { Catalog, Customer, StockItem } from "@/lib/office";
import { LangPicker } from "@/components/site/chrome";
import { msg, useT } from "@/lib/i18n";
import "./office.css";

type Tab = "orders" | "customers" | "stock" | "catalog";
const TABS: { id: Tab; label: string; icon: typeof Users }[] = [
  { id: "orders", label: msg("Orders"), icon: ClipboardList },
  { id: "customers", label: msg("Customers"), icon: Users },
  { id: "stock", label: msg("Stock"), icon: Boxes },
  { id: "catalog", label: msg("Catalog"), icon: Tags },
];

export default function OfficePage() {
  return <StudioGate>{(user) => <Office user={user} />}</StudioGate>;
}

function Office({ user }: { user: StudioUser }) {
  const t = useT();
  const [tab, setTab] = useState<Tab>("orders");
  const [projects, setProjects] = useState<ProjectRow[] | null>(null);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [stock, setStock] = useState<StockItem[]>([]);
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [error, setError] = useState("");
  const notify = useCallback((kind: "success" | "error", text: string) => (kind === "success" ? toast.success(t(text)) : toast.error(t(text))), [t]);

  useEffect(() => {
    const wanted = new URLSearchParams(window.location.search).get("tab");
    if (wanted && TABS.some((x) => x.id === wanted)) Promise.resolve().then(() => setTab(wanted as Tab));
    Promise.all([api<ProjectRow[]>("/api/projects"), api<Customer[]>("/api/customers"), api<StockItem[]>("/api/stock"), api<Catalog>("/api/catalog")])
      .then(([p, c, s, cat]) => {
        setProjects(p.map((x) => ({ ...x, updated: String(x.updated) })));
        setCustomers(c);
        setStock(s);
        setCatalog(cat);
      })
      .catch((e) => setError(e instanceof Error ? e.message : String(e)));
  }, []);

  const limited = user.mode === "desktop" && user.limited;
  const go = (to: Tab) => {
    setTab(to);
    window.history.replaceState(null, "", to === "orders" ? "/office" : `/office?tab=${to}`);
  };

  return (
    <main className="office">
      <Toaster theme="dark" position="bottom-right" />
      <header className="office-top">
        <a className="quiet office-back" href="/studio">
          <ArrowLeft size={16} /> {t("Studio")}
        </a>
        <h1>
          JEO <span>{t("OFFICE")}</span>
        </h1>
        <nav className="office-tabs" aria-label={t("Office sections")}>
          {TABS.map(({ id, label, icon: Icon }) => (
            <button key={id} aria-current={tab === id ? "page" : undefined} onClick={() => go(id)}>
              <Icon /> {t(label)}
            </button>
          ))}
        </nav>
        <LangPicker />
      </header>
      {limited && <p className="office-banner">{t("Limited mode: you can look, but changes are not saved until the licence is renewed or the app is back online.")}</p>}
      <section className="office-body">
        {error ? (
          <p className="error">{t(error)}</p>
        ) : !projects || !catalog ? (
          <p className="hint">{t("Loading…")}</p>
        ) : tab === "orders" ? (
          <Orders projects={projects} customers={customers} onChange={setProjects} notify={notify} />
        ) : tab === "customers" ? (
          <Customers customers={customers} projects={projects} onChange={setCustomers} notify={notify} />
        ) : tab === "stock" ? (
          <Stock items={stock} projects={projects} currency={catalog.currency} onChange={setStock} notify={notify} />
        ) : (
          <CatalogEditor catalog={catalog} onChange={setCatalog} notify={notify} />
        )}
      </section>
    </main>
  );
}
