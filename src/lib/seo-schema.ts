import type { Metadata } from "next";
import { fetchMediaItemForSEO, fetchCollectionForSEO } from "./server-media";

const DEFAULT_OG_IMAGE =
  "https://iillvnrkagibvnisuyth.supabase.co/storage/v1/object/public/moviezen/moviezenog.png";
const SITE_ORIGIN = "https://moviezen.me";

function safeMetadataUrl(raw?: unknown, fallback = DEFAULT_OG_IMAGE): string {
  if (!raw || typeof raw !== "string") return fallback;
  let cleaned = raw.trim().replace(/^['"]+|['"]+$/g, "");
  if (!cleaned || cleaned === "null" || cleaned === "undefined") return fallback;

  if (cleaned.startsWith("//")) {
    cleaned = `https:${cleaned}`;
  } else if (/^\/?[A-Za-z0-9]{20,}\.(?:jpg|jpeg|png|webp)$/i.test(cleaned)) {
    const cleanPath = cleaned.startsWith("/") ? cleaned : `/${cleaned}`;
    cleaned = `https://image.tmdb.org/t/p/w780${cleanPath}`;
  } else if (cleaned.startsWith("/") && !cleaned.startsWith("//")) {
    cleaned = `${SITE_ORIGIN}${cleaned}`;
  }

  try {
    const parsed = new URL(cleaned.replace(/\s+/g, "%20"));
    if (parsed.protocol === "https:" || parsed.protocol === "http:") {
      return parsed.toString();
    }
  } catch {
    // Fall back to default image below
  }
  return fallback;
}

function safeCanonicalUrl(pathType: string, rawSlugOrId: unknown, fallbackPath: string): string {
  const clean = String(rawSlugOrId || "").trim();
  if (!clean) return `${SITE_ORIGIN}${fallbackPath}`;
  try {
    const candidate = `${SITE_ORIGIN}/${pathType}/${encodeURIComponent(clean)}`;
    return new URL(candidate).toString();
  } catch {
    return `${SITE_ORIGIN}${fallbackPath}`;
  }
}

function formatDurationISO(durationStr?: string): string | undefined {
  if (!durationStr || typeof durationStr !== "string") return undefined;
  let hours = 0;
  let minutes = 0;
  const hMatch = durationStr.match(/(\d+)\s*h/i);
  const mMatch = durationStr.match(/(\d+)\s*m/i);
  if (hMatch) hours = parseInt(hMatch[1], 10);
  if (mMatch) minutes = parseInt(mMatch[1], 10);
  if (!hMatch && !mMatch) {
    const justNumbers = durationStr.replace(/\D/g, "");
    if (justNumbers.length > 0) minutes = parseInt(justNumbers, 10);
  }
  return `PT${hours}H${minutes}M`;
}

export async function buildWatchMetadata(idOrSlug: string): Promise<Metadata> {
  try {
    const item = await fetchMediaItemForSEO(idOrSlug);
    if (!item) {
      return {
        title: "Watch Online Free HD",
        description:
          "Stream free HD movies and TV shows on MovieZen without any registration.",
      };
    }

    const titleText = String(item.title || "Watch Online");
    const yearText = item.year ? `(${String(item.year)})` : "";
    const descPreview = String(item.description || "").substring(0, 100);
    const title =
      (typeof item.seoTitle === "string" && item.seoTitle.trim()) ||
      `Watch ${titleText} ${yearText} Online Free | Full ${item.type === "MOVIE" ? "Movie" : "TV Show"} HD - MovieZen`;
    const description =
      (typeof item.metaDescription === "string" && item.metaDescription.trim()) ||
      `100% Free! Watch ${titleText} ${yearText} online in 1080p or 720p HD. NO account required. ${descPreview}...`;
    const image = safeMetadataUrl(item.bannerUrl || item.imageUrl, DEFAULT_OG_IMAGE);
    const pathType = item.type === "MOVIE" ? "movie" : "tv";
    const canonicalUrl = safeCanonicalUrl(pathType, item.slug || item.id, `/${pathType}`);

    return {
      title,
      description,
      keywords: Array.isArray(item.keywords) ? item.keywords.map(String) : undefined,
      alternates: {
        canonical: canonicalUrl,
      },
      robots: {
        index: true,
        follow: true,
        "max-image-preview": "large",
        "max-snippet": -1,
        "max-video-preview": -1,
      },
      openGraph: {
        type: "video.movie",
        url: canonicalUrl,
        title,
        description,
        siteName: "MovieZen",
        images: [{ url: image, width: 1000, height: 1500 }],
      },
      twitter: {
        card: "summary_large_image",
        title,
        description,
        images: [image],
      },
      other: {
        "pinterest-rich-pin": "true",
      },
    };
  } catch (err) {
    console.warn("buildWatchMetadata fallback:", err);
    return {
      title: "Watch Online Free HD",
      description:
        "Stream free HD movies and TV shows on MovieZen without any registration.",
    };
  }
}

export function buildWatchJsonLd(item: any) {
  if (!item) return { primarySchema: null, breadcrumbSchema: null };

  try {
    const pathType = item.type === "MOVIE" ? "movie" : "tv";
    const canonicalUrl = safeCanonicalUrl(pathType, item.slug || item.id, `/${pathType}`);
    const image = safeMetadataUrl(item.bannerUrl || item.imageUrl, DEFAULT_OG_IMAGE);
    const titleText = String(item.title || "Watch Online");
    const yearText = item.year ? `(${String(item.year)})` : "";
    const descPreview = String(item.description || "").substring(0, 100);
    const desc =
      (typeof item.metaDescription === "string" && item.metaDescription.trim()) ||
      `100% Free! Watch ${titleText} ${yearText} online in 1080p or 720p HD. NO account required. ${descPreview}...`;

    const castList: string[] = Array.isArray(item.cast)
      ? item.cast.map((c: unknown) => String(c || "").trim()).filter(Boolean)
      : typeof item.cast === "string"
        ? item.cast
            .split(",")
            .map((c: string) => c.trim())
            .filter(Boolean)
        : [];

    let primarySchema: any = null;
    if (item.schemaMarkup) {
      try {
        primarySchema =
          typeof item.schemaMarkup === "string"
            ? JSON.parse(item.schemaMarkup)
            : item.schemaMarkup;
      } catch {
        primarySchema = null;
      }
    }

    if (!primarySchema) {
      const isMovie = item.type === "MOVIE";
      const parsedDuration =
        formatDurationISO(item.duration) || (isMovie ? "PT1H30M" : undefined);

      primarySchema = {
        "@context": "https://schema.org",
        "@type": isMovie ? "Movie" : "TVSeries",
        name: titleText,
        image,
        description: desc,
        datePublished: item.year ? `${String(item.year)}-01-01` : undefined,
        aggregateRating: item.rating
          ? {
              "@type": "AggregateRating",
              ratingValue: String(item.rating),
              bestRating: "10",
              ratingCount: "100",
            }
          : undefined,
        director: castList.length > 0 ? { "@type": "Person", name: castList[0] } : undefined,
        actor: castList.length > 0 ? castList.map((a) => ({ "@type": "Person", name: a })) : undefined,
        contentRating: isMovie ? "PG-13" : "TV-14",
        video: {
          "@type": "VideoObject",
          name: titleText,
          description: desc,
          thumbnailUrl: image || "https://moviezen.me/apple-touch-icon-1.png",
          uploadDate:
            item.year && /^\d{4}$/.test(String(item.year).trim())
              ? `${String(item.year).trim()}-01-01T00:00:00Z`
              : new Date().toISOString(),
          embedUrl: canonicalUrl,
          ...(typeof item.videoUrl === "string" && item.videoUrl ? { contentUrl: item.videoUrl } : {}),
          duration: parsedDuration || "PT1H30M",
        },
      };
    }

    const breadcrumbSchema = {
      "@context": "https://schema.org",
      "@type": "BreadcrumbList",
      itemListElement: [
        { "@type": "ListItem", position: 1, name: "Home", item: SITE_ORIGIN },
        {
          "@type": "ListItem",
          position: 2,
          name: item.type === "MOVIE" ? "Movies" : "TV Shows",
          item: `${SITE_ORIGIN}/${item.type === "MOVIE" ? "movies" : "tv-series"}`,
        },
        {
          "@type": "ListItem",
          position: 3,
          name: titleText,
          item: canonicalUrl,
        },
      ],
    };

    return { primarySchema, breadcrumbSchema };
  } catch (err) {
    console.warn("buildWatchJsonLd fallback:", err);
    return { primarySchema: null, breadcrumbSchema: null };
  }
}

export async function buildCollectionMetadata(slug: string): Promise<Metadata> {
  try {
    const colItem = await fetchCollectionForSEO(slug);
    if (!colItem) {
      return {
        title: "Movie Collection",
        description: "Explore curated movie & TV show collections in HD on MovieZen.",
      };
    }

    const canonicalUrl = safeCanonicalUrl("collections", colItem.slug || slug, "/collections");
    const title = `${String(colItem.title || "Movie Collection")} - Complete Movie Collection | MovieZen`;
    const description =
      (typeof colItem.description === "string" && colItem.description.trim()) ||
      `Explore ${String(colItem.title || "Movie Collection")} in HD on MovieZen.`;
    const image = safeMetadataUrl(colItem.backdropUrl || colItem.posterUrl, DEFAULT_OG_IMAGE);

    return {
      title,
      description,
      alternates: { canonical: canonicalUrl },
      openGraph: {
        type: "video.other",
        url: canonicalUrl,
        title,
        description,
        images: [{ url: image }],
      },
      twitter: {
        card: "summary_large_image",
        title,
        description,
        images: [image],
      },
    };
  } catch (err) {
    console.warn("buildCollectionMetadata fallback:", err);
    return {
      title: "Movie Collection",
      description: "Explore curated movie & TV show collections in HD on MovieZen.",
    };
  }
}

