import path from 'path';
import { promises as fs } from 'fs';
import JSZip from 'jszip';
import { XMLParser } from 'fast-xml-parser';

export interface AmaAnnotation {
  fileName: string;
  slideNumber: number;
  paragraphNumber: number;
  lineOrBulletNumber: number;
  text: string;
  annotation: string;
}

export interface TextContainer {
  shapeId: string;
  x: number;
  y: number;
  width: number;
  height: number;
  paragraphs: string[];
}

export interface PPTXSlideContainer extends TextContainer {}

export interface PPTXSlideImage {
  elementId: string;
  x: number;
  y: number;
  width: number;
  height: number;
  name?: string;
  contentType: string;
  dataUri: string;
}

export type PPTXSlideElement =
  | ({ type: 'text' } & PPTXSlideContainer)
  | ({ type: 'image' } & PPTXSlideImage);

export interface PPTXSlideStructure {
  slideNumber: number;
  containers: PPTXSlideContainer[];
  elements: PPTXSlideElement[];
  notes: string[];
}

export interface PPTXStructureResponse {
  fileName: string;
  slideWidth: number;
  slideHeight: number;
  slides: PPTXSlideStructure[];
}

type RelationshipMap = Record<string, string>;

type SlideRef = {
  relId: string;
  slideNumber: number;
};

type TransformContext = {
  offsetX: number;
  offsetY: number;
  childOffsetX: number;
  childOffsetY: number;
  scaleX: number;
  scaleY: number;
};

const ROOT_TRANSFORM: TransformContext = {
  offsetX: 0,
  offsetY: 0,
  childOffsetX: 0,
  childOffsetY: 0,
  scaleX: 1,
  scaleY: 1
};

export class PPTAmaAnnotationGenerator {
  private parser: XMLParser;

  constructor() {
    this.parser = new XMLParser({
      ignoreAttributes: false,
      attributeNamePrefix: '@_',
      trimValues: false,
      parseTagValue: false,
      parseAttributeValue: false
    });
  }

  async generateFromFile(filePath: string): Promise<AmaAnnotation[]> {
    const fileName = path.basename(filePath);
    const fileBuffer = await fs.readFile(filePath);
    return this.generateFromBuffer(fileName, fileBuffer);
  }

  async generateFromBuffer(fileName: string, fileBuffer: Buffer): Promise<AmaAnnotation[]> {
    let zip: JSZip;

    try {
      zip = await JSZip.loadAsync(fileBuffer);
    } catch {
      throw new Error('Malformed PPTX: unable to open ZIP container');
    }

    const slideRefs = await this.getSlideRefs(zip);
    const relationships = await this.getRelationships(zip, 'ppt/_rels/presentation.xml.rels');
    const annotations: AmaAnnotation[] = [];

    for (const slideRef of slideRefs) {
      const slideTarget = relationships[slideRef.relId];
      if (!slideTarget) {
        throw new Error(`Malformed PPTX: missing relationship target for ${slideRef.relId}`);
      }

      const slidePath = this.resolveZipPath('ppt/presentation.xml', slideTarget);
      const slideRelationships = await this.getRelationships(zip, this.getRelsPath(slidePath), true);
      const slideXml = await this.readZipText(zip, slidePath);
      const slideDoc = this.parser.parse(slideXml);

      if (this.isHiddenSlide(slideDoc)) {
        continue;
      }

      const containers = this.extractContainersFromSlide(slideDoc);
      containers.push(...await this.extractDiagramTextContainersFromSlide(zip, slidePath, slideDoc, slideRelationships));
      containers.sort((left, right) => {
        if (left.y !== right.y) {
          return left.y - right.y;
        }
        if (left.x !== right.x) {
          return left.x - right.x;
        }
        return this.toShapeSortValue(left.shapeId) - this.toShapeSortValue(right.shapeId);
      });

      let paragraphNumber = 0;

      for (const container of containers) {
        for (const paragraph of container.paragraphs) {
          const normalized = this.normalizeParagraph(paragraph);
          if (!normalized) {
            continue;
          }

          paragraphNumber += 1;
          annotations.push({
            fileName,
            slideNumber: slideRef.slideNumber,
            paragraphNumber,
            lineOrBulletNumber: 1,
            text: normalized,
            annotation: `${fileName}/${slideRef.slideNumber}/${paragraphNumber}/1`
          });
        }
      }
    }

    return annotations;
  }

