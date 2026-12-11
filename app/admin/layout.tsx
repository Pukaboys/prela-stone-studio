import type { Metadata } from "next";
import "../site.css";
import "./admin.css";

export const metadata: Metadata = {
  title: "Admin · Jeo Stone Studio",
  description: "Jeo Stone Studio administration.",
  robots: { index: false, follow: false },
};

export default function AdminLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <div className="site adm">{children}</div>;
}
