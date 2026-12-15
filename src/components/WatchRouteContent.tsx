import { WatchPageClient } from "@/components/WatchPageClient";
import {
  fetchMediaItemForSEO,
  fetchSiteSettingsForServer,
} from "@/lib/server-media";
import { buildWatchJsonLd } from "@/lib/seo-schema";

export async function WatchRouteContent({ id }: { id: string }) {
  let item = null;
  let siteSettings = {};
  let primarySchema: Record<string, unknown> | null = null;
  let breadcrumbSchema: Record<string, unknown> | null = null;

  try {
    const [fetchedItem, fetchedSettings] = await Promise.all([
      fetchMediaItemForSEO(id),
      fetchSiteSettingsForServer(),
    ]);
    item = fetchedItem;
    siteSettings = fetchedSettings || {};
    const schemas = buildWatchJsonLd(item);
    primarySchema = schemas.primarySchema;
    breadcrumbSchema = schemas.breadcrumbSchema;
  } catch (err) {
    console.error("WatchRouteContent fallback:", err);
  }

  return (
    <>
      {primarySchema && (
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(primarySchema) }}
        />
      )}
      {breadcrumbSchema && (
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(breadcrumbSchema) }}
        />
      )}
      <WatchPageClient
        initialItem={item}
        initialSettings={siteSettings}
      />
    </>
  );
}
