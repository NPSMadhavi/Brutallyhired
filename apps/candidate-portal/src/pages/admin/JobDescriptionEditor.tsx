import { useEffect, useRef, useState } from "react";
import { Alert, Check, ChevronLeft, Sparkle } from "@/components/ui/icons";
import { Modal } from "@/components/ui/feedback";

export interface JobDescriptionEditorProps {
  jobTitle: string;
  department: string;
  location: string;
  experience: string;
  workplaceType: "REMOTE" | "HYBRID" | "ONSITE";
  keywords: string;
  publishedChannels: string[];
  initialHtml: string;
  onSaveDraft: (finalHtml: string) => Promise<void> | void;
  onPublish: (finalHtml: string, channels: string[]) => Promise<void> | void;
  onRegenerate: () => string;
  onBack: () => void;
}

export function JobDescriptionEditor({
  jobTitle,
  department,
  location,
  experience,
  workplaceType,
  publishedChannels,
  initialHtml,
  onSaveDraft,
  onPublish,
  onRegenerate,
  onBack,
}: JobDescriptionEditorProps) {
  const [contentHtml, setContentHtml] = useState(initialHtml);
  const [isDirty, setIsDirty] = useState(false);
  const [saveStatus, setSaveStatus] = useState<"SAVED" | "SAVING" | "UNSAVED">("SAVED");
  const [isPublishing, setIsPublishing] = useState(false);
  const [publishError, setPublishError] = useState("");
  const [unsavedPromptOpen, setUnsavedPromptOpen] = useState(false);
  const [regenerateConfirmOpen, setRegenerateConfirmOpen] = useState(false);
  const [channels] = useState<string[]>(
    publishedChannels.length > 0 ? publishedChannels : ["Brutallyhired Portal"],
  );

  const editorRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (editorRef.current && editorRef.current.innerHTML !== contentHtml) {
      editorRef.current.innerHTML = contentHtml;
    }
  }, [contentHtml]);

  const handleEditorInput = () => {
    if (editorRef.current) {
      setContentHtml(editorRef.current.innerHTML);
      setIsDirty(true);
      setSaveStatus("UNSAVED");
    }
  };

  const execFormat = (command: string, value?: string) => {
    editorRef.current?.focus();
    document.execCommand(command, false, value);
    handleEditorInput();
  };

  const handleManualSave = async () => {
    setSaveStatus("SAVING");
    try {
      await onSaveDraft(contentHtml);
      setIsDirty(false);
      setSaveStatus("SAVED");
    } catch {
      setSaveStatus("UNSAVED");
    }
  };

  const handleAttemptBack = () => {
    if (isDirty) {
      setUnsavedPromptOpen(true);
    } else {
      onBack();
    }
  };

  const handlePublishClick = async () => {
    setPublishError("");
    setIsPublishing(true);
    try {
      const html = editorRef.current?.innerHTML ?? contentHtml;
      await onPublish(html, channels);
    } catch (err) {
      setPublishError(err instanceof Error ? err.message : "Unable to publish this role. Please retry.");
    } finally {
      setIsPublishing(false);
    }
  };

  const workplaceLabel =
    workplaceType === "REMOTE" ? "Remote" : workplaceType === "ONSITE" ? "On-site" : "Hybrid";
  const displayDept = department || "Engineering";
  const displayLoc = location || "Remote";
  const displayExp = experience || "1+ years";

  return (
    <div className="w-full space-y-6 text-ink">
      <div className="w-full">
        {/* Top Navigation & Stepper */}
        <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
          <div className="space-y-1.5">
            <button
              type="button"
              onClick={handleAttemptBack}
              className="inline-flex items-center gap-1 text-xs font-medium text-ink-muted hover:text-ink transition-colors"
            >
              <ChevronLeft size={14} />
              <span>Back to details</span>
            </button>
            <h1 className="font-display text-2xl font-bold tracking-tight text-ink sm:text-[28px]">
              Review and publish
            </h1>
          </div>

          <div className="flex items-center gap-3 text-xs font-medium">
            <button
              type="button"
              onClick={handleAttemptBack}
              className="flex items-center gap-2 text-ink-muted hover:text-ink transition-colors"
            >
              <span className="flex h-6 w-6 items-center justify-center rounded-full bg-[#0b624d] text-white">
                <Check size={13} />
              </span>
              <span>Details</span>
            </button>
            <span className="h-px w-8 bg-line" aria-hidden="true" />
            <div className="flex items-center gap-2 font-semibold text-ink">
              <span className="flex h-6 w-6 items-center justify-center rounded-full bg-[#0b624d] text-[11px] font-bold text-white">
                2
              </span>
              <span>Review &amp; publish</span>
            </div>
          </div>
        </div>

        {/* Main 2-Column Layout */}
        <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[1fr_340px]">
          {/* Left: Document Editor */}
          <div className="overflow-hidden rounded-2xl border border-line bg-white shadow-xs">
            {/* Document Toolbar */}
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line bg-white px-4 py-3 sm:px-5">
              <div className="flex flex-wrap items-center gap-3">
                <span className="inline-flex h-6 w-6 items-center justify-center rounded bg-[#2563eb] text-[11px] font-bold text-white">
                  W
                </span>
                <span className="text-xs font-semibold text-ink">
                  {jobTitle || "Role"} — Job description.docx
                </span>
                <div className="flex items-center gap-1 border-l border-line pl-3">
                  <button
                    type="button"
                    onClick={() => execFormat("bold")}
                    className="rounded px-2 py-1 text-xs font-bold text-ink-2 hover:bg-canvas"
                    title="Bold"
                  >
                    B
                  </button>
                  <button
                    type="button"
                    onClick={() => execFormat("italic")}
                    className="rounded px-2 py-1 text-xs italic text-ink-2 hover:bg-canvas"
                    title="Italic"
                  >
                    I
                  </button>
                  <button
                    type="button"
                    onClick={() => execFormat("underline")}
                    className="rounded px-2 py-1 text-xs underline text-ink-2 hover:bg-canvas"
                    title="Underline"
                  >
                    U
                  </button>
                  <button
                    type="button"
                    onClick={() => execFormat("insertUnorderedList")}
                    className="rounded px-2 py-1 text-xs font-medium text-ink-2 hover:bg-canvas"
                    title="Bullet list"
                  >
                    • List
                  </button>
                </div>
              </div>
              <span className="text-[11px] text-ink-muted">Click anywhere on the page to edit</span>
            </div>

            {/* Paper Backdrop & Sheet */}
            <div className="bg-[#eef2f6] p-5 sm:p-9">
              <div className="mx-auto max-w-[700px] rounded-md border border-slate-200/80 bg-white px-7 py-8 shadow-sm sm:px-12 sm:py-11">
                <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-[#0b624d]">
                  TALENTRA AI
                </p>
                <h2 className="mt-1 font-display text-2xl font-bold tracking-tight text-ink sm:text-[28px]">
                  {jobTitle || "Untitled Role"}
                </h2>
                <p className="mt-1.5 text-xs text-ink-muted">
                  {displayDept} · {displayLoc} · {workplaceLabel} · {displayExp} · Full-time
                </p>

                <hr className="my-6 border-line-soft" />

                <div
                  ref={editorRef}
                  contentEditable
                  suppressContentEditableWarning
                  onInput={handleEditorInput}
                  className="prose prose-sm max-w-none text-sm leading-relaxed text-ink focus:outline-none [&_h2]:mt-5 [&_h2]:mb-2 [&_h2]:font-display [&_h2]:text-base [&_h2]:font-bold [&_h2]:text-ink [&_h3]:mt-4 [&_h3]:mb-1.5 [&_h3]:text-sm [&_h3]:font-bold [&_ul]:my-2 [&_ul]:list-disc [&_ul]:pl-5 [&_li]:my-1"
                />
              </div>
            </div>
          </div>

          {/* Right: Details & Publishing Sidebar */}
          <aside className="rounded-2xl border border-line bg-white p-5 shadow-xs space-y-6 lg:sticky lg:top-6">
            <div>
              <h3 className="text-[11px] font-bold uppercase tracking-[0.1em] text-ink-muted">
                DETAILS
              </h3>
              <dl className="mt-3 space-y-2.5 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <dt className="text-ink-muted">Job title</dt>
                  <dd className="font-semibold text-ink text-right truncate max-w-[190px]">{jobTitle || "—"}</dd>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <dt className="text-ink-muted">Department</dt>
                  <dd className="font-semibold text-ink text-right">{displayDept}</dd>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <dt className="text-ink-muted">Experience</dt>
                  <dd className="font-semibold text-ink text-right">{displayExp}</dd>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <dt className="text-ink-muted">Workplace</dt>
                  <dd className="font-semibold text-ink text-right">{workplaceLabel}</dd>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <dt className="text-ink-muted">Location</dt>
                  <dd className="font-semibold text-ink text-right truncate max-w-[190px]">{displayLoc}</dd>
                </div>
              </dl>
              <button
                type="button"
                onClick={handleAttemptBack}
                className="mt-3 text-xs font-semibold text-[#0b624d] hover:underline"
              >
                Edit details
              </button>
            </div>

            {publishError && (
              <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700" role="alert">
                {publishError}
              </div>
            )}

            <div className="space-y-2 border-t border-line pt-4">
              <button
                type="button"
                disabled={isPublishing}
                onClick={() => void handlePublishClick()}
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#0b624d] px-4 py-3 text-sm font-bold text-white shadow-sm transition hover:bg-[#09553f] disabled:opacity-50"
              >
                <span>{isPublishing ? "Publishing..." : "Publish job"}</span>
              </button>
              <div className="flex items-center justify-between gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setRegenerateConfirmOpen(true)}
                  className="inline-flex items-center gap-1 text-xs font-medium text-ink-muted hover:text-ink"
                >
                  <Sparkle size={12} />
                  <span>Regenerate</span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleManualSave()}
                  className="text-xs font-medium text-ink-muted hover:text-ink"
                >
                  {saveStatus === "SAVING" ? "Saving..." : saveStatus === "SAVED" ? "Draft saved" : "Save draft"}
                </button>
              </div>
            </div>
          </aside>
        </div>
      </div>

      {/* Modal: Unsaved Changes */}
      <Modal
        open={unsavedPromptOpen}
        onClose={() => setUnsavedPromptOpen(false)}
        title="Unsaved Changes Detected"
        subtitle="You have made edits to the Job Description that have not yet been saved as a draft."
      >
        <div className="space-y-4 text-sm">
          <div className="flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-xs text-amber-900">
            <Alert size={18} className="mt-0.5 shrink-0 text-amber-700" />
            <p>Would you like to save your edits as a draft before returning to details?</p>
          </div>
          <div className="flex justify-end gap-2 border-t border-line pt-4">
            <button
              type="button"
              onClick={() => {
                setUnsavedPromptOpen(false);
                onBack();
              }}
              className="rounded-xl border border-line bg-white px-4 py-2 text-xs font-bold text-rose-600 hover:bg-rose-50"
            >
              Discard Edits
            </button>
            <button
              type="button"
              onClick={async () => {
                await handleManualSave();
                setUnsavedPromptOpen(false);
                onBack();
              }}
              className="rounded-xl bg-[#0b624d] px-4 py-2 text-xs font-bold text-white hover:bg-[#09553f]"
            >
              Save Draft &amp; Return
            </button>
          </div>
        </div>
      </Modal>

      {/* Modal: Confirm Regenerate */}
      <Modal
        open={regenerateConfirmOpen}
        onClose={() => setRegenerateConfirmOpen(false)}
        title="Regenerate Job Description?"
        subtitle="This will replace your current document text with a freshly generated template."
      >
        <div className="flex justify-end gap-2 pt-2">
          <button
            type="button"
            onClick={() => setRegenerateConfirmOpen(false)}
            className="rounded-xl border border-line bg-white px-4 py-2 text-xs font-bold text-ink-2 hover:bg-canvas"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={() => {
              const fresh = onRegenerate();
              setContentHtml(fresh);
              setIsDirty(true);
              setSaveStatus("UNSAVED");
              setRegenerateConfirmOpen(false);
            }}
            className="rounded-xl bg-[#0b624d] px-4 py-2 text-xs font-bold text-white hover:bg-[#09553f]"
          >
            Yes, Regenerate
          </button>
        </div>
      </Modal>
    </div>
  );
}
