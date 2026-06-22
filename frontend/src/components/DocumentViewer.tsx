import { useEffect, useMemo, useState } from 'react';
import { annotationApi } from '../services/api';
import { exportAnnotatedDeck } from '../services/pptxExport';
import { useAppStore } from '../store';
import { Card } from './UI';
import { PPTXRenderedSlidesResponse, PPTXStructureResponse } from '../types';

export const DocumentViewer = () => {
  const [selectedText, setSelectedText] = useState('');
  const [selectedSlideIndex, setSelectedSlideIndex] = useState(0);
  const [selectedElementId, setSelectedElementId] = useState<string | null>(null);
  const [commentDraft, setCommentDraft] = useState('');
  const [commentError, setCommentError] = useState<string | null>(null);
  const [elementComments, setElementComments] = useState<Record<string, string[]>>({});
  const [slideNoteBoxes, setSlideNoteBoxes] = useState<Record<number, string[]>>({});
  const [pptxStructure, setPptxStructure] = useState<PPTXStructureResponse | null>(null);
  const [pptxRenderedSlides, setPptxRenderedSlides] = useState<PPTXRenderedSlidesResponse | null>(null);
  const [pptxLoading, setPptxLoading] = useState(false);
  const [pptxError, setPptxError] = useState<string | null>(null);
  const [isExporting, setIsExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);
  const [isExportingNative, setIsExportingNative] = useState(false);
  const [renderedSlideImageErrors, setRenderedSlideImageErrors] = useState<Record<number, boolean>>({});
  const sourceDocument = useAppStore((s) => s.sourceDocument);

  const isPptx = sourceDocument?.contentType === 'pptx';
  const documentContent = sourceDocument?.fullText;

  useEffect(() => {
    setSelectedText('');
    setSelectedSlideIndex(0);
    setSelectedElementId(null);
    setCommentDraft('');
    setCommentError(null);
    setElementComments({});
    setSlideNoteBoxes({});
    setPptxStructure(null);
    setPptxRenderedSlides(null);
    setPptxError(null);
    setPptxLoading(false);
    setExportError(null);
    setIsExporting(false);
    setRenderedSlideImageErrors({});

    if (!sourceDocument || !isPptx) {
      return;
    }

    let cancelled = false;

    const loadStructure = async () => {
      try {
        setPptxLoading(true);
        const [structureResult, renderedResult] = await Promise.allSettled([
          annotationApi.getPptxStructure(sourceDocument.documentId),
          annotationApi.getPptxRenderedSlides(sourceDocument.documentId)
        ]);

        if (!cancelled) {
          if (structureResult.status === 'fulfilled') {
            setPptxStructure(structureResult.value);
          } else {
            setPptxStructure(null);
          }

          if (renderedResult.status === 'fulfilled') {
            setPptxRenderedSlides(renderedResult.value);
          } else {
            setPptxRenderedSlides(null);
          }

          if (structureResult.status === 'rejected' && renderedResult.status === 'rejected') {
            const message = structureResult.reason instanceof Error
              ? structureResult.reason.message
              : 'Unable to load PPTX slide data.';
            setPptxError(message);
          } else {
            setPptxError(null);
          }
        }
      } catch (error) {
        if (!cancelled) {
          setPptxError(
            error instanceof Error ? error.message : 'Unable to load slide structure for this PPTX.'
          );
          setPptxStructure(null);
        }
      } finally {
        if (!cancelled) {
          setPptxLoading(false);
        }
      }
    };

    void loadStructure();

    return () => {
      cancelled = true;
    };
  }, [sourceDocument?.documentId, isPptx]);

  useEffect(() => {
    if (pptxStructure && selectedSlideIndex >= pptxStructure.slides.length) {
      setSelectedSlideIndex(0);
    }
  }, [pptxStructure, selectedSlideIndex]);

  useEffect(() => {
    setSelectedElementId(null);
    setCommentDraft('');
    setCommentError(null);
  }, [selectedSlideIndex, sourceDocument?.documentId]);

  const normalizeParagraph = (paragraph: string): string => {
    return paragraph.replace(/[\t\r\n]+/g, ' ').replace(/\s+/g, ' ').trim();
  };

  const handleTextSelection = () => {
    const selection = window.getSelection();
    if (selection && selection.toString().length > 0) {
      setSelectedText(selection.toString());
    } else {
      setSelectedText('');
    }
  };

  const pptxSlides = useMemo(() => {
    if (!pptxStructure) {
      return [];
    }

    return pptxStructure.slides.map((slide) => ({
      ...slide,
      elements: (slide.elements && slide.elements.length > 0
        ? slide.elements
        : slide.containers.map((container) => ({ type: 'text' as const, ...container }))
      ).slice().sort((left, right) => {
        if (left.y !== right.y) {
          return left.y - right.y;
        }
        return left.x - right.x;
      }),
      containers: slide.containers.slice().sort((left, right) => {
        if (left.y !== right.y) {
          return left.y - right.y;
        }
        if (left.x !== right.x) {
          return left.x - right.x;
        }
        return Number(left.shapeId) - Number(right.shapeId);
      })
    }));
  }, [pptxStructure]);

  const currentSlide = pptxSlides[selectedSlideIndex];
  const currentRenderedSlide = pptxRenderedSlides?.slides[selectedSlideIndex] || null;
  const currentSlideNumber = currentSlide?.slideNumber || selectedSlideIndex + 1;

  useEffect(() => {
    if (!currentSlide) {
      return;
    }

    console.log(`Slide ${currentSlide.slideNumber} notes:`, currentSlide.notes || []);
  }, [currentSlide]);

  const slideWidth = pptxStructure?.slideWidth || 0;
  const slideHeight = pptxStructure?.slideHeight || 0;
  const slideAspectRatio = slideWidth > 0 && slideHeight > 0 ? `${slideWidth} / ${slideHeight}` : '16 / 9';
  const currentSlideNotes = (currentSlide?.notes || [])
    .map((note) => normalizeParagraph(note))
    .filter(Boolean);
  const hasRenderedSlideBase = Boolean(currentRenderedSlide && !renderedSlideImageErrors[currentSlideNumber]);

  const addElementComment = () => {
    if (!selectedElementId) {
      setCommentError('Select a text box first.');
      return;
    }

    const trimmed = commentDraft.trim();
    if (!trimmed) {
      setCommentError('Comment cannot be empty.');
      return;
    }

    if (!/^(annotation:|note:)/i.test(trimmed)) {
      setCommentError('Start with "annotation:" or "note:"');
      return;
    }

    setElementComments((previous) => ({
      ...previous,
      [selectedElementId]: [...(previous[selectedElementId] || []), trimmed]
    }));
    setCommentDraft('');
    setCommentError(null);
  };

  const addSlideNoteBox = () => {
    setSlideNoteBoxes((previous) => ({
      ...previous,
      [currentSlideNumber]: [...(previous[currentSlideNumber] || []), 'note: ']
    }));
  };

  const updateSlideNoteBox = (boxIndex: number, value: string) => {
    setSlideNoteBoxes((previous) => {
      const nextBoxes = [...(previous[currentSlideNumber] || [])];
      nextBoxes[boxIndex] = value;

      return {
        ...previous,
        [currentSlideNumber]: nextBoxes
      };
    });
  };

  const removeSlideNoteBox = (boxIndex: number) => {
    setSlideNoteBoxes((previous) => {
      const nextBoxes = [...(previous[currentSlideNumber] || [])];
      nextBoxes.splice(boxIndex, 1);

      return {
        ...previous,
        [currentSlideNumber]: nextBoxes
      };
    });
  };

  const handleExportDeck = async () => {
    if (pptxSlides.length === 0) {
      setExportError('No slides available to export.');
      return;
    }

    setIsExporting(true);
    setExportError(null);

    try {
      await exportAnnotatedDeck({
        fileName: sourceDocument?.fileName || pptxStructure?.fileName || 'presentation',
        structure: pptxStructure,
        renderedSlides: pptxRenderedSlides?.slides || [],
        slideNoteBoxes,
        elementComments,
        slideNumbers: pptxSlides.map((slide) => slide.slideNumber)
      });
    } catch (error) {
      setExportError(
        error instanceof Error ? error.message : 'Failed to export the annotated presentation.'
      );
    } finally {
      setIsExporting(false);
    }
  };

  const handleExportWithNativeNotes = async () => {
    if (!sourceDocument) {
      setExportError('No document loaded.');
      return;
    }

    // Build slides object with all notes
    const slidesData: Record<string, string[]> = {};
    pptxSlides.forEach(slide => {
      const notes: string[] = [];
      
      // Add slide note boxes
      if (slideNoteBoxes[slide.slideNumber]) {
        notes.push(...slideNoteBoxes[slide.slideNumber]);
      }
      
      // Add element comments for this slide
      if (slide.elements) {
        slide.elements.forEach((element, idx) => {
          const elementId = element.type === 'image'
            ? `image-${slide.slideNumber}-${(element as any).elementId || idx}`
            : `text-${slide.slideNumber}-${(element as any).shapeId || idx}`;
          
          if (elementComments[elementId]) {
            notes.push(...elementComments[elementId]);
          }
        });
      }

      if (notes.length > 0) {
        slidesData[slide.slideNumber.toString()] = notes;
      }
    });

    if (Object.keys(slidesData).length === 0) {
      setExportError('No notes added to export. Add notes to slides first.');
      return;
    }

    setIsExportingNative(true);
    setExportError(null);

    try {
      const blob = await annotationApi.exportPptxWithNativeNotes(
        sourceDocument.documentId,
        slidesData
      );

      // Trigger download
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = sourceDocument.fileName.replace(/\.pptx$/i, '-with-native-notes.pptx');
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
    } catch (error) {
      setExportError(
        error instanceof Error ? error.message : 'Failed to export PPTX with native notes.'
      );
    } finally {
      setIsExportingNative(false);
    }
  };

  return (
    <div className="w-full">
      <div className="w-full">
        <Card className="p-6 overflow-hidden">
          <div className="flex items-start justify-between gap-4 mb-4">
            <div>
              <h2 className="text-xl font-semibold text-slate-100">Source Document</h2>
              <p className="text-sm text-slate-400 mt-1">
                {isPptx
                  ? 'Real slide structure view driven by OpenXML containers and coordinates.'
                  : 'Flat text preview of the extracted document content.'}
              </p>
            </div>
            {sourceDocument && (
              <div className="text-right text-xs text-slate-400">
                <div>{sourceDocument.pageCount ? `${sourceDocument.pageCount} page(s)` : ''}</div>
                <div>{sourceDocument.paragraphCount ? `${sourceDocument.paragraphCount} paragraphs` : ''}</div>
              </div>
            )}
          </div>

          {!sourceDocument ? (
            <div className="bg-slate-900/70 p-8 rounded border border-slate-700 text-center text-slate-400">
              <p className="text-sm">Upload a document above to view its contents here.</p>
            </div>
          ) : !documentContent && !isPptx ? (
            <div className="bg-amber-950/30 p-4 rounded border border-amber-700/50 text-center text-amber-200">
              <p className="text-sm">Document uploaded but content could not be extracted. Try a DOCX, PPTX, or PDF file.</p>
            </div>
          ) : isPptx ? (
            <div className="grid grid-cols-1 xl:grid-cols-[240px_minmax(0,1fr)] gap-4">
              <aside className="rounded-3xl border border-slate-700 bg-slate-900/70 p-3 shadow-sm max-h-[860px] overflow-y-auto">
                <div className="flex items-center justify-between px-2 pb-3">
                  <div>
                    <h3 className="text-sm font-semibold text-slate-100">Slides</h3>
                    <p className="text-[11px] text-slate-400">Source from backend OpenXML structure</p>
                  </div>
                  <span className="text-[11px] text-slate-400">{pptxSlides.length}</span>
                </div>

                {pptxLoading ? (
                  <div className="rounded-2xl border border-dashed border-slate-700 bg-slate-900 px-4 py-8 text-center text-sm text-slate-400">
                    Loading slide structure...
                  </div>
                ) : pptxError ? (
                  <div className="rounded-2xl border border-amber-700/50 bg-amber-950/40 px-4 py-4 text-sm text-amber-200">
                    {pptxError}
                  </div>
                ) : (
                  <div className="space-y-2">
                    {pptxSlides.map((slide, index) => {
                      const active = index === selectedSlideIndex;
                      const preview =
                        slide.containers.find((container) => container.paragraphs.length > 0)?.paragraphs[0] ||
                        'Empty slide';

                      return (
                        <button
                          key={slide.slideNumber}
                          type="button"
                          onClick={() => setSelectedSlideIndex(index)}
                          className={`w-full text-left rounded-2xl border p-3 transition-all ${
                            active
                              ? 'border-cyan-500 bg-slate-800 shadow-md ring-2 ring-cyan-500/30'
                              : 'border-slate-700 bg-slate-900 hover:border-slate-600 hover:shadow-sm'
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div>
                              <div className="text-sm font-semibold text-slate-100">Slide {slide.slideNumber}</div>
                              <div className="text-[11px] text-slate-400">{slide.elements.length} element(s)</div>
                            </div>
                            <div className="rounded-full bg-slate-800 px-2 py-0.5 text-[11px] font-semibold text-slate-300">
                              {slide.slideNumber}
                            </div>
                          </div>
                          <p className="mt-2 text-[11px] text-slate-400 line-clamp-3">{preview}</p>
                        </button>
                      );
                    })}
                  </div>
                )}
              </aside>

              <section className="rounded-3xl border border-slate-700 bg-slate-900/70 p-4 shadow-sm">
                <div className="flex items-center justify-between px-1 pb-3">
                  <div>
                    <h3 className="text-sm font-semibold text-slate-100">
                      Slide {currentSlide?.slideNumber || 1}
                    </h3>
                    <p className="text-[11px] text-slate-400">
                      Rendering text and images from the PPTX slide structure.
                    </p>
                  </div>
                  <div className="flex items-center gap-2 text-xs text-slate-300">
                    <button
                      type="button"
                      className="rounded-full border border-slate-600 px-3 py-1.5 hover:border-slate-500 disabled:opacity-40"
                      disabled={selectedSlideIndex === 0}
                      onClick={() => setSelectedSlideIndex((value) => Math.max(0, value - 1))}
                    >
                      Prev
                    </button>
                    <button
                      type="button"
                      className="rounded-full border border-slate-600 px-3 py-1.5 hover:border-slate-500 disabled:opacity-40"
                      disabled={selectedSlideIndex >= pptxSlides.length - 1}
                      onClick={() => setSelectedSlideIndex((value) => Math.min(pptxSlides.length - 1, value + 1))}
                    >
                      Next
                    </button>
                    <button
                      type="button"
                      className="rounded-full bg-cyan-500 px-3 py-1.5 font-medium text-slate-950 hover:bg-cyan-400 disabled:opacity-40"
                      disabled={isExporting || pptxSlides.length === 0}
                      onClick={handleExportDeck}
                    >
                      {isExporting ? 'Exporting…' : 'Export PPT'}
                    </button>
                    <button
                      type="button"
                      className="rounded-full bg-green-700 px-3 py-1.5 font-medium text-white hover:bg-green-600 disabled:opacity-40"
                      disabled={isExportingNative || pptxSlides.length === 0}
                      onClick={handleExportWithNativeNotes}
                      title="Write notes to PowerPoint native notes section"
                    >
                      {isExportingNative ? 'Exporting…' : 'Export with Native Notes'}
                    </button>
                  </div>
                </div>

                {exportError && (
                  <div className="mx-1 mb-3 rounded-xl border border-rose-700/50 bg-rose-950/30 px-3 py-2 text-xs text-rose-200">
                    {exportError}
                  </div>
                )}

                <div className="overflow-auto rounded-2xl bg-slate-950/70 p-4 max-h-[760px]">
                  {!currentSlide ? (
                    <div className="mx-auto w-full max-w-[980px] bg-slate-900 p-8 shadow-sm border border-slate-800">
                      <p className="text-sm text-slate-500">No slide selected.</p>
                    </div>
                  ) : (
                    <div
                      className="relative mx-auto w-full max-w-[980px] overflow-hidden bg-slate-900 shadow-sm border border-slate-800"
                      style={{ aspectRatio: slideAspectRatio }}
                    >
                      <div className="absolute inset-y-0 left-0 w-[85%] overflow-hidden bg-slate-900">
                        {hasRenderedSlideBase && currentRenderedSlide ? (
                          <img
                            src={currentRenderedSlide.imageUrl}
                            alt={`Slide ${currentRenderedSlide.slideNumber}`}
                            className="absolute inset-0 h-full w-full object-contain"
                            onError={() => {
                              setRenderedSlideImageErrors((previous) => ({
                                ...previous,
                                [currentSlideNumber]: true
                              }));
                            }}
                          />
                        ) : (
                          <div className="flex h-full w-full items-center justify-center bg-slate-900 p-8 text-center">
                            <div>
                              <div className="text-sm font-medium text-slate-300">Slide preview unavailable</div>
                              <div className="mt-1 text-xs text-slate-400">Native PPT notes are still shown on the right.</div>
                            </div>
                          </div>
                        )}
                      </div>

                      <aside className="absolute inset-y-0 right-0 w-[15%] border-l border-slate-700 bg-slate-800/90 p-2">
                        <div className="flex items-center justify-between gap-1">
                          <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-200">
                            Notes
                          </div>
                          <button
                            type="button"
                            onClick={addSlideNoteBox}
                            className="rounded bg-cyan-500 px-1.5 py-1 text-[10px] font-medium text-slate-950 hover:bg-cyan-400"
                          >
                            Add
                          </button>
                        </div>
                        <p className="mt-1 text-[10px] leading-snug text-slate-400">
                          Add text boxes here. Start each with annotation: or note:
                        </p>

                        {currentSlideNotes.length > 0 && (
                          <div className="mt-2 max-h-[180px] space-y-1 overflow-y-auto border-t border-slate-600 pt-2">
                            <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-200">
                              PPT Notes
                            </div>
                            {currentSlideNotes.map((note, noteIndex) => (
                              <p
                                key={`${currentSlideNumber}-ppt-note-${noteIndex}-${note.slice(0, 12)}`}
                                className="whitespace-pre-wrap text-[10px] leading-snug text-slate-200"
                              >
                                {note}
                              </p>
                            ))}
                          </div>
                        )}

                        <div className="mt-2 max-h-[260px] space-y-2 overflow-y-auto pr-1">
                          {(slideNoteBoxes[currentSlideNumber] || []).map((value, boxIndex) => {
                            const validPrefix = /^(annotation:|note:)/i.test(value.trim());

                            return (
                              <div key={`${currentSlideNumber}-note-box-${boxIndex}`} className="space-y-1">
                                <textarea
                                  value={value}
                                  onChange={(event) => updateSlideNoteBox(boxIndex, event.target.value)}
                                  className={`w-full rounded border bg-slate-900 p-1.5 text-[10px] leading-snug text-slate-200 outline-none focus:border-cyan-500 ${
                                    validPrefix ? 'border-slate-600' : 'border-rose-500'
                                  }`}
                                  rows={4}
                                />
                                <button
                                  type="button"
                                  onClick={() => removeSlideNoteBox(boxIndex)}
                                  className="text-[10px] text-slate-400 hover:text-rose-400"
                                >
                                  Remove
                                </button>
                              </div>
                            );
                          })}
                        </div>

                        <div className="mt-2 space-y-2">
                          {selectedElementId ? (
                            <>
                              <div className="rounded border border-slate-600 bg-slate-900 px-2 py-1 text-[10px] text-slate-300">
                                {selectedElementId}
                              </div>
                              <textarea
                                value={commentDraft}
                                onChange={(event) => setCommentDraft(event.target.value)}
                                placeholder="annotation: update dosage"
                                className="w-full rounded border border-slate-600 bg-slate-900 p-2 text-[11px] text-slate-200 outline-none focus:border-cyan-500"
                                rows={4}
                              />
                              <button
                                type="button"
                                onClick={addElementComment}
                                className="w-full rounded bg-cyan-500 px-2 py-1.5 text-[11px] font-medium text-slate-950 hover:bg-cyan-400"
                              >
                                Add
                              </button>
                              {commentError && (
                                <p className="text-[10px] text-rose-300">{commentError}</p>
                              )}
                              <div className="max-h-[240px] space-y-1 overflow-y-auto">
                                {(elementComments[selectedElementId] || []).map((entry, index) => (
                                  <div
                                    key={`${selectedElementId}-${index}`}
                                    className="rounded border border-slate-600 bg-slate-900 px-2 py-1 text-[10px] leading-snug text-slate-200"
                                  >
                                    {entry}
                                  </div>
                                ))}
                              </div>
                            </>
                          ) : (
                            <p className="text-[10px] text-slate-400">Tap a text box to annotate.</p>
                          )}
                        </div>
                      </aside>
                    </div>
                  )}
                </div>
              </section>
            </div>
          ) : (
            <div
              onMouseUp={() => handleTextSelection()}
              className="prose prose-invert max-w-none bg-slate-900/70 p-4 rounded border border-slate-700 max-h-[600px] overflow-y-auto cursor-text select-text"
            >
              <div className="space-y-3">
                {(documentContent || '')
                  .split(/\r?\n/)
                  .map((paragraph) => normalizeParagraph(paragraph))
                  .filter(Boolean)
                  .map((paragraph, index) => (
                    <div
                      key={`${index}-${paragraph.slice(0, 16)}`}
                      className="rounded-xl border border-slate-700 bg-slate-900 px-4 py-3 shadow-sm"
                    >
                      <p className="text-sm text-slate-200 whitespace-pre-wrap leading-relaxed">{paragraph}</p>
                    </div>
                  ))}
              </div>
            </div>
          )}

          {selectedText && (
            <div className="mt-4 p-3 bg-amber-950/30 border border-amber-700/50 rounded-xl">
              <p className="text-sm text-slate-300 mb-1">Selected Text:</p>
              <p className="text-sm font-mono bg-slate-900 p-2 rounded border border-amber-700/50 text-amber-100">
                "{selectedText}"
              </p>
            </div>
          )}
        </Card>
      </div>
    </div>
  );
};