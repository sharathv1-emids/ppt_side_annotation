import PptxGenJS from 'pptxgenjs';
import { PPTXRenderedSlide, PPTXStructureResponse } from '../types';

export interface SlideExportNote {
  label: string;
  text: string;
}

export interface SlideExportInput {
  slideNumber: number;
  imageDataUrl: string | null;
  fallbackText: string[];
  notes: SlideExportNote[];
}

export interface ExportDeckOptions {
  fileName: string;
  structure: PPTXStructureResponse | null;
  renderedSlides: PPTXRenderedSlide[];
  slideNoteBoxes: Record<number, string[]>;
  elementComments: Record<string, string[]>;
  slideNumbers: number[];
}

const EMU_PER_INCH = 914400;
const DEFAULT_SLIDE_WIDTH_IN = 13.333;
const DEFAULT_SLIDE_HEIGHT_IN = 7.5;
const NOTES_PANEL_RATIO = 0.28;
const MARGIN_IN = 0.3;
const GUTTER_IN = 0.25;

const toInches = (emu: number, fallback: number): number => {
  if (!emu || emu <= 0) {
    return fallback;
  }
  return emu / EMU_PER_INCH;
};

const sanitizeFileName = (name: string): string => {
  const base = name.replace(/\.[^./\\]+$/, '').trim() || 'presentation';
  return `${base}-annotated.pptx`;
};

const formatNoteLine = (note: SlideExportNote): string => {
  return note.label ? `${note.label} ${note.text}` : note.text;
};

const normalizeText = (value: string): string => {
  return value.replace(/[\t\r\n]+/g, ' ').replace(/\s+/g, ' ').trim();
};

type StructureSlide = NonNullable<PPTXStructureResponse['slides']>[number];

const pickStructureImageDataUrl = (slide: StructureSlide | undefined): string | null => {
  if (!slide) {
    return null;
  }

  const images = slide.elements.filter(
    (element): element is Extract<StructureSlide['elements'][number], { type: 'image' }> =>
      element.type === 'image' && Boolean(element.dataUri)
  );

  if (images.length === 0) {
    return null;
  }

  let best = images[0];
  let bestArea = (best.width || 0) * (best.height || 0);
  for (const image of images) {
    const area = (image.width || 0) * (image.height || 0);
    if (area > bestArea) {
      best = image;
      bestArea = area;
    }
  }

  return best.dataUri || null;
};

const collectStructureText = (slide: StructureSlide | undefined): string[] => {
  if (!slide) {
    return [];
  }

  return slide.elements
    .filter(
      (element): element is Extract<StructureSlide['elements'][number], { type: 'text' }> =>
        element.type === 'text'
    )
    .flatMap((element) => element.paragraphs)
    .map((paragraph) => normalizeText(paragraph))
    .filter(Boolean);
};

const loadImageAsDataUrl = async (imageUrl: string): Promise<string | null> => {
  try {
    const response = await fetch(imageUrl, { credentials: 'omit', mode: 'cors' });
    if (!response.ok) {
      return null;
    }
    const blob = await response.blob();
    return await new Promise<string | null>((resolve) => {
      const reader = new FileReader();
      reader.onloadend = () => resolve(typeof reader.result === 'string' ? reader.result : null);
      reader.onerror = () => resolve(null);
      reader.readAsDataURL(blob);
    });
  } catch {
    return null;
  }
};

const collectNotesForSlide = (
  slideNumber: number,
  structure: PPTXStructureResponse | null,
  slideNoteBoxes: Record<number, string[]>,
  elementComments: Record<string, string[]>
): SlideExportNote[] => {
  const notes: SlideExportNote[] = [];

  (slideNoteBoxes[slideNumber] || []).forEach((value) => {
    const trimmed = value.trim();
    if (!trimmed) {
      return;
    }

    const match = /^(annotation:|note:)\s*(.*)$/i.exec(trimmed);
    if (match) {
      notes.push({ label: match[1].toLowerCase(), text: match[2].trim() });
    } else {
      notes.push({ label: '', text: trimmed });
    }
  });

  const slide = structure?.slides.find((entry) => entry.slideNumber === slideNumber);
  if (slide) {
    slide.elements.forEach((element, elementIndex) => {
      const elementId =
        element.type === 'image'
          ? `image-${slideNumber}-${element.elementId || elementIndex}`
          : `text-${slideNumber}-${element.shapeId || elementIndex}`;

      (elementComments[elementId] || []).forEach((comment) => {
        const trimmed = comment.trim();
        if (!trimmed) {
          return;
        }

        const match = /^(annotation:|note:)\s*(.*)$/i.exec(trimmed);
        if (match) {
          notes.push({ label: match[1].toLowerCase(), text: match[2].trim() });
        } else {
          notes.push({ label: '', text: trimmed });
        }
      });
    });
  }

  return notes;
};

