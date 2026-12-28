'use client';

import React, { useState } from 'react';
import {
  HelpCircle,
  Sparkles,
  Loader2,
  Plus,
  ArrowUp,
  ArrowDown,
  Trash2,
  Eye,
  CheckCircle2,
  ListChecks,
} from 'lucide-react';
import { QA_SUBJECT_PRESETS } from './blogConstants';
import type { BlogDraftSeed } from './BlogEditorPreviewModal';

interface QaQueueItem {
  id: string;
  question: string;
  shortAnswer: string;
  detailedAnswer: string;
}

interface AiQaStudioPanelProps {
  allCategories: string[];
  onPublished: (message: string) => void;
  onOpenPreviewModal: (draft: BlogDraftSeed) => void;
  onError: (message: string) => void;
}

export default function AiQaStudioPanel({
  allCategories,
  onPublished,
  onOpenPreviewModal,
  onError,
}: AiQaStudioPanelProps) {
  const [subject, setSubject] = useState(QA_SUBJECT_PRESETS[0]);
  const [category, setCategory] = useState('Ditya Astroverse');

  const [loadingQuestions, setLoadingQuestions] = useState(false);
  const [questions, setQuestions] = useState<string[]>([]);
  const [questionsModel, setQuestionsModel] = useState('');

  const [selectedQuestion, setSelectedQuestion] = useState<string>('');
  const [loadingAnswer, setLoadingAnswer] = useState(false);
  const [answerCache, setAnswerCache] = useState<
    Record<string, { shortAnswer: string; detailedAnswer: string }>
  >({});

  const [queue, setQueue] = useState<QaQueueItem[]>([]);
  const [buildingMode, setBuildingMode] = useState<'publish' | 'preview' | null>(null);

  const handleGenerateQuestions = async () => {
    if (!subject.trim()) {
      onError('Please enter or select a subject first.');
      return;
    }
    setLoadingQuestions(true);
    setSelectedQuestion('');
    try {
      const res = await fetch('/api/admin/ai/qa', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'questions',
          subject: subject.trim(),
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success || !Array.isArray(json.data?.questions)) {
        onError(json.message || 'Could not generate customer questions.');
        return;
      }
      setQuestions(json.data.questions);
      setQuestionsModel(json.data.usedModel || '');
    } catch {
      onError('Network error while generating questions.');
    } finally {
      setLoadingQuestions(false);
    }
  };

  const handleSelectQuestion = async (q: string) => {
    setSelectedQuestion(q);
    if (answerCache[q]) return;

    setLoadingAnswer(true);
    try {
      const res = await fetch('/api/admin/ai/qa', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'answer',
          subject: subject.trim(),
          question: q,
        }),
      });
      const json = await res.json();
      if (res.ok && json.success && json.data) {
        setAnswerCache((prev) => ({
          ...prev,
          [q]: {
            shortAnswer: json.data.shortAnswer || '',
            detailedAnswer: json.data.detailedAnswer || '',
          },
        }));
      } else {
        onError(json.message || 'Failed to preview answer for this question.');
      }
    } catch {
      onError('Network error while generating Q&A preview.');
    } finally {
      setLoadingAnswer(false);
    }
  };

  const handleAddToQueue = (q: string) => {
    const cached = answerCache[q];
    if (!cached) return;
    if (queue.some((item) => item.question === q)) return;
    setQueue((prev) => [
      ...prev,
      {
        id: `qa_${Date.now()}_${prev.length}`,
        question: q,
        shortAnswer: cached.shortAnswer,
        detailedAnswer: cached.detailedAnswer,
      },
    ]);
  };

  const moveQueueItem = (idx: number, dir: -1 | 1) => {
    const target = idx + dir;
    if (target < 0 || target >= queue.length) return;
    const next = [...queue];
    const [removed] = next.splice(idx, 1);
    next.splice(target, 0, removed);
    setQueue(next);
  };

  const removeQueueItem = (id: string) => {
    setQueue((prev) => prev.filter((item) => item.id !== id));
  };

  const handleBuildGuide = async (publishMode: 'publish' | 'preview') => {
    if (queue.length === 0) {
      onError('Add at least 1 Q&A item to your guide queue first.');
      return;
    }

    setBuildingMode(publishMode);
    try {
      const res = await fetch('/api/admin/ai/qa', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'build',
          subject: subject.trim(),
          category,
          qaItems: queue.map((q) => ({
            question: q.question,
            shortAnswer: q.shortAnswer,
            detailedAnswer: q.detailedAnswer,
          })),
          publishMode,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success || !json.data) {
        onError(json.message || 'Failed to build Q&A guide.');
        return;
      }

      const d = json.data;
      if (publishMode === 'preview') {
        onOpenPreviewModal({
          title: d.title,
          slug: d.slug,
          excerpt: d.excerpt,
          content: d.content,
          takeaways: d.takeaways || [],
          faqs: d.faqs || [],
          category: d.category || category,
          readTime: d.readTime || '5 min read',
          authorName: d.authorName || 'Ditya Group Editorial',
          image: d.image,
          published: false,
          featured: false,
        });
        return;
      }

      setQueue([]);
      onPublished(json.message || `Published Q&A Guide "${d.title}" live!`);
    } catch {
      onError('Network error while building Q&A guide.');
    } finally {
      setBuildingMode(null);
    }
  };

  const activePreview = selectedQuestion ? answerCache[selectedQuestion] : null;
  const isSelectedInQueue = Boolean(
    selectedQuestion && queue.some((item) => item.question === selectedQuestion)
  );

  return (
    <div className="space-y-6">
      {/* Step 1: Subject Picker */}
      <div className="bg-white rounded-asymmetric border border-gray-200/80 shadow-sm p-6 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="inline-flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-wider text-[#059669] bg-emerald-50 px-2.5 py-1 rounded-full border border-emerald-200 mb-2">
              <HelpCircle className="w-3.5 h-3.5" />
              <span>Option B — Q&amp;A to Blog Builder</span>
            </div>
            <h2 className="text-lg sm:text-xl font-extrabold text-[#041614]">
              Turn Customer Questions Into Structured Executive Guides
            </h2>
            <p className="text-xs text-gray-500 mt-1">
              Generate 6 searchable customer questions, review short &amp; detailed answers, queue &amp; reorder your favorites, then publish live or open in the Live Preview Editor.
            </p>
          </div>
          {questionsModel && (
            <span className="text-[11px] font-mono bg-gray-100 text-gray-600 px-2.5 py-1 rounded-lg border border-gray-200">
              Engine: {questionsModel}
            </span>
          )}
        </div>

        {/* Preset Subject Pills */}
        <div className="flex flex-wrap gap-2">
          {QA_SUBJECT_PRESETS.map((preset) => (
            <button
              key={preset}
              type="button"
              onClick={() => setSubject(preset)}
              className={`px-3 py-1.5 rounded-full text-xs font-semibold border transition-colors cursor-pointer ${
                subject === preset
                  ? 'bg-[#041614] text-white border-[#041614]'
                  : 'bg-emerald-50/60 text-[#041614] border-emerald-200 hover:bg-emerald-100'
              }`}
            >
              {preset}
            </button>
          ))}
        </div>

        {/* Custom Subject + Category + Generate 6 Questions */}
        <div className="grid grid-cols-1 md:grid-cols-12 gap-3 pt-1">
          <div className="md:col-span-6">
            <label className="block text-[11px] font-bold text-gray-600 uppercase tracking-wider mb-1">
              Subject Topic
            </label>
            <input
              type="text"
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              placeholder="Enter any client help topic..."
              className="w-full px-3.5 py-2.5 text-xs sm:text-sm border border-gray-300 rounded-xl focus:outline-none focus:border-[#059669]"
            />
          </div>

          <div className="md:col-span-3">
            <label className="block text-[11px] font-bold text-gray-600 uppercase tracking-wider mb-1">
              Blog Category
            </label>
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="w-full px-3 py-2.5 text-xs font-semibold border border-gray-300 rounded-xl focus:outline-none focus:border-[#059669] bg-white"
            >
              {allCategories.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-3 flex items-end">
            <button
              type="button"
              onClick={handleGenerateQuestions}
              disabled={loadingQuestions}
              className="w-full py-2.5 px-4 rounded-xl bg-[#059669] hover:bg-[#047857] text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 shadow-md shadow-emerald-600/20 cursor-pointer disabled:opacity-50"
            >
              {loadingQuestions ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Sparkles className="w-4 h-4" />
              )}
              <span>{loadingQuestions ? 'Generating...' : 'Generate 6 Questions'}</span>
            </button>
          </div>
        </div>
      </div>

      {/* Step 2 & 3: Questions Browser + Answer Preview + Queue Builder */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left: Generated Questions + Selected Answer Preview */}
        <div className="lg:col-span-7 bg-white rounded-asymmetric border border-gray-200/80 shadow-sm p-6 space-y-5">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-extrabold text-[#041614] uppercase tracking-wider">
              1. Pick a Customer Question ({questions.length})
            </h3>
            <span className="text-[11px] text-gray-400">
              Click any question to preview answers
            </span>
          </div>

          {questions.length === 0 ? (
            <div className="py-12 text-center border border-dashed border-gray-200 rounded-2xl text-xs text-gray-500">
              Click <strong>Generate 6 Questions</strong> above to discover real customer questions for this subject.
            </div>
          ) : (
            <div className="space-y-2">
              {questions.map((q, idx) => {
                const isSelected = selectedQuestion === q;
                const added = queue.some((item) => item.question === q);
                return (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => handleSelectQuestion(q)}
                    className={`w-full text-left p-3.5 rounded-xl border text-xs sm:text-sm font-semibold transition-all flex items-center justify-between gap-3 cursor-pointer ${
                      isSelected
                        ? 'border-[#059669] bg-emerald-50/80 text-[#041614] shadow-2xs'
                        : 'border-gray-200 hover:border-[#059669]/60 bg-white text-gray-700'
                    }`}
                  >
                    <span>
                      <span className="text-[#059669] font-extrabold mr-2">{idx + 1}.</span>
                      {q}
                    </span>
                    {added && (
                      <span className="px-2 py-0.5 rounded-full bg-[#059669] text-white text-[10px] font-bold shrink-0">
                        In Queue
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          )}

          {/* Answer Preview Box */}
          {selectedQuestion && (
            <div className="p-5 rounded-2xl bg-[#F8FAFC] border border-emerald-200/80 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h4 className="text-xs font-extrabold uppercase tracking-wider text-[#059669]">
                  Answer Preview
                </h4>
                {activePreview && (
                  <button
                    type="button"
                    disabled={isSelectedInQueue}
                    onClick={() => handleAddToQueue(selectedQuestion)}
                    className="px-3.5 py-1.5 rounded-lg bg-[#041614] hover:bg-[#0D2622] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-40"
                  >
                    {isSelectedInQueue ? (
                      <>
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                        <span>Added to Guide Queue</span>
                      </>
                    ) : (
                      <>
                        <Plus className="w-3.5 h-3.5" />
                        <span>Add to Guide Queue</span>
                      </>
                    )}
                  </button>
                )}
              </div>

              {loadingAnswer ? (
                <div className="py-6 flex items-center justify-center gap-2 text-xs text-gray-500">
                  <Loader2 className="w-4 h-4 animate-spin text-[#059669]" />
                  <span>Writing short &amp; detailed answers...</span>
                </div>
              ) : activePreview ? (
                <div className="space-y-3 text-xs leading-relaxed">
                  <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200">
                    <span className="font-extrabold text-[#059669] uppercase tracking-wider block mb-1 text-[10px]">
                      Quick Summary Answer
                    </span>
                    <p className="text-[#041614] font-medium">{activePreview.shortAnswer}</p>
                  </div>
                  <div className="p-3 rounded-xl bg-white border border-gray-200">
                    <span className="font-extrabold text-gray-500 uppercase tracking-wider block mb-1 text-[10px]">
                      Detailed Editorial Answer
                    </span>
                    <p className="text-gray-700 whitespace-pre-line">{activePreview.detailedAnswer}</p>
                  </div>
                </div>
              ) : null}
            </div>
          )}
        </div>

        {/* Right: Ordered Q&A Guide Queue & Build Controls */}
        <div className="lg:col-span-5 bg-white rounded-asymmetric border border-gray-200/80 shadow-sm p-6 flex flex-col justify-between space-y-5">
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <ListChecks className="w-4 h-4 text-[#059669]" />
                <h3 className="text-sm font-extrabold text-[#041614] uppercase tracking-wider">
                  2. Guide Queue ({queue.length})
                </h3>
              </div>
              {queue.length > 0 && (
                <button
                  type="button"
                  onClick={() => setQueue([])}
                  className="text-[11px] font-semibold text-red-500 hover:underline cursor-pointer"
                >
                  Clear All
                </button>
              )}
            </div>

            {queue.length === 0 ? (
              <div className="py-12 px-4 text-center border border-dashed border-gray-200 rounded-2xl text-xs text-gray-500 space-y-1">
                <p className="font-semibold text-gray-700">Your Q&amp;A queue is empty</p>
                <p>Click any generated question on the left, review the answer, and click <strong>Add to Guide Queue</strong>.</p>
              </div>
            ) : (
              <div className="space-y-2.5 max-h-[420px] overflow-y-auto pr-1">
                {queue.map((item, idx) => (
                  <div
                    key={item.id}
                    className="p-3 rounded-xl border border-gray-200 bg-[#F8FAFC] space-y-1.5"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <span className="text-xs font-bold text-[#041614]">
                        {idx + 1}. {item.question}
                      </span>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => moveQueueItem(idx, -1)}
                          disabled={idx === 0}
                          className="p-1 rounded hover:bg-gray-200 text-gray-600 disabled:opacity-30 cursor-pointer"
                          title="Move up"
                        >
                          <ArrowUp className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => moveQueueItem(idx, 1)}
                          disabled={idx === queue.length - 1}
                          className="p-1 rounded hover:bg-gray-200 text-gray-600 disabled:opacity-30 cursor-pointer"
                          title="Move down"
                        >
                          <ArrowDown className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => removeQueueItem(item.id)}
                          className="p-1 rounded hover:bg-red-100 text-red-500 cursor-pointer"
                          title="Remove from queue"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                    <p className="text-[11px] text-gray-600 line-clamp-2">{item.shortAnswer}</p>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Publish Live vs Preview in Editor */}
          <div className="pt-4 border-t border-gray-100 flex flex-col sm:flex-row gap-2.5">
            <button
              type="button"
              disabled={queue.length === 0 || Boolean(buildingMode)}
              onClick={() => handleBuildGuide('preview')}
              className="flex-1 py-2.5 px-3.5 rounded-xl border border-gray-300 bg-white hover:bg-gray-50 text-xs font-bold text-gray-700 inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              {buildingMode === 'preview' ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Eye className="w-3.5 h-3.5" />
              )}
              <span>Preview in Editor</span>
            </button>

            <button
              type="button"
              disabled={queue.length === 0 || Boolean(buildingMode)}
              onClick={() => handleBuildGuide('publish')}
              className="flex-1 py-2.5 px-3.5 rounded-xl bg-[#059669] hover:bg-[#047857] text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 shadow-md shadow-emerald-600/20 cursor-pointer disabled:opacity-50"
            >
              {buildingMode === 'publish' ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Sparkles className="w-3.5 h-3.5" />
              )}
              <span>Publish Live Guide</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