  async generateStructureFromBuffer(
    fileName: string,
    fileBuffer: Buffer
  ): Promise<PPTXStructureResponse> {
    let zip: JSZip;

    try {
      zip = await JSZip.loadAsync(fileBuffer);
    } catch {
      throw new Error('Malformed PPTX: unable to open ZIP container');
    }

    const slideRefs = await this.getSlideRefs(zip);
    const relationships = await this.getRelationships(zip, 'ppt/_rels/presentation.xml.rels');
    const { slideWidth, slideHeight } = await this.getPresentationSize(zip);

    const slides: PPTXSlideStructure[] = [];

    for (const slideRef of slideRefs) {
      const slideTarget = relationships[slideRef.relId];
      if (!slideTarget) {
        throw new Error(`Malformed PPTX: missing relationship target for ${slideRef.relId}`);
      }

      const slidePath = this.resolveZipPath('ppt/presentation.xml', slideTarget);
      const slideRelationships = await this.getRelationships(zip, this.getRelsPath(slidePath), true);
      const notes = await this.extractNotesFromSlide(zip, slidePath, slideRelationships);
      const slideXml = await this.readZipText(zip, slidePath);
      const slideDoc = this.parser.parse(slideXml);

      if (this.isHiddenSlide(slideDoc)) {
        continue;
      }

      const containers = this.extractContainersFromSlide(slideDoc);
      containers.sort((left, right) => {
        if (left.y !== right.y) {
          return left.y - right.y;
        }
        if (left.x !== right.x) {
          return left.x - right.x;
        }
        return this.toShapeSortValue(left.shapeId) - this.toShapeSortValue(right.shapeId);
      });

      const images = await this.extractImagesFromSlide(zip, slidePath, slideDoc, slideRelationships);
      const elements: PPTXSlideElement[] = [
        ...containers.map((container) => ({ type: 'text' as const, ...container })),
        ...images.map((image) => ({ type: 'image' as const, ...image }))
      ].sort((left, right) => {
        if (left.y !== right.y) {
          return left.y - right.y;
        }
        return left.x - right.x;
      });

      slides.push({
        slideNumber: slideRef.slideNumber,
        containers,
        elements,
        notes
      });
    }

    return {
      fileName,
      slideWidth,
      slideHeight,
      slides
    };
  }

  private async getSlideRefs(zip: JSZip): Promise<SlideRef[]> {
    const xml = await this.readZipText(zip, 'ppt/presentation.xml');
    const doc = this.parser.parse(xml);
    const slideIds = this.asArray(this.readPath(doc, ['p:presentation', 'p:sldIdLst', 'p:sldId']));

    if (slideIds.length === 0) {
      throw new Error('Malformed PPTX: no slides found in presentation.xml');
    }

    return this.toRecordArray(slideIds).map((slideNode, index: number) => {
      const relId = this.readAttribute(slideNode, ['@_r:id', '@_id']);
      if (!relId) {
        throw new Error(`Malformed PPTX: slide entry ${index + 1} is missing relationship id`);
      }

      return {
        relId,
        slideNumber: index + 1
      };
    });
  }

  private async getRelationships(
    zip: JSZip,
    relsPath: string,
    optional = false
  ): Promise<RelationshipMap> {
    const relsFile = zip.file(relsPath);
    if (!relsFile) {
      if (optional) {
        return {};
      }

      throw new Error(`Malformed PPTX: missing relationships file ${relsPath}`);
    }

    const xml = await relsFile.async('text');
    const doc = this.parser.parse(xml);
    const relationships = this.asArray(doc.Relationships?.Relationship);
    const result: RelationshipMap = {};

    relationships.forEach((relationship: Record<string, unknown>) => {
      const id = this.readAttribute(relationship, ['@_Id']);
      const target = this.readAttribute(relationship, ['@_Target']);
      if (id && target) {
        result[id] = target;
      }
    });

    return result;
  }

