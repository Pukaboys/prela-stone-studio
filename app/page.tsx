"use client";
/** Jeo Stone Studio website: what it does, pricing, FAQ, contact. */
import { useEffect, useState } from "react";
import "./site.css";
import { SiteFooter, SiteHeader } from "@/components/site/chrome";
import { PLANS, TRIAL_DAYS } from "@/lib/plans";
import { CONTACT } from "@/lib/site-config";
import { msg, useT } from "@/lib/i18n";

const TABS = [
  {
    id: "straighten",
    label: msg("Straighten"),
    shots: [
      ["corners.webp", msg("Before: photo taken at an angle, corners detected")],
      ["straightened.webp", msg("After: the slab square-on, at its real size")],
    ],
    text: msg("Drag any corner that is hidden behind a clamp; a magnifier helps you place it exactly. The straightened photo becomes the slab, measured in millimetres."),
  },
  {
    id: "plan",
    label: msg("Plan"),
    shots: [["layout.webp", msg("Pieces placed on the real stone")]],
    text: msg("Pieces sit on the real stone. Paint defects and the checks keep every piece clear of them, of the slab edge and of each other — always leaving the saw gap."),
  },
  {
    id: "assemble",
    label: msg("Assemble"),
    shots: [
      ["assembly-3d.webp", msg("3D, with real mitred edges")],
      ["assembly-2d.webp", msg("2D, to follow the veins across joints")],
    ],
    text: msg("See how the veins run across the finished kitchen before cutting. Download the model as a 3D file, or open it in AR on an iPhone or iPad to show the client."),
  },
  {
    id: "shapes",
    label: msg("Shapes"),
    shots: [
      ["shape-editor.webp", msg("Shapes with exact dimensions")],
      ["scanner.webp", msg("Scan templates from a photo")],
    ],
    text: msg("Rounded and chamfered corners (with an angle or 45° in one click), circles, arches, curved bands and free forms. Photograph cardboard templates and every shape becomes a piece."),
  },
  {
    id: "produce",
    label: msg("Produce"),
    shots: [
      ["cutlist.png", msg("Cut list, ready to print or save as PDF")],
      ["quote.webp", msg("Quote from your own prices")],
    ],
    text: msg("One click gives the workshop every size, position, edge and opening, and the saw a DXF in millimetres. The quote is calculated from the real stone area, sawing length, mitres, edges and cut-outs."),
  },
] as const;

const FEATURES = [
  [msg("Photo straightening"), msg("Automatic corner detection and perspective correction, or straighten and crop by hand.")],
  [msg("Vein matching"), msg("Move and rotate pieces over the photo to any angle; the assembly shows how the veins meet.")],
  [msg("Real shapes"), msg("Corners with radius or chamfer, circles, arches, curved bands, L-shapes and free forms.")],
  [msg("Template scanner"), msg("Trace shapes from a photo of templates or a drawing and add them as pieces in one go.")],
  [msg("Openings"), msg("Sinks, tap holes and hobs — square, rounded or round — placed by their distance from the edges.")],
  [msg("Mitres and edges"), msg("45° mitre below or above on each side, and finishes from polished to bullnose and ogee.")],
  [msg("Placement checks"), msg("Overlaps, the saw gap, the slab edge and painted defects are checked on the real outlines.")],
  [msg("Auto-arrange"), msg("Packs pieces onto the slabs to save stone, or fixes only the pieces with problems.")],
  [msg("3D and AR"), msg("A textured 3D preview, downloadable for Windows 3D Viewer, Blender, SketchUp or iPhone AR.")],
  [msg("Cut list and DXF"), msg("Per-slab drawings and tables for the workshop, and a millimetre DXF for CNC and bridge saws.")],
  [msg("Quotes"), msg("Your prices per m², per metre of sawing, mitre and edge, and per cut-out — with VAT.")],
  [msg("Desktop and online"), msg("Work offline on Windows or Mac, or in the browser — your projects sync between them.")],
  [msg("Book-matched slabs"), msg("Mirror a slab's photo to plan book-matched walls and floors.")],
  [msg("Backups with photos"), msg("Project backups carry their slab photos and open on any computer.")],
  [msg("Private and secure"), msg("Your own account, encrypted connections, and projects only you can see.")],
] as const;

const FAQ = [
  [msg("How does the free trial work?"), msg("Create an account and you get {days} days with every feature, in the browser and on one computer. No card is needed. When the trial ends, choose a plan to keep working — your projects are kept.")],
  [msg("Do I need an internet connection?"), msg("The desktop app works offline. When online it checks your subscription automatically; without internet it keeps working fully for 24 hours, then opens projects in view-only mode until it can check again.")],
  [msg("On how many computers can I use it?"), msg("Each plan includes {devices} computers plus the online studio. You can move a licence to another computer from your account page at any time.")],
  [msg("How do I pay?"), msg("Create your account, then contact us with the plan you want. Pay by bank transfer and your licence is extended the same day — you see it on your account page.")],
  [msg("What kind of photo do I need?"), msg("A normal phone photo showing the whole slab. It does not have to be taken straight on: the corners are found automatically and the photo is straightened. Then enter the slab's measured width, height and thickness.")],
  [msg("Is it a CNC program?"), msg("It is a planning studio. It exports a DXF in millimetres and printable cut lists for your CNC, bridge saw or operator. Always confirm measurements on site before cutting.")],
  [msg("Which file types can I export?"), msg("Cut lists as PDF, DXF for CAD and saws, 3D models (GLB for Windows/Blender/SketchUp, USDZ for iPhone AR), an SVG of the assembly, and project backups with the slab photos.")],
] as const;

