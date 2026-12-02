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
      <body>{children}</body>
    </html>
  );
}
