'use client';

import React, { useEffect, useState } from 'react';
import { X, Forward } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import toast from 'react-hot-toast';
import { useSiteSettings } from '../supabase';

const DISMISS_STORAGE_KEY = 'moviezen_share_notice_dismissed';

export const DEFAULT_SHARE_NOTICE_TITLE = 'MovieZen';
export const DEFAULT_SHARE_NOTICE_MESSAGE =
  'MovieZen has a new URL. Share it with your friends using the buttons below.';

interface FloatingShareNoticeProps {
  previewMode?: boolean;
  previewTitle?: string;
  previewMessage?: string;
  previewUrl?: string;
}

function RedditIcon({ className = 'w-5 h-5' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
      <path d="M12 0A12 12 0 0 0 0 12a12 12 0 0 0 12 12 12 12 0 0 0 12-12A12 12 0 0 0 12 0zm5.01 4.744c.688 0 1.25.561 1.25 1.249a1.25 1.25 0 0 1-2.498.056l-2.597-.547-.8 3.747c1.824.07 3.48.632 4.674 1.488.308-.309.73-.491 1.207-.491.968 0 1.754.786 1.754 1.754 0 .716-.435 1.333-1.01 1.614a3.111 3.111 0 0 1 .042.52c0 2.694-3.13 4.87-7.004 4.87-3.874 0-7.004-2.176-7.004-4.87 0-.183.015-.366.043-.534A1.748 1.748 0 0 1 4.028 12c0-.968.786-1.754 1.754-1.754.463 0 .898.196 1.207.49 1.207-.883 2.878-1.43 4.744-1.487l.885-4.182a.342.342 0 0 1 .14-.197.35.35 0 0 1 .238-.042l2.906.617a1.214 1.214 0 0 1 1.108-.701zM9.25 12C8.561 12 8 12.562 8 13.25c0 .687.561 1.248 1.25 1.248.687 0 1.248-.561 1.248-1.249 0-.688-.561-1.249-1.249-1.249zm5.5 0c-.687 0-1.248.561-1.248 1.25 0 .687.561 1.248 1.249 1.248.688 0 1.249-.561 1.249-1.249 0-.687-.562-1.249-1.25-1.249zm-5.466 3.99a.327.327 0 0 0-.231.094.33.33 0 0 0 0 .463c.842.842 2.484.913 2.961.913.477 0 2.105-.056 2.961-.913a.361.361 0 0 0 .029-.463.33.33 0 0 0-.464 0c-.547.533-1.684.73-2.512.73-.828 0-1.979-.196-2.512-.73a.326.326 0 0 0-.232-.095z" />
    </svg>
  );
}

function WhatsAppOutlineIcon({ className = 'w-5 h-5' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
      <path d="M12.031 2c-5.516 0-9.969 4.453-9.969 9.969 0 1.766.469 3.484 1.344 5l-1.406 5.156 5.281-1.375c1.469.797 3.109 1.219 4.75 1.219 5.516 0 9.969-4.453 9.969-9.969S17.547 2 12.031 2zm0 18.188c-1.5 0-2.969-.406-4.25-1.156l-.313-.188-3.125.813.844-3.047-.203-.313a8.181 8.181 0 0 1-1.25-4.328c0-4.516 3.688-8.203 8.297-8.203 4.563 0 8.25 3.688 8.25 8.25 0 4.547-3.688 8.172-8.25 8.172zm4.531-6.156c-.25-.125-1.469-.719-1.703-.813-.219-.078-.391-.125-.547.125s-.641.813-.781.969c-.141.172-.281.188-.531.063-.25-.125-1.047-.391-2-1.234-.734-.656-1.234-1.469-1.375-1.719-.141-.25-.016-.375.109-.5.109-.109.25-.297.375-.438.125-.141.172-.25.25-.406.078-.172.047-.313-.016-.438-.063-.125-.547-1.344-.766-1.844-.203-.484-.406-.422-.563-.422h-.469c-.172 0-.438.063-.672.313-.219.25-.859.844-.859 2.047s.875 2.375 1 2.547c.125.172 1.719 2.641 4.172 3.703.578.25 1.031.406 1.391.516.594.188 1.125.156 1.547.094.469-.078 1.469-.609 1.672-1.188.203-.578.203-1.078.141-1.188-.063-.109-.219-.172-.469-.297z" />
    </svg>
  );
}

