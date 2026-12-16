import { NextResponse } from "next/server";
import sitemap from "../sitemap";

export const revalidate = 3600;

export async function GET() {
  try {
    const entries = await sitemap();
    const escapeXml = (str: string) =>
      str
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&apos;");

    const urlsXml = entries
      .map((entry) => {
        let lastmod = new Date().toISOString();
        if (entry.lastModified) {
          const d = new Date(entry.lastModified);
          if (!Number.isNaN(d.getTime())) {
            lastmod = d.toISOString();
          }
        }
        return `
  <url>
    <loc>${escapeXml(String(entry.url || ""))}</loc>
    <lastmod>${lastmod}</lastmod>
    <changefreq>${entry.changeFrequency || "weekly"}</changefreq>
    <priority>${entry.priority ?? 0.8}</priority>
  </url>`;
      })
      .join("");

    const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${urlsXml}\n</urlset>`;

    return new NextResponse(xml, {
      status: 200,
      headers: {
        "Content-Type": "application/xml",
        "Cache-Control": "public, s-maxage=3600, stale-while-revalidate=86400",
      },
    });
  } catch (err) {
    console.warn("sitemap_index fallback:", err);
    const fallbackXml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>https://moviezen.me/</loc></url></urlset>`;
    return new NextResponse(fallbackXml, {
      status: 200,
      headers: {
        "Content-Type": "application/xml",
        "Cache-Control": "public, s-maxage=300, stale-while-revalidate=3600",
      },
    });
  }
}
