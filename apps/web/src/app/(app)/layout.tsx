import Document from "@/components/Document";
import { AppLanguage, LanguageScript } from "@/lib/i18n";
import { englishMetadata } from "@/lib/landing";

export const metadata = englishMetadata;

/** The app: one address per page, in the language of the visitor. Built in English, see lib/i18n.tsx. */
export default function AppLayout({ children }: { children: React.ReactNode }) {
  return (
    <Document lang="en" head={<LanguageScript />}>
      <AppLanguage>{children}</AppLanguage>
    </Document>
  );
}
