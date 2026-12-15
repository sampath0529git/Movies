'use client';

import React, { useEffect } from "react";
import { AlertTriangle, RotateCcw, Home } from "lucide-react";

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error("Root layout global error boundary caught:", error);
  }, [error]);

  return (
    <html lang="en">
      <body className="bg-[#0d0d10] text-white min-h-screen flex items-center justify-center p-4 font-sans antialiased">
        <div className="w-full max-w-md rounded-2xl border border-white/10 bg-[#141418] p-8 shadow-2xl flex flex-col items-center gap-4 text-center">
          <div className="w-14 h-14 rounded-full bg-red-600/15 border border-red-500/30 flex items-center justify-center">
            <AlertTriangle className="w-7 h-7 text-red-500" aria-hidden="true" />
          </div>
          <h2 className="text-2xl font-bold text-white tracking-tight">
            Something went wrong
          </h2>
          <p className="text-sm text-gray-400 leading-relaxed">
            An unexpected error occurred while loading MovieZen. Try refreshing or returning home.
          </p>
          <div className="flex flex-wrap items-center justify-center gap-3 mt-2 w-full">
            <button
              type="button"
              onClick={() => reset()}
              className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-lg bg-red-600 hover:bg-red-700 text-white text-sm font-semibold transition-colors cursor-pointer"
            >
              <RotateCcw className="w-4 h-4" aria-hidden="true" />
              Try Again
            </button>
            <button
              type="button"
              onClick={() => {
                if (typeof window !== "undefined") {
                  window.location.assign("/");
                }
              }}
              className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-lg bg-[#1d1d24] hover:bg-[#272730] border border-white/10 text-gray-200 text-sm font-semibold transition-colors cursor-pointer"
            >
              <Home className="w-4 h-4" aria-hidden="true" />
              Return Home
            </button>
          </div>
        </div>
      </body>
    </html>
  );
}