function TelegramPaperPlaneIcon({ className = 'w-5 h-5' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
      <path d="M21.93 3.24a1.05 1.05 0 0 0-1.08-.15L2.46 10.67a1.05 1.05 0 0 0 .06 1.97l4.66 1.51 1.77 5.47a.85.85 0 0 0 1.43.33l2.63-2.66 4.74 3.5a1.05 1.05 0 0 0 1.65-.63l3.01-15.9a1.05 1.05 0 0 0-.48-1.02zM9.76 17.34l-.93-2.95 8.95-7.43-6.98 8.39-1.04 1.99z" />
    </svg>
  );
}

function XBrandIcon({ className = 'w-4 h-4' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
      <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z" />
    </svg>
  );
}

function FacebookRoundIcon({ className = 'w-5 h-5' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
      <path d="M22.675 0H1.325C.593 0 0 .593 0 1.325v21.351C0 23.407.593 24 1.325 24H12.82v-9.294H9.692v-3.622h3.128V8.413c0-3.1 1.893-4.788 4.659-4.788 1.325 0 2.463.099 2.795.143v3.24l-1.918.001c-1.504 0-1.795.715-1.795 1.763v2.313h3.587l-.467 3.622h-3.12V24h6.116c.73 0 1.323-.593 1.323-1.325V1.325C24 .593 23.407 0 22.675 0z" />
    </svg>
  );
}