export default function Home() {
  const t = useT();
  const [tab, setTab] = useState<(typeof TABS)[number]["id"]>("straighten");
  const [signedIn, setSignedIn] = useState<boolean | null>(null);
  useEffect(() => {
    fetch("/api/auth/me", { cache: "no-store" })
      .then((r) => r.json() as Promise<{ desktop: boolean; account: unknown }>)
      .then((me) => {
        // The desktop app opens straight into the studio.
        if (me.desktop) window.location.replace("/studio");
        else setSignedIn(!!me.account);
      })
      .catch(() => setSignedIn(false));
  }, []);
  const current = TABS.find((x) => x.id === tab)!;
  const trialHref = signedIn ? "/account" : "/login?mode=signup";
  const contacts = [
    CONTACT.email && { href: `mailto:${CONTACT.email}`, label: t("Email {value}", { value: CONTACT.email }), primary: true },
    CONTACT.whatsapp && { href: `https://wa.me/${CONTACT.whatsapp}`, label: "WhatsApp", primary: false },
    CONTACT.phone && { href: `tel:${CONTACT.phone.replace(/\s+/g, "")}`, label: t("Call {value}", { value: CONTACT.phone }), primary: false },
  ].filter(Boolean) as { href: string; label: string; primary: boolean }[];

  return (
    <div className="site">
      <a className="skip" href="#main">
        {t("Skip to content")}
      </a>
      <SiteHeader signedIn={signedIn} />
      <main id="main">
        <section className="hero" id="top">
          <div className="wrap hero-grid">
            <div className="hero-copy">
              <p className="eyebrow">{t("Slab planning for stone fabricators")}</p>
              <h1>{t("Cut the right piece from the right part of the slab.")}</h1>
              <p className="lead">
                {t("Jeo Stone Studio turns a phone photo of a slab into a true-to-scale layout. Place every countertop, sink and apron on the real stone, match the veins across the joints, check the saw gap — and hand the workshop a cut list, a DXF and a price before the first cut.")}
              </p>
              <div className="cta-row">
                <a className="btn btn-primary" href={trialHref}>
                  {t("Start your {days}-day free trial", { days: TRIAL_DAYS })}
                </a>
                <a className="btn btn-ghost" href="#pricing">
                  {t("See pricing")}
                </a>
              </div>
              <p className="trust">{t("No card needed for the trial · Windows, macOS and browser · works offline")}</p>
            </div>
            <div className="hero-shot">
              <figure className="frame frame-main">
                <img src="/site/layout.webp" alt={t("Jeo Stone Studio slab layout: pieces placed on a marble slab with a marked defect")} width={1440} height={900} />
              </figure>
              <figure className="frame frame-float">
                <img src="/site/corners.webp" alt={t("A slab photographed at an angle with its four corners detected automatically")} width={1440} height={900} loading="lazy" />
                <figcaption>{t("Corners found automatically")}</figcaption>
              </figure>
            </div>
          </div>
        </section>

        <section className="facts" aria-label={t("At a glance")}>
          <div className="wrap facts-grid">
            <div><b>4 mm</b><span>{t("saw gap checked on the real outlines")}</span></div>
            <div><b>0.2 mm</b><span>{t("accuracy on circles and curves")}</span></div>
            <div><b>2D + 3D</b><span>{t("preview of the finished kitchen")}</span></div>
            <div><b>PDF · DXF</b><span>{t("cut lists for the workshop and the saw")}</span></div>
          </div>
        </section>

        <section className="section" id="how">
          <div className="wrap">
            <p className="eyebrow">{t("How it works")}</p>
            <h2>{t("From slab photo to cut list in four steps")}</h2>
            <ol className="steps">
              <li><span className="step-no">1</span><h3>{t("Photograph the slab")}</h3><p>{t("Any phone photo, even taken at an angle. The four slab corners are found automatically and the photo is straightened to the slab's measured size.")}</p></li>
              <li><span className="step-no">2</span><h3>{t("Enter the pieces")}</h3><p>{t("Countertops, backsplashes, aprons and tables: rectangles, circles, arches, curved bands, free forms or scanned templates — with sinks, tap holes, hobs, 45° mitres and edge finishes.")}</p></li>
              <li><span className="step-no">3</span><h3>{t("Plan the cuts")}</h3><p>{t("Drag pieces over the stone to follow the veins, turn them with the mouse wheel, or let Auto-arrange pack them. Overlaps, slab edges and defects are checked as you go.")}</p></li>
              <li><span className="step-no">4</span><h3>{t("Send it to the workshop")}</h3><p>{t("Print the cut list or save it as PDF, export a DXF for the CNC or bridge saw, give the client a quote and a 3D view of the finished surface.")}</p></li>
            </ol>
          </div>
        </section>

        <section className="section section-alt" id="tour">
          <div className="wrap">
            <p className="eyebrow">{t("See it before you try it")}</p>
            <h2>{t("A tour of the studio")}</h2>
            <div className="tabs" role="tablist" aria-label={t("Screens")}>
              {TABS.map((x) => (
                <button key={x.id} role="tab" aria-selected={tab === x.id} onClick={() => setTab(x.id)}>
                  {t(x.label)}
                </button>
              ))}
            </div>
            <div className="panel" role="tabpanel">
              <div className={current.shots.length > 1 ? "panel-pair" : undefined}>
                {current.shots.map(([src, caption]) => (
                  <figure key={src} className={"frame" + (src.endsWith(".png") ? " frame-paper" : "")}>
                    <img src={`/site/${src}`} alt={t(caption)} loading="lazy" />
                    <figcaption>{t(caption)}</figcaption>
                  </figure>
                ))}
              </div>
              <p className="panel-text">{t(current.text)}</p>
            </div>
          </div>
        </section>

        <section className="section" id="features">
          <div className="wrap">
            <p className="eyebrow">{t("Everything in the studio")}</p>
            <h2>{t("Made for the workshop and the showroom")}</h2>
            <div className="feature-grid">
              {FEATURES.map(([title, text]) => (
                <article key={title}>
                  <h3>{t(title)}</h3>
                  <p>{t(text)}</p>
                </article>
              ))}
            </div>
          </div>
        </section>

        <section className="section section-alt" id="pricing">
          <div className="wrap">
            <p className="eyebrow">{t("Pricing")}</p>
            <h2>{t("One studio, every feature")}</h2>
            <div className="pricing">
              <article className="price-card trial">
                <h3>{t("Free trial")}</h3>
                <p className="price">
                  €0 <small>{t("for {days} days", { days: TRIAL_DAYS })}</small>
                </p>
                <ul>
                  <li>{t("Every feature")}</li>
                  <li>{t("Online studio + 1 computer")}</li>
                  <li>{t("No card needed")}</li>
                </ul>
                <a className="btn btn-ghost" href={trialHref}>
                  {t("Start free trial")}
                </a>
              </article>
              {PLANS.map((p) => (
                <article key={p.id} className={"price-card" + (p.id === "yearly" ? " featured" : "")}>
                  {p.note && <span className="badge">{t(p.note)}</span>}
                  <h3>{t(p.name)}</h3>
                  <p className="price">
                    €{p.price} <small>{t(p.per)}</small>
                  </p>
                  <ul>
                    <li>{t("Every feature, all updates")}</li>
                    <li>{t("Online studio + {n} computers", { n: p.devices })}</li>
                    <li>{t("Team of up to {n} people", { n: p.seats })}</li>
                    <li>{t("Windows, macOS and browser")}</li>
                  </ul>
                  <a className={"btn " + (p.id === "yearly" ? "btn-primary" : "btn-ghost")} href={signedIn ? "/account#plans" : "/login?mode=signup&next=/account%23plans"}>
                    {p.id === "yearly" ? t("Choose yearly") : t("Choose monthly")}
                  </a>
                </article>
              ))}
            </div>
            <p className="price-note">{t("Prices in euro. Pay by bank transfer; your licence is extended as soon as the payment arrives. Plans do not renew automatically — we remind you before the end.")}</p>
          </div>
        </section>

        <section className="section" id="faq">
          <div className="wrap narrow">
            <p className="eyebrow">{t("Questions")}</p>
            <h2>{t("Frequently asked")}</h2>
            <div className="faq">
              {FAQ.map(([q, a]) => (
                <details key={q}>
                  <summary>{t(q)}</summary>
                  <p>{t(a, { days: TRIAL_DAYS, devices: PLANS[0].devices })}</p>
                </details>
              ))}
            </div>
          </div>
        </section>

        <section className="section section-alt" id="contact">
          <div className="wrap narrow contact">
            <p className="eyebrow">{t("Contact")}</p>
            <h2>{t("Talk to us")}</h2>
            <p className="lead">{t("Questions about the studio, licences for a larger team, or help with a tricky slab — send us a message.")}</p>
            <div className="contact-actions">
              {contacts.length ? (
                contacts.map((c) => (
                  <a key={c.href} className={"btn " + (c.primary ? "btn-primary" : "btn-ghost")} href={c.href}>
                    {c.label}
                  </a>
                ))
              ) : (
                <p className="muted">{t("Contact details coming soon.")}</p>
              )}
            </div>
          </div>
        </section>
      </main>
      <SiteFooter />
    </div>
  );
}
