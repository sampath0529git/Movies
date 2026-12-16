import { Suspense } from "react";
import type { Metadata } from "next";
import { HomePageClient } from "@/components/HomePageClient";
import { HomeSkeleton } from "@/components/Skeletons";
import { fetchHomeTrendingMedia } from "@/lib/server-media";

export const revalidate = 300;

export const metadata: Metadata = {
  title: "Watch Free Movies Online HD | Moviezen Streaming TV Shows",
  description:
    "Stream free HD movies and TV shows on Moviezen. Watch latest films, popular series, and top IMDB hits online with smooth streaming. No signup required.",
  keywords: [
    "free movie streaming websites",
    "free online movie streaming sites",
    "free sites to watch movies",
    "watch movies online",
    "free movies",
    "streaming",
  ],
  alternates: { canonical: "https://moviezen.me/" },
};

async function HomeContent() {
  let initialMedia: Awaited<ReturnType<typeof fetchHomeTrendingMedia>> = [];
  try {
    initialMedia = await fetchHomeTrendingMedia();
  } catch (err) {
    console.error("HomeContent fetch fallback:", err);
  }
  return <HomePageClient initialMedia={initialMedia} />;
}

export default function HomePage() {
  return (
    <Suspense fallback={<HomeSkeleton />}>
      <HomeContent />
    </Suspense>
  );
}
