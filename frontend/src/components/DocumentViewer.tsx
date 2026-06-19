import { useEffect, useMemo, useState } from 'react';
import { annotationApi } from '../services/api';
import { exportAnnotatedDeck } from '../services/pptxExport';
import { useAppStore } from '../store';
import { SearchPanel } from './SearchPanel';
import { Card } from './UI';
import { PPTXRenderedSlidesResponse, PPTXStructureElement, PPTXStructureResponse } from '../types';

export const DocumentViewer = () => {
  const [selectedText, setSelectedText] = useState('');
  const [selectedSegmentId, setSelectedSegmentId] = useState<string | null>(null);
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
  const sourceDocument = useAppStore((s) => s.sourceDocument);

  const isPptx = sourceDocument?.contentType === 'pptx';
  const documentContent = sourceDocument?.fullText;

  useEffect(() => {
    setSelectedText('');
    setSelectedSegmentId(null);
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

  const isLikelyTitle = (text: string): boolean => {
    if (!text) {
      return false;
    }

    const trimmed = text.trim();
    const wordCount = trimmed.split(/\s+/).filter(Boolean).length;

    return (
      wordCount <= 8 &&
      trimmed.length <= 72 &&
      !/[.!?]$/.test(trimmed) &&
      (trimmed === trimmed.toUpperCase() || /^[A-Z][A-Za-z0-9\s,&()/-]+$/.test(trimmed))
    );
  };

  const isBullet = (text: string): boolean => /^([•\-*]|\d+[.)])\s+/.test(text);

  const handleTextSelection = (segmentId?: string) => {
    const selection = window.getSelection();
    if (selection && selection.toString().length > 0) {
      setSelectedText(selection.toString());
      if (segmentId) {
        setSelectedSegmentId(segmentId);
      }
    } else {
      setSelectedText('');
      setSelectedSegmentId(null);
    }
  };

  const renderParagraphBlock = (
    slideNumber: number,
    containerId: string,
    paragraph: string,
    paragraphIndex: number,
    variant: 'title' | 'bullet' | 'body' = 'body'
  ) => {
    const segmentId = `${slideNumber}-${containerId}-${paragraphIndex}`;
    const active = selectedSegmentId === segmentId;
    const titleLike = variant === 'title' || isLikelyTitle(paragraph);
    const bulletLike = variant === 'bullet' || isBullet(paragraph);

    return (
      <p
        key={segmentId}
        data-segment-id={segmentId}
        onMouseUp={() => handleTextSelection(segmentId)}
        className={`whitespace-pre-wrap leading-relaxed cursor-text select-text transition-colors ${
          titleLike
            ? 'text-lg font-semibold text-slate-950'
            : bulletLike
              ? 'text-sm text-slate-800 pl-4'
              : 'text-sm text-slate-800'
        } ${
          active ? 'bg-yellow-100' : ''
        }`}
      >
        {paragraph}
      </p>
    );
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
  const slideWidth = pptxStructure?.slideWidth || 0;
  const slideHeight = pptxStructure?.slideHeight || 0;
  const slideAspectRatio = slideWidth > 0 && slideHeight > 0 ? `${slideWidth} / ${slideHeight}` : '16 / 9';
  const currentSlideFallbackText = currentSlide?.containers
    .flatMap((container) => container.paragraphs)
    .map((paragraph) => normalizeParagraph(paragraph))
    .filter(Boolean);
  const documentFallbackText = (documentContent || '')
    .split(/\r?\n/)
    .map((paragraph) => normalizeParagraph(paragraph))
    .filter(Boolean);

  const toPercentNumber = (value: number, total: number): number => {
    if (!total || total <= 0) {
      return 0;
    }

    return (value / total) * 100;
  };

  const getElementId = (
    slideNumber: number,
    element: PPTXStructureResponse['slides'][number]['elements'][number],
    elementIndex: number
  ): string => {
    if (element.type === 'image') {
      return `image-${slideNumber}-${element.elementId || elementIndex}`;
    }

    return `text-${slideNumber}-${element.shapeId || elementIndex}`;
  };

  const currentSlideElements = currentSlide?.elements || [];
  const currentSlideImageElements = currentSlideElements.filter(
    (element): element is Extract<PPTXStructureElement, { type: 'image' }> => element.type === 'image'
  );
  const currentSlideTextElements = currentSlideElements.filter((element) => {
    return element.type === 'text' && element.paragraphs.some((paragraph) => normalizeParagraph(paragraph));
  });
  const shouldRenderSingleImageAsBaseSlide =
    !currentRenderedSlide &&
    currentSlideTextElements.length === 0 &&
    currentSlideImageElements.length === 1;
  const effectiveSlideWidth =
    slideWidth > 0
      ? slideWidth
      : Math.max(
          1,
          ...currentSlideElements.map((element) => (element.x || 0) + Math.max(element.width || 0, 1))
        );
  const effectiveSlideHeight =
    slideHeight > 0
      ? slideHeight
      : Math.max(
          1,
          ...currentSlideElements.map((element) => (element.y || 0) + Math.max(element.height || 0, 1))
        );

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

  return (
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
      <div className="lg:col-span-2">
        <Card className="p-6 overflow-hidden">
          <div className="flex items-start justify-between gap-4 mb-4">
            <div>
              <h2 className="text-xl font-semibold text-slate-900">Source Document</h2>
              <p className="text-sm text-slate-500 mt-1">
                {isPptx
                  ? 'Real slide structure view driven by OpenXML containers and coordinates.'
                  : 'Flat text preview of the extracted document content.'}
              </p>
            </div>
            {sourceDocument && (
              <div className="text-right text-xs text-slate-500">
                <div>{sourceDocument.pageCount ? `${sourceDocument.pageCount} page(s)` : ''}</div>
                <div>{sourceDocument.paragraphCount ? `${sourceDocument.paragraphCount} paragraphs` : ''}</div>
              </div>
            )}
          </div>

          {!sourceDocument ? (
            <div className="bg-gray-50 p-8 rounded border border-gray-200 text-center text-gray-400">
              <p className="text-sm">Upload a document above to view its contents here.</p>
            </div>
          ) : !documentContent && !isPptx ? (
            <div className="bg-yellow-50 p-4 rounded border border-yellow-200 text-center text-yellow-700">
              <p className="text-sm">Document uploaded but content could not be extracted. Try a DOCX, PPTX, or PDF file.</p>
            </div>
          ) : isPptx ? (
            <div className="grid grid-cols-1 xl:grid-cols-[240px_minmax(0,1fr)] gap-4">
              <aside className="rounded-3xl border border-slate-200 bg-slate-50 p-3 shadow-sm max-h-[860px] overflow-y-auto">
                <div className="flex items-center justify-between px-2 pb-3">
                  <div>
                    <h3 className="text-sm font-semibold text-slate-900">Slides</h3>
                    <p className="text-[11px] text-slate-500">Source from backend OpenXML structure</p>
                  </div>
                  <span className="text-[11px] text-slate-500">{pptxSlides.length}</span>
                </div>

                {pptxLoading ? (
                  <div className="rounded-2xl border border-dashed border-slate-300 bg-white px-4 py-8 text-center text-sm text-slate-400">
                    Loading slide structure...
                  </div>
                ) : pptxError ? (
                  <div className="rounded-2xl border border-amber-200 bg-amber-50 px-4 py-4 text-sm text-amber-800">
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
                              ? 'border-blue-500 bg-white shadow-md ring-2 ring-blue-200'
                              : 'border-slate-200 bg-white hover:border-slate-300 hover:shadow-sm'
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div>
                              <div className="text-sm font-semibold text-slate-900">Slide {slide.slideNumber}</div>
                              <div className="text-[11px] text-slate-500">{slide.elements.length} element(s)</div>
                            </div>
                            <div className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-600">
                              {slide.slideNumber}
                            </div>
                          </div>
                          <p className="mt-2 text-[11px] text-slate-500 line-clamp-3">{preview}</p>
                        </button>
                      );
                    })}
                  </div>
                )}
              </aside>

              <section className="rounded-3xl border border-slate-200 bg-white p-4 shadow-sm">
                <div className="flex items-center justify-between px-1 pb-3">
                  <div>
                    <h3 className="text-sm font-semibold text-slate-900">
                      Slide {currentSlide?.slideNumber || 1}
                    </h3>
                    <p className="text-[11px] text-slate-500">
                      Rendering text and images from the PPTX slide structure.
                    </p>
                  </div>
                  <div className="flex items-center gap-2 text-xs text-slate-600">
                    <button
                      type="button"
                      className="rounded-full border border-slate-300 px-3 py-1.5 hover:border-slate-400 disabled:opacity-40"
                      disabled={selectedSlideIndex === 0}
                      onClick={() => setSelectedSlideIndex((value) => Math.max(0, value - 1))}
                    >
                      Prev
                    </button>
                    <button
                      type="button"
                      className="rounded-full border border-slate-300 px-3 py-1.5 hover:border-slate-400 disabled:opacity-40"
                      disabled={selectedSlideIndex >= pptxSlides.length - 1}
                      onClick={() => setSelectedSlideIndex((value) => Math.min(pptxSlides.length - 1, value + 1))}
                    >
                      Next
                    </button>
                    <button
                      type="button"
                      className="rounded-full bg-slate-800 px-3 py-1.5 font-medium text-white hover:bg-slate-700 disabled:opacity-40"
                      disabled={isExporting || pptxSlides.length === 0}
                      onClick={handleExportDeck}
                    >
                      {isExporting ? 'Exporting…' : 'Export PPT'}
                    </button>
                  </div>
                </div>

                {exportError && (
                  <div className="mx-1 mb-3 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
                    {exportError}
                  </div>
                )}

                <div className="overflow-auto rounded-2xl bg-slate-100 p-4 max-h-[760px]">
                  {!currentSlide ? (
                    <div className="mx-auto w-full max-w-[980px] bg-white p-8 shadow-sm">
                      <p className="text-sm text-slate-500">No slide selected.</p>
                    </div>
                  ) : (
                    <div
                      className="relative mx-auto w-full max-w-[980px] overflow-hidden bg-white shadow-sm"
                      style={{ aspectRatio: slideAspectRatio }}
                    >
                      <div className="absolute inset-y-0 left-0 w-[85%] overflow-hidden bg-white">
                        {currentRenderedSlide ? (
                          <img
                            src={currentRenderedSlide.imageUrl}
                            alt={`Slide ${currentRenderedSlide.slideNumber}`}
                            className="h-full w-full object-contain"
                          />
                        ) : currentSlide.elements.length === 0 ? (
                          <div className="p-6">
                            <div className="space-y-4">
                              {(currentSlideFallbackText && currentSlideFallbackText.length > 0
                                ? currentSlideFallbackText
                                : documentFallbackText
                              ).map((paragraph, paragraphIndex) => (
                                <p
                                  key={`${selectedSlideIndex}-${paragraphIndex}-${paragraph.slice(0, 16)}`}
                                  className="whitespace-pre-wrap text-sm leading-relaxed text-slate-800"
                                >
                                  {paragraph}
                                </p>
                              ))}
                            </div>
                          </div>
                        ) : shouldRenderSingleImageAsBaseSlide ? (
                          <img
                            src={currentSlideImageElements[0].dataUri}
                            alt={currentSlideImageElements[0].name || `Slide ${currentSlide.slideNumber} image`}
                            className="h-full w-full object-contain"
                          />
                        ) : (
                          <>
                            {currentSlide.elements.map((element, elementIndex) => {
                              const rawWidthPercent = toPercentNumber(element.width, effectiveSlideWidth);
                              const rawHeightPercent = toPercentNumber(element.height, effectiveSlideHeight);
                              const left = Math.max(0, Math.min(98, toPercentNumber(element.x, effectiveSlideWidth)));
                              const top = Math.max(0, Math.min(98, toPercentNumber(element.y, effectiveSlideHeight)));
                              const width = Math.max(2, Math.min(100 - left, toPercentNumber(Math.max(element.width, 1), effectiveSlideWidth)));
                              const height = Math.max(2, Math.min(100 - top, toPercentNumber(Math.max(element.height, 1), effectiveSlideHeight)));
                              const style = {
                                left: `${left}%`,
                                top: `${top}%`,
                                width: `${width}%`,
                                height: `${height}%`
                              };

                              if (element.type === 'image') {
                                // Images with missing/invalid backend geometry (width/height ~0) or that
                                // cover most of the slide are treated as full-bleed background images so
                                // they fill the slide instead of collapsing to the 2% minimum box.
                                const hasValidBox = rawWidthPercent >= 5 && rawHeightPercent >= 5;
                                const isCoverImage = rawWidthPercent >= 80 && rawHeightPercent >= 80;

                                if (!hasValidBox || isCoverImage) {
                                  return (
                                    <img
                                      key={getElementId(currentSlide.slideNumber, element, elementIndex)}
                                      src={element.dataUri}
                                      alt={element.name || `Slide ${currentSlide.slideNumber} image`}
                                      className="absolute inset-0 h-full w-full object-contain"
                                    />
                                  );
                                }

                                return (
                                  <div
                                    key={getElementId(currentSlide.slideNumber, element, elementIndex)}
                                    className="absolute overflow-hidden bg-slate-100"
                                    style={style}
                                  >
                                    <img
                                      src={element.dataUri}
                                      alt={element.name || `Slide ${currentSlide.slideNumber} image`}
                                      className="h-full w-full object-contain"
                                    />
                                  </div>
                                );
                              }

                              const elementId = getElementId(currentSlide.slideNumber, element, elementIndex);
                              const paragraphs = element.paragraphs
                                .map((paragraph) => normalizeParagraph(paragraph))
                                .filter(Boolean);

                              if (paragraphs.length === 0) {
                                return null;
                              }

                              return (
                                <div
                                  key={elementId}
                                  onClick={() => {
                                    setSelectedElementId(elementId);
                                    setCommentError(null);
                                  }}
                                  className={`absolute overflow-auto px-1 py-0.5 cursor-pointer ${
                                    selectedElementId === elementId ? 'ring-2 ring-blue-300 bg-blue-50/40' : ''
                                  }`}
                                  style={style}
                                >
                                  <div className="space-y-1">
                                    {paragraphs.map((paragraph, paragraphIndex) =>
                                      renderParagraphBlock(
                                        currentSlide.slideNumber,
                                        elementId,
                                        paragraph,
                                        paragraphIndex,
                                        isLikelyTitle(paragraph)
                                          ? 'title'
                                          : isBullet(paragraph)
                                            ? 'bullet'
                                            : 'body'
                                      )
                                    )}
                                  </div>
                                </div>
                              );
                            })}

                            {!currentRenderedSlide && currentSlideTextElements.length === 0 && (
                              <div className="absolute inset-x-6 bottom-6 rounded border border-amber-200 bg-white/95 p-4 shadow-sm">
                                <div className="space-y-2">
                                  {(currentSlideFallbackText && currentSlideFallbackText.length > 0
                                    ? currentSlideFallbackText
                                    : documentFallbackText
                                  ).map((paragraph, paragraphIndex) => (
                                    <p
                                      key={`fallback-${selectedSlideIndex}-${paragraphIndex}-${paragraph.slice(0, 16)}`}
                                      className="whitespace-pre-wrap text-sm leading-relaxed text-slate-900"
                                    >
                                      {paragraph}
                                    </p>
                                  ))}
                                </div>
                              </div>
                            )}
                          </>
                        )}
                      </div>

                      <aside className="absolute inset-y-0 right-0 w-[15%] border-l border-slate-200 bg-amber-50/70 p-2">
                        <div className="flex items-center justify-between gap-1">
                          <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-700">
                            Notes
                          </div>
                          <button
                            type="button"
                            onClick={addSlideNoteBox}
                            className="rounded bg-slate-800 px-1.5 py-1 text-[10px] font-medium text-white hover:bg-slate-700"
                          >
                            Add
                          </button>
                        </div>
                        <p className="mt-1 text-[10px] leading-snug text-slate-500">
                          Add text boxes here. Start each with annotation: or note:
                        </p>

                        <div className="mt-2 max-h-[260px] space-y-2 overflow-y-auto pr-1">
                          {(slideNoteBoxes[currentSlideNumber] || []).map((value, boxIndex) => {
                            const validPrefix = /^(annotation:|note:)/i.test(value.trim());

                            return (
                              <div key={`${currentSlideNumber}-note-box-${boxIndex}`} className="space-y-1">
                                <textarea
                                  value={value}
                                  onChange={(event) => updateSlideNoteBox(boxIndex, event.target.value)}
                                  className={`w-full rounded border bg-white p-1.5 text-[10px] leading-snug text-slate-700 outline-none focus:border-blue-400 ${
                                    validPrefix ? 'border-slate-300' : 'border-rose-300'
                                  }`}
                                  rows={4}
                                />
                                <button
                                  type="button"
                                  onClick={() => removeSlideNoteBox(boxIndex)}
                                  className="text-[10px] text-slate-500 hover:text-rose-600"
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
                              <div className="rounded border border-slate-200 bg-white px-2 py-1 text-[10px] text-slate-600">
                                {selectedElementId}
                              </div>
                              <textarea
                                value={commentDraft}
                                onChange={(event) => setCommentDraft(event.target.value)}
                                placeholder="annotation: update dosage"
                                className="w-full rounded border border-slate-300 bg-white p-2 text-[11px] text-slate-700 outline-none focus:border-blue-400"
                                rows={4}
                              />
                              <button
                                type="button"
                                onClick={addElementComment}
                                className="w-full rounded bg-slate-800 px-2 py-1.5 text-[11px] font-medium text-white hover:bg-slate-700"
                              >
                                Add
                              </button>
                              {commentError && (
                                <p className="text-[10px] text-rose-600">{commentError}</p>
                              )}
                              <div className="max-h-[240px] space-y-1 overflow-y-auto">
                                {(elementComments[selectedElementId] || []).map((entry, index) => (
                                  <div
                                    key={`${selectedElementId}-${index}`}
                                    className="rounded border border-amber-200 bg-white px-2 py-1 text-[10px] leading-snug text-slate-700"
                                  >
                                    {entry}
                                  </div>
                                ))}
                              </div>
                            </>
                          ) : (
                            <p className="text-[10px] text-slate-500">Tap a text box to annotate.</p>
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
              className="prose max-w-none bg-gray-50 p-4 rounded border border-gray-200 max-h-[600px] overflow-y-auto cursor-text select-text"
            >
              <div className="space-y-3">
                {(documentContent || '')
                  .split(/\r?\n/)
                  .map((paragraph) => normalizeParagraph(paragraph))
                  .filter(Boolean)
                  .map((paragraph, index) => (
                    <div
                      key={`${index}-${paragraph.slice(0, 16)}`}
                      className="rounded-xl border border-slate-200 bg-white px-4 py-3 shadow-sm"
                    >
                      <p className="text-sm text-slate-700 whitespace-pre-wrap leading-relaxed">{paragraph}</p>
                    </div>
                  ))}
              </div>
            </div>
          )}

          {selectedText && (
            <div className="mt-4 p-3 bg-yellow-50 border border-yellow-200 rounded-xl">
              <p className="text-sm text-gray-600 mb-1">Selected Text:</p>
              <p className="text-sm font-mono bg-white p-2 rounded border border-yellow-300">
                "{selectedText}"
              </p>
            </div>
          )}
        </Card>
      </div>

      <div className="lg:col-span-1">
        <SearchPanel selectedText={selectedText} />
      </div>
    </div>
  );
};