  private async getPresentationSize(zip: JSZip): Promise<{ slideWidth: number; slideHeight: number }> {
    const xml = await this.readZipText(zip, 'ppt/presentation.xml');
    const doc = this.parser.parse(xml);
    const slideSize = this.readPath(doc, ['p:presentation', 'p:sldSz']) as Record<string, unknown> | undefined;

    return {
      slideWidth: this.parseNumber(this.readAttribute(slideSize, ['@_cx'])),
      slideHeight: this.parseNumber(this.readAttribute(slideSize, ['@_cy']))
    };
  }

  private extractContainersFromSlide(slideDoc: Record<string, unknown>): TextContainer[] {
    const shapeTree = this.readPath(slideDoc, ['p:sld', 'p:cSld', 'p:spTree']);
    if (!shapeTree || typeof shapeTree !== 'object') {
      return [];
    }

    const containers: TextContainer[] = [];
    this.collectContainersFromShapeTree(shapeTree as Record<string, unknown>, ROOT_TRANSFORM, containers);
    return containers.filter((container) => container.paragraphs.some((paragraph) => this.normalizeParagraph(paragraph)));
  }

  private collectContainersFromShapeTree(
    tree: Record<string, unknown>,
    transform: TransformContext,
    containers: TextContainer[]
  ): void {
    this.collectShapes(this.toRecordArray(tree['p:sp']), transform, containers);
    this.collectGraphicFrames(this.toRecordArray(tree['p:graphicFrame']), transform, containers);
    this.collectGroups(this.toRecordArray(tree['p:grpSp']), transform, containers);
  }

  private async extractImagesFromSlide(
    zip: JSZip,
    slidePath: string,
    slideDoc: Record<string, unknown>,
    relationships: RelationshipMap
  ): Promise<PPTXSlideImage[]> {
    const shapeTree = this.readPath(slideDoc, ['p:sld', 'p:cSld', 'p:spTree']);
    if (!shapeTree || typeof shapeTree !== 'object') {
      return [];
    }

    const images: PPTXSlideImage[] = [];
    await this.collectImagesFromShapeTree(
      zip,
      slidePath,
      shapeTree as Record<string, unknown>,
      relationships,
      ROOT_TRANSFORM,
      images
    );
    return images;
  }

  private async extractNotesFromSlide(
    zip: JSZip,
    slidePath: string,
    relationships: RelationshipMap
  ): Promise<string[]> {
    const notesTarget = Object.values(relationships).find((target) => {
      return target.includes('notesSlides/notesSlide');
    });

    if (!notesTarget) {
      return [];
    }

    const notesPath = this.resolveZipPath(slidePath, notesTarget);
    const notesFile = zip.file(notesPath);
    if (!notesFile) {
      return [];
    }

    const notesXml = await notesFile.async('text');
    const notesDoc = this.parser.parse(notesXml);

    return this.extractTextStringsFromNode(notesDoc)
      .map((text) => this.normalizeParagraph(text))
      .filter(Boolean);
  }

  private async extractDiagramTextContainersFromSlide(
    zip: JSZip,
    slidePath: string,
    slideDoc: Record<string, unknown>,
    relationships: RelationshipMap
  ): Promise<TextContainer[]> {
    const shapeTree = this.readPath(slideDoc, ['p:sld', 'p:cSld', 'p:spTree']);
    if (!shapeTree || typeof shapeTree !== 'object') {
      return [];
    }

    const containers: TextContainer[] = [];
    await this.collectDiagramTextContainers(
      zip,
      slidePath,
      shapeTree as Record<string, unknown>,
      relationships,
      ROOT_TRANSFORM,
      containers
    );
    return containers;
  }

