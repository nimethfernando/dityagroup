'use client';

import React, { useEffect, useState } from 'react';
import Image from 'next/image';
import { useRouter } from 'next/navigation';
import { Lock, Mail, KeyRound, ArrowRight, AlertCircle, CheckCircle2, Loader2 } from 'lucide-react';

export default function AdminLoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  // Forgot password states
  const [showForgot, setShowForgot] = useState(false);
  const [otpSent, setOtpSent] = useState(false);
  const [otp, setOtp] = useState('');
  const [newPassword, setNewPassword] = useState('');

  // Redirect already-authenticated admins to the dashboard on Hostinger static hosting
  useEffect(() => {
    let active = true;
    fetch('/api/admin/profile', { cache: 'no-store' })
      .then((res) => {
        if (active && res.ok) {
          router.replace('/admin/inquiries');
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [router]);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);

    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail.endsWith('@gmail.com') && !cleanEmail.endsWith('@googlemail.com')) {
      setErrorMsg('Administrator access requires a valid @gmail.com address.');
      return;
    }

    setLoading(true);

    try {
      const res = await fetch('/api/admin/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: cleanEmail, password }),
      });

      const data = await res.json();

      if (res.ok && data.success) {
        setSuccessMsg(data.message);
        setTimeout(() => {
          router.push('/admin/inquiries');
        }, 800);
      } else {
        setErrorMsg(data.message || 'Invalid administrator credentials.');
      }
    } catch {
      setErrorMsg('Network error. Failed to connect to authentication server.');
    } finally {
      setLoading(false);
    }
  };

  const handleRequestOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail.endsWith('@gmail.com') && !cleanEmail.endsWith('@googlemail.com')) {
      setErrorMsg('Please enter an authorized @gmail.com address to receive your OTP.');
      return;
    }

    setLoading(true);

    try {
      const res = await fetch('/api/admin/forgot-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: cleanEmail }),
      });
      const data = await res.json();
      if (res.ok && data.success) {
        setOtpSent(true);
        setSuccessMsg(data.message);
      } else {
        setErrorMsg(data.message || 'Failed to dispatch verification code.');
      }
    } catch {
      setErrorMsg('Failed to send OTP. Please check your network.');
    } finally {
      setLoading(false);
    }
  };

  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setErrorMsg(null);

    try {
      const res = await fetch('/api/admin/reset-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ otp, newPassword }),
      });
      const data = await res.json();
      if (res.ok && data.success) {
        setSuccessMsg(data.message);
        setShowForgot(false);
        setOtpSent(false);
        setPassword('');
      } else {
        setErrorMsg(data.message || 'Failed to reset password.');
      }
    } catch {
      setErrorMsg('Reset failed. Please verify code and try again.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#041614] flex items-center justify-center p-4">
      <div className="w-full max-w-md bg-white dark:bg-[#071F1B] rounded-asymmetric p-8 sm:p-10 shadow-2xl border border-gray-100 dark:border-white/10">
        <div className="text-center mb-8">
          <div className="relative h-12 sm:h-14 w-48 sm:w-56 mx-auto mb-4">
            {/* Light Mode Logo (Obsidian dark text on light card) */}
            <Image
              src="/images/logo.png"
              alt="Ditya Group"
              fill
              className="object-contain block dark:hidden"
              priority
            />
            {/* Dark Mode Logo (Luminous emerald & metallic white on dark card) */}
            <Image
              src="/images/logo-white.png"
              alt="Ditya Group"
              fill
              className="object-contain hidden dark:block"
              priority
            />
          </div>
          <h2 className="text-2xl font-bold text-[#041614] dark:text-white">Executive Portal</h2>
          <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">Authorized Administrator Access Only</p>
        </div>

        {errorMsg && (
          <div className="mb-5 p-3 rounded-lg bg-red-50 border border-red-200 text-red-700 text-xs flex items-center space-x-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}

        {successMsg && (
          <div className="mb-5 p-3 rounded-lg bg-green-50 border border-green-200 text-green-700 text-xs flex items-center space-x-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{successMsg}</span>
          </div>
        )}

        {!showForgot ? (
          <form onSubmit={handleLogin} className="space-y-4">
            <div>
              <label className="block text-xs font-bold text-[#041614] dark:text-gray-200 uppercase tracking-wider mb-1.5">
                Admin Email
              </label>
              <div className="relative">
                <input
                  type="email"
                  required
                  placeholder="admin@dityagroup.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full px-4 py-3 pl-10 border border-gray-300 dark:border-white/15 dark:bg-[#030F0E] dark:text-white rounded-asymmetric text-sm focus:outline-none focus:border-[#059669]"
                />
                <Mail className="w-4 h-4 text-gray-400 absolute left-3.5 top-3.5" />
              </div>
            </div>

            <div>
              <div className="flex justify-between items-center mb-1.5">
                <label className="block text-xs font-bold text-[#041614] dark:text-gray-200 uppercase tracking-wider">
                  Password
                </label>
                <button
                  type="button"
                  onClick={() => {
                    setShowForgot(true);
                    setErrorMsg(null);
                    setSuccessMsg(null);
                  }}
                  className="text-xs text-[#059669] hover:underline font-semibold cursor-pointer"
                >
                  Forgot Password?
                </button>
              </div>
              <div className="relative">
                <input
                  type="password"
                  required
                  placeholder="••••••••"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full px-4 py-3 pl-10 border border-gray-300 dark:border-white/15 dark:bg-[#030F0E] dark:text-white rounded-asymmetric text-sm focus:outline-none focus:border-[#059669]"
                />
                <Lock className="w-4 h-4 text-gray-400 absolute left-3.5 top-3.5" />
              </div>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full btn-ditya-orange text-sm font-semibold flex items-center justify-center space-x-2 shadow-md cursor-pointer mt-2"
            >
              {loading ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Verifying Credentials...</span>
                </>
              ) : (
                <>
                  <span>Sign In to Dashboard</span>
                  <ArrowRight className="w-4 h-4" />
                </>
              )}
            </button>

            <div className="pt-2 text-center flex items-center justify-center space-x-1.5 text-[11px] text-gray-400 dark:text-gray-500">
              <Lock className="w-3.5 h-3.5 text-[#059669]" />
              <span>256-bit SSL encrypted administrative portal</span>
            </div>
          </form>
        ) : !otpSent ? (
          <form onSubmit={handleRequestOtp} className="space-y-4">
            <p className="text-xs text-gray-600 dark:text-gray-300">
              Enter your registered administrator email to receive a secure 6-digit one-time verification code.
            </p>
            <div>
              <label className="block text-xs font-bold text-[#041614] dark:text-gray-200 uppercase tracking-wider mb-1.5">
                Admin Email
              </label>
              <input
                type="email"
                required
                placeholder="admin@dityagroup.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full px-4 py-3 border border-gray-300 dark:border-white/15 dark:bg-[#030F0E] dark:text-white rounded-asymmetric text-sm focus:outline-none focus:border-[#059669]"
              />
            </div>

            <div className="flex items-center space-x-3 pt-2">
              <button
                type="submit"
                disabled={loading}
                className="flex-1 btn-ditya-orange text-xs uppercase tracking-wider"
              >
                {loading ? 'Sending Code...' : 'Send Verification OTP'}
              </button>
              <button
                type="button"
                onClick={() => setShowForgot(false)}
                className="px-4 py-2 text-xs font-semibold text-gray-600 dark:text-gray-300 hover:text-[#041614] dark:hover:text-white"
              >
                Cancel
              </button>
            </div>
          </form>
        ) : (
          <form onSubmit={handleResetPassword} className="space-y-4">
            <div>
              <label className="block text-xs font-bold text-[#041614] dark:text-gray-200 uppercase tracking-wider mb-1.5">
                Enter 6-Digit OTP
              </label>
              <input
                type="text"
                required
                maxLength={6}
                placeholder="••••••"
                value={otp}
                onChange={(e) => setOtp(e.target.value)}
                className="w-full px-4 py-3 text-center tracking-widest text-lg font-bold border border-gray-300 dark:border-white/15 dark:bg-[#030F0E] dark:text-white rounded-asymmetric focus:outline-none focus:border-[#059669]"
              />
              <p className="text-[11px] text-gray-500 dark:text-gray-400 mt-1.5 text-center">
                Please check your email inbox and spam folder for the 6-digit verification code.
              </p>
            </div>

            <div>
              <label className="block text-xs font-bold text-[#041614] dark:text-gray-200 uppercase tracking-wider mb-1.5">
                Set New Password
              </label>
              <input
                type="password"
                required
                minLength={6}
                placeholder="Min 6 characters"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                className="w-full px-4 py-3 border border-gray-300 dark:border-white/15 dark:bg-[#030F0E] dark:text-white rounded-asymmetric text-sm focus:outline-none focus:border-[#059669]"
              />
            </div>

            <div className="flex items-center space-x-3 pt-2">
              <button
                type="submit"
                disabled={loading}
                className="flex-1 btn-ditya-orange text-xs uppercase tracking-wider"
              >
                {loading ? 'Updating...' : 'Update Password'}
              </button>
              <button
                type="button"
                onClick={() => setOtpSent(false)}
                className="px-4 py-2 text-xs font-semibold text-gray-600 dark:text-gray-300 hover:text-[#041614] dark:hover:text-white"
              >
                Back
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
