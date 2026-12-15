'use client';

import React from 'react';
import { BellRing } from 'lucide-react';
import toast from 'react-hot-toast';
import { normalizeExternalUrl, SiteSettings } from '../supabase';

export function TelegramIcon({ className = 'w-5 h-5' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
      <path d="M11.944 0A12 12 0 0 0 0 12a12 12 0 0 0 12 12 12 12 0 0 0 12-12A12 12 0 0 0 12 0a12 12 0 0 0-.056 0zm4.962 7.224c.1-.002.321.023.465.14a.506.506 0 0 1 .171.325c.016.093.036.306.02.472-.18 1.898-.962 6.502-1.36 8.627-.168.9-.499 1.201-.82 1.23-.696.065-1.225-.46-1.9-.902-1.056-.693-1.653-1.124-2.678-1.8-1.185-.78-.417-1.21.258-1.91.177-.184 3.247-2.977 3.307-3.23.007-.032.014-.15-.056-.212s-.174-.041-.249-.024c-.106.024-1.793 1.14-5.061 3.345-.48.33-.913.49-1.302.48-.428-.008-1.252-.241-1.865-.44-.752-.245-1.349-.374-1.297-.789.027-.216.325-.437.893-.663 3.498-1.524 5.83-2.529 6.998-3.014 3.332-1.386 4.025-1.627 4.476-1.635z" />
    </svg>
  );
}

export function DiscordIcon({ className = 'w-5 h-5' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
      <path d="M20.317 4.3698a19.7913 19.7913 0 00-4.8851-1.5152.0741.0741 0 00-.0785.0371c-.211.3753-.4447.8648-.6083 1.2495-1.8447-.2762-3.68-.2762-5.4868 0-.1636-.3933-.4058-.8742-.6177-1.2495a.077.077 0 00-.0785-.037 19.7363 19.7363 0 00-4.8852 1.515.0699.0699 0 00-.0321.0277C.5334 9.0458-.319 13.5799.0992 18.0578a.0824.0824 0 00.0312.0561c2.0528 1.5076 4.0413 2.4228 5.9929 3.0294a.0777.0777 0 00.0842-.0276c.4616-.6304.8731-1.2952 1.226-1.9942a.076.076 0 00-.0416-.1057c-.6528-.2476-1.2743-.5495-1.8722-.8923a.077.077 0 01-.0076-.1277c.1258-.0943.2517-.1923.3718-.2914a.0743.0743 0 01.0776-.0105c3.9278 1.7933 8.18 1.7933 12.0614 0a.0739.0739 0 01.0785.0095c.1202.099.246.1981.3728.2924a.077.077 0 01-.0066.1276 12.2986 12.2986 0 01-1.873.8914.0766.0766 0 00-.0407.1067c.3604.698.7719 1.3628 1.225 1.9932a.076.076 0 00.0842.0286c1.961-.6067 3.9495-1.5219 6.0023-3.0294a.077.077 0 00.0313-.0552c.5004-5.177-.8382-9.6739-3.5485-13.6604a.061.061 0 00-.0312-.0286zM8.02 15.3312c-1.1825 0-2.1569-1.0857-2.1569-2.419 0-1.3332.9555-2.4189 2.157-2.4189 1.2108 0 2.1757 1.0952 2.1568 2.419 0 1.3332-.9555 2.4189-2.1569 2.4189zm7.9748 0c-1.1825 0-2.1569-1.0857-2.1569-2.419 0-1.3332.9554-2.4189 2.1569-2.4189 1.2108 0 2.1757 1.0952 2.1568 2.419 0 1.3332-.946 2.4189-2.1568 2.4189Z" />
    </svg>
  );
}

export function FacebookIcon({ className = 'w-5 h-5' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
      <path d="M24 12.073c0-6.627-5.373-12-12-12s-12 5.373-12 12c0 5.99 4.388 10.954 10.125 11.854v-8.385H7.078v-3.47h3.047V9.43c0-3.007 1.792-4.669 4.533-4.669 1.312 0 2.686.235 2.686.235v2.953H15.83c-1.491 0-1.956.925-1.956 1.874v2.25h3.328l-.532 3.47h-2.796v8.385C19.612 23.027 24 18.062 24 12.073z" />
    </svg>
  );
}

