import { NextRequest, NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { verifyAdminRequest } from "@/lib/admin-auth";
import {
  fetchAllCollectionsForServer,
  invalidateServerCollectionsCache,
} from "@/lib/server-media";

export async function GET() {
  try {
    const collections = await fetchAllCollectionsForServer();
    return NextResponse.json(
      { ok: true, collections },
      {
        headers: {
          "Cache-Control": "public, s-maxage=300, stale-while-revalidate=600",
        },
      }
    );
  } catch (err: any) {
    return NextResponse.json(
      { ok: false, collections: [], error: err?.message || "Failed to load collections" },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  try {
    const isAuthorized = await verifyAdminRequest(request);
    if (!isAuthorized) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    invalidateServerCollectionsCache();
    try {
      revalidatePath("/collections");
      revalidatePath("/sitemap.xml");
    } catch {
      // Non-fatal in standalone/dev
    }

    return NextResponse.json({ ok: true, revalidatedAt: Date.now() });
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || "Failed to revalidate collections cache" },
      { status: 500 }
    );
  }
}
