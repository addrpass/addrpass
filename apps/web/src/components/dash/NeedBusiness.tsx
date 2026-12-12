"use client";

import Link from "next/link";
import { useBusiness } from "./Shell";
import { Empty, Loading } from "./ui";

/** Renders its children once a business exists; otherwise points to where one is created. */
export default function NeedBusiness({ children }: { children: (b: import("@/lib/api").Business) => React.ReactNode }) {
  const { businesses, current } = useBusiness();
  if (businesses === null) return <Loading />;
  if (!current)
    return (
      <Empty title="Register a business first" action={<Link href="/dashboard/business" className="btn">Register a business</Link>}>
        Keys, sign-in apps and deliveries belong to a business. Registering one takes a name and nothing else.
      </Empty>
    );
  return <>{children(current)}</>;
}
