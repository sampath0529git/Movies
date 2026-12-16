import type { Metadata } from "next";
import { CollectionsListPageClient } from "@/components/RouteWrappers";

export const revalidate = 300;

export const metadata: Metadata = {
  title: "Curated Movie Collections & Film Sagas",
  description:
    "Explore complete movie franchises, trilogies, director spotlights, and binge-worthy playlists in HD on MovieZen.",
  alternates: { canonical: "https://moviezen.me/collections" },
};

export default function CollectionsPage() {
  return <CollectionsListPageClient />;
}
