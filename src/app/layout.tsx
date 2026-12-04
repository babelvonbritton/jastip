import type { Metadata } from "next";
import "./globals.css";
import PwaRegister from "@/components/PwaRegister";
import { withBasePath } from "@/lib/basePath";

export const metadata: Metadata = {
  title: "ByShu - JP",
  description:
    "Aplikasi pencatatan pesanan dan invoice untuk jasa titip (jastip) dari Jepang. Data tersimpan lokal di browser.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="id">
      <head>
        {/* First-paint dark theme: apply the stored toggle before the
            first render so a dark-mode user never sees a light flash.
            meta.settings is the source of truth; this only reads the
            localStorage mirror applyDarkMode() keeps in sync, and the
            shell re-applies the authoritative value once Dexie loads. */}
        <script
          dangerouslySetInnerHTML={{
            __html:
              "try{if(localStorage.getItem('jastip_dark')==='1'){document.documentElement.classList.add('dark')}}catch(e){}",
          }}
        />
        {/* PWA (v0.12.0): manifest + theme color + iOS home-screen
            icon, all relative to the configured base path so the same
            build works at /jastip and at a domain root. iOS has no
            install prompt — Add to Home Screen via Share. */}
        <link rel="manifest" href={withBasePath("/manifest.webmanifest")} />
        <meta name="theme-color" content="#7c2d12" />
        <link rel="icon" href={withBasePath("/favicon.ico")} sizes="any" />
        <link
          rel="icon"
          type="image/png"
          sizes="192x192"
          href={withBasePath("/icons/icon-192.png")}
        />
        <link rel="apple-touch-icon" href={withBasePath("/apple-touch-icon.png")} />
        <meta name="apple-mobile-web-app-capable" content="yes" />
        <meta name="apple-mobile-web-app-title" content="ByShu - JP" />
      </head>
      <body>
        <PwaRegister />
        {children}
      </body>
    </html>
  );
}
