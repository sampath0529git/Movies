'use client';

import React, { useState, useEffect, useCallback } from 'react';
import toast from 'react-hot-toast';
import {
  Key,
  Save,
  Sparkles,
  AlertCircle,
  Film,
  Link as LinkIcon,
  Database,
  CheckCircle2,
  XCircle,
  RefreshCw,
  Copy,
  ChevronDown,
  ChevronUp,
  BellRing,
  Send,
  Megaphone,
  Trash2,
  Monitor,
  Smartphone,
  Share2,
} from 'lucide-react';
import FloatingShareNotice, {
  DEFAULT_SHARE_NOTICE_TITLE,
  DEFAULT_SHARE_NOTICE_MESSAGE,
} from '../FloatingShareNotice';
import {
  useSiteSettings,
  saveSiteSettings,
  testSupabaseConnection,
  SupabaseDiagnostics,
  supabaseProjectHost,
  isUsingCustomSupabaseEnv,
  getActiveAuthBearerToken,
} from '../../supabase';
import { TelegramIcon, DiscordIcon, FacebookIcon } from '../SocialAlertLinks';
import {
  SocialAlertConfig,
  DEFAULT_ALERT_CONFIG,
  getStoredAlertConfig,
  saveStoredAlertConfig,
  broadcastMovieAlert,
} from '../../lib/social-alerts';

const SUPABASE_ADMIN_SQL = `-- Run in Supabase Dashboard -> SQL Editor
CREATE TABLE IF NOT EXISTS public.media (
  id text PRIMARY KEY, title text NOT NULL, type text NOT NULL,
  image_url text, rating text, year text, quality text, genre text,
  country text, network text, description text, cast_list jsonb,
  seasons jsonb, featured boolean DEFAULT false, trending boolean DEFAULT false,
  custom_slug text, stream_url text, banner_url text, downloads jsonb,
  players jsonb, subtitles jsonb, created_at timestamptz DEFAULT now()
);
ALTER TABLE public.media ADD COLUMN IF NOT EXISTS banner_url text;
ALTER TABLE public.media ADD COLUMN IF NOT EXISTS downloads jsonb;
ALTER TABLE public.media ADD COLUMN IF NOT EXISTS players jsonb;
ALTER TABLE public.media ADD COLUMN IF NOT EXISTS subtitles jsonb;

CREATE TABLE IF NOT EXISTS public.collections (
  id text PRIMARY KEY, title text NOT NULL, slug text NOT NULL,
  description text DEFAULT '', backdrop_url text DEFAULT '', poster_url text DEFAULT '',
  category text DEFAULT 'Curated', featured boolean DEFAULT false,
  item_ids jsonb DEFAULT '[]'::jsonb, created_at timestamptz DEFAULT now(), updated_at timestamptz DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.settings (
  id text PRIMARY KEY, ad_direct_link text, telegram_link text, discord_link text, facebook_link text,
  ad_banner_header text, ad_banner_header_mobile text,
  ad_banner_watch_top text, ad_banner_watch_top_mobile text,
  ad_banner_watch_bottom text, ad_banner_watch_bottom_mobile text,
  ad_banner_in_feed text, ad_banner_in_feed_mobile text,
  ad_banner_footer text, ad_banner_footer_mobile text,
  show_ad_placeholders boolean DEFAULT true,
  created_at timestamptz DEFAULT now()
);
ALTER TABLE public.settings ADD COLUMN IF NOT EXISTS telegram_link text;
ALTER TABLE public.settings ADD COLUMN IF NOT EXISTS discord_link text;
ALTER TABLE public.settings ADD COLUMN IF NOT EXISTS facebook_link text;
ALTER TABLE public.settings ADD COLUMN IF NOT EXISTS ad_banner_header text;
ALTER TABLE public.settings ADD COLUMN IF NOT EXISTS ad_banner_header_mobile text;
ALTER TABLE public.settings ADD COLUMN IF NOT EXISTS ad_banner_watch_top text;
ALTER TABLE public.settings ADD COLUMN IF NOT EXISTS ad_banner_watch_top_mobile text;
ALTER TABLE public.settings ADD COLUMN IF NOT EXISTS ad_banner_watch_bottom text;
ALTER TABLE public.settings ADD COLUMN IF NOT EXISTS ad_banner_watch_bottom_mobile text;
ALTER TABLE public.settings ADD COLUMN IF NOT EXISTS ad_banner_in_feed text;
ALTER TABLE public.settings ADD COLUMN IF NOT EXISTS ad_banner_in_feed_mobile text;
ALTER TABLE public.settings ADD COLUMN IF NOT EXISTS ad_banner_footer text;
ALTER TABLE public.settings ADD COLUMN IF NOT EXISTS ad_banner_footer_mobile text;
ALTER TABLE public.settings ADD COLUMN IF NOT EXISTS show_ad_placeholders boolean DEFAULT true;
CREATE TABLE IF NOT EXISTS public.reports (
  id text PRIMARY KEY, user_id text, media_item_id text, reason text,
  details text, status text DEFAULT 'pending', created_at timestamptz DEFAULT now()
);
CREATE TABLE IF NOT EXISTS public.submissions (
  id text PRIMARY KEY, username_or_email text, user_id text, created_at timestamptz DEFAULT now()
);
CREATE TABLE IF NOT EXISTS public.watchlist (
  id text PRIMARY KEY, user_id text, media_item_id text, created_at timestamptz DEFAULT now()
);
CREATE TABLE IF NOT EXISTS public.favorites (
  id text PRIMARY KEY, user_id text, media_item_id text, created_at timestamptz DEFAULT now()
);

ALTER TABLE public.media ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.collections ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.reports ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.submissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.watchlist ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.favorites ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Allow all actions on media" ON public.media;
CREATE POLICY "Allow all actions on media" ON public.media FOR ALL USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "Allow all actions on collections" ON public.collections;
CREATE POLICY "Allow all actions on collections" ON public.collections FOR ALL USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "Allow all actions on settings" ON public.settings;
CREATE POLICY "Allow all actions on settings" ON public.settings FOR ALL USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "Allow all actions on reports" ON public.reports;
CREATE POLICY "Allow all actions on reports" ON public.reports FOR ALL USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "Allow all actions on submissions" ON public.submissions;
CREATE POLICY "Allow all actions on submissions" ON public.submissions FOR ALL USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "Allow all actions on watchlist" ON public.watchlist;
CREATE POLICY "Allow all actions on watchlist" ON public.watchlist FOR ALL USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "Allow all actions on favorites" ON public.favorites;
CREATE POLICY "Allow all actions on favorites" ON public.favorites FOR ALL USING (true) WITH CHECK (true);

INSERT INTO storage.buckets (id, name, public) VALUES ('files', 'files', true) ON CONFLICT (id) DO NOTHING;
DROP POLICY IF EXISTS "Public read access for files" ON storage.objects;
CREATE POLICY "Public read access for files" ON storage.objects FOR SELECT USING (bucket_id = 'files');
DROP POLICY IF EXISTS "Allow upload to files bucket" ON storage.objects;
CREATE POLICY "Allow upload to files bucket" ON storage.objects FOR INSERT WITH CHECK (bucket_id = 'files');`;

