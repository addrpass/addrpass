import LandingPage from "@/components/LandingPage";
import { landingMetadata } from "@/lib/landing";

export const metadata = landingMetadata("en");

export default function Home() {
  return <LandingPage locale="en" />;
}
