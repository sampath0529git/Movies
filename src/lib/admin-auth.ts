import { NextRequest } from "next/server";
import { createClient } from "@supabase/supabase-js";

const DEAD_PLACEHOLDER_SUPABASE_HOST = "haeospomrrhjhkyxyfpq.supabase.co";

export function getAllowedAdminEmails(): string[] {
  const defaults = [
    "moviesclip808@gmail.com",
    "admin@admin.com",
    "sampat0529@gmail.com",
    "sampathwork888@gmail.com",
  ];
  const envList = process.env.NEXT_PUBLIC_ADMIN_EMAILS || process.env.VITE_ADMIN_EMAILS || "";
  if (envList) {
    for (const entry of envList.split(",")) {
      const clean = entry.trim().toLowerCase();
      if (clean) defaults.push(clean);
    }
  }
  return defaults.map((e) => e.toLowerCase());
}

function getSupabaseServerCredentials(): { url: string; anonKey: string } | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.VITE_SUPABASE_URL || "";
  const anonKey =
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY || "";
  if (!url || !anonKey || url.includes(DEAD_PLACEHOLDER_SUPABASE_HOST)) {
    return null;
  }
  return { url, anonKey };
}

export async function verifyAdminRequest(request: NextRequest): Promise<boolean> {
  const authHeader = request.headers.get("authorization") || "";
  const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
  if (!token) return false;

  const creds = getSupabaseServerCredentials();
  if (!creds) return false;

  const allowedEmails = getAllowedAdminEmails();

  try {
    const supabase = createClient(creds.url, creds.anonKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data, error } = await supabase.auth.getUser(token);
    if (error || !data?.user) return false;

    const user = data.user;
    if (
      user.app_metadata?.role === "admin" ||
      user.app_metadata?.is_admin === true ||
      user.user_metadata?.role === "admin"
    ) {
      return true;
    }

    const email = user.email?.toLowerCase();
    if (email && allowedEmails.includes(email)) {
      return true;
    }
  } catch {
    // ignore
  }

  return false;
}