  private async collectDiagramTextContainers(
    zip: JSZip,
    slidePath: string,
    tree: Record<string, unknown>,
    relationships: RelationshipMap,
    transform: TransformContext,
    containers: TextContainer[]
  ): Promise<void> {
    for (const frame of this.toRecordArray(tree['p:graphicFrame'])) {
      if (this.isHiddenShape(frame)) {
        continue;
      }

      const relIds = this.readPath(
        frame,
        ['a:graphic', 'a:graphicData', 'dgm:relIds']
      ) as Record<string, unknown> | undefined;
      const diagramRelId = this.readAttribute(relIds, ['@_r:dm', '@_r:lo', '@_r:qs', '@_r:cs']);
      const target = diagramRelId ? relationships[diagramRelId] : undefined;
      if (!target) {
        continue;
      }

      const diagramPath = this.resolveZipPath(slidePath, target);
      const diagramFile = zip.file(diagramPath);
      if (!diagramFile) {
        continue;
      }

      const diagramXml = await diagramFile.async('text');
      const diagramDoc = this.parser.parse(diagramXml);
      const paragraphs = this.extractTextStringsFromNode(diagramDoc)
        .map((text) => this.normalizeParagraph(text))
        .filter(Boolean);

      if (paragraphs.length === 0) {
        continue;
      }

      const frameId =
        this.readAttribute(
          this.readPath(frame, ['p:nvGraphicFramePr', 'p:cNvPr']) as Record<string, unknown> | undefined,
          ['@_id']
        ) || diagramRelId || `diagram-${containers.length + 1}`;
      const xfrm = this.readFirstPath(frame, [['p:xfrm'], ['a:xfrm']]) as Record<string, unknown> | undefined;
      const { x, y, width, height } = this.resolveAbsoluteBox(xfrm, transform);

      containers.push({
        shapeId: frameId,
        x,
        y,
        width,
        height,
        paragraphs: Array.from(new Set(paragraphs))
      });
    }

    for (const group of this.toRecordArray(tree['p:grpSp'])) {
      const groupTransform = this.resolveGroupTransform(group, transform);
      await this.collectDiagramTextContainers(zip, slidePath, group, relationships, groupTransform, containers);
    }
  }

  private async collectImagesFromShapeTree(
    zip: JSZip,
    slidePath: string,
    tree: Record<string, unknown>,
    relationships: RelationshipMap,
    transform: TransformContext,
    images: PPTXSlideImage[]
  ): Promise<void> {
    await this.collectPictures(zip, slidePath, this.toRecordArray(tree['p:pic']), relationships, transform, images);

    for (const group of this.toRecordArray(tree['p:grpSp'])) {
      const groupTransform = this.resolveGroupTransform(group, transform);
      await this.collectImagesFromShapeTree(zip, slidePath, group, relationships, groupTransform, images);
    }
  }

  private async collectPictures(
    zip: JSZip,
    slidePath: string,
    pictures: Array<Record<string, unknown>>,
    relationships: RelationshipMap,
    transform: TransformContext,
    images: PPTXSlideImage[]
  ): Promise<void> {
    for (const picture of pictures) {
      if (this.isHiddenShape(picture)) {
        continue;
      }

      const relId = this.readAttribute(
        this.readFirstPath(picture, [
          ['p:blipFill', 'a:blip'],
          ['p:blipFill', 'a:blipFill', 'a:blip']
        ]) as Record<string, unknown> | undefined,
        ['@_r:embed', '@_r:link']
      );
      const target = relId ? relationships[relId] : undefined;
      if (!target) {
        continue;
      }

      const imagePath = this.resolveZipPath(slidePath, target);
      const imageFile = zip.file(imagePath);
      if (!imageFile) {
        continue;
      }

      const pictureId =
        this.readAttribute(
          this.readPath(picture, ['p:nvPicPr', 'p:cNvPr']) as Record<string, unknown> | undefined,
          ['@_id']
        ) || relId || String(images.length + 1);
      const name = this.readAttribute(
        this.readPath(picture, ['p:nvPicPr', 'p:cNvPr']) as Record<string, unknown> | undefined,
        ['@_name']
      );
      const xfrm = this.readFirstPath(picture, [
        ['p:spPr', 'a:xfrm'],
        ['p:spPr', 'p:xfrm']
      ]) as Record<string, unknown> | undefined;
      const { x, y, width, height } = this.resolveAbsoluteBox(xfrm, transform);
      const contentType = this.getImageContentType(imagePath);
      const base64 = await imageFile.async('base64');

      images.push({
        elementId: pictureId,
        x,
        y,
        width,
        height,
        name,
        contentType,
        dataUri: `data:${contentType};base64,${base64}`
      });
    }
  }

