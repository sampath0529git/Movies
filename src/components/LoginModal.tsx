'use client';

import toast from "react-hot-toast";
import { X, ArrowRight, ChevronDown } from "lucide-react";
import React, { useState, useEffect } from "react";
import {
  saveFormSubmission,
  supabase,
  hasReachableSupabaseConfig,
  ensureAuthInitialized,
  markAuthSessionHint,
} from "../supabase";

interface LoginModalProps {
  onClose: () => void;
}

export default function LoginModal({ onClose }: LoginModalProps) {
  const [mode, setMode] = useState<"login" | "register">("login");
  const [usernameOrEmail, setUsernameOrEmail] = useState("");
  const [password, setPassword] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isVerified, setIsVerified] = useState(false);

  useEffect(() => {
    ensureAuthInitialized();
    // Simulate Turnstile verification
    const timer = setTimeout(() => {
      setIsVerified(true);
    }, 1500);
    return () => clearTimeout(timer);
  }, []);

  const handleGoogleSignIn = async () => {
    try {
      if (!hasReachableSupabaseConfig) {
        toast.error("Supabase is not configured. Add NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY.");
        return;
      }
      const { error } = await supabase.auth.signInWithOAuth({
        provider: "google",
        options: {
          redirectTo: typeof window !== "undefined" ? window.location.href : undefined,
        },
      });
      if (error) throw error;
    } catch (error: any) {
      console.error("Supabase Google Sign-In Error:", error);
      toast.error(error?.message || "Failed to sign in with Google.");
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!usernameOrEmail.trim() || !isVerified) return;

    if (!hasReachableSupabaseConfig) {
      toast.error("Supabase is not configured. Add NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY.");
      return;
    }

    setIsSubmitting(true);
    try {
      if (mode === "register") {
        const { data, error } = await supabase.auth.signUp({
          email: usernameOrEmail.trim(),
          password,
          options: {
            data: displayName.trim()
              ? { full_name: displayName.trim(), display_name: displayName.trim() }
              : undefined,
          },
        });
        if (error) throw error;
        if (data.session) {
          markAuthSessionHint(true);
          toast.success("Registration successful!");
        } else {
          toast.success("Registration successful! Check your email to confirm your account.");
        }
      } else {
        const { data, error } = await supabase.auth.signInWithPassword({
          email: usernameOrEmail.trim(),
          password,
        });
        if (error) throw error;
        if (data.session) {
          markAuthSessionHint(true);
        }
        await saveFormSubmission(usernameOrEmail.trim()).catch(console.error);
        toast.success("Login successful!");
      }
      onClose();
    } catch (err: any) {
      console.error(err);
      toast.error(err?.message || "Failed to authenticate");
    } finally {
      setIsSubmitting(false);
    }
  };
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm">
      <div className="bg-[#1a1a1a] w-full max-w-md rounded-xl overflow-hidden shadow-2xl relative animate-in fade-in zoom-in-95 duration-200 mt-4 max-h-[90vh] overflow-y-auto">
        <button
          type="button"
          aria-label="Close login modal"
          onClick={onClose}
          className="absolute top-4 right-4 text-gray-300 hover:text-white p-1"
        >
          <X className="w-5 h-5" aria-hidden="true" />
        </button>

        <div className="p-8">
          {/* Tabs */}
          <div className="flex justify-center gap-6 mb-8 border-b border-[#2a2a2a]">
            <button 
              onClick={() => setMode("login")}
              className={`font-semibold pb-3 border-b-2 px-2 transition-colors ${mode === "login" ? "text-white border-white" : "text-gray-400 border-transparent hover:text-gray-200"}`}
            >
              Login
            </button>
            <button 
              onClick={() => setMode("register")}
              className={`font-semibold pb-3 border-b-2 px-2 transition-colors ${mode === "register" ? "text-white border-white" : "text-gray-400 border-transparent hover:text-gray-200"}`}
            >
              Register
            </button>
          </div>

          <button
            type="button"
            onClick={handleGoogleSignIn}
            className="w-full flex items-center justify-center gap-3 bg-[#222222] hover:bg-[#343844] text-white rounded-md py-3 font-medium transition-colors border border-white/5"
          >
            <svg
              width="18"
              height="18"
              viewBox="0 0 24 24"
              fill="none"
              xmlns="http://www.w3.org/2000/svg"
            >
              <path
                d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
                fill="#4285F4"
              />
              <path
                d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
                fill="#34A853"
              />
              <path
                d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
                fill="#FBBC05"
              />
              <path
                d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
                fill="#EA4335"
              />
            </svg>
            Sign In with Google
          </button>

          <div className="flex items-center gap-4 my-6">
            <div className="flex-1 h-px bg-[#222222]"></div>
            <span className="text-[#646875] text-xs font-semibold">OR</span>
            <div className="flex-1 h-px bg-[#222222]"></div>
          </div>

          <div className="bg-[#222222] rounded p-4 mb-6 flex items-center justify-between border border-[#3a3d46]">
            <div className="flex items-center gap-3">
              {isVerified ? (
                <>
                  <div className="w-5 h-5 rounded-full border-2 border-green-500 flex items-center justify-center bg-green-500/20">
                    <svg className="w-3 h-3 text-green-500" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={3} d="M5 13l4 4L19 7" />
                    </svg>
                  </div>
                  <span className="text-sm text-white">Success!</span>
                </>
              ) : (
                <>
                  <div className="w-5 h-5 rounded-full border-2 border-dashed border-[#2a2a2a] animate-spin"></div>
                  <span className="text-sm text-gray-300">Verifying...</span>
                </>
              )}
            </div>
            <div className="text-right">
              <div className="flex justify-end mb-1">
                {/* Cloudflare logo mock */}
                <svg viewBox="0 0 100 30" width="60" height="15" fill="#f38020">
                  <path d="M30 15a10 10 0 0110-10 12 12 0 0122 8 8 8 0 010 16H30a8 8 0 010-14z" />
                </svg>
              </div>
              <div className="text-[9px] text-gray-400">
                <a href="#" className="hover:underline hover:text-white">
                  Privacy
                </a>{" "}
                •{" "}
                <a href="#" className="hover:underline hover:text-white">
                  Help
                </a>
              </div>
            </div>
          </div>

          <form className="space-y-4" onSubmit={handleSubmit}>
            {mode === "register" && (
              <div>
                <label className="block text-sm text-gray-400 mb-1.5 font-medium">
                  Display Name
                </label>
                <input
                  type="text"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  className="w-full bg-[#1a1a1a] border border-[#2a2a2a] rounded-md px-4 py-2.5 text-white focus:outline-none focus:border-[#2a2a2a] transition-colors"
                  placeholder="John Doe"
                  required
                />
              </div>
            )}
            <div>
              <label className="block text-sm text-gray-400 mb-1.5 font-medium">
                {mode === "register" ? "E-mail" : "Username or E-mail"}
              </label>
              <input
                type={mode === "register" ? "email" : "text"}
                value={usernameOrEmail}
                onChange={(e) => setUsernameOrEmail(e.target.value)}
                className="w-full bg-[#1a1a1a] border border-[#2a2a2a] rounded-md px-4 py-2.5 text-white focus:outline-none focus:border-[#2a2a2a] transition-colors"
                required
              />
            </div>

            <div>
              <label className="block text-sm text-gray-400 mb-1.5 font-medium">
                Password
              </label>
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full bg-[#1a1a1a] border border-[#2a2a2a] rounded-md px-4 py-2.5 text-white focus:outline-none focus:border-[#2a2a2a] transition-colors"
                minLength={mode === "register" ? 6 : undefined}
                required
              />
            </div>

            {mode === "login" && (
              <div className="flex items-center justify-between pt-2">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    className="w-4 h-4 rounded border-[#2a2a2a] bg-[#1a1a1a] text-red-600 focus:ring-red-500"
                  />
                  <span className="text-sm text-gray-400">Remember me</span>
                </label>
                <a
                  href="#"
                  className="text-sm text-red-600 hover:text-red-400 transition-colors"
                >
                  Forgot password?
                </a>
              </div>
            )}

            <div className="flex items-center justify-between pt-4 gap-4">
              <button
                type="button"
                onClick={onClose}
                className="flex-1 bg-[#222222] hover:bg-[#343844] text-white font-semibold py-3 rounded-md transition-colors"
              >
                Close
              </button>
              <button
                type="submit"
                disabled={isSubmitting || !isVerified}
                className="flex-1 bg-red-700 hover:bg-red-600 text-white font-semibold py-3 rounded-md transition-colors flex items-center justify-center gap-2 group disabled:opacity-50"
              >
                {isSubmitting ? (mode === "login" ? "Signing in..." : "Registering...") : (mode === "login" ? "Sign in" : "Register")}
                {!isSubmitting && (
                  <ArrowRight className="w-4 h-4 group-hover:translate-x-1 transition-transform" />
                )}
              </button>
            </div>
          </form>
        </div>
      </div>

      {/* Scrollbar mock to match image exactly */}
      <div className="fixed right-0 top-0 bottom-0 w-4 bg-[#e5e5e5] border-l border-[#d4d4d4] flex flex-col justify-between items-center z-50">
        <div className="w-full h-4 bg-gray-300 flex items-center justify-center text-gray-600 cursor-pointer hover:bg-gray-400">
          <ChevronDown className="w-3 h-3 rotate-180" />
        </div>
        <div className="w-2 h-32 bg-[#a3a3a3] rounded-full my-1 hover:bg-[#888] cursor-pointer"></div>
        <div className="flex-grow"></div>
        <div className="w-full h-4 bg-gray-300 flex items-center justify-center text-gray-600 cursor-pointer hover:bg-gray-400">
          <ChevronDown className="w-3 h-3" />
        </div>
      </div>
    </div>
  );
}
