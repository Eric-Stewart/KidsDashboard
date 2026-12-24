import type { Metadata } from "next";
import { Suspense } from "react";
import { getDashboardData } from "@/lib/data";
import { TonightView } from "@/components/tonight-view";

export const metadata: Metadata = {
  title: "Tonight",
};

export default async function Page() {
  const data = await getDashboardData();
  return (
    <Suspense>
      <TonightView data={data} />
    </Suspense>
  );
}