  private collectShapes(
    shapes: Array<Record<string, unknown>>,
    transform: TransformContext,
    containers: TextContainer[]
  ): void {
    shapes.forEach((shape) => {
      if (this.isHiddenShape(shape)) {
        return;
      }

      const paragraphs = this.extractParagraphsFromTextBody(
        this.readPath(shape, ['p:txBody']) as Record<string, unknown> | undefined
      );

      if (paragraphs.length === 0) {
        return;
      }

      const shapeId =
        this.readAttribute(this.readPath(shape, ['p:nvSpPr', 'p:cNvPr']) as Record<string, unknown> | undefined, ['@_id']) ||
        '0';

      const xfrm = this.readFirstPath(shape, [
        ['p:spPr', 'a:xfrm'],
        ['p:spPr', 'p:xfrm']
      ]) as Record<string, unknown> | undefined;

      const { x, y, width, height } = this.resolveAbsoluteBox(xfrm, transform);

      containers.push({
        shapeId,
        x,
        y,
        width,
        height,
        paragraphs
      });
    });
  }

  private collectGraphicFrames(
    frames: Array<Record<string, unknown>>,
    transform: TransformContext,
    containers: TextContainer[]
  ): void {
    frames.forEach((frame) => {
      if (this.isHiddenShape(frame)) {
        return;
      }

      const table = this.readPath(frame, ['a:graphic', 'a:graphicData', 'a:tbl']) as Record<string, unknown> | undefined;
      if (!table) {
        return;
      }

      const rows = this.asArray(table['a:tr']);
      const paragraphs: string[] = [];

      rows.forEach((row) => {
        this.asArray((row as Record<string, unknown>)['a:tc']).forEach((cell) => {
          const txBody = this.readPath(cell as Record<string, unknown>, ['a:txBody']) as Record<string, unknown> | undefined;
          paragraphs.push(...this.extractParagraphsFromTextBody(txBody));
        });
      });

      if (paragraphs.length === 0) {
        return;
      }

      const frameId =
        this.readAttribute(
          this.readPath(frame, ['p:nvGraphicFramePr', 'p:cNvPr']) as Record<string, unknown> | undefined,
          ['@_id']
        ) || '0';

      const xfrm = this.readFirstPath(frame, [['p:xfrm'], ['a:xfrm']]) as Record<string, unknown> | undefined;
      const { x, y, width, height } = this.resolveAbsoluteBox(xfrm, transform);

      containers.push({
        shapeId: frameId,
        x,
        y,
        width,
        height,
        paragraphs
      });
    });
  }

  private collectGroups(
    groups: Array<Record<string, unknown>>,
    parentTransform: TransformContext,
    containers: TextContainer[]
  ): void {
    groups.forEach((group) => {
      const groupTransform = this.resolveGroupTransform(group, parentTransform);
      this.collectContainersFromShapeTree(group, groupTransform, containers);
    });
  }

  private resolveGroupTransform(group: Record<string, unknown>, parent: TransformContext): TransformContext {
    const xfrm = this.readFirstPath(group, [
      ['p:grpSpPr', 'a:xfrm'],
      ['p:grpSpPr', 'p:xfrm']
    ]) as Record<string, unknown> | undefined;

    if (!xfrm) {
      return parent;
    }

    const off = this.readCoordinates(this.readFirstPath(xfrm, [['a:off'], ['p:off']]) as Record<string, unknown> | undefined);
    const chOff = this.readCoordinates(this.readFirstPath(xfrm, [['a:chOff'], ['p:chOff']]) as Record<string, unknown> | undefined);
    const ext = this.readCoordinates(this.readFirstPath(xfrm, [['a:ext'], ['p:ext']]) as Record<string, unknown> | undefined);
    const chExt = this.readCoordinates(this.readFirstPath(xfrm, [['a:chExt'], ['p:chExt']]) as Record<string, unknown> | undefined);

    const origin = this.applyTransform(parent, off.x, off.y);
    const scaleX = chExt.x === 0 ? parent.scaleX : parent.scaleX * (ext.x / chExt.x);
    const scaleY = chExt.y === 0 ? parent.scaleY : parent.scaleY * (ext.y / chExt.y);

    return {
      offsetX: origin.x,
      offsetY: origin.y,
      childOffsetX: chOff.x,
      childOffsetY: chOff.y,
      scaleX,
      scaleY
    };
  }