export const buildSlideExportInputs = async (
  options: ExportDeckOptions
): Promise<SlideExportInput[]> => {
  const { structure, renderedSlides, slideNoteBoxes, elementComments, slideNumbers } = options;

  const renderedBySlideNumber = new Map<number, PPTXRenderedSlide>();
  renderedSlides.forEach((slide) => {
    renderedBySlideNumber.set(slide.slideNumber, slide);
  });

  const inputs: SlideExportInput[] = [];

  for (let index = 0; index < slideNumbers.length; index += 1) {
    const slideNumber = slideNumbers[index];
    const structureSlide = structure?.slides.find((entry) => entry.slideNumber === slideNumber);

    const rendered =
      renderedBySlideNumber.get(slideNumber) || renderedSlides[index] || null;

    let imageDataUrl = rendered ? await loadImageAsDataUrl(rendered.imageUrl) : null;
    if (!imageDataUrl) {
      // Fall back to the slide's structure image (the same content the viewer shows)
      // because LibreOffice PNG export only emits a single image for the whole deck.
      imageDataUrl = pickStructureImageDataUrl(structureSlide);
    }

    const fallbackText = imageDataUrl ? [] : collectStructureText(structureSlide);

    inputs.push({
      slideNumber,
      imageDataUrl,
      fallbackText,
      notes: collectNotesForSlide(slideNumber, structure, slideNoteBoxes, elementComments)
    });
  }

  return inputs;
};

export const exportAnnotatedDeck = async (options: ExportDeckOptions): Promise<void> => {
  const slideWidthIn = toInches(options.structure?.slideWidth || 0, DEFAULT_SLIDE_WIDTH_IN);
  const slideHeightIn = toInches(options.structure?.slideHeight || 0, DEFAULT_SLIDE_HEIGHT_IN);

  const pptx = new PptxGenJS();
  pptx.defineLayout({ name: 'ANNOTATED', width: slideWidthIn, height: slideHeightIn });
  pptx.layout = 'ANNOTATED';

  const notesPanelWidth = Math.max(2.4, slideWidthIn * NOTES_PANEL_RATIO);
  const imageAreaWidth = slideWidthIn - notesPanelWidth - MARGIN_IN * 2 - GUTTER_IN;
  const imageAreaHeight = slideHeightIn - MARGIN_IN * 2;
  const notesAreaX = MARGIN_IN + imageAreaWidth + GUTTER_IN;
  const notesAreaHeight = slideHeightIn - MARGIN_IN * 2;

  const inputs = await buildSlideExportInputs(options);

  inputs.forEach((input) => {
    const slide = pptx.addSlide();
    slide.background = { color: 'FFFFFF' };

    if (input.imageDataUrl) {
      slide.addImage({
        data: input.imageDataUrl,
        x: MARGIN_IN,
        y: MARGIN_IN,
        w: imageAreaWidth,
        h: imageAreaHeight,
        sizing: { type: 'contain', w: imageAreaWidth, h: imageAreaHeight }
      });
    } else if (input.fallbackText.length > 0) {
      slide.addText(
        input.fallbackText.map((paragraph) => ({
          text: paragraph,
          options: { fontSize: 14, color: '1E293B', paraSpaceAfter: 8 }
        })),
        {
          x: MARGIN_IN,
          y: MARGIN_IN,
          w: imageAreaWidth,
          h: imageAreaHeight,
          align: 'left',
          valign: 'top',
          fill: { color: 'FFFFFF' },
          line: { color: 'E2E8F0', width: 1 }
        }
      );
    } else {
      slide.addText(`Slide ${input.slideNumber}`, {
        x: MARGIN_IN,
        y: MARGIN_IN,
        w: imageAreaWidth,
        h: imageAreaHeight,
        align: 'center',
        valign: 'middle',
        fontSize: 18,
        color: '94A3B8',
        fill: { color: 'F1F5F9' },
        line: { color: 'E2E8F0', width: 1 }
      });
    }

    slide.addShape(pptx.ShapeType.rect, {
      x: notesAreaX,
      y: MARGIN_IN,
      w: notesPanelWidth,
      h: notesAreaHeight,
      fill: { color: 'FFF7ED' },
      line: { color: 'FED7AA', width: 1 }
    });

    slide.addText('Notes & Annotations', {
      x: notesAreaX + 0.15,
      y: MARGIN_IN + 0.12,
      w: notesPanelWidth - 0.3,
      h: 0.4,
      fontSize: 12,
      bold: true,
      color: '9A3412'
    });

    if (input.notes.length === 0) {
      slide.addText('No notes added for this slide.', {
        x: notesAreaX + 0.15,
        y: MARGIN_IN + 0.6,
        w: notesPanelWidth - 0.3,
        h: 0.5,
        fontSize: 10,
        italic: true,
        color: '94A3B8'
      });
    } else {
      slide.addText(
        input.notes.map((note) => ({
          text: formatNoteLine(note),
          options: {
            bullet: { code: '2022' },
            fontSize: 11,
            color: note.label === 'annotation:' ? 'B91C1C' : '334155',
            paraSpaceAfter: 6
          }
        })),
        {
          x: notesAreaX + 0.15,
          y: MARGIN_IN + 0.6,
          w: notesPanelWidth - 0.3,
          h: notesAreaHeight - 0.8,
          valign: 'top'
        }
      );
    }
  });

  await pptx.writeFile({ fileName: sanitizeFileName(options.fileName) });
};
