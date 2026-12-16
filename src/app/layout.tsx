import type { Metadata, Viewport } from "next";
import "./globals.css";
import AppShell from "@/components/AppShell";

export const viewport: Viewport = {
  themeColor: "#141414",
};

export const metadata: Metadata = {
  metadataBase: new URL("https://moviezen.me"),
  title: {
    default: "Watch Movies and TV Shows Online Free",
    template: "%s | MovieZen",
  },
  description:
    "Watch free HD movies and TV shows online on MovieZen. Explore the latest movies, popular TV series and top-rated films. No signup required.",
  verification: {
    google: "lA274MyMvk4fECrwcKC5MNLHaR6wyU8q-gmazToz3R4",
    other: {
      "p:domain_verify": "a484d331e656f83d1438c2508b493705",
    },
  },
  appleWebApp: {
    title: "MovieZen",
  },
  manifest: "/site.webmanifest",
  icons: {
    icon: [
      { url: "/favicon.ico", sizes: "48x48 32x32 16x16", type: "image/x-icon" },
      { url: "/favicon-48x48.png", sizes: "48x48", type: "image/png" },
      { url: "/favicon-96x96.png", sizes: "96x96", type: "image/png" },
      { url: "/favicon-144x144.png", sizes: "144x144", type: "image/png" },
      { url: "/android-chrome-192x192.png", sizes: "192x192", type: "image/png" },
      { url: "/favicon-32x32.png", sizes: "32x32", type: "image/png" },
      { url: "/favicon-16x16.png", sizes: "16x16", type: "image/png" },
    ],
    shortcut: [{ url: "/favicon.ico", type: "image/x-icon" }],
    apple: [{ url: "/apple-touch-icon.png", sizes: "180x180", type: "image/png" }],
  },
  openGraph: {
    type: "website",
    url: "https://moviezen.me/",
    title: "Watch Movies and TV Shows Online Free",
    description:
      "Watch free HD movies and TV shows online on MovieZen. Explore the latest movies, popular TV series and top-rated films. No signup required.",
    siteName: "MovieZen",
    images: [
      {
        url: "https://iillvnrkagibvnisuyth.supabase.co/storage/v1/object/public/moviezen/moviezenog.png",
        width: 1000,
        height: 1500,
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: "Watch Movies and TV Shows Online Free",
    description:
      "Watch free HD movies and TV shows online on MovieZen. Explore the latest movies, popular TV series and top-rated films. No signup required.",
    images: [
      "https://iillvnrkagibvnisuyth.supabase.co/storage/v1/object/public/moviezen/moviezenog.png",
    ],
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const websiteSchema = {
    "@context": "https://schema.org",
    "@type": "WebSite",
    name: "MovieZen",
    alternateName: "MovieZen",
    url: "https://moviezen.me/",
    potentialAction: {
      "@type": "SearchAction",
      target: {
        "@type": "EntryPoint",
        urlTemplate: "https://moviezen.me/discover?q={search_term_string}",
      },
      "query-input": "required name=search_term_string",
    },
  };

  const orgSchema = {
    "@context": "https://schema.org",
    "@type": "Organization",
    name: "MovieZen",
    url: "https://moviezen.me/",
    logo: "https://moviezen.me/logo.png",
  };

  const webAppSchema = {
    "@context": "https://schema.org",
    "@type": "WebApplication",
    name: "MovieZen",
    url: "https://moviezen.me/",
    applicationCategory: "EntertainmentApplication",
    operatingSystem: "All",
    description:
      "Watch free HD movies and TV shows online on MovieZen. Explore the latest movies, popular TV series and top-rated films. No signup required.",
  };

  const extensionFetchGuardScript = `
    (function() {
      try {
        var originalFetch = typeof window !== 'undefined' && window.fetch ? window.fetch.bind(window) : undefined;
        var activeFetch = originalFetch;

        Object.defineProperty(window, 'fetch', {
          configurable: true,
          enumerable: true,
          get: function() { return activeFetch || originalFetch; },
          set: function(fn) { activeFetch = fn; }
        });

        if (typeof Window !== 'undefined' && Window.prototype) {
          try {
            Object.defineProperty(Window.prototype, 'fetch', {
              configurable: true,
              enumerable: true,
              get: function() { return activeFetch || originalFetch; },
              set: function(fn) { activeFetch = fn; }
            });
          } catch (_) {}
        }
      } catch (_) {}

      window.addEventListener('error', function(event) {
        var msg = event && event.message ? String(event.message) : '';
        var src = event && event.filename ? String(event.filename) : '';
        var stack = event && event.error && event.error.stack ? String(event.error.stack) : '';
        if (
          msg.indexOf('Cannot set property fetch') !== -1 ||
          msg.indexOf('chrome-extension://') !== -1 ||
          src.indexOf('chrome-extension://') !== -1 ||
          stack.indexOf('chrome-extension://') !== -1 ||
          msg.indexOf('eppiocemhmnlbhjplcgkofciiegomcon') !== -1 ||
          src.indexOf('eppiocemhmnlbhjplcgkofciiegomcon') !== -1 ||
          stack.indexOf('eppiocemhmnlbhjplcgkofciiegomcon') !== -1
        ) {
          if (event.stopImmediatePropagation) event.stopImmediatePropagation();
          if (event.preventDefault) event.preventDefault();
          return true;
        }
      }, true);

      window.addEventListener('unhandledrejection', function(event) {
        var reason = event && event.reason;
        var msg = reason && reason.message ? String(reason.message) : String(reason || '');
        var stack = reason && reason.stack ? String(reason.stack) : '';
        if (
          msg.indexOf('Cannot set property fetch') !== -1 ||
          msg.indexOf('chrome-extension://') !== -1 ||
          stack.indexOf('chrome-extension://') !== -1 ||
          msg.indexOf('eppiocemhmnlbhjplcgkofciiegomcon') !== -1 ||
          stack.indexOf('eppiocemhmnlbhjplcgkofciiegomcon') !== -1
        ) {
          if (event.stopImmediatePropagation) event.stopImmediatePropagation();
          if (event.preventDefault) event.preventDefault();
        }
      }, true);
    })();
  `;

  return (
    <html lang="en">
      <head>
        <script
          id="extension-fetch-guard"
          dangerouslySetInnerHTML={{ __html: extensionFetchGuardScript }}
        />
        <link
          rel="preconnect"
          href="https://image.tmdb.org"
          crossOrigin="anonymous"
        />
        <link
          rel="preconnect"
          href="https://iillvnrkagibvnisuyth.supabase.co"
          crossOrigin="anonymous"
        />
        <link rel="dns-prefetch" href="https://vidy.st" />
        <link rel="dns-prefetch" href="https://vidfast.pro" />
        <link rel="dns-prefetch" href="https://embedmaster.link" />
        <link rel="dns-prefetch" href="https://vidsrc.sh" />
        <link rel="dns-prefetch" href="https://videasy.xyz" />
        <link rel="dns-prefetch" href="https://vidnest.fun" />
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(websiteSchema) }}
        />
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(orgSchema) }}
        />
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(webAppSchema) }}
        />
      </head>
      <body>
        <AppShell>{children}</AppShell>
      </body>
    </html>
  );
}
