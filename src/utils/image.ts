export type ImageVariant = "thumb" | "poster" | "hero";

const TMDB_SIZE_MAP: Record<ImageVariant, string> = {
  thumb: "w185",
  poster: "w342",
  hero: "w780",
};

const TMDB_PATH_REGEX = /^\/?[A-Za-z0-9]{20,}\.(?:jpg|jpeg|png|webp)$/i;

export function optimizeImageUrl(
  url: string | undefined | null,
  variant: ImageVariant = "poster"
): string {
  if (!url || typeof url !== "string") return "";
  let trimmed = url.trim().replace(/^['"]+|['"]+$/g, "");
  if (!trimmed || trimmed === "null" || trimmed === "undefined") return "";

  if (trimmed.startsWith("//")) {
    trimmed = `https:${trimmed}`;
  }

  if (trimmed.startsWith("http://image.tmdb.org/")) {
    trimmed = trimmed.replace("http://image.tmdb.org/", "https://image.tmdb.org/");
  }

  const targetSize = TMDB_SIZE_MAP[variant];

  // Recover raw TMDB image paths saved without the base CDN origin
  if (TMDB_PATH_REGEX.test(trimmed)) {
    const cleanPath = trimmed.startsWith("/") ? trimmed : `/${trimmed}`;
    return `https://image.tmdb.org/t/p/${targetSize}${cleanPath}`;
  }

  // Rewrite TMDB image sizes to match display dimensions and save bandwidth
  if (trimmed.includes("image.tmdb.org/t/p/")) {
    return trimmed.replace(/\/t\/p\/(?:original|w\d+)\//, `/t/p/${targetSize}/`);
  }

  return trimmed;
}

export function isOptimizableImageSrc(url: string): boolean {
  if (!url) return false;
  if (url.startsWith("/") && !url.startsWith("//")) return true;
  try {
    const parsed = new URL(url);
    return parsed.protocol === "https:" || parsed.protocol === "http:";
  } catch {
    return false;
  }
}