interface SocialAlertLinksProps {
  settings?: SiteSettings;
}

export default function SocialAlertLinks({ settings }: SocialAlertLinksProps) {
  const telegramUrl = normalizeExternalUrl(settings?.telegramLink);
  const discordUrl = normalizeExternalUrl(settings?.discordLink);
  const facebookUrl = normalizeExternalUrl(settings?.facebookLink);

  const channels = [
    {
      id: 'telegram',
      label: 'Telegram',
      url: telegramUrl,
      icon: (
        <span className="relative inline-flex items-center justify-center w-5 h-5 shrink-0">
          <span className="absolute inset-0.5 rounded-full bg-white" aria-hidden="true" />
          <TelegramIcon className="relative w-5 h-5 text-[#26A5E4]" />
        </span>
      ),
      buttonClasses:
        'bg-[#26A5E4]/15 border-[#26A5E4]/60 text-white hover:bg-[#26A5E4] hover:border-[#26A5E4] hover:shadow-[0_0_18px_rgba(38,165,228,0.45)]',
    },
    {
      id: 'discord',
      label: 'Discord',
      url: discordUrl,
      icon: (
        <span className="inline-flex items-center justify-center w-5 h-5 rounded-md bg-[#5865F2] text-white shrink-0 p-0.5">
          <DiscordIcon className="w-4 h-4 text-white" />
        </span>
      ),
      buttonClasses:
        'bg-[#5865F2]/15 border-[#5865F2]/60 text-white hover:bg-[#5865F2] hover:border-[#5865F2] hover:shadow-[0_0_18px_rgba(88,101,242,0.45)]',
    },
    {
      id: 'facebook',
      label: 'Facebook',
      url: facebookUrl,
      icon: (
        <span className="relative inline-flex items-center justify-center w-5 h-5 shrink-0">
          <span className="absolute inset-0.5 rounded-full bg-white" aria-hidden="true" />
          <FacebookIcon className="relative w-5 h-5 text-[#1877F2]" />
        </span>
      ),
      buttonClasses:
        'bg-[#1877F2]/15 border-[#1877F2]/60 text-white hover:bg-[#1877F2] hover:border-[#1877F2] hover:shadow-[0_0_18px_rgba(24,119,242,0.45)]',
    },
  ];

  const configuredChannels = channels.filter((c) => Boolean(c.url));
  const visibleChannels = configuredChannels.length > 0 ? configuredChannels : channels;

  return (
    <div className="w-full bg-[#141414] border border-[#2a2a2a] rounded-xl px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
      <div className="flex items-center gap-3 min-w-0">
        <div className="w-9 h-9 rounded-lg bg-red-600/15 border border-red-600/30 flex items-center justify-center shrink-0">
          <BellRing className="w-4 h-4 text-red-500" />
        </div>
        <div className="min-w-0">
          <div className="text-white font-bold text-sm tracking-tight leading-tight">
            Get Movie Alerts
          </div>
          <p className="text-xs text-gray-400 truncate">
            Join our channels for new movie &amp; episode updates
          </p>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2.5">
        {visibleChannels.map((channel) =>
          channel.url ? (
            <a
              key={channel.id}
              href={channel.url}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={`Join ${channel.label} for movie alerts`}
              className={`px-3.5 py-2 rounded-lg border font-semibold text-xs sm:text-sm flex items-center gap-2 transition-all duration-200 hover:scale-[1.03] ${channel.buttonClasses}`}
            >
              {channel.icon}
              <span>{channel.label}</span>
            </a>
          ) : (
            <button
              key={channel.id}
              type="button"
              onClick={() =>
                toast('Channel link not configured yet. Admins can set it in Admin Panel → Settings.', {
                  icon: '🔔',
                })
              }
              aria-label={`${channel.label} channel link not set`}
              className={`px-3.5 py-2 rounded-lg border font-semibold text-xs sm:text-sm flex items-center gap-2 transition-all duration-200 hover:scale-[1.03] ${channel.buttonClasses}`}
            >
              {channel.icon}
              <span>{channel.label}</span>
            </button>
          )
        )}
      </div>
    </div>
  );
}
