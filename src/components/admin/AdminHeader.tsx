'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import { usePathname, useRouter } from 'next/navigation';
import {
  Inbox,
  FileEdit,
  BookOpen,
  Sparkles,
  KeyRound,
  ExternalLink,
  LogOut,
  Rocket,
} from 'lucide-react';
import ChangePasswordModal from './ChangePasswordModal';
import HostingerSyncModal from './HostingerSyncModal';

export default function AdminHeader() {
  const pathname = usePathname();
  const router = useRouter();
  const [isPasswordModalOpen, setIsPasswordModalOpen] = useState(false);
  const [isSyncModalOpen, setIsSyncModalOpen] = useState(false);

  // Enforce client-side session guard when hosted statically on Hostinger
  useEffect(() => {
    let active = true;
    fetch('/api/admin/profile', { cache: 'no-store' })
      .then((res) => {
        if (!active) return;
        if (res.status === 401) {
          if (typeof document !== 'undefined') {
            document.cookie = 'ditya_admin_ui=; path=/; max-age=0; SameSite=Lax';
          }
          const target =
            typeof window !== 'undefined' ? window.location.pathname : '/admin/inquiries';
          router.replace(`/admin/login?redirect=${encodeURIComponent(target)}`);
        } else if (res.ok && typeof document !== 'undefined') {
          document.cookie = 'ditya_admin_ui=1; path=/; max-age=86400; SameSite=Lax';
        }
      })
      .catch(() => {
        // ignore network glitches
      });
    return () => {
      active = false;
    };
  }, [router]);

  const handleLogout = async () => {
    await fetch('/api/admin/logout', { method: 'POST' });
    if (typeof document !== 'undefined') {
      document.cookie = 'ditya_admin_ui=; path=/; max-age=0; SameSite=Lax';
    }
    router.push('/admin/login');
  };

  const navLinks = [
    { title: 'Inquiries & Leads', href: '/admin/inquiries', icon: Inbox },
    { title: 'Edit Pages CMS', href: '/admin/pages', icon: FileEdit },
    { title: 'Articles & Blogs', href: '/admin/blogs', icon: BookOpen },
    { title: 'AI Studio', href: '/admin/ai', icon: Sparkles },
  ];

  const liveSiteUrl = '/';

  return (
    <>
      <header className="bg-[#041614] text-white py-3 px-4 lg:px-6 shadow-md border-b border-white/10 sticky top-0 z-30">
        <div className="max-w-[1440px] mx-auto flex flex-wrap md:flex-nowrap items-center justify-between gap-2.5 lg:gap-4">
          {/* Brand & Badge */}
          <div className="flex items-center space-x-2.5 shrink-0">
            <div className="relative h-8 w-28 sm:w-32 lg:w-36">
              <Image
                src="/images/logo-white.png"
                alt="Ditya Group"
                fill
                className="object-contain object-left"
              />
            </div>
            <span className="hidden xl:inline-flex text-[10px] bg-[#059669] text-white px-2 py-0.5 rounded font-extrabold uppercase tracking-wider whitespace-nowrap">
              Admin Portal
            </span>
          </div>

          {/* Nav Tabs */}
          <nav className="flex items-center space-x-1 sm:space-x-1.5 overflow-x-auto max-w-full">
            {navLinks.map((link) => {
              const Icon = link.icon;
              const active = pathname === link.href || pathname.startsWith(`${link.href}/`);
              return (
                <Link
                  key={link.href}
                  href={link.href}
                  className={`flex items-center space-x-1.5 px-2.5 lg:px-3 py-1.5 rounded-asymmetric text-xs font-bold whitespace-nowrap transition-colors ${
                    active
                      ? 'bg-[#059669] text-white shadow-sm'
                      : 'text-gray-300 hover:text-white hover:bg-white/5'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5 shrink-0" />
                  <span>{link.title}</span>
                </Link>
              );
            })}
          </nav>

          {/* Action Buttons */}
          <div className="flex items-center space-x-1.5 sm:space-x-2 shrink-0">
            <button
              onClick={() => setIsSyncModalOpen(true)}
              className="p-2 rounded-asymmetric bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/30 text-emerald-200 transition-colors cursor-pointer text-xs flex items-center space-x-1.5 font-bold whitespace-nowrap"
              title="Sync Blogs & CMS Changes to Hostinger Live Site"
            >
              <Rocket className="w-3.5 h-3.5 text-[#10B981]" />
              <span className="hidden 2xl:inline">Sync Hostinger</span>
            </button>

            <button
              onClick={() => setIsPasswordModalOpen(true)}
              className="p-2 rounded-asymmetric bg-white/10 hover:bg-white/20 text-white transition-colors cursor-pointer text-xs flex items-center space-x-1.5 font-medium whitespace-nowrap"
              title="Change Password with OTP or Current Password"
            >
              <KeyRound className="w-3.5 h-3.5 text-[#059669]" />
              <span className="hidden 2xl:inline">Change Password</span>
            </button>

            <a
              href={liveSiteUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="p-2 rounded-asymmetric bg-white/10 hover:bg-white/20 text-white transition-colors cursor-pointer text-xs flex items-center space-x-1.5 font-medium whitespace-nowrap"
              title="View Public Site"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              <span className="hidden 2xl:inline">View Site</span>
            </a>

            <button
              onClick={handleLogout}
              className="p-2 rounded-asymmetric bg-[#059669] hover:bg-[#047857] text-white transition-colors cursor-pointer text-xs flex items-center space-x-1.5 font-bold whitespace-nowrap"
              title="Sign Out"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span className="hidden xl:inline">Sign Out</span>
            </button>
          </div>
        </div>
      </header>

      {/* Hostinger Live Sync Modal */}
      <HostingerSyncModal
        isOpen={isSyncModalOpen}
        onClose={() => setIsSyncModalOpen(false)}
      />

      {/* Change Password Modal */}
      <ChangePasswordModal
        isOpen={isPasswordModalOpen}
        onClose={() => setIsPasswordModalOpen(false)}
      />
    </>
  );
}
