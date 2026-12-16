import { NextRequest, NextResponse } from "next/server";
import { revalidateTag } from "next/cache";
import fs from "fs";
import path from "path";
import { verifyAdminRequest } from "@/lib/admin-auth";
import { hasServerTmdbApiKey, saveServerTmdbApiKey } from "@/lib/tmdb-server-key";
import {
  fetchSiteSettingsForServer,
  invalidateServerSiteSettingsCache,
} from "@/lib/server-media";

function getDataDir(): string {
  try {
    if (typeof process?.cwd === "function") {
      return path.resolve(process.cwd(), ".data");
    }
  } catch {}
  return "/tmp/.data";
}

function getSettingsFile(): string {
  return path.join(getDataDir(), "site-settings.json");
}

interface PersistedSiteSettings {
  adDirectLink: string;
  telegramLink: string;
  discordLink: string;
  facebookLink: string;
  adBannerHeader: string;
  adBannerHeaderMobile: string;
  adBannerWatchTop: string;
  adBannerWatchTopMobile: string;
  adBannerWatchBottom: string;
  adBannerWatchBottomMobile: string;
  adBannerInFeed: string;
  adBannerInFeedMobile: string;
  adBannerFooter: string;
  adBannerFooterMobile: string;
  showAdPlaceholders: boolean;
  shareNoticeEnabled: boolean;
  shareNoticeTitle: string;
  shareNoticeMessage: string;
  shareNoticeUrl: string;
  updatedAt: number;
}

const DEFAULT_SETTINGS: PersistedSiteSettings = {
  adDirectLink: "",
  telegramLink: "",
  discordLink: "",
  facebookLink: "",
  adBannerHeader: "",
  adBannerHeaderMobile: "",
  adBannerWatchTop: "",
  adBannerWatchTopMobile: "",
  adBannerWatchBottom: "",
  adBannerWatchBottomMobile: "",
  adBannerInFeed: "",
  adBannerInFeedMobile: "",
  adBannerFooter: "",
  adBannerFooterMobile: "",
  showAdPlaceholders: true,
  shareNoticeEnabled: true,
  shareNoticeTitle: "",
  shareNoticeMessage: "",
  shareNoticeUrl: "",
  updatedAt: 0,
};

let memorySettingsFallback: PersistedSiteSettings = { ...DEFAULT_SETTINGS };

function sanitizeUrl(raw: unknown): string {
  const trimmed = String(raw || "").trim().slice(0, 1000);
  if (!trimmed) return "";
  if (/^(javascript|data|vbscript):/i.test(trimmed)) return "";
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  return `https://${trimmed}`;
}

function sanitizeBanner(raw: unknown): string {
  return String(raw || "").trim().slice(0, 10000);
}

function sanitizeText(raw: unknown, maxLen: number): string {
  return String(raw || "").trim().slice(0, maxLen);
}

function readSettingsFile(): PersistedSiteSettings {
  try {
    const settingsFile = getSettingsFile();
    if (typeof fs?.existsSync !== "function" || !fs.existsSync(settingsFile)) {
      return { ...memorySettingsFallback };
    }
    const raw = fs.readFileSync(settingsFile, "utf8");
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") {
      return { ...memorySettingsFallback };
    }
    const resolved: PersistedSiteSettings = {
      adDirectLink: sanitizeUrl(parsed.adDirectLink),
      telegramLink: sanitizeUrl(parsed.telegramLink),
      discordLink: sanitizeUrl(parsed.discordLink),
      facebookLink: sanitizeUrl(parsed.facebookLink),
      adBannerHeader: sanitizeBanner(parsed.adBannerHeader),
      adBannerHeaderMobile: sanitizeBanner(parsed.adBannerHeaderMobile),
      adBannerWatchTop: sanitizeBanner(parsed.adBannerWatchTop),
      adBannerWatchTopMobile: sanitizeBanner(parsed.adBannerWatchTopMobile),
      adBannerWatchBottom: sanitizeBanner(parsed.adBannerWatchBottom),
      adBannerWatchBottomMobile: sanitizeBanner(parsed.adBannerWatchBottomMobile),
      adBannerInFeed: sanitizeBanner(parsed.adBannerInFeed),
      adBannerInFeedMobile: sanitizeBanner(parsed.adBannerInFeedMobile),
      adBannerFooter: sanitizeBanner(parsed.adBannerFooter),
      adBannerFooterMobile: sanitizeBanner(parsed.adBannerFooterMobile),
      showAdPlaceholders: typeof parsed.showAdPlaceholders === "boolean" ? parsed.showAdPlaceholders : true,
      shareNoticeEnabled: typeof parsed.shareNoticeEnabled === "boolean" ? parsed.shareNoticeEnabled : true,
      shareNoticeTitle: sanitizeText(parsed.shareNoticeTitle, 120),
      shareNoticeMessage: sanitizeText(parsed.shareNoticeMessage, 300),
      shareNoticeUrl: sanitizeUrl(parsed.shareNoticeUrl),
      updatedAt: typeof parsed.updatedAt === "number" ? parsed.updatedAt : 0,
    };
    memorySettingsFallback = resolved;
    return resolved;
  } catch {
    return { ...memorySettingsFallback };
  }
}

