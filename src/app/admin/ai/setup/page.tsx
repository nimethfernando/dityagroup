'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import AdminHeader from '@/components/admin/AdminHeader';
import {
  Sparkles,
  KeyRound,
  Eye,
  EyeOff,
  CheckCircle2,
  AlertCircle,
  ArrowRight,
  ShieldCheck,
  Loader2,
  Cpu,
  Image as ImageIcon,
  Trash2,
  ExternalLink,
  RefreshCw,
  ChevronDown,
  ChevronUp,
  Layers,
} from 'lucide-react';
import type { AIProvider, PublicAIConfig } from '@/lib/aiStorage';

interface ProviderOption {
  id: AIProvider;
  name: string;
  badge: string;
  description: string;
  keyPlaceholder: string;
  docsUrl: string;
  docsLabel: string;
}

const PROVIDERS: ProviderOption[] = [
  {
    id: 'gemini',
    name: 'Google Gemini',
    badge: 'Recommended',
    description: 'Single API key powers fast SEO blog writing & native AI image generation.',
    keyPlaceholder: 'AIzaSy...',
    docsUrl: 'https://aistudio.google.com/apikey',
    docsLabel: 'Get Gemini API Key (Google AI Studio)',
  },
  {
    id: 'openai',
    name: 'OpenAI',
    badge: 'GPT + Image',
    description: 'Use GPT-4o / GPT-5 for articles and GPT-Image / DALL-E 3 for artwork.',
    keyPlaceholder: 'sk-proj-...',
    docsUrl: 'https://platform.openai.com/api-keys',
    docsLabel: 'Get OpenAI API Key',
  },
  {
    id: 'openrouter',
    name: 'OpenRouter',
    badge: 'Multi-Model',
    description: 'Access Gemini, Claude, GPT, and image models through one unified key.',
    keyPlaceholder: 'sk-or-v1-...',
    docsUrl: 'https://openrouter.ai/keys',
    docsLabel: 'Get OpenRouter API Key',
  },
  {
    id: 'custom',
    name: 'Custom Endpoint',
    badge: 'OpenAI-Compatible',
    description: 'Connect Groq, Together, Mistral, or any OpenAI-compatible API base URL.',
    keyPlaceholder: 'Enter provider API key...',
    docsUrl: '',
    docsLabel: '',
  },
];

