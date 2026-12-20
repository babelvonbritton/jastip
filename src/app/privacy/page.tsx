import type { Metadata } from "next";
import LegalArticle from "@/features/settings/LegalArticle";
import { PRIVACY_PAGE } from "@/features/settings/legal";

export const metadata: Metadata = {
  title: "Kebijakan Privasi — ByShu - JP",
};

export default function PrivacyPage() {
  return <LegalArticle page={PRIVACY_PAGE} />;
}
