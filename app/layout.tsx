import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Jeo Stone Studio · Slab planning & vein matching",
  description:
    "Plan marble slab cuts, match veins across assembled pieces, and review the finished surface in 2D and 3D before cutting.",
  applicationName: "Jeo Stone Studio",
  // The website was designed and built by JeoTech.
  authors: [{ name: "JeoTech" }],
  other: {
    "codex-preview": "development",
  },
  metadataBase: new URL("https://jeostonestudio.com"),
  icons: {
    icon: [
      { url: "/favicon.svg", type: "image/svg+xml" },
      { url: "/favicon.ico", sizes: "16x16 32x32 48x48 64x64" },
    ],
    shortcut: "/favicon.ico",
    apple: "/apple-touch-icon.png",
  },
  // Link previews (WhatsApp, Facebook, LinkedIn, X…): public/og-image.png, 1200 × 630
  openGraph: {
    type: "website",
    siteName: "Jeo Stone Studio",
    title: "Jeo Stone Studio · See it before you cut it",
    description: "Slab layout, vein matching, 3D preview and cut lists for stone fabricators.",
    url: "/",
    images: [{ url: "/og-image.png", width: 1200, height: 630, alt: "Jeo Stone Studio: slab layout with pieces placed on a marble slab" }],
  },
  twitter: {
    card: "summary_large_image",
    title: "Jeo Stone Studio · See it before you cut it",
    description: "Slab layout, vein matching, 3D preview and cut lists for stone fabricators.",
    images: ["/og-image.png"],
  },
};

export const viewport: Viewport = {
  themeColor: "#20282d",
  colorScheme: "dark",
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="" />
        <link
          rel="stylesheet"
          href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&display=swap"
        />
      </head>
      <body className="antialiased">{children}</body>
    </html>
  );
}