export default function AdminAISetupPage() {
  const router = useRouter();

  const [loadingConfig, setLoadingConfig] = useState(true);
  const [existingConfig, setExistingConfig] = useState<PublicAIConfig | null>(null);

  const [provider, setProvider] = useState<AIProvider>('gemini');
  const [apiKey, setApiKey] = useState('');
  const [showKey, setShowKey] = useState(false);
  const [baseUrl, setBaseUrl] = useState('');
  const [textModel, setTextModel] = useState('');
  const [imageModel, setImageModel] = useState('');

  const [detectedTextModels, setDetectedTextModels] = useState<string[]>([]);
  const [detectedImageModels, setDetectedImageModels] = useState<string[]>([]);

  // Optional Backup AI Provider (Automatic Failover)
  const [showBackupPanel, setShowBackupPanel] = useState(false);
  const [backupProvider, setBackupProvider] = useState<AIProvider>('openai');
  const [backupApiKey, setBackupApiKey] = useState('');
  const [showBackupKey, setShowBackupKey] = useState(false);
  const [backupBaseUrl, setBackupBaseUrl] = useState('');
  const [backupTextModel, setBackupTextModel] = useState('');
  const [backupImageModel, setBackupImageModel] = useState('');
  const [backupTextModels, setBackupTextModels] = useState<string[]>([]);
  const [backupImageModels, setBackupImageModels] = useState<string[]>([]);
  const [testingBackup, setTestingBackup] = useState(false);
  const [clearingBackup, setClearingBackup] = useState(false);

  const [testing, setTesting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [removing, setRemoving] = useState(false);

  const [statusMsg, setStatusMsg] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  useEffect(() => {
    let active = true;
    async function loadConfig() {
      try {
        const res = await fetch('/api/admin/ai/config', { cache: 'no-store' });
        const json = await res.json();
        if (active && res.ok && json.success && json.data) {
          const cfg = json.data as PublicAIConfig;
          setExistingConfig(cfg);
          if (cfg.configured) {
            setProvider(cfg.provider);
            setBaseUrl(cfg.baseUrl || '');
            setTextModel(cfg.textModel || '');
            setImageModel(cfg.imageModel || '');
            setDetectedTextModels(cfg.availableTextModels || []);
            setDetectedImageModels(cfg.availableImageModels || []);
          } else {
            setBackupProvider('gemini');
          }
          if (cfg.backupConfigured) {
            if (cfg.backupProvider) setBackupProvider(cfg.backupProvider);
            setBackupBaseUrl(cfg.backupBaseUrl || '');
            setBackupTextModel(cfg.backupTextModel || '');
            setBackupImageModel(cfg.backupImageModel || '');
            setShowBackupPanel(true);
          } else if (cfg.provider === 'openai') {
            setBackupProvider('gemini');
          }
        }
      } catch {
        // Ignore initial load error
      } finally {
        if (active) setLoadingConfig(false);
      }
    }
    loadConfig();
    return () => {
      active = false;
    };
  }, []);

  const selectedProviderMeta =
    PROVIDERS.find((p) => p.id === provider) || PROVIDERS[0];

  const handleProviderSelect = (nextProvider: AIProvider) => {
    setProvider(nextProvider);
    setStatusMsg(null);
    if (existingConfig?.configured && existingConfig.provider === nextProvider) {
      setTextModel(existingConfig.textModel || '');
      setImageModel(existingConfig.imageModel || '');
      setDetectedTextModels(existingConfig.availableTextModels || []);
      setDetectedImageModels(existingConfig.availableImageModels || []);
    } else {
      setTextModel('');
      setImageModel('');
      setDetectedTextModels([]);
      setDetectedImageModels([]);
    }
  };

  const handleTestConnection = async () => {
    setStatusMsg(null);
    const hasSavedForProvider =
      existingConfig?.configured && existingConfig.provider === provider;

    if (!apiKey.trim() && !hasSavedForProvider) {
      setStatusMsg({
        type: 'error',
        text: 'Please paste your API key first to test and detect available models.',
      });
      return;
    }

    setTesting(true);
    try {
      const res = await fetch('/api/admin/ai/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          provider,
          apiKey: apiKey.trim() || undefined,
          baseUrl: baseUrl.trim() || undefined,
          testOnly: true,
        }),
      });
      const json = await res.json();
      if (res.ok && json.success) {
        const tm: string[] = json.data?.textModels || [];
        const im: string[] = json.data?.imageModels || [];
        setDetectedTextModels(tm);
        setDetectedImageModels(im);
        if (json.data?.recommendedTextModel) {
          setTextModel(json.data.recommendedTextModel);
        }
        if (json.data?.recommendedImageModel) {
          setImageModel(json.data.recommendedImageModel);
        }
        setStatusMsg({
          type: 'success',
          text: json.message || 'API key verified! Models loaded below.',
        });
      } else {
        setStatusMsg({
          type: 'error',
          text: json.message || 'Could not verify API key.',
        });
      }
    } catch {
      setStatusMsg({
        type: 'error',
        text: 'Network error while verifying the API key.',
      });
    } finally {
      setTesting(false);
    }
  };

  const handleTestBackupConnection = async () => {
    setStatusMsg(null);
    const hasSavedBackup = Boolean(
      existingConfig?.backupConfigured && existingConfig.backupProvider === backupProvider
    );
    if (!backupApiKey.trim() && !hasSavedBackup) {
      setStatusMsg({
        type: 'error',
        text: 'Please paste your backup AI API key first to verify and detect models.',
      });
      return;
    }

    setTestingBackup(true);
    try {
      const res = await fetch('/api/admin/ai/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          testOnly: true,
          testTarget: 'backup',
          backupProvider,
          backupApiKey: backupApiKey.trim() || undefined,
          backupBaseUrl: backupBaseUrl.trim() || undefined,
        }),
      });
      const json = await res.json();
      if (res.ok && json.success) {
        const tm: string[] = json.data?.textModels || [];
        const im: string[] = json.data?.imageModels || [];
        setBackupTextModels(tm);
        setBackupImageModels(im);
        if (json.data?.recommendedTextModel) {
          setBackupTextModel(json.data.recommendedTextModel);
        }
        if (json.data?.recommendedImageModel) {
          setBackupImageModel(json.data.recommendedImageModel);
        }
        setStatusMsg({
          type: 'success',
          text: json.message || 'Backup AI key verified! Models loaded.',
        });
      } else {
        setStatusMsg({
          type: 'error',
          text: json.message || 'Could not verify backup API key.',
        });
      }
    } catch {
      setStatusMsg({
        type: 'error',
        text: 'Network error while verifying backup API key.',
      });
    } finally {
      setTestingBackup(false);
    }
  };

  const handleRemoveBackupKey = async () => {
    if (!confirm('Remove the saved Backup AI provider key?')) return;
    setClearingBackup(true);
    setStatusMsg(null);
    try {
      const res = await fetch('/api/admin/ai/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ clearBackup: true }),
      });
      const json = await res.json();
      if (res.ok && json.success) {
        setExistingConfig(json.data || existingConfig);
        setBackupApiKey('');
        setBackupTextModel('');
        setBackupImageModel('');
        setBackupTextModels([]);
        setBackupImageModels([]);
        setStatusMsg({
          type: 'success',
          text: 'Backup AI key removed. Built-in editorial fallback remains active.',
        });
      } else {
        setStatusMsg({
          type: 'error',
          text: json.message || 'Failed to remove backup key.',
        });
      }
    } catch {
      setStatusMsg({
        type: 'error',
        text: 'Network error while removing backup key.',
      });
    } finally {
      setClearingBackup(false);
    }
  };

  const handleSaveAndRedirect = async (e: React.FormEvent) => {
    e.preventDefault();
    setStatusMsg(null);

    const hasSavedForProvider =
      existingConfig?.configured && existingConfig.provider === provider;

    if (!apiKey.trim() && !hasSavedForProvider) {
      setStatusMsg({
        type: 'error',
        text: 'Please enter your AI model API key to continue.',
      });
      return;
    }

    setSaving(true);
    try {
      const res = await fetch('/api/admin/ai/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          provider,
          apiKey: apiKey.trim() || undefined,
          baseUrl: baseUrl.trim() || undefined,
          textModel: textModel.trim() || undefined,
          imageModel: imageModel.trim() || undefined,
          backupProvider:
            backupApiKey.trim() || existingConfig?.backupConfigured ? backupProvider : undefined,
          backupApiKey: backupApiKey.trim() || undefined,
          backupBaseUrl: backupBaseUrl.trim() || undefined,
          backupTextModel: backupTextModel.trim() || undefined,
          backupImageModel: backupImageModel.trim() || undefined,
        }),
      });

      const json = await res.json();
      if (res.ok && json.success) {
        setStatusMsg({
          type: 'success',
          text: json.message || 'AI key verified & encrypted! Launching AI Studio...',
        });
        setTimeout(() => {
          router.push(json.redirectTo || '/admin/ai');
        }, 650);
      } else {
        setStatusMsg({
          type: 'error',
          text: json.message || 'Failed to save AI configuration.',
        });
      }
    } catch {
      setStatusMsg({
        type: 'error',
        text: 'Network error while saving AI configuration.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleRemoveKey = async () => {
    if (!confirm('Remove the saved AI API key? You will need to enter a new key to use AI Studio.')) {
      return;
    }
    setRemoving(true);
    setStatusMsg(null);
    try {
      const res = await fetch('/api/admin/ai/config', { method: 'DELETE' });
      const json = await res.json();
      if (res.ok && json.success) {
        setExistingConfig(null);
        setApiKey('');
        setTextModel('');
        setImageModel('');
        setDetectedTextModels([]);
        setDetectedImageModels([]);
        setStatusMsg({
          type: 'success',
          text: 'Saved AI API key has been removed.',
        });
      } else {
        setStatusMsg({
          type: 'error',
          text: json.message || 'Failed to remove key.',
        });
      }
    } catch {
      setStatusMsg({
        type: 'error',
        text: 'Network error while removing API key.',
      });
    } finally {
      setRemoving(false);
    }
  };

  const hasSavedKeyForCurrentProvider = Boolean(
    existingConfig?.configured && existingConfig.provider === provider
  );

  return (
    <div className="min-h-screen bg-[#F8FAFC] dark:bg-[#030F0E] pb-20 transition-colors">
      <AdminHeader />

      <main className="max-w-3xl mx-auto px-4 sm:px-6 pt-10">
        {/* Top Header */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-8">
          <div>
            <div className="inline-flex items-center space-x-2 text-xs font-bold text-[#059669] dark:text-emerald-400 uppercase tracking-wider bg-emerald-50 dark:bg-emerald-500/15 px-3 py-1 rounded-full border border-emerald-200 dark:border-emerald-500/30 mb-2">
              <Sparkles className="w-3.5 h-3.5" />
              <span>AI Studio Configuration</span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-extrabold text-[#041614] dark:text-white tracking-tight">
              Connect Your AI Model Key
            </h1>
            <p className="text-xs sm:text-sm text-gray-500 dark:text-gray-400 mt-1">
              Add your Gemini, OpenAI, or compatible API key to unlock AI Blog Writing, AI Image Generation, and persistent Chat History.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <Link
              href="/admin/blogs"
              className="px-4 py-2.5 bg-white dark:bg-[#061A17] border border-gray-200 dark:border-white/15 hover:border-[#059669] text-[#041614] dark:text-white rounded-xl text-xs font-bold inline-flex items-center space-x-2 shadow-sm transition-all"
            >
              <span>Blog Studio & Scheduler</span>
            </Link>
            {existingConfig?.configured && (
              <Link
                href="/admin/ai"
                className="px-4 py-2.5 bg-[#041614] dark:bg-[#059669] hover:opacity-90 text-white rounded-xl text-xs font-bold inline-flex items-center space-x-2 shadow-md transition-all"
              >
                <span>Open AI Studio</span>
                <ArrowRight className="w-4 h-4" />
              </Link>
            )}
          </div>
        </div>

        {/* Reliability Guarantee Notice */}
        <div className="mb-6 rounded-2xl border border-emerald-200/80 dark:border-emerald-500/20 bg-emerald-50/70 dark:bg-emerald-950/30 p-4 flex items-start gap-3">
          <ShieldCheck className="w-5 h-5 text-[#059669] dark:text-emerald-400 shrink-0 mt-0.5" />
          <div className="text-xs text-[#041614] dark:text-gray-200 leading-relaxed">
            <span className="font-bold">3-Layer Smart Fallback Protection:</span> If your primary AI key reaches a quota limit or experiences downtime, Blog Publishing &amp; Auto-Scheduling automatically switch to your optional Backup AI provider—and even with zero API keys set, the built-in Ditya Editorial Engine writes structured articles and crisp themed SVG cover banners without errors.
          </div>
        </div>

        {/* Configuration Card */}
        <div className="bg-white dark:bg-[#061A17] rounded-2xl border border-gray-200/80 dark:border-white/10 shadow-lg p-6 sm:p-8">
          {loadingConfig ? (
            <div className="py-16 text-center space-y-3">
              <Loader2 className="w-7 h-7 animate-spin text-[#059669] mx-auto" />
              <p className="text-xs text-gray-500 dark:text-gray-400">
                Checking saved AI configuration...
              </p>
            </div>
          ) : (
            <form onSubmit={handleSaveAndRedirect} className="space-y-6">
              {/* Status Banner */}
              {statusMsg && (
                <div
                  className={`p-3.5 rounded-xl border text-xs font-semibold flex items-start space-x-2.5 ${
                    statusMsg.type === 'success'
                      ? 'bg-emerald-50 dark:bg-emerald-500/15 border-emerald-200 dark:border-emerald-500/30 text-emerald-800 dark:text-emerald-300'
                      : 'bg-red-50 dark:bg-red-500/15 border-red-200 dark:border-red-500/30 text-red-700 dark:text-red-300'
                  }`}
                >
                  {statusMsg.type === 'success' ? (
                    <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-[#059669] dark:text-emerald-400" />
                  ) : (
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-600 dark:text-red-400" />
                  )}
                  <span>{statusMsg.text}</span>
                </div>
              )}

              {/* Step 1: Select Provider */}
              <div>
                <label className="block text-xs font-bold text-[#041614] dark:text-gray-200 uppercase tracking-wider mb-2.5">
                  1. Choose AI Provider
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {PROVIDERS.map((p) => {
                    const active = provider === p.id;
                    return (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => handleProviderSelect(p.id)}
                        className={`p-4 rounded-xl border text-left transition-all cursor-pointer ${
                          active
                            ? 'border-[#059669] bg-emerald-50/70 dark:bg-emerald-500/15 ring-1 ring-[#059669]'
                            : 'border-gray-200 dark:border-white/10 bg-gray-50/60 dark:bg-[#030F0E]/60 hover:border-gray-300 dark:hover:border-white/25'
                        }`}
                      >
                        <div className="flex items-center justify-between mb-1">
                          <span className="text-sm font-bold text-[#041614] dark:text-white">
                            {p.name}
                          </span>
                          <span
                            className={`text-[10px] font-extrabold uppercase px-2 py-0.5 rounded-full ${
                              active
                                ? 'bg-[#059669] text-white'
                                : 'bg-gray-200 dark:bg-white/10 text-gray-600 dark:text-gray-300'
                            }`}
                          >
                            {p.badge}
                          </span>
                        </div>
                        <p className="text-[11px] text-gray-500 dark:text-gray-400 leading-relaxed">
                          {p.description}
                        </p>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Step 2: Enter API Key */}
              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="text-xs font-bold text-[#041614] dark:text-gray-200 uppercase tracking-wider">
                    2. {selectedProviderMeta.name} API Key
                  </label>
                  {selectedProviderMeta.docsUrl && (
                    <a
                      href={selectedProviderMeta.docsUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-[11px] font-semibold text-[#059669] dark:text-emerald-400 hover:underline inline-flex items-center space-x-1"
                    >
                      <span>{selectedProviderMeta.docsLabel}</span>
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  )}
                </div>

                {hasSavedKeyForCurrentProvider && (
                  <div className="flex items-center justify-between px-3.5 py-2 rounded-xl bg-emerald-50/80 dark:bg-emerald-500/10 border border-emerald-200/80 dark:border-emerald-500/25 text-[11px] text-emerald-800 dark:text-emerald-300">
                    <div className="flex items-center space-x-2">
                      <ShieldCheck className="w-4 h-4 text-[#059669] dark:text-emerald-400 shrink-0" />
                      <span>
                        Encrypted key active:{' '}
                        <strong className="font-mono">{existingConfig?.keyHint}</strong>{' '}
                        (leave blank below to keep current key)
                      </span>
                    </div>
                  </div>
                )}

                <div className="relative">
                  <KeyRound className="w-4 h-4 text-gray-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type={showKey ? 'text' : 'password'}
                    value={apiKey}
                    onChange={(e) => setApiKey(e.target.value)}
                    placeholder={
                      hasSavedKeyForCurrentProvider
                        ? 'Enter a new key only if replacing existing key...'
                        : selectedProviderMeta.keyPlaceholder
                    }
                    autoComplete="off"
                    className="w-full pl-10 pr-11 py-3 text-sm font-mono bg-white dark:bg-[#030F0E] text-[#041614] dark:text-white border border-gray-300 dark:border-white/15 rounded-xl focus:outline-none focus:border-[#059669]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowKey((prev) => !prev)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 dark:hover:text-gray-200 cursor-pointer p-1"
                    title={showKey ? 'Hide key' : 'Show key'}
                  >
                    {showKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>

                {provider === 'custom' && (
                  <div className="pt-2">
                    <label className="block text-xs font-bold text-[#041614] dark:text-gray-200 uppercase tracking-wider mb-1.5">
                      Custom Base URL (OpenAI-Compatible)
                    </label>
                    <input
                      type="url"
                      required={provider === 'custom'}
                      value={baseUrl}
                      onChange={(e) => setBaseUrl(e.target.value)}
                      placeholder="https://api.groq.com/openai/v1"
                      className="w-full px-3.5 py-2.5 text-sm font-mono bg-white dark:bg-[#030F0E] text-[#041614] dark:text-white border border-gray-300 dark:border-white/15 rounded-xl focus:outline-none focus:border-[#059669]"
                    />
                  </div>
                )}

                <div className="pt-1">
                  <button
                    type="button"
                    onClick={handleTestConnection}
                    disabled={testing || saving}
                    className="px-3.5 py-2 rounded-xl border border-gray-300 dark:border-white/15 bg-white dark:bg-[#030F0E] hover:border-[#059669] text-xs font-bold text-gray-700 dark:text-gray-200 inline-flex items-center space-x-2 transition-colors cursor-pointer disabled:opacity-50"
                  >
                    {testing ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-[#059669]" />
                    ) : (
                      <RefreshCw className="w-3.5 h-3.5 text-[#059669]" />
                    )}
                    <span>
                      {testing ? 'Verifying & Detecting Models...' : 'Verify Key & Detect Available Models'}
                    </span>
                  </button>
                </div>
              </div>

              {/* Step 3: Optional Model Selection */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-gray-100 dark:border-white/10">
                <div>
                  <label className="flex items-center space-x-1.5 text-xs font-bold text-[#041614] dark:text-gray-200 uppercase tracking-wider mb-1.5">
                    <Cpu className="w-3.5 h-3.5 text-[#059669]" />
                    <span>Blog & Chat Model</span>
                  </label>
                  {detectedTextModels.length > 0 ? (
                    <select
                      value={textModel}
                      onChange={(e) => setTextModel(e.target.value)}
                      className="w-full px-3 py-2.5 text-xs font-mono bg-white dark:bg-[#030F0E] text-[#041614] dark:text-white border border-gray-300 dark:border-white/15 rounded-xl focus:outline-none focus:border-[#059669]"
                    >
                      {detectedTextModels.map((m) => (
                        <option key={m} value={m}>
                          {m}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <input
                      type="text"
                      value={textModel}
                      onChange={(e) => setTextModel(e.target.value)}
                      placeholder="Auto-selected when saved (recommended)"
                      className="w-full px-3 py-2.5 text-xs font-mono bg-white dark:bg-[#030F0E] text-[#041614] dark:text-white border border-gray-300 dark:border-white/15 rounded-xl focus:outline-none focus:border-[#059669]"
                    />
                  )}
                </div>

                <div>
                  <label className="flex items-center space-x-1.5 text-xs font-bold text-[#041614] dark:text-gray-200 uppercase tracking-wider mb-1.5">
                    <ImageIcon className="w-3.5 h-3.5 text-[#059669]" />
                    <span>Image Generation Model</span>
                  </label>
                  {detectedImageModels.length > 0 ? (
                    <select
                      value={imageModel}
                      onChange={(e) => setImageModel(e.target.value)}
                      className="w-full px-3 py-2.5 text-xs font-mono bg-white dark:bg-[#030F0E] text-[#041614] dark:text-white border border-gray-300 dark:border-white/15 rounded-xl focus:outline-none focus:border-[#059669]"
                    >
                      {detectedImageModels.map((m) => (
                        <option key={m} value={m}>
                          {m}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <input
                      type="text"
                      value={imageModel}
                      onChange={(e) => setImageModel(e.target.value)}
                      placeholder="Auto-selected when saved (recommended)"
                      className="w-full px-3 py-2.5 text-xs font-mono bg-white dark:bg-[#030F0E] text-[#041614] dark:text-white border border-gray-300 dark:border-white/15 rounded-xl focus:outline-none focus:border-[#059669]"
                    />
                  )}
                </div>
              </div>

              {/* Step 4: Optional Backup AI Failover */}
              <div className="rounded-2xl border border-gray-200 dark:border-white/10 bg-[#F8FAFC] dark:bg-white/[0.02] overflow-hidden">
                <button
                  type="button"
                  onClick={() => setShowBackupPanel((v) => !v)}
                  className="w-full px-4 py-3.5 flex items-center justify-between text-left hover:bg-gray-100/70 dark:hover:bg-white/[0.04] transition-colors cursor-pointer"
                >
                  <div className="flex items-center gap-2.5">
                    <Layers className="w-4 h-4 text-[#059669] shrink-0" />
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-extrabold text-[#041614] dark:text-white uppercase tracking-wider">
                          4. Optional Backup AI Provider (Automatic Failover)
                        </span>
                        {existingConfig?.backupConfigured && (
                          <span className="px-2 py-0.5 text-[10px] font-bold rounded-full bg-emerald-100 dark:bg-emerald-500/20 text-[#059669] dark:text-emerald-300">
                            Connected ({existingConfig.backupProvider?.toUpperCase()} {existingConfig.backupKeyHint})
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-gray-500 dark:text-gray-400 mt-0.5">
                        Recommended if using OpenAI or Gemini heavily—automatically takes over if primary credits run out.
                      </p>
                    </div>
                  </div>
                  {showBackupPanel ? (
                    <ChevronUp className="w-4 h-4 text-gray-400 shrink-0" />
                  ) : (
                    <ChevronDown className="w-4 h-4 text-gray-400 shrink-0" />
                  )}
                </button>

                {showBackupPanel && (
                  <div className="p-4 pt-3 border-t border-gray-200 dark:border-white/10 space-y-4">
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                      {PROVIDERS.map((p) => (
                        <button
                          key={`backup-${p.id}`}
                          type="button"
                          onClick={() => setBackupProvider(p.id)}
                          className={`px-3 py-2 rounded-xl border text-left text-xs font-bold transition-all cursor-pointer ${
                            backupProvider === p.id
                              ? 'border-[#059669] bg-emerald-50 dark:bg-emerald-500/15 text-[#059669] dark:text-emerald-300'
                              : 'border-gray-200 dark:border-white/10 bg-white dark:bg-[#030F0E] text-gray-600 dark:text-gray-300'
                          }`}
                        >
                          {p.name}
                        </button>
                      ))}
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div className="sm:col-span-2">
                        <label className="block text-[11px] font-bold text-[#041614] dark:text-gray-200 uppercase tracking-wider mb-1.5">
                          Backup API Key
                        </label>
                        <div className="relative flex items-center">
                          <input
                            type={showBackupKey ? 'text' : 'password'}
                            value={backupApiKey}
                            onChange={(e) => setBackupApiKey(e.target.value)}
                            placeholder={
                              existingConfig?.backupConfigured && existingConfig.backupProvider === backupProvider
                                ? `Saved (${existingConfig.backupKeyHint}) — enter only to replace`
                                : PROVIDERS.find((x) => x.id === backupProvider)?.keyPlaceholder || 'Enter backup key...'
                            }
                            className="w-full pr-10 pl-3 py-2.5 text-xs font-mono bg-white dark:bg-[#030F0E] text-[#041614] dark:text-white border border-gray-300 dark:border-white/15 rounded-xl focus:outline-none focus:border-[#059669]"
                          />
                          <button
                            type="button"
                            onClick={() => setShowBackupKey((v) => !v)}
                            className="absolute right-3 text-gray-400 hover:text-gray-600 dark:hover:text-gray-200 cursor-pointer"
                            title={showBackupKey ? 'Hide key' : 'Show key'}
                          >
                            {showBackupKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                          </button>
                        </div>
                      </div>

                      {backupProvider === 'custom' && (
                        <div className="sm:col-span-2">
                          <label className="block text-[11px] font-bold text-[#041614] dark:text-gray-200 uppercase tracking-wider mb-1.5">
                            Backup Custom Base URL
                          </label>
                          <input
                            type="url"
                            value={backupBaseUrl}
                            onChange={(e) => setBackupBaseUrl(e.target.value)}
                            placeholder="https://api.groq.com/openai/v1"
                            className="w-full px-3 py-2.5 text-xs font-mono bg-white dark:bg-[#030F0E] text-[#041614] dark:text-white border border-gray-300 dark:border-white/15 rounded-xl focus:outline-none focus:border-[#059669]"
                          />
                        </div>
                      )}

                      <div>
                        <label className="block text-[11px] font-bold text-[#041614] dark:text-gray-200 uppercase tracking-wider mb-1.5">
                          Backup Text Model
                        </label>
                        {backupTextModels.length > 0 ? (
                          <select
                            value={backupTextModel}
                            onChange={(e) => setBackupTextModel(e.target.value)}
                            className="w-full px-3 py-2 text-xs font-mono bg-white dark:bg-[#030F0E] text-[#041614] dark:text-white border border-gray-300 dark:border-white/15 rounded-xl focus:outline-none focus:border-[#059669]"
                          >
                            {backupTextModels.map((m) => (
                              <option key={m} value={m}>
                                {m}
                              </option>
                            ))}
                          </select>
                        ) : (
                          <input
                            type="text"
                            value={backupTextModel}
                            onChange={(e) => setBackupTextModel(e.target.value)}
                            placeholder="Auto-selected on verify/save"
                            className="w-full px-3 py-2 text-xs font-mono bg-white dark:bg-[#030F0E] text-[#041614] dark:text-white border border-gray-300 dark:border-white/15 rounded-xl focus:outline-none focus:border-[#059669]"
                          />
                        )}
                      </div>

                      <div>
                        <label className="block text-[11px] font-bold text-[#041614] dark:text-gray-200 uppercase tracking-wider mb-1.5">
                          Backup Image Model
                        </label>
                        {backupImageModels.length > 0 ? (
                          <select
                            value={backupImageModel}
                            onChange={(e) => setBackupImageModel(e.target.value)}
                            className="w-full px-3 py-2 text-xs font-mono bg-white dark:bg-[#030F0E] text-[#041614] dark:text-white border border-gray-300 dark:border-white/15 rounded-xl focus:outline-none focus:border-[#059669]"
                          >
                            {backupImageModels.map((m) => (
                              <option key={m} value={m}>
                                {m}
                              </option>
                            ))}
                          </select>
                        ) : (
                          <input
                            type="text"
                            value={backupImageModel}
                            onChange={(e) => setBackupImageModel(e.target.value)}
                            placeholder="Auto-selected on verify/save"
                            className="w-full px-3 py-2 text-xs font-mono bg-white dark:bg-[#030F0E] text-[#041614] dark:text-white border border-gray-300 dark:border-white/15 rounded-xl focus:outline-none focus:border-[#059669]"
                          />
                        )}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                      <button
                        type="button"
                        onClick={handleTestBackupConnection}
                        disabled={testingBackup || saving}
                        className="px-3.5 py-2 rounded-xl border border-emerald-300 dark:border-emerald-500/30 bg-white dark:bg-[#030F0E] hover:bg-emerald-50 dark:hover:bg-emerald-500/10 text-[#059669] dark:text-emerald-300 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                      >
                        {testingBackup ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <RefreshCw className="w-3.5 h-3.5" />
                        )}
                        <span>{testingBackup ? 'Verifying Backup...' : 'Verify Backup Key'}</span>
                      </button>

                      {existingConfig?.backupConfigured && (
                        <button
                          type="button"
                          onClick={handleRemoveBackupKey}
                          disabled={clearingBackup || saving}
                          className="px-3.5 py-2 rounded-xl border border-red-200 dark:border-red-500/30 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-500/10 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                        >
                          {clearingBackup ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Trash2 className="w-3.5 h-3.5" />
                          )}
                          <span>Remove Backup Key</span>
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </div>

              {/* Action Buttons */}
              <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 pt-4 border-t border-gray-100 dark:border-white/10">
                {existingConfig?.configured ? (
                  <button
                    type="button"
                    onClick={handleRemoveKey}
                    disabled={removing || saving}
                    className="px-4 py-2.5 rounded-xl border border-red-200 dark:border-red-500/30 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-500/10 text-xs font-bold inline-flex items-center justify-center space-x-1.5 transition-colors cursor-pointer disabled:opacity-50"
                  >
                    {removing ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Trash2 className="w-3.5 h-3.5" />
                    )}
                    <span>Disconnect Key</span>
                  </button>
                ) : (
                  <div className="flex items-center space-x-2 text-[11px] text-gray-500 dark:text-gray-400">
                    <ShieldCheck className="w-4 h-4 text-[#059669] shrink-0" />
                    <span>AES-256-GCM encrypted server storage</span>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={saving || testing}
                  className="px-6 py-3 bg-[#059669] hover:bg-[#047857] text-white rounded-xl text-xs sm:text-sm font-bold inline-flex items-center justify-center space-x-2 shadow-lg shadow-emerald-600/20 transition-all cursor-pointer disabled:opacity-50"
                >
                  {saving ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>Verifying & Redirecting to AI Studio...</span>
                    </>
                  ) : (
                    <>
                      <Sparkles className="w-4 h-4" />
                      <span>Save Key & Launch AI Studio</span>
                      <ArrowRight className="w-4 h-4" />
                    </>
                  )}
                </button>
              </div>
            </form>
          )}
        </div>
      </main>
    </div>
  );
}
