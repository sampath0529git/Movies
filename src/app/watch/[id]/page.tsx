import { Suspense } from "react";
import type { Metadata } from "next";
import { WatchSkeleton } from "@/components/Skeletons";
import { WatchRouteContent } from "@/components/WatchRouteContent";
import { buildWatchMetadata } from "@/lib/seo-schema";

export const revalidate = 300;

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  return buildWatchMetadata(id);
}

export default async function GenericWatchPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return (
    <Suspense fallback={<WatchSkeleton />}>
      <WatchRouteContent id={id} />
    </Suspense>
  );
}
