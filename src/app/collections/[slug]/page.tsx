import type { Metadata } from "next";
import { CollectionDetailPageClient } from "@/components/RouteWrappers";
import { buildCollectionMetadata } from "@/lib/seo-schema";

export const revalidate = 300;

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  return buildCollectionMetadata(slug);
}

export default function CollectionDetailPage() {
  return <CollectionDetailPageClient />;
}
