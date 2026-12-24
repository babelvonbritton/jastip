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
        <script
          dangerouslySetInnerHTML={{
            __html:
              "try{if(localStorage.getItem('jastip_dark')==='1'){document.documentElement.classList.add('dark')}}catch(e){}",
          }}
        />
        <meta
          httpEquiv="Content-Security-Policy"
          content="default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https:; font-src 'self' data:; connect-src 'self' https:; worker-src 'self' blob:; manifest-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'"
        />
        <meta name="referrer" content="strict-origin-when-cross-origin" />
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
