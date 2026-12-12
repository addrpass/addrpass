import LandingPage from "@/components/LandingPage";
import { landingMetadata } from "@/lib/landing";
import type { Locale } from "@/lib/locales";

type Props = { params: Promise<{ lang: string }> };

export const generateMetadata = async ({ params }: Props) => landingMetadata((await params).lang as Locale);

export default async function Page({ params }: Props) {
  return <LandingPage locale={(await params).lang as Locale} />;
}