export function ShareNoticeCard({
  title,
  message,
  shareUrl,
  onClose,
}: {
  title: string;
  message: string;
  shareUrl: string;
  onClose?: () => void;
}) {
  const encodedUrl = encodeURIComponent(shareUrl);
  const encodedTitle = encodeURIComponent(title);
  const encodedTextWithUrl = encodeURIComponent(`${message} ${shareUrl}`);

  const openShareLink = (href: string) => {
    const popup = window.open(href, '_blank', 'noopener,noreferrer,width=620,height=520');
    if (!popup) {
      window.location.href = href;
    }
  };

  const handleNativeOrCopyShare = async () => {
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share({
          title,
          text: message,
          url: shareUrl,
        });
        return;
      } catch (err: any) {
        if (err?.name === 'AbortError') return;
      }
    }

    try {
      await navigator.clipboard.writeText(shareUrl);
      toast.success('URL copied to clipboard!');
    } catch {
      toast.error('Could not copy URL');
    }
  };

  const buttons = [
    {
      id: 'reddit',
      label: 'Share on Reddit',
      bgClass: 'bg-[#FF4500] hover:bg-[#ff571a]',
      icon: <RedditIcon className="w-[21px] h-[21px]" />,
      onClick: () =>
        openShareLink(
          `https://www.reddit.com/submit?url=${encodedUrl}&title=${encodedTitle}`
        ),
    },
    {
      id: 'whatsapp',
      label: 'Share on WhatsApp',
      bgClass: 'bg-[#25D366] hover:bg-[#2be06f]',
      icon: <WhatsAppOutlineIcon className="w-[21px] h-[21px]" />,
      onClick: () =>
        openShareLink(`https://api.whatsapp.com/send?text=${encodedTextWithUrl}`),
    },
    {
      id: 'telegram',
      label: 'Share on Telegram',
      bgClass: 'bg-[#0088CC] hover:bg-[#0997df]',
      icon: <TelegramPaperPlaneIcon className="w-[19px] h-[19px] -translate-x-[1px]" />,
      onClick: () =>
        openShareLink(
          `https://t.me/share/url?url=${encodedUrl}&text=${encodedTitle}`
        ),
    },
    {
      id: 'x',
      label: 'Share on X',
      bgClass: 'bg-[#1DA1F2] hover:bg-[#31abfa]',
      icon: <XBrandIcon className="w-[18px] h-[18px]" />,
      onClick: () =>
        openShareLink(
          `https://twitter.com/intent/tweet?url=${encodedUrl}&text=${encodedTitle}`
        ),
    },
    {
      id: 'facebook',
      label: 'Share on Facebook',
      bgClass: 'bg-[#1877F2] hover:bg-[#2a84f8]',
      icon: (
        <span className="w-[20px] h-[20px] rounded-full overflow-hidden flex items-center justify-center bg-white text-[#1877F2]">
          <FacebookRoundIcon className="w-[20px] h-[20px]" />
        </span>
      ),
      onClick: () =>
        openShareLink(`https://www.facebook.com/sharer/sharer.php?u=${encodedUrl}`),
    },
    {
      id: 'share',
      label: 'Share or copy URL',
      bgClass: 'bg-[#6C63FF] hover:bg-[#7b73ff]',
      icon: <Forward className="w-[19px] h-[19px]" strokeWidth={2.5} />,
      onClick: handleNativeOrCopyShare,
    },
  ];

  return (
    <div
      role="region"
      aria-label={title}
      className="relative w-full bg-[#14171f]/95 backdrop-blur-md border border-white/[0.08] rounded-2xl shadow-[0_20px_50px_rgba(0,0,0,0.65)] px-5 py-4 sm:px-6 sm:py-5"
    >
      <span
        aria-hidden="true"
        className="absolute left-3 top-4 bottom-4 w-[3px] rounded-full bg-[#e6392d]"
      />

      <div className="pl-3.5">
        <div className="flex items-start justify-between gap-3">
          <h3 className="text-[16px] sm:text-[17px] font-bold text-white tracking-tight leading-snug">
            {title}
          </h3>
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Dismiss URL share notice"
              className="text-gray-400 hover:text-white transition-colors p-1 -mr-1.5 -mt-1 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/30 shrink-0"
            >
              <X className="w-4 h-4" strokeWidth={2.4} aria-hidden="true" />
            </button>
          )}
        </div>

        <p className="mt-1.5 text-[13.5px] sm:text-[14px] leading-relaxed text-[#cfd4dc]">
          {message}
        </p>

        <div className="mt-4 flex items-center gap-2.5 sm:gap-3 flex-wrap">
          {buttons.map((btn) => (
            <button
              key={btn.id}
              type="button"
              onClick={btn.onClick}
              title={btn.label}
              aria-label={btn.label}
              className={`w-10 h-10 rounded-full text-white flex items-center justify-center shadow-md transition-transform duration-150 hover:scale-105 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/50 cursor-pointer ${btn.bgClass}`}
            >
              {btn.icon}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

export default function FloatingShareNotice({
  previewMode = false,
  previewTitle,
  previewMessage,
  previewUrl,
}: FloatingShareNoticeProps) {
  const { settings, loading } = useSiteSettings();
  const [dismissed, setDismissed] = useState(true);
  const [resolvedOrigin, setResolvedOrigin] = useState('https://moviezen.me');

  useEffect(() => {
    if (typeof window !== 'undefined') {
      setResolvedOrigin(window.location.origin);
      if (!previewMode) {
        try {
          const isDismissed = sessionStorage.getItem(DISMISS_STORAGE_KEY) === '1';
          setDismissed(isDismissed);
        } catch {
          setDismissed(false);
        }
      } else {
        setDismissed(false);
      }
    }
  }, [previewMode]);

  const isEnabled = previewMode || settings.shareNoticeEnabled !== false;
  const title =
    (previewMode ? previewTitle : settings.shareNoticeTitle)?.trim() ||
    DEFAULT_SHARE_NOTICE_TITLE;
  const message =
    (previewMode ? previewMessage : settings.shareNoticeMessage)?.trim() ||
    DEFAULT_SHARE_NOTICE_MESSAGE;
  const shareUrl =
    (previewMode ? previewUrl : settings.shareNoticeUrl)?.trim() || resolvedOrigin;

  const handleClose = () => {
    if (previewMode) return;
    setDismissed(true);
    try {
      sessionStorage.setItem(DISMISS_STORAGE_KEY, '1');
    } catch {}
  };

  if (previewMode) {
    return (
      <div className="w-full max-w-[410px]">
        <ShareNoticeCard
          title={title}
          message={message}
          shareUrl={shareUrl}
          onClose={() => {}}
        />
      </div>
    );
  }

  if (loading || !isEnabled || dismissed) {
    return null;
  }

  return (
    <AnimatePresence>
      <motion.div
        initial={{ opacity: 0, y: 18, scale: 0.97 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        exit={{ opacity: 0, y: 14, scale: 0.97 }}
        transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
        className="fixed bottom-20 lg:bottom-6 left-4 right-4 sm:left-auto sm:right-6 sm:w-[405px] z-40"
      >
        <ShareNoticeCard
          title={title}
          message={message}
          shareUrl={shareUrl}
          onClose={handleClose}
        />
      </motion.div>
    </AnimatePresence>
  );
}
