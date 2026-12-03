import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Jastip Invoice Pro",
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
      </head>
      <body>{children}</body>
    </html>
  );
}
