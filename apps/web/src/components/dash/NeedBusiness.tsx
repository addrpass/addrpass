"use client";

import Link from "next/link";
import { useI18n } from "@/lib/i18n";
import { useBusiness } from "./Shell";
import { Empty, Loading } from "./ui";

/** Renders its children once a business exists; otherwise points to where one is created. */
export default function NeedBusiness({ children }: { children: (b: import("@/lib/api").Business) => React.ReactNode }) {
  const { t } = useI18n();
  const { businesses, current } = useBusiness();
  if (businesses === null) return <Loading />;
  if (!current)
    return (
      <Empty title={t("Register a business first")} action={<Link href="/dashboard/business" className="btn">{t("Register a business")}</Link>}>
        {t("Keys, sign-in apps and deliveries belong to a business. Registering one takes a name and nothing else.")}
      </Empty>
    );
  return <>{children(current)}</>;
}