export default function AdminSettings() {
  const [aiApiKeys, setAiApiKeys] = useState('');
  const [aiModel, setAiModel] = useState('gemini-2.5-flash');
  const [tmdbApiKey, setTmdbApiKey] = useState('');
  const [serverHasTmdbKey, setServerHasTmdbKey] = useState<boolean | null>(null);

  const { settings, loading: settingsLoading, refresh: refreshSettings } = useSiteSettings();
  const [adDirectLink, setAdDirectLink] = useState('');
  const [telegramLink, setTelegramLink] = useState('');
  const [discordLink, setDiscordLink] = useState('');
  const [facebookLink, setFacebookLink] = useState('');
  const [savingSocial, setSavingSocial] = useState(false);

  const [adBannerHeader, setAdBannerHeader] = useState('');
  const [adBannerHeaderMobile, setAdBannerHeaderMobile] = useState('');
  const [adBannerWatchTop, setAdBannerWatchTop] = useState('');
  const [adBannerWatchTopMobile, setAdBannerWatchTopMobile] = useState('');
  const [adBannerWatchBottom, setAdBannerWatchBottom] = useState('');
  const [adBannerWatchBottomMobile, setAdBannerWatchBottomMobile] = useState('');
  const [adBannerInFeed, setAdBannerInFeed] = useState('');
  const [adBannerInFeedMobile, setAdBannerInFeedMobile] = useState('');
  const [adBannerFooter, setAdBannerFooter] = useState('');
  const [adBannerFooterMobile, setAdBannerFooterMobile] = useState('');
  const [savingBanners, setSavingBanners] = useState(false);

  const [shareNoticeEnabled, setShareNoticeEnabled] = useState(true);
  const [shareNoticeTitle, setShareNoticeTitle] = useState('');
  const [shareNoticeMessage, setShareNoticeMessage] = useState('');
  const [shareNoticeUrl, setShareNoticeUrl] = useState('');
  const [savingShareNotice, setSavingShareNotice] = useState(false);

  const [alertConfig, setAlertConfig] = useState<SocialAlertConfig>(DEFAULT_ALERT_CONFIG);
  const [testingBroadcast, setTestingBroadcast] = useState(false);

  const [diagnostics, setDiagnostics] = useState<SupabaseDiagnostics | null>(null);
  const [checkingSupabase, setCheckingSupabase] = useState(false);
  const [showSql, setShowSql] = useState(false);

  const runSupabaseCheck = useCallback(async (showToast = false) => {
    setCheckingSupabase(true);
    try {
      const result = await testSupabaseConnection();
      setDiagnostics(result);
      if (showToast) {
        if (result.connected) {
          toast.success('All Supabase tables and storage are connected!');
        } else {
          toast.error('Some Supabase tables or storage need setup.');
        }
      }
    } catch (err: any) {
      if (showToast) {
        toast.error(err?.message || 'Supabase connection test failed');
      }
    } finally {
      setCheckingSupabase(false);
    }
  }, []);

  useEffect(() => {
    runSupabaseCheck(false);
  }, [runSupabaseCheck]);

  useEffect(() => {
    if (!settingsLoading) {
      setAdDirectLink(settings.adDirectLink || '');
      setTelegramLink(settings.telegramLink || '');
      setDiscordLink(settings.discordLink || '');
      setFacebookLink(settings.facebookLink || '');
      setAdBannerHeader(settings.adBannerHeader || '');
      setAdBannerHeaderMobile(settings.adBannerHeaderMobile || '');
      setAdBannerWatchTop(settings.adBannerWatchTop || '');
      setAdBannerWatchTopMobile(settings.adBannerWatchTopMobile || '');
      setAdBannerWatchBottom(settings.adBannerWatchBottom || '');
      setAdBannerWatchBottomMobile(settings.adBannerWatchBottomMobile || '');
      setAdBannerInFeed(settings.adBannerInFeed || '');
      setAdBannerInFeedMobile(settings.adBannerInFeedMobile || '');
      setAdBannerFooter(settings.adBannerFooter || '');
      setAdBannerFooterMobile(settings.adBannerFooterMobile || '');
      setShareNoticeEnabled(settings.shareNoticeEnabled !== false);
      setShareNoticeTitle(settings.shareNoticeTitle || '');
      setShareNoticeMessage(settings.shareNoticeMessage || '');
      setShareNoticeUrl(settings.shareNoticeUrl || '');
    }
  }, [settings, settingsLoading]);

  useEffect(() => {
    const keys = localStorage.getItem('AI_API_KEYS');
    if (keys) {
      setAiApiKeys(keys);
    } else {
      const oldOpenRouter = localStorage.getItem('OPENROUTER_API_KEY');
      const oldGemini = localStorage.getItem('GEMINI_API_KEY');
      if (oldGemini) setAiApiKeys(oldGemini);
      else if (oldOpenRouter) setAiApiKeys(oldOpenRouter);
    }

    const model = localStorage.getItem('AI_MODEL');
    if (model) {
      setAiModel(model);
    } else {
      const oldModel = localStorage.getItem('OPENROUTER_MODEL');
      if (oldModel) setAiModel(oldModel);
    }

    const tmdbKey = localStorage.getItem('tmdbApiKey');
    if (tmdbKey) {
      setTmdbApiKey(tmdbKey);
    }

    (async () => {
      try {
        const res = await fetch('/api/settings', { cache: 'no-store' });
        if (!res.ok) return;
        const data = await res.json();
        const hasServerKey = Boolean(data?.hasTmdbApiKey);
        setServerHasTmdbKey(hasServerKey);
        if (!hasServerKey && tmdbKey?.trim()) {
          const token = await getActiveAuthBearerToken();
          if (token) {
            const syncRes = await fetch('/api/settings', {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${token}`,
              },
              body: JSON.stringify({ tmdbApiKey: tmdbKey.trim() }),
            });
            if (syncRes.ok) {
              setServerHasTmdbKey(true);
            }
          }
        }
      } catch {
        // Ignore background status check errors
      }
    })();

    setAlertConfig(getStoredAlertConfig());
  }, []);

  const handleSaveToken = () => {
    const keysToSave = aiApiKeys.split(',').map((k) => k.trim()).filter((k) => k);
    if (keysToSave.length === 0) {
      localStorage.removeItem('AI_API_KEYS');
      localStorage.removeItem('AI_MODEL');
      toast.success('AI API Keys removed.');
      return;
    }

    localStorage.setItem('AI_API_KEYS', keysToSave.join(','));
    localStorage.setItem('AI_MODEL', aiModel.trim() || 'gemini-2.5-flash');
    toast.success('AI API Keys & Model saved successfully!');
  };

  const handleSaveTmdbToken = async () => {
    const trimmed = tmdbApiKey.trim();
    if (!trimmed) {
      localStorage.removeItem('tmdbApiKey');
      try {
        const token = await getActiveAuthBearerToken();
        if (token) {
          const res = await fetch('/api/settings', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${token}`,
            },
            body: JSON.stringify({ tmdbApiKey: '' }),
          });
          if (res.ok) {
            const data = await res.json();
            setServerHasTmdbKey(Boolean(data?.hasTmdbApiKey));
          }
        }
      } catch {}
      toast.success('TMDB API Key removed.');
      return;
    }

    localStorage.setItem('tmdbApiKey', trimmed);
    try {
      const token = await getActiveAuthBearerToken();
      if (token) {
        const res = await fetch('/api/settings', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ tmdbApiKey: trimmed }),
        });
        if (res.ok) {
          const data = await res.json();
          setServerHasTmdbKey(Boolean(data?.hasTmdbApiKey));
        }
      }
    } catch {}
    toast.success('TMDB API Key saved successfully!');
  };

  const handleCopySql = async () => {
    try {
      await navigator.clipboard.writeText(SUPABASE_ADMIN_SQL);
      toast.success('Supabase Setup SQL copied to clipboard!');
    } catch {
      toast.error('Unable to copy automatically — select the SQL block manually.');
    }
  };

  return (
    <div className="flex flex-col gap-6 animate-in fade-in slide-in-from-bottom-4 duration-500">
      <div className="flex items-center justify-between">
        <h2 className="text-2xl font-black text-white uppercase tracking-tight">System Settings</h2>
      </div>

      {/* Supabase Connection & Schema Diagnostics Card */}
      <div className="bg-[#111111] border border-[#2a2a2a] rounded-2xl p-6 md:p-8">
        <div className="flex flex-col gap-5 max-w-3xl">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <h3 className="text-lg font-bold text-white flex items-center gap-2">
                <Database className="w-5 h-5 text-emerald-400" />
                Supabase Database &amp; Storage Connection
              </h3>
              <p className="text-sm text-gray-400 mt-1">
                Active mode:{' '}
                <span className="text-gray-200 font-mono">
                  {isUsingCustomSupabaseEnv ? supabaseProjectHost : 'Local Server Catalog (.data/media-catalog.json)'}
                </span>{' '}
                <span className="text-xs text-gray-500">
                  ({isUsingCustomSupabaseEnv ? 'Supabase Cloud DB' : 'Local Persistent Mode — add Supabase env vars for cloud hosting'})
                </span>
              </p>
            </div>

            <button
              type="button"
              onClick={() => runSupabaseCheck(true)}
              disabled={checkingSupabase}
              className="bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white px-4 py-2.5 rounded-xl font-bold text-xs transition-colors flex items-center gap-2 whitespace-nowrap self-start sm:self-auto"
            >
              <RefreshCw className={`w-4 h-4 ${checkingSupabase ? 'animate-spin' : ''}`} />
              {checkingSupabase ? 'Testing...' : 'Test Connection'}
            </button>
          </div>

          {diagnostics && (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {diagnostics.resources.map((res) => (
                <div
                  key={res.name}
                  className={`p-3 rounded-xl border text-xs flex flex-col gap-1 ${
                    res.ok
                      ? 'bg-emerald-500/5 border-emerald-500/20 text-emerald-300'
                      : 'bg-red-500/5 border-red-500/25 text-red-300'
                  }`}
                >
                  <div className="flex items-center justify-between font-bold">
                    <span className="font-mono">{res.name}</span>
                    {res.ok ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                    ) : (
                      <XCircle className="w-4 h-4 text-red-400 shrink-0" />
                    )}
                  </div>
                  <div className="text-[11px] opacity-80 truncate" title={res.error || undefined}>
                    {res.ok
                      ? res.name.startsWith('storage:')
                        ? 'Bucket ready'
                        : `${res.count ?? 0} records`
                      : res.error || 'Unavailable'}
                  </div>
                </div>
              ))}
            </div>
          )}

          <div className="bg-[#18181b] border border-[#2a2a2a] rounded-xl p-4 text-xs text-gray-300 space-y-2">
            <p>
              To connect your own Supabase project, set{' '}
              <code className="text-emerald-300 font-mono">NEXT_PUBLIC_SUPABASE_URL</code>,{' '}
              <code className="text-emerald-300 font-mono">NEXT_PUBLIC_SUPABASE_ANON_KEY</code>, and{' '}
              <code className="text-emerald-300 font-mono">NEXT_PUBLIC_ADMIN_EMAILS</code> in your
              environment secrets, then run the setup SQL in your Supabase SQL Editor.
            </p>
            <div className="flex flex-wrap items-center gap-3 pt-1">
              <button
                type="button"
                onClick={() => setShowSql((prev) => !prev)}
                className="px-3 py-1.5 bg-[#222222] hover:bg-[#2a2a2a] rounded-lg font-semibold text-white flex items-center gap-1.5 transition-colors"
              >
                {showSql ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                {showSql ? 'Hide Setup SQL' : 'View Setup SQL'}
              </button>
              <button
                type="button"
                onClick={handleCopySql}
                className="px-3 py-1.5 bg-[#222222] hover:bg-[#2a2a2a] rounded-lg font-semibold text-emerald-300 flex items-center gap-1.5 transition-colors"
              >
                <Copy className="w-3.5 h-3.5" />
                Copy Setup SQL
              </button>
            </div>
            {showSql && (
              <pre className="mt-3 p-3 bg-black/70 border border-[#2a2a2a] rounded-lg text-[11px] text-gray-300 font-mono overflow-x-auto max-h-64">
                {SUPABASE_ADMIN_SQL}
              </pre>
            )}
          </div>
        </div>
      </div>

      <div className="bg-[#111111] border border-[#2a2a2a] rounded-2xl p-6 md:p-8">
        <div className="flex flex-col gap-6 max-w-2xl">
          <div className="flex flex-col space-y-2">
            <h3 className="text-lg font-bold text-white flex items-center gap-2">
              <Sparkles className="w-5 h-5 text-purple-500" />
              AI Integration
            </h3>
            <p className="text-sm text-gray-400 leading-relaxed">
              Provide AI API keys (Google Gemini or OpenRouter) to enable automatic SEO content generation. For Gemini
              free tier, you can provide multiple keys separated by commas, and the system will automatically rotate
              them if one runs out of credits/quota.
            </p>
          </div>

          <div className="bg-[#222222]/10 border border-[#2a2a2a]/20 rounded-xl p-4 flex gap-3 text-red-400">
            <AlertCircle className="w-5 h-5 shrink-0 mt-0.5" />
            <div className="text-sm">
              <strong className="font-bold block mb-1">Important Note:</strong>
              Your API keys are stored in your browser&apos;s local storage and sent directly to Google or OpenRouter
              endpoints.
            </div>
          </div>

          <div className="space-y-4">
            <label className="text-xs font-bold text-gray-500 uppercase tracking-widest block">
              AI API Keys (Comma separated)
            </label>
            <div className="flex gap-4">
              <div className="relative flex-grow">
                <div className="absolute inset-y-0 left-0 pl-4 flex items-center pointer-events-none">
                  <Key className="h-5 w-5 text-gray-500" />
                </div>
                <input
                  type="password"
                  value={aiApiKeys}
                  onChange={(e) => setAiApiKeys(e.target.value)}
                  className="w-full bg-[#1a1a1a] border border-[#2a2a2a] rounded-xl text-white pl-11 pr-4 py-3 text-sm focus:outline-none focus:border-purple-500 focus:bg-[#222222] transition-colors"
                  placeholder="AIzaSy... or sk-or-..., AIzaSy..."
                />
              </div>
            </div>

            <label className="text-xs font-bold text-gray-500 uppercase tracking-widest block mt-4">AI Model</label>
            <div className="flex gap-4">
              <div className="relative flex-grow">
                <div className="absolute inset-y-0 left-0 pl-4 flex items-center pointer-events-none">
                  <Sparkles className="h-5 w-5 text-gray-500" />
                </div>
                <input
                  type="text"
                  value={aiModel}
                  onChange={(e) => setAiModel(e.target.value)}
                  className="w-full bg-[#1a1a1a] border border-[#2a2a2a] rounded-xl text-white pl-11 pr-4 py-3 text-sm focus:outline-none focus:border-purple-500 focus:bg-[#222222] transition-colors"
                  placeholder="e.g. gemini-2.5-flash or google/gemini-2.5-flash"
                />
              </div>
              <button
                onClick={handleSaveToken}
                className="bg-purple-600 hover:bg-purple-500 text-white px-6 py-3 rounded-xl font-bold text-sm transition-colors flex items-center gap-2 shadow-lg shadow-purple-900/20 whitespace-nowrap"
              >
                <Save className="w-4 h-4" />
                Save AI Settings
              </button>
            </div>
            <p className="text-xs text-gray-500">
              Get an API key from{' '}
              <a
                href="https://aistudio.google.com/app/apikey"
                target="_blank"
                rel="noreferrer"
                className="text-blue-400 hover:underline"
              >
                Google AI Studio
              </a>{' '}
              or{' '}
              <a
                href="https://openrouter.ai/keys"
                target="_blank"
                rel="noreferrer"
                className="text-blue-400 hover:underline"
              >
                OpenRouter
              </a>
              .
            </p>
          </div>
        </div>

        <div className="flex flex-col gap-6 max-w-2xl mt-12 border-t border-[#2a2a2a] pt-8">
          <div className="flex flex-col space-y-2">
            <h3 className="text-lg font-bold text-white flex items-center gap-2">
              <Film className="w-5 h-5 text-blue-500" />
              TMDB API Integration
            </h3>
            <p className="text-sm text-gray-400 leading-relaxed">
              Set your TMDB API Key to automatically fetch movie and TV show titles, descriptions, cast, posters, and
              background images directly from The Movie Database (TMDB).
            </p>
          </div>

          <div className="space-y-4">
            <label className="text-xs font-bold text-gray-500 uppercase tracking-widest block">TMDB API Key</label>
            <div className="flex gap-4">
              <div className="relative flex-grow">
                <div className="absolute inset-y-0 left-0 pl-4 flex items-center pointer-events-none">
                  <Key className="h-5 w-5 text-gray-500" />
                </div>
                <input
                  type="password"
                  value={tmdbApiKey}
                  onChange={(e) => setTmdbApiKey(e.target.value)}
                  className="w-full bg-[#1a1a1a] border border-[#2a2a2a] rounded-xl text-white pl-11 pr-4 py-3 text-sm focus:outline-none focus:border-blue-500 focus:bg-[#222222] transition-colors"
                  placeholder="eyJhbG..."
                />
              </div>
              <button
                onClick={handleSaveTmdbToken}
                className="bg-blue-600 hover:bg-blue-500 text-white px-6 py-3 rounded-xl font-bold text-sm transition-colors flex items-center gap-2 shadow-lg shadow-blue-900/20 whitespace-nowrap"
              >
                <Save className="w-4 h-4" />
                Save Key
              </button>
            </div>
            <p className="text-xs text-gray-500">
              Get an API key for free from{' '}
              <a
                href="https://developer.themoviedb.org/docs/getting-started"
                target="_blank"
                rel="noreferrer"
                className="text-blue-400 hover:underline"
              >
                TMDB Developers
              </a>
              .{' '}
              {serverHasTmdbKey === true ? (
                <span className="text-emerald-400 font-semibold">
                  Server cast-photo lookup active.
                </span>
              ) : serverHasTmdbKey === false ? (
                <span className="text-amber-400">
                  Save your key here or set TMDB_API_KEY in environment variables for TMDB cast photos.
                </span>
              ) : null}
            </p>
          </div>
        </div>

        <div className="flex flex-col gap-6 max-w-2xl mt-12 border-t border-[#2a2a2a] pt-8">
          <div className="flex flex-col space-y-2">
            <h3 className="text-lg font-bold text-white flex items-center gap-2">
              <BellRing className="w-5 h-5 text-red-500" />
              Movie Alerts &amp; Social Channels
            </h3>
            <p className="text-sm text-gray-400 leading-relaxed">
              Set your Telegram, Discord, and Facebook channel URLs so visitors can join for movie alerts and updates.
              These icons appear directly below the video player.
            </p>
          </div>

          <div className="space-y-4">
            <div>
              <label className="text-xs font-bold text-gray-500 uppercase tracking-widest block mb-2">
                Telegram Channel Link
              </label>
              <div className="relative">
                <div className="absolute inset-y-0 left-0 pl-4 flex items-center pointer-events-none">
                  <TelegramIcon className="h-5 w-5 text-[#26A5E4]" />
                </div>
                <input
                  type="url"
                  value={telegramLink}
                  onChange={(e) => setTelegramLink(e.target.value)}
                  className="w-full bg-[#1a1a1a] border border-[#2a2a2a] rounded-xl text-white pl-11 pr-4 py-3 text-sm focus:outline-none focus:border-[#26A5E4] focus:bg-[#222222] transition-colors"
                  placeholder="https://t.me/yourchannel"
                />
              </div>
            </div>

            <div>
              <label className="text-xs font-bold text-gray-500 uppercase tracking-widest block mb-2">
                Discord Server / Channel Link
              </label>
              <div className="relative">
                <div className="absolute inset-y-0 left-0 pl-4 flex items-center pointer-events-none">
                  <DiscordIcon className="h-5 w-5 text-[#5865F2]" />
                </div>
                <input
                  type="url"
                  value={discordLink}
                  onChange={(e) => setDiscordLink(e.target.value)}
                  className="w-full bg-[#1a1a1a] border border-[#2a2a2a] rounded-xl text-white pl-11 pr-4 py-3 text-sm focus:outline-none focus:border-[#5865F2] focus:bg-[#222222] transition-colors"
                  placeholder="https://discord.gg/yourinvite"
                />
              </div>
            </div>

            <div>
              <label className="text-xs font-bold text-gray-500 uppercase tracking-widest block mb-2">
                Facebook Page / Group Link
              </label>
              <div className="relative">
                <div className="absolute inset-y-0 left-0 pl-4 flex items-center pointer-events-none">
                  <FacebookIcon className="h-5 w-5 text-[#1877F2]" />
                </div>
                <input
                  type="url"
                  value={facebookLink}
                  onChange={(e) => setFacebookLink(e.target.value)}
                  className="w-full bg-[#1a1a1a] border border-[#2a2a2a] rounded-xl text-white pl-11 pr-4 py-3 text-sm focus:outline-none focus:border-[#1877F2] focus:bg-[#222222] transition-colors"
                  placeholder="https://facebook.com/yourpage"
                />
              </div>
            </div>

            <div className="pt-2">
              <button
                type="button"
                disabled={savingSocial}
                onClick={async () => {
                  setSavingSocial(true);
                  try {
                    await saveSiteSettings({ telegramLink, discordLink, facebookLink });
                    await refreshSettings();
                    toast.success('Social channel links saved!');
                  } catch (e: any) {
                    console.error('Save social links error: ', e);
                    toast.error(`Failed to save channel links: ${e?.message || 'Unknown error'}`);
                  } finally {
                    setSavingSocial(false);
                  }
                }}
                className="bg-red-600 hover:bg-red-500 disabled:opacity-50 text-white px-6 py-3 rounded-xl font-bold text-sm transition-colors flex items-center gap-2 shadow-lg shadow-red-900/20 whitespace-nowrap"
              >
                <Save className="w-4 h-4" />
                {savingSocial ? 'Saving...' : 'Save Channel Links'}
              </button>
            </div>
          </div>

          {/* Auto-Broadcast Credentials for One-Click Movie Alerts */}
          <div className="mt-4 pt-6 border-t border-[#2a2a2a] space-y-5">
            <div>
              <h4 className="text-base font-bold text-white flex items-center gap-2">
                <Send className="w-4 h-4 text-red-500" />
                Auto-Broadcast Credentials (1-Click Movie Alerts)
              </h4>
              <p className="text-xs text-gray-400 mt-1 leading-relaxed">
                Configure bot/webhook credentials so adding a movie can post alerts to Telegram, Discord, and Facebook
                in one click. Stored securely in your admin browser storage and executed server-side.
              </p>
            </div>

            <div>
              <label className="text-xs font-bold text-gray-500 uppercase tracking-widest block mb-2">
                Public Website Base URL (for Watch Links)
              </label>
              <input
                type="url"
                value={alertConfig.siteBaseUrl}
                onChange={(e) => setAlertConfig((prev) => ({ ...prev, siteBaseUrl: e.target.value }))}
                className="w-full bg-[#1a1a1a] border border-[#2a2a2a] rounded-xl text-white px-4 py-2.5 text-sm focus:outline-none focus:border-red-500 focus:bg-[#222222] transition-colors"
                placeholder="https://moviezen.me (leave blank to use current domain)"
              />
            </div>

            <div className="p-4 rounded-xl bg-[#18181b] border border-[#26A5E4]/25 space-y-3">
              <div className="flex items-center gap-2 text-sm font-bold text-white">
                <TelegramIcon className="w-4 h-4 text-[#26A5E4]" />
                Telegram Bot Broadcast
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="text-[11px] font-bold text-gray-400 uppercase block mb-1">Bot Token</label>
                  <input
                    type="password"
                    value={alertConfig.telegramBotToken}
                    onChange={(e) => setAlertConfig((prev) => ({ ...prev, telegramBotToken: e.target.value }))}
                    className="w-full bg-[#111111] border border-[#2a2a2a] rounded-lg text-white px-3 py-2 text-xs focus:outline-none focus:border-[#26A5E4]"
                    placeholder="123456789:AAH..."
                  />
                </div>
                <div>
                  <label className="text-[11px] font-bold text-gray-400 uppercase block mb-1">
                    Channel Username or ID
                  </label>
                  <input
                    type="text"
                    value={alertConfig.telegramChatId}
                    onChange={(e) => setAlertConfig((prev) => ({ ...prev, telegramChatId: e.target.value }))}
                    className="w-full bg-[#111111] border border-[#2a2a2a] rounded-lg text-white px-3 py-2 text-xs focus:outline-none focus:border-[#26A5E4]"
                    placeholder="@yourchannel or -1001234567890"
                  />
                </div>
              </div>
            </div>

            <div className="p-4 rounded-xl bg-[#18181b] border border-[#5865F2]/25 space-y-3">
              <div className="flex items-center gap-2 text-sm font-bold text-white">
                <DiscordIcon className="w-4 h-4 text-[#5865F2]" />
                Discord Webhook Broadcast
              </div>
              <div>
                <label className="text-[11px] font-bold text-gray-400 uppercase block mb-1">
                  Channel Webhook URL
                </label>
                <input
                  type="password"
                  value={alertConfig.discordWebhookUrl}
                  onChange={(e) => setAlertConfig((prev) => ({ ...prev, discordWebhookUrl: e.target.value }))}
                  className="w-full bg-[#111111] border border-[#2a2a2a] rounded-lg text-white px-3 py-2 text-xs focus:outline-none focus:border-[#5865F2]"
                  placeholder="https://discord.com/api/webhooks/..."
                />
              </div>
            </div>

            <div className="p-4 rounded-xl bg-[#18181b] border border-[#1877F2]/25 space-y-3">
              <div className="flex items-center gap-2 text-sm font-bold text-white">
                <FacebookIcon className="w-4 h-4 text-[#1877F2]" />
                Facebook Page Auto-Post (Graph API or Webhook)
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="text-[11px] font-bold text-gray-400 uppercase block mb-1">
                    Facebook Page ID
                  </label>
                  <input
                    type="text"
                    value={alertConfig.facebookPageId}
                    onChange={(e) => setAlertConfig((prev) => ({ ...prev, facebookPageId: e.target.value }))}
                    className="w-full bg-[#111111] border border-[#2a2a2a] rounded-lg text-white px-3 py-2 text-xs focus:outline-none focus:border-[#1877F2]"
                    placeholder="123456789012345"
                  />
                </div>
                <div>
                  <label className="text-[11px] font-bold text-gray-400 uppercase block mb-1">
                    Page Access Token
                  </label>
                  <input
                    type="password"
                    value={alertConfig.facebookPageAccessToken}
                    onChange={(e) => setAlertConfig((prev) => ({ ...prev, facebookPageAccessToken: e.target.value }))}
                    className="w-full bg-[#111111] border border-[#2a2a2a] rounded-lg text-white px-3 py-2 text-xs focus:outline-none focus:border-[#1877F2]"
                    placeholder="EAABsbCS..."
                  />
                </div>
              </div>
              <div>
                <label className="text-[11px] font-bold text-gray-400 uppercase block mb-1">
                  Or Automation Webhook URL (Make / Zapier / IFTTT)
                </label>
                <input
                  type="url"
                  value={alertConfig.facebookWebhookUrl}
                  onChange={(e) => setAlertConfig((prev) => ({ ...prev, facebookWebhookUrl: e.target.value }))}
                  className="w-full bg-[#111111] border border-[#2a2a2a] rounded-lg text-white px-3 py-2 text-xs focus:outline-none focus:border-[#1877F2]"
                  placeholder="https://hook.eu1.make.com/..."
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3 pt-1">
              <button
                type="button"
                onClick={() => {
                  saveStoredAlertConfig(alertConfig);
                  toast.success('Auto-broadcast credentials saved!');
                }}
                className="bg-[#222222] hover:bg-[#2a2a2a] border border-white/10 text-white px-5 py-2.5 rounded-xl font-bold text-sm transition-colors flex items-center gap-2"
              >
                <Save className="w-4 h-4" />
                Save Broadcast Credentials
              </button>

              <button
                type="button"
                disabled={testingBroadcast}
                onClick={async () => {
                  setTestingBroadcast(true);
                  try {
                    saveStoredAlertConfig(alertConfig);
                    const res = await broadcastMovieAlert(
                      {
                        title: 'MovieZen Test Alert',
                        type: 'MOVIE',
                        year: String(new Date().getFullYear()),
                        quality: '1080p HD',
                        rating: '8.5',
                        genres: ['Action', 'Sci-Fi'],
                        description: 'Test alert sent from MovieZen Admin Panel to verify your channels.',
                        customMessage: 'Test broadcast successful!',
                      },
                      alertConfig
                    );
                    const sent = Object.entries(res.results)
                      .filter(([, r]) => r.status === 'sent')
                      .map(([k]) => k);
                    const failed = Object.entries(res.results)
                      .filter(([, r]) => r.status === 'error')
                      .map(([k, r]) => `${k}: ${r.message}`);

                    if (sent.length > 0 && failed.length === 0) {
                      toast.success(`Test alert sent to: ${sent.join(', ')}!`);
                    } else if (sent.length > 0) {
                      toast.success(`Sent to ${sent.join(', ')}. Errors: ${failed.join(' | ')}`);
                    } else if (failed.length > 0) {
                      toast.error(failed.join(' | '));
                    } else {
                      toast('No broadcast credentials configured yet.', { icon: 'ℹ️' });
                    }
                  } catch (err: any) {
                    toast.error(err?.message || 'Test alert failed');
                  } finally {
                    setTestingBroadcast(false);
                  }
                }}
                className="bg-red-600/20 hover:bg-red-600/30 border border-red-500/40 disabled:opacity-50 text-red-200 px-5 py-2.5 rounded-xl font-bold text-sm transition-colors flex items-center gap-2"
              >
                <Send className="w-4 h-4" />
                {testingBroadcast ? 'Sending Test...' : 'Send Test Alert'}
              </button>
            </div>
          </div>
        </div>

        <div className="flex flex-col gap-6 max-w-3xl mt-12 border-t border-[#2a2a2a] pt-8">
          <div className="flex flex-col space-y-2">
            <h3 className="text-lg font-bold text-white flex items-center gap-2">
              <Megaphone className="w-5 h-5 text-amber-400" />
              Banner Ad Placements (Desktop &amp; Mobile)
            </h3>
            <p className="text-sm text-gray-400 leading-relaxed">
              Paste your HTML, JavaScript (&lt;script&gt;), iframe, or image banner codes from Adsterra, Monetag,
              HilltopAds, AdSense, or custom advertisers. Only the banner matching each visitor&apos;s device (Desktop
              or Mobile) will load.
            </p>
          </div>

          <div className="bg-amber-500/5 border border-amber-500/20 rounded-xl p-4 text-xs text-gray-300 space-y-1.5">
            <div className="font-bold text-amber-300">Should you add both Desktop and Mobile banner codes?</div>
            <p>
              • <strong>Adsterra / Monetag / Fixed-Size Banners:</strong> Paste <strong>both</strong> Desktop (
              <code className="text-amber-200">728×90 px</code>) and Mobile (
              <code className="text-sky-300">320×50 px</code> or <code className="text-sky-300">300×250 px</code>)
              codes so mobile visitors never get a clipped 728px banner.
            </p>
            <p>
              • <strong>Responsive Ads (e.g., AdSense Auto-size):</strong> Paste once in the{' '}
              <strong>Desktop / Responsive</strong> box and leave Mobile blank — it will automatically display on both
              Desktop and Mobile.
            </p>
          </div>

          <div className="space-y-4">
            {[
              {
                id: 'ad-banner-header',
                label: '1. Header Leaderboard (Home, Discover, Movies, TV Series)',
                desktopSize: '728×90 px (Leaderboard)',
                mobileSize: '320×50 px (Mobile Banner)',
                desktopValue: adBannerHeader,
                desktopSetter: setAdBannerHeader,
                mobileValue: adBannerHeaderMobile,
                mobileSetter: setAdBannerHeaderMobile,
              },
              {
                id: 'ad-banner-watch-top',
                label: '2. Watch Page — Above Video Player',
                desktopSize: '728×90 px (Leaderboard)',
                mobileSize: '320×50 px (Mobile Banner)',
                desktopValue: adBannerWatchTop,
                desktopSetter: setAdBannerWatchTop,
                mobileValue: adBannerWatchTopMobile,
                mobileSetter: setAdBannerWatchTopMobile,
              },
              {
                id: 'ad-banner-watch-bottom',
                label: '3. Watch Page — Below Player & Movie Alerts',
                desktopSize: '728×90 px (or 468×60 px)',
                mobileSize: '320×50 px (or 300×250 px)',
                desktopValue: adBannerWatchBottom,
                desktopSetter: setAdBannerWatchBottom,
                mobileValue: adBannerWatchBottomMobile,
                mobileSetter: setAdBannerWatchBottomMobile,
              },
              {
                id: 'ad-banner-in-feed',
                label: '4. Catalog & Watch Page In-Feed (Above Pagination / Related)',
                desktopSize: '728×90 px (or 300×250 px)',
                mobileSize: '300×250 px (Rectangle) or 320×50 px',
                desktopValue: adBannerInFeed,
                desktopSetter: setAdBannerInFeed,
                mobileValue: adBannerInFeedMobile,
                mobileSetter: setAdBannerInFeedMobile,
              },
              {
                id: 'ad-banner-footer',
                label: '5. Footer Leaderboard (All Public Pages)',
                desktopSize: '728×90 px (Leaderboard)',
                mobileSize: '320×100 px (or 320×50 px)',
                desktopValue: adBannerFooter,
                desktopSetter: setAdBannerFooter,
                mobileValue: adBannerFooterMobile,
                mobileSetter: setAdBannerFooterMobile,
              },
            ].map((slot) => {
              const hasDesktop = slot.desktopValue.trim().length > 0;
              const hasMobile = slot.mobileValue.trim().length > 0;
              const isConfigured = hasDesktop || hasMobile;
              return (
                <div key={slot.id} className="p-4 rounded-xl bg-[#18181b] border border-[#2a2a2a] space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-white/5">
                    <span className="text-sm font-bold text-white">{slot.label}</span>
                    <span
                      className={`text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded border ${
                        isConfigured
                          ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                          : 'bg-white/5 border-white/10 text-gray-400'
                      }`}
                    >
                      {hasDesktop && hasMobile
                        ? 'Desktop + Mobile'
                        : hasDesktop
                          ? 'Desktop / Fallback'
                          : hasMobile
                            ? 'Mobile Only'
                            : 'Empty'}
                    </span>
                  </div>

                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                    {/* Desktop / Responsive Box */}
                    <div className="space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <label
                          htmlFor={`${slot.id}-desktop`}
                          className="text-xs font-bold text-gray-200 flex items-center gap-1.5"
                        >
                          <Monitor className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                          Desktop / Responsive
                        </label>
                        {hasDesktop && (
                          <button
                            type="button"
                            onClick={() => slot.desktopSetter('')}
                            className="text-[11px] text-red-400 hover:text-red-300 font-semibold flex items-center gap-1"
                          >
                            <Trash2 className="w-3 h-3" />
                            Clear
                          </button>
                        )}
                      </div>
                      <div className="text-[11px] font-semibold text-amber-300/90 bg-amber-500/10 border border-amber-500/20 rounded-lg px-2.5 py-1 inline-block">
                        Size: {slot.desktopSize}
                      </div>
                      <textarea
                        id={`${slot.id}-desktop`}
                        rows={3}
                        maxLength={10000}
                        value={slot.desktopValue}
                        onChange={(e) => slot.desktopSetter(e.target.value)}
                        placeholder="<!-- Paste Desktop (or Responsive) banner code -->"
                        className="w-full bg-[#111111] border border-[#2a2a2a] rounded-xl text-gray-100 p-3 text-xs font-mono focus:outline-none focus:border-amber-500 transition-colors resize-y"
                      />
                      <div className="flex justify-end text-[10px] text-gray-500">
                        {slot.desktopValue.length.toLocaleString()} / 10,000
                      </div>
                    </div>

                    {/* Mobile Box */}
                    <div className="space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <label
                          htmlFor={`${slot.id}-mobile`}
                          className="text-xs font-bold text-gray-200 flex items-center gap-1.5"
                        >
                          <Smartphone className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                          Mobile Banner (Optional)
                        </label>
                        {hasMobile && (
                          <button
                            type="button"
                            onClick={() => slot.mobileSetter('')}
                            className="text-[11px] text-red-400 hover:text-red-300 font-semibold flex items-center gap-1"
                          >
                            <Trash2 className="w-3 h-3" />
                            Clear
                          </button>
                        )}
                      </div>
                      <div className="text-[11px] font-semibold text-sky-300/90 bg-sky-500/10 border border-sky-500/20 rounded-lg px-2.5 py-1 inline-block">
                        Size: {slot.mobileSize}
                      </div>
                      <textarea
                        id={`${slot.id}-mobile`}
                        rows={3}
                        maxLength={10000}
                        value={slot.mobileValue}
                        onChange={(e) => slot.mobileSetter(e.target.value)}
                        placeholder="<!-- Optional Mobile-specific banner code -->"
                        className="w-full bg-[#111111] border border-[#2a2a2a] rounded-xl text-gray-100 p-3 text-xs font-mono focus:outline-none focus:border-sky-500 transition-colors resize-y"
                      />
                      <div className="flex justify-end text-[10px] text-gray-500">
                        {slot.mobileValue.length.toLocaleString()} / 10,000
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}

            <div className="pt-1">
              <button
                type="button"
                disabled={savingBanners}
                onClick={async () => {
                  setSavingBanners(true);
                  try {
                    await saveSiteSettings({
                      adBannerHeader,
                      adBannerHeaderMobile,
                      adBannerWatchTop,
                      adBannerWatchTopMobile,
                      adBannerWatchBottom,
                      adBannerWatchBottomMobile,
                      adBannerInFeed,
                      adBannerInFeedMobile,
                      adBannerFooter,
                      adBannerFooterMobile,
                      showAdPlaceholders: false,
                    });
                    await refreshSettings();
                    toast.success('Banner ad placements saved!');
                  } catch (e: any) {
                    console.error('Save banner ads error:', e);
                    toast.error(`Failed to save banner ads: ${e?.message || 'Unknown error'}`);
                  } finally {
                    setSavingBanners(false);
                  }
                }}
                className="bg-amber-600 hover:bg-amber-500 disabled:opacity-50 text-white px-6 py-3 rounded-xl font-bold text-sm transition-colors flex items-center gap-2 shadow-lg shadow-amber-900/20 whitespace-nowrap"
              >
                <Save className="w-4 h-4" />
                {savingBanners ? 'Saving Banner Ads...' : 'Save Banner Ads'}
              </button>
            </div>
          </div>
        </div>

        <div className="flex flex-col gap-6 max-w-2xl mt-12 border-t border-[#2a2a2a] pt-8">
          <div className="flex flex-col space-y-2">
            <h3 className="text-lg font-bold text-white flex items-center gap-2">
              <LinkIcon className="w-5 h-5 text-green-500" />
              Ad Monetization (Pop-Under)
            </h3>
            <p className="text-sm text-gray-400 leading-relaxed">
              Configure a direct link (e.g., from Monetag) to open automatically in a new tab when users first click
              anywhere on the page (Pop-under). Saved directly to site settings.
            </p>
          </div>

          <div className="space-y-4">
            <label className="text-xs font-bold text-gray-500 uppercase tracking-widest block">
              Direct Ad Link URL
            </label>
            <div className="flex gap-4">
              <div className="relative flex-grow">
                <div className="absolute inset-y-0 left-0 pl-4 flex items-center pointer-events-none">
                  <LinkIcon className="h-5 w-5 text-gray-500" />
                </div>
                <input
                  type="url"
                  value={adDirectLink}
                  onChange={(e) => setAdDirectLink(e.target.value)}
                  className="w-full bg-[#1a1a1a] border border-[#2a2a2a] rounded-xl text-white pl-11 pr-4 py-3 text-sm focus:outline-none focus:border-green-500 focus:bg-[#222222] transition-colors"
                  placeholder="https://..."
                />
              </div>
              <button
                onClick={async () => {
                  try {
                    await saveSiteSettings({ adDirectLink });
                    await refreshSettings();
                    toast.success('Ad Link saved!');
                  } catch (e: any) {
                    console.error('Save error: ', e);
                    toast.error(`Failed to save Ad Link: ${e.message}`);
                  }
                }}
                className="bg-green-600 hover:bg-green-500 text-white px-6 py-3 rounded-xl font-bold text-sm transition-colors flex items-center gap-2 shadow-lg shadow-green-900/20 whitespace-nowrap"
              >
                <Save className="w-4 h-4" />
                Save Ad Link
              </button>
            </div>
          </div>
        </div>

        <div className="flex flex-col gap-6 max-w-3xl mt-12 border-t border-[#2a2a2a] pt-8">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex flex-col space-y-2">
              <h3 className="text-lg font-bold text-white flex items-center gap-2">
                <Share2 className="w-5 h-5 text-red-500" />
                Floating URL Share Notice (Bottom-Right Card)
              </h3>
              <p className="text-sm text-gray-400 leading-relaxed">
                Display a floating share prompt card so visitors can share your site URL on Reddit, WhatsApp, Telegram,
                X, Facebook, or copy the link in one click.
              </p>
            </div>
            <label className="inline-flex items-center gap-2.5 cursor-pointer shrink-0 bg-[#1a1a1a] border border-[#2a2a2a] px-3.5 py-2 rounded-xl">
              <input
                type="checkbox"
                checked={shareNoticeEnabled}
                onChange={(e) => setShareNoticeEnabled(e.target.checked)}
                className="w-4 h-4 accent-red-600 rounded"
              />
              <span className="text-xs font-bold text-white whitespace-nowrap">
                {shareNoticeEnabled ? 'Enabled' : 'Disabled'}
              </span>
            </label>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
            <div className="space-y-4">
              <div>
                <label className="text-xs font-bold text-gray-500 uppercase tracking-widest block mb-2">
                  Notice Title
                </label>
                <input
                  type="text"
                  maxLength={120}
                  value={shareNoticeTitle}
                  onChange={(e) => setShareNoticeTitle(e.target.value)}
                  className="w-full bg-[#1a1a1a] border border-[#2a2a2a] rounded-xl text-white px-4 py-3 text-sm focus:outline-none focus:border-red-500 focus:bg-[#222222] transition-colors"
                  placeholder={DEFAULT_SHARE_NOTICE_TITLE}
                />
              </div>

              <div>
                <label className="text-xs font-bold text-gray-500 uppercase tracking-widest block mb-2">
                  Notice Message
                </label>
                <textarea
                  rows={3}
                  maxLength={300}
                  value={shareNoticeMessage}
                  onChange={(e) => setShareNoticeMessage(e.target.value)}
                  className="w-full bg-[#1a1a1a] border border-[#2a2a2a] rounded-xl text-white px-4 py-3 text-sm focus:outline-none focus:border-red-500 focus:bg-[#222222] transition-colors resize-y"
                  placeholder={DEFAULT_SHARE_NOTICE_MESSAGE}
                />
              </div>

              <div>
                <label className="text-xs font-bold text-gray-500 uppercase tracking-widest block mb-2">
                  Share URL (Optional)
                </label>
                <input
                  type="url"
                  value={shareNoticeUrl}
                  onChange={(e) => setShareNoticeUrl(e.target.value)}
                  className="w-full bg-[#1a1a1a] border border-[#2a2a2a] rounded-xl text-white px-4 py-3 text-sm focus:outline-none focus:border-red-500 focus:bg-[#222222] transition-colors"
                  placeholder="https://moviezen.me (defaults to current site URL)"
                />
              </div>

              <button
                type="button"
                disabled={savingShareNotice}
                onClick={async () => {
                  setSavingShareNotice(true);
                  try {
                    await saveSiteSettings({
                      shareNoticeEnabled,
                      shareNoticeTitle,
                      shareNoticeMessage,
                      shareNoticeUrl,
                    });
                    await refreshSettings();
                    toast.success('Floating URL share notice settings saved!');
                  } catch (e: any) {
                    console.error('Save share notice error:', e);
                    toast.error(`Failed to save share notice: ${e?.message || 'Unknown error'}`);
                  } finally {
                    setSavingShareNotice(false);
                  }
                }}
                className="bg-red-600 hover:bg-red-500 disabled:opacity-50 text-white px-6 py-3 rounded-xl font-bold text-sm transition-colors flex items-center gap-2 shadow-lg shadow-red-900/20 whitespace-nowrap"
              >
                <Save className="w-4 h-4" />
                {savingShareNotice ? 'Saving...' : 'Save Share Notice'}
              </button>
            </div>

            <div className="space-y-2">
              <div className="text-xs font-bold text-gray-500 uppercase tracking-widest">
                Live Preview
              </div>
              <div className="p-4 rounded-2xl bg-[#090a0d] border border-[#222222]">
                <FloatingShareNotice
                  previewMode
                  previewTitle={shareNoticeTitle}
                  previewMessage={shareNoticeMessage}
                  previewUrl={shareNoticeUrl}
                />
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