  private resolveAbsoluteBox(
    xfrm: Record<string, unknown> | undefined,
    transform: TransformContext
  ): { x: number; y: number; width: number; height: number } {
    const off = this.readCoordinates(
      this.readFirstPath(xfrm, [['a:off'], ['p:off']]) as Record<string, unknown> | undefined
    );
    const ext = this.readCoordinates(
      this.readFirstPath(xfrm, [['a:ext'], ['p:ext']]) as Record<string, unknown> | undefined
    );

    const position = this.applyTransform(transform, off.x, off.y);

    return {
      x: position.x,
      y: position.y,
      width: ext.x > 0 ? ext.x * transform.scaleX : 0,
      height: ext.y > 0 ? ext.y * transform.scaleY : 0
    };
  }

  private extractParagraphsFromTextBody(txBody?: Record<string, unknown>): string[] {
    if (!txBody) {
      return [];
    }

    return this.asArray(txBody['a:p'])
      .map((paragraphNode) => this.extractParagraphText(paragraphNode as Record<string, unknown>))
      .map((text) => this.normalizeParagraph(text))
      .filter(Boolean);
  }

  private extractParagraphText(paragraphNode: Record<string, unknown>): string {
    const parts: string[] = [];

    this.asArray(paragraphNode['a:r']).forEach((runNode) => {
      const textValue = this.readPath(runNode as Record<string, unknown>, ['a:t']);
      if (typeof textValue === 'string') {
        parts.push(textValue);
      }
    });

    this.asArray(paragraphNode['a:fld']).forEach((fieldNode) => {
      const textValue = this.readPath(fieldNode as Record<string, unknown>, ['a:t']);
      if (typeof textValue === 'string') {
        parts.push(textValue);
      }
    });

    this.asArray(paragraphNode['a:br']).forEach(() => {
      parts.push(' ');
    });

    this.asArray(paragraphNode['a:tab']).forEach(() => {
      parts.push(' ');
    });

    return parts.join('');
  }

  private isHiddenSlide(slideDoc: Record<string, unknown>): boolean {
    const slideNode = this.readPath(slideDoc, ['p:sld']) as Record<string, unknown> | undefined;
    if (!slideNode) {
      return false;
    }

    const showValue = this.readAttribute(slideNode, ['@_show']);
    return showValue === '0' || showValue === 'false';
  }

  private isHiddenShape(node: Record<string, unknown>): boolean {
    const cNvPr =
      (this.readFirstPath(node, [
        ['p:nvSpPr', 'p:cNvPr'],
        ['p:nvPicPr', 'p:cNvPr'],
        ['p:nvGraphicFramePr', 'p:cNvPr'],
        ['p:nvGrpSpPr', 'p:cNvPr']
      ]) as Record<string, unknown> | undefined) || undefined;

    const hidden = this.readAttribute(cNvPr, ['@_hidden']);
    return hidden === '1' || hidden === 'true';
  }

  private readCoordinates(node: Record<string, unknown> | undefined): { x: number; y: number } {
    return {
      x: this.parseNumber(this.readAttribute(node, ['@_x'])),
      y: this.parseNumber(this.readAttribute(node, ['@_y']))
    };
  }

  private applyTransform(transform: TransformContext, x: number, y: number): { x: number; y: number } {
    return {
      x: transform.offsetX + (x - transform.childOffsetX) * transform.scaleX,
      y: transform.offsetY + (y - transform.childOffsetY) * transform.scaleY
    };
  }

