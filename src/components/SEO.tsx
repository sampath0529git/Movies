'use client';

import { useEffect } from 'react';
import { MediaItem } from '../types';

interface SEOProps {
  title?: string;
  description?: string;
  type?: 'website' | 'video.movie' | 'video.tv_show';
  item?: MediaItem;
  url?: string;
  keywords?: string[];
  image?: string;
}

export default function SEO({ title, description, type = 'website', item, url, keywords, image }: SEOProps) {
  const siteName = "MovieZen";
  const defaultDescription = "Stream free HD movies and TV shows on Moviezen. Watch latest films, popular series, and top IMDB hits online with smooth streaming. No signup required.";
  
  const rawUrl = url || (typeof window !== 'undefined' ? window.location.href : '');
  let currentUrl = rawUrl;
  if (rawUrl) {
    try {
      // Clean up URL to remove query parameters and hashes for canonical tag
      const urlObj = new URL(rawUrl);
      let pathname = urlObj.pathname;
      if (pathname.length > 1 && pathname.endsWith('/')) {
        pathname = pathname.slice(0, -1);
      }
      
      // Enforce slug-based canonical for media items
      if (item && item.type) {
        const typePath = item.type === 'MOVIE' ? 'movie' : 'tv';
        const definitivePath = `/${typePath}/${item.slug || item.id}`;
        if (pathname.startsWith(`/${typePath}/`)) {
          pathname = definitivePath;
        }
      }
      
      currentUrl = `https://moviezen.me${pathname}`;
    } catch (e) {
      currentUrl = rawUrl.split('?')[0].split('#')[0];
    }
  }

  // Base details based on item
  const formattedTitle = item 
    ? (item.seoTitle || `Watch ${item.title} ${item.year ? `(${item.year})` : ''} Online Free | Full ${item.type === 'MOVIE' ? 'Movie' : 'TV Show'} HD - ${siteName}`) 
    : (title ? `${title} | ${siteName}` : `Watch Free Movies Online HD | Moviezen Streaming TV Shows`);

  const safeDescription = typeof item?.description === "string" ? item.description : "";
  const formattedDescription = item
    ? (item.metaDescription || `100% Free! Watch ${item.title} ${item.year ? `(${item.year})` : ''} online in HD quality (1080p/720p). NO account required. ${safeDescription.substring(0, 100) || defaultDescription}...`)
    : (description || defaultDescription);

  const defaultKeywords = [
    "free movie streaming websites", 
    "free online movie streaming sites", 
    "free sites to watch movies",
    "watch movies online", 
    "free movies", 
    "HD movies", 
    "stream tv shows", 
    "watch online free"
  ];
  const safeGenres = Array.isArray(item?.genres)
    ? item.genres.filter((g): g is string => typeof g === "string" && g.trim().length > 0)
    : [];
  const safeCast = Array.isArray(item?.cast)
    ? item.cast.map((c) => String(c || "").trim()).filter(Boolean)
    : typeof item?.cast === "string"
      ? (item.cast as string).split(",").map((c) => c.trim()).filter(Boolean)
      : [];
  const formattedKeywords = item 
    ? (Array.isArray(item.keywords) && item.keywords.length > 0 ? item.keywords : ["watch " + item.title + " free online", item.title + " " + (item.year || "") + " full movie HD", "free streaming no signup", "no registration required", item.title + " 1080p free", "watch without geoblocking", (safeGenres[0] || item.genre) || ""].filter(Boolean))
    : (keywords || defaultKeywords);

  // Helper to convert duration string (e.g. "2h 30m" or "120m") to ISO 8601 duration
  const formatDuration = (durationStr?: string) => {
    if (typeof durationStr !== "string" || !durationStr) return undefined;
    let hours = 0;
    let minutes = 0;
    
    const hMatch = durationStr.match(/(\d+)\s*h/i);
    const mMatch = durationStr.match(/(\d+)\s*m/i);
    
    if (hMatch) hours = parseInt(hMatch[1], 10);
    if (mMatch) minutes = parseInt(mMatch[1], 10);
    
    if (!hMatch && !mMatch) {
        const justNumbers = durationStr.replace(/\D/g, '');
        if (justNumbers.length > 0) {
            minutes = parseInt(justNumbers, 10);
        }
    }
    return `PT${hours}H${minutes}M`;
  };

  // Generate JSON-LD schema
  let schemaData = null;

  if (item) {
    if (item.schemaMarkup) {
      try {
        schemaData = typeof item.schemaMarkup === 'string' ? JSON.parse(item.schemaMarkup) : item.schemaMarkup;
      } catch (err) {
        console.error("Failed to parse schemaMarkup", err);
      }
    }

    if (!schemaData) {
      const isMovie = item.type === 'MOVIE';
      const schemaType = isMovie ? 'Movie' : 'TVSeries';
      const parsedDuration = formatDuration(item.duration) || (isMovie ? "PT1H30M" : undefined);
      const allGenres = safeGenres.length > 0 ? safeGenres : (item.genre ? [String(item.genre)] : undefined);
      
      schemaData = {
        "@context": "https://schema.org",
        "@type": schemaType,
        "name": item.title,
        "image": item.imageUrl || item.bannerUrl,
        "description": formattedDescription,
        ...(item.year && { "datePublished": `${item.year}-01-01` }),
        ...(allGenres && { "genre": allGenres }),
        ...(safeCast.length > 0 && {
          "actor": safeCast.map(c => ({
            "@type": "Person",
            "name": c
          }))
        }),
        "aggregateRating": item.rating ? {
          "@type": "AggregateRating",
          "ratingValue": item.rating,
          "bestRating": "10",
          "ratingCount": "100" 
        } : undefined,
        "contentRating": isMovie ? "PG-13" : "TV-14", // Fallback ratings
        // Video objects structure for rich snippets
        "video": {
          "@type": "VideoObject",
          "name": item.title,
          "description": formattedDescription,
          "thumbnailUrl": item.bannerUrl || item.heroUrl || item.imageUrl || "https://moviezen.me/apple-touch-icon.png",
          "uploadDate": item.year ? `${item.year}-01-01T00:00:00Z` : new Date().toISOString(),
          "embedUrl": currentUrl,
          ...(item.videoUrl && { "contentUrl": item.videoUrl }),
          "duration": parsedDuration || "PT1H30M"
        }
      };
    }
  }

  // Prepare Breadcrumbs Schema
  let breadcrumbSchema = null;
  if (item && currentUrl) {
    breadcrumbSchema = {
      "@context": "https://schema.org",
      "@type": "BreadcrumbList",
      "itemListElement": [
        {
          "@type": "ListItem",
          "position": 1,
          "name": "Home",
          "item": currentUrl.split('/').slice(0, 3).join('/') // Extracts origin like https://moviezen.me
        },
        {
          "@type": "ListItem",
          "position": 2,
          "name": item.type === 'MOVIE' ? 'Movies' : 'TV Shows',
          "item": `${currentUrl.split('/').slice(0, 3).join('/')}/${item.type === 'MOVIE' ? 'movies' : 'tv-series'}`
        },
        {
          "@type": "ListItem",
          "position": 3,
          "name": item.title,
          "item": currentUrl
        }
      ]
    };
  }

  useEffect(() => {
    if (formattedTitle) {
      document.title = formattedTitle;
    }
  }, [formattedTitle]);

  return (
    <>
      {schemaData && (
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(schemaData) }} />
      )}
      {breadcrumbSchema && (
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(breadcrumbSchema) }} />
      )}
    </>
  );
}
