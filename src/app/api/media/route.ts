import { NextRequest, NextResponse } from "next/server";
import { revalidatePath, revalidateTag } from "next/cache";
import { verifyAdminRequest } from "@/lib/admin-auth";
import {
  readLocalMediaItems,
  findLocalMediaItem,
  upsertLocalMediaItem,
  deleteLocalMediaItem,
  DuplicateMediaError,
} from "@/lib/local-media-store";
import {
  invalidateServerMediaCache,
  fetchSharedMediaPool,
  fetchPaginatedMediaPool,
  fetchMediaItemForSEO,
  fetchActorMediaForServer,
} from "@/lib/server-media";

const PUBLIC_CACHE_HEADERS = {
  "Cache-Control": "public, s-maxage=300, stale-while-revalidate=600",
};

const NO_STORE_HEADERS = {
  "Cache-Control": "no-store, no-cache, must-revalidate",
};

function revalidateCatalogPaths() {
  invalidateServerMediaCache();
  try {
    revalidateTag("media-catalog", { expire: 0 });
    revalidatePath("/", "layout");
    revalidatePath("/movies");
    revalidatePath("/tv-series");
    revalidatePath("/discover");
  } catch {
    // Non-fatal in dev or standalone requests
  }
}

export async function GET(request: NextRequest) {
  try {
    const id = request.nextUrl.searchParams.get("id");
    const slug = request.nextUrl.searchParams.get("slug");
    const actor = request.nextUrl.searchParams.get("actor");
    const includeDrafts = request.nextUrl.searchParams.get("includeDrafts") === "1";

    if (id || slug) {
      const target = id || slug || "";
      const item = includeDrafts
        ? findLocalMediaItem(target)
        : await fetchMediaItemForSEO(target);
      return NextResponse.json(
        { ok: true, item },
        {
          headers: includeDrafts ? NO_STORE_HEADERS : PUBLIC_CACHE_HEADERS,
        }
      );
    }

    if (actor) {
      const items = await fetchActorMediaForServer(actor);
      return NextResponse.json(
        { ok: true, items, total: items.length },
        { headers: PUBLIC_CACHE_HEADERS }
      );
    }

    if (includeDrafts) {
      const allItems = readLocalMediaItems();
      return NextResponse.json(
        { ok: true, items: allItems, total: allItems.length, hasMore: false },
        { headers: NO_STORE_HEADERS }
      );
    }

    const rawType = (request.nextUrl.searchParams.get("type") || "").toUpperCase();
    const typeFilter = rawType === "MOVIE" || rawType === "TV" ? rawType : undefined;
    const hasPagination =
      request.nextUrl.searchParams.has("limit") || request.nextUrl.searchParams.has("offset");

    if (hasPagination || typeFilter) {
      const offsetParam = Number(request.nextUrl.searchParams.get("offset") || "0");
      const limitParam = Number(request.nextUrl.searchParams.get("limit") || "48");
      const { items, total, hasMore } = await fetchPaginatedMediaPool({
        type: typeFilter,
        offset: Number.isFinite(offsetParam) ? offsetParam : 0,
        limit: Number.isFinite(limitParam) ? limitParam : 48,
      });
      return NextResponse.json(
        { ok: true, items, total, hasMore },
        { headers: PUBLIC_CACHE_HEADERS }
      );
    }

    const items = await fetchSharedMediaPool();
    return NextResponse.json(
      { ok: true, items, total: items.length, hasMore: false },
      { headers: PUBLIC_CACHE_HEADERS }
    );
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || "Failed to read media catalog" },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  try {
    const isAuthorized = await verifyAdminRequest(request);
    if (!isAuthorized) {
      return NextResponse.json(
        { error: "Unauthorized: Admin authentication required" },
        { status: 401 }
      );
    }

    const body = await request.json().catch(() => null);
    if (!body || typeof body !== "object") {
      return NextResponse.json({ error: "Invalid media payload" }, { status: 400 });
    }

    const rawMode = request.nextUrl.searchParams.get("onDuplicate");
    const onDuplicate =
      rawMode === "skip" || rawMode === "update" ? rawMode : "throw";

    const saved = upsertLocalMediaItem(body, { onDuplicate });
    revalidateCatalogPaths();

    return NextResponse.json({ ok: true, item: saved });
  } catch (err: any) {
    if (err instanceof DuplicateMediaError) {
      return NextResponse.json(
        { error: err.message, duplicate: true, existingItem: err.existingItem },
        { status: 409 }
      );
    }
    return NextResponse.json(
      { error: err?.message || "Failed to save media item" },
      { status: 500 }
    );
  }
}

export async function PUT(request: NextRequest) {
  return POST(request);
}

export async function DELETE(request: NextRequest) {
  try {
    const isAuthorized = await verifyAdminRequest(request);
    if (!isAuthorized) {
      return NextResponse.json(
        { error: "Unauthorized: Admin authentication required" },
        { status: 401 }
      );
    }

    const id = request.nextUrl.searchParams.get("id") || "";
    if (!id) {
      return NextResponse.json({ error: "Missing media id" }, { status: 400 });
    }

    deleteLocalMediaItem(id);
    revalidateCatalogPaths();

    return NextResponse.json({ ok: true, id });
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || "Failed to delete media item" },
      { status: 500 }
    );
  }
}