  private normalizeParagraph(text: string): string {
    return text.replace(/[\t\r\n]+/g, ' ').replace(/\s+/g, ' ').trim();
  }

  private resolveZipPath(basePath: string, target: string): string {
    if (target.startsWith('/')) {
      return target.replace(/^\/+/, '');
    }

    const baseDir = basePath.split('/').slice(0, -1);
    const parts = target.replace(/\\/g, '/').split('/');
    const stack = [...baseDir];

    parts.forEach((part) => {
      if (!part || part === '.') {
        return;
      }
      if (part === '..') {
        stack.pop();
        return;
      }
      stack.push(part);
    });

    return stack.join('/');
  }

  private extractTextStringsFromNode(node: unknown): string[] {
    if (typeof node === 'string') {
      return [node];
    }

    if (Array.isArray(node)) {
      return node.flatMap((item) => this.extractTextStringsFromNode(item));
    }

    if (!node || typeof node !== 'object') {
      return [];
    }

    const record = node as Record<string, unknown>;
    const directText = typeof record['a:t'] === 'string' ? [record['a:t'] as string] : [];
    const childText = Object.entries(record)
      .filter(([key]) => !key.startsWith('@_') && key !== 'a:t')
      .flatMap(([, value]) => this.extractTextStringsFromNode(value));

    return [...directText, ...childText];
  }

  private getRelsPath(partPath: string): string {
    const parts = partPath.split('/');
    const fileName = parts.pop();
    return `${parts.join('/')}/_rels/${fileName}.rels`;
  }

  private getImageContentType(filePath: string): string {
    const extension = path.extname(filePath).toLowerCase();

    switch (extension) {
      case '.jpg':
      case '.jpeg':
        return 'image/jpeg';
      case '.gif':
        return 'image/gif';
      case '.bmp':
        return 'image/bmp';
      case '.webp':
        return 'image/webp';
      case '.svg':
        return 'image/svg+xml';
      case '.png':
      default:
        return 'image/png';
    }
  }

  private async readZipText(zip: JSZip, filePath: string): Promise<string> {
    const file = zip.file(filePath);
    if (!file) {
      throw new Error(`Malformed PPTX: missing OpenXML part ${filePath}`);
    }
    return file.async('text');
  }

  private readPath(node: unknown, pathSegments: string[]): unknown {
    let current: unknown = node;
    for (const segment of pathSegments) {
      if (!current || typeof current !== 'object') {
        return undefined;
      }
      current = (current as Record<string, unknown>)[segment];
    }
    return current;
  }

  private readFirstPath(node: unknown, candidatePaths: string[][]): unknown {
    for (const candidatePath of candidatePaths) {
      const value = this.readPath(node, candidatePath);
      if (value !== undefined) {
        return value;
      }
    }
    return undefined;
  }

  private readAttribute(
    node: Record<string, unknown> | undefined,
    attributeNames: string[]
  ): string | undefined {
    if (!node) {
      return undefined;
    }

    for (const attributeName of attributeNames) {
      const value = node[attributeName];
      if (typeof value === 'string' && value.length > 0) {
        return value;
      }
    }

    return undefined;
  }

  private parseNumber(rawValue: string | undefined): number {
    if (!rawValue) {
      return 0;
    }

    const parsed = Number(rawValue);
    return Number.isFinite(parsed) ? parsed : 0;
  }

  private toShapeSortValue(shapeId: string): number {
    const parsed = Number(shapeId);
    return Number.isFinite(parsed) ? parsed : Number.MAX_SAFE_INTEGER;
  }

  private asArray<T>(value: T | T[] | undefined): T[] {
    if (value === undefined || value === null) {
      return [];
    }

    return Array.isArray(value) ? value : [value];
  }

  private toRecordArray(value: unknown): Array<Record<string, unknown>> {
    return this.asArray(value).filter((item): item is Record<string, unknown> => {
      return typeof item === 'object' && item !== null;
    });
  }
}