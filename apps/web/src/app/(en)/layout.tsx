import Document from "@/components/Document";
import { englishMetadata } from "@/lib/landing";

export const metadata = englishMetadata;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return <Document lang="en">{children}</Document>;
}
