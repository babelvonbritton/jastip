import type { Metadata } from "next";
import LegalArticle from "@/features/settings/LegalArticle";
import { TERMS_PAGE } from "@/features/settings/legal";

export const metadata: Metadata = {
  title: "Syarat & Ketentuan — ByShu - JP",
};

export default function TermsPage() {
  return <LegalArticle page={TERMS_PAGE} />;
}