function writeSettingsFile(settings: PersistedSiteSettings) {
  memorySettingsFallback = settings;
  try {
    const dataDir = getDataDir();
    const settingsFile = getSettingsFile();
    if (!fs.existsSync(dataDir)) {
      fs.mkdirSync(dataDir, { recursive: true });
    }
    const tmpFile = `${settingsFile}.tmp`;
    fs.writeFileSync(tmpFile, JSON.stringify(settings, null, 2), "utf8");
    fs.renameSync(tmpFile, settingsFile);
  } catch {
    // Ephemeral/read-only runtimes (e.g., Cloudflare Workers) fall back to memorySettingsFallback
  }
}

export async function GET() {
  try {
    const [serverSettings, hasTmdbApiKey] = await Promise.all([
      fetchSiteSettingsForServer(),
      hasServerTmdbApiKey(),
    ]);
    const localSettings = readSettingsFile();
    const settings =
      localSettings.updatedAt > (Number(serverSettings?.updatedAt) || 0)
        ? localSettings
        : { ...localSettings, ...serverSettings };
    return NextResponse.json(
      { ok: true, settings, hasTmdbApiKey },
      {
        headers: {
          "Cache-Control": "public, s-maxage=300, stale-while-revalidate=600",
        },
      }
    );
  } catch {
    return NextResponse.json(
      { ok: true, settings: { ...memorySettingsFallback }, hasTmdbApiKey: false },
      {
        headers: {
          "Cache-Control": "public, s-maxage=60, stale-while-revalidate=300",
        },
      }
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
      return NextResponse.json({ error: "Invalid settings payload" }, { status: 400 });
    }

    const current = readSettingsFile();
    const next: PersistedSiteSettings = {
      adDirectLink:
        "adDirectLink" in body ? sanitizeUrl(body.adDirectLink) : current.adDirectLink,
      telegramLink:
        "telegramLink" in body ? sanitizeUrl(body.telegramLink) : current.telegramLink,
      discordLink:
        "discordLink" in body ? sanitizeUrl(body.discordLink) : current.discordLink,
      facebookLink:
        "facebookLink" in body ? sanitizeUrl(body.facebookLink) : current.facebookLink,
      adBannerHeader:
        "adBannerHeader" in body ? sanitizeBanner(body.adBannerHeader) : current.adBannerHeader,
      adBannerHeaderMobile:
        "adBannerHeaderMobile" in body
          ? sanitizeBanner(body.adBannerHeaderMobile)
          : current.adBannerHeaderMobile,
      adBannerWatchTop:
        "adBannerWatchTop" in body
          ? sanitizeBanner(body.adBannerWatchTop)
          : current.adBannerWatchTop,
      adBannerWatchTopMobile:
        "adBannerWatchTopMobile" in body
          ? sanitizeBanner(body.adBannerWatchTopMobile)
          : current.adBannerWatchTopMobile,
      adBannerWatchBottom:
        "adBannerWatchBottom" in body
          ? sanitizeBanner(body.adBannerWatchBottom)
          : current.adBannerWatchBottom,
      adBannerWatchBottomMobile:
        "adBannerWatchBottomMobile" in body
          ? sanitizeBanner(body.adBannerWatchBottomMobile)
          : current.adBannerWatchBottomMobile,
      adBannerInFeed:
        "adBannerInFeed" in body ? sanitizeBanner(body.adBannerInFeed) : current.adBannerInFeed,
      adBannerInFeedMobile:
        "adBannerInFeedMobile" in body
          ? sanitizeBanner(body.adBannerInFeedMobile)
          : current.adBannerInFeedMobile,
      adBannerFooter:
        "adBannerFooter" in body ? sanitizeBanner(body.adBannerFooter) : current.adBannerFooter,
      adBannerFooterMobile:
        "adBannerFooterMobile" in body
          ? sanitizeBanner(body.adBannerFooterMobile)
          : current.adBannerFooterMobile,
      showAdPlaceholders:
        "showAdPlaceholders" in body
          ? body.showAdPlaceholders !== false
          : current.showAdPlaceholders,
      shareNoticeEnabled:
        "shareNoticeEnabled" in body
          ? body.shareNoticeEnabled !== false
          : current.shareNoticeEnabled,
      shareNoticeTitle:
        "shareNoticeTitle" in body
          ? sanitizeText(body.shareNoticeTitle, 120)
          : current.shareNoticeTitle,
      shareNoticeMessage:
        "shareNoticeMessage" in body
          ? sanitizeText(body.shareNoticeMessage, 300)
          : current.shareNoticeMessage,
      shareNoticeUrl:
        "shareNoticeUrl" in body
          ? sanitizeUrl(body.shareNoticeUrl)
          : current.shareNoticeUrl,
      updatedAt: Date.now(),
    };

    writeSettingsFile(next);
    invalidateServerSiteSettingsCache();
    try {
      revalidateTag("server-site-settings", { expire: 0 });
    } catch {}

    if ("tmdbApiKey" in body) {
      await saveServerTmdbApiKey(body.tmdbApiKey);
    }

    const hasTmdbApiKey = await hasServerTmdbApiKey();

    return NextResponse.json({
      ok: true,
      settings: next,
      hasTmdbApiKey,
    });
  } catch (error: any) {
    console.error("Failed to save site settings:", error);
    return NextResponse.json(
      { error: error?.message || "Failed to save site settings" },
      { status: 500 }
    );
  }
}
