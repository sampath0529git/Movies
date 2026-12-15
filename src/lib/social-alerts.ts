'use client';

import { getActiveAuthBearerToken } from '../supabase';

export interface SocialAlertConfig {
  siteBaseUrl: string;
  telegramBotToken: string;
  telegramChatId: string;
  discordWebhookUrl: string;
  facebookPageId: string;
  facebookPageAccessToken: string;
  facebookWebhookUrl: string;
}

export interface MovieAlertInput {
  id?: string;
  slug?: string;
  title: string;
  type?: 'MOVIE' | 'TV';
  year?: string;
  quality?: string;
  rating?: string;
  genre?: string;
  genres?: string[];
  description?: string;
  imageUrl?: string;
  bannerUrl?: string;
  customMessage?: string;
}

export interface ChannelBroadcastResult {
  status: 'sent' | 'skipped' | 'error';
  message: string;
}

export interface BroadcastResponse {
  ok: boolean;
  watchUrl: string;
  sentCount: number;
  errorCount: number;
  results: {
    telegram: ChannelBroadcastResult;
    discord: ChannelBroadcastResult;
    facebook: ChannelBroadcastResult;
  };
}

const STORAGE_KEY = 'MOVIEZEN_ALERT_CONFIG';

export const DEFAULT_ALERT_CONFIG: SocialAlertConfig = {
  siteBaseUrl: 'https://moviezen.me',
  telegramBotToken: '',
  telegramChatId: '',
  discordWebhookUrl: '',
  facebookPageId: '',
  facebookPageAccessToken: '',
  facebookWebhookUrl: '',
};

export function getStoredAlertConfig(): SocialAlertConfig {
  if (typeof window === 'undefined') return { ...DEFAULT_ALERT_CONFIG };
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_ALERT_CONFIG };
    const parsed = JSON.parse(raw);
    return {
      ...DEFAULT_ALERT_CONFIG,
      ...(parsed && typeof parsed === 'object' ? parsed : {}),
    };
  } catch {
    return { ...DEFAULT_ALERT_CONFIG };
  }
}

export function saveStoredAlertConfig(config: SocialAlertConfig): void {
  if (typeof window === 'undefined') return;
  localStorage.setItem(STORAGE_KEY, JSON.stringify(config));
}

export function getConfiguredChannelFlags(config: SocialAlertConfig) {
  return {
    telegram: Boolean(config.telegramBotToken?.trim() && config.telegramChatId?.trim()),
    discord: Boolean(config.discordWebhookUrl?.trim()),
    facebook: Boolean(
      (config.facebookPageId?.trim() && config.facebookPageAccessToken?.trim()) ||
        config.facebookWebhookUrl?.trim()
    ),
  };
}

async function getAdminAuthToken(): Promise<string | null> {
  return await getActiveAuthBearerToken();
}

export async function broadcastMovieAlert(
  movie: MovieAlertInput,
  overrideConfig?: SocialAlertConfig
): Promise<BroadcastResponse> {
  const token = await getAdminAuthToken();
  if (!token) {
    throw new Error('Admin sign-in session is required to send social media alerts.');
  }

  const config = overrideConfig || getStoredAlertConfig();

  const res = await fetch('/api/social-alert', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
      movie,
      config,
    }),
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.error || `Failed to broadcast alert (HTTP ${res.status})`);
  }

  return data as BroadcastResponse;
}
