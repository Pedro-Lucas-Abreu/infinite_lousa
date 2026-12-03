import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import test from "node:test";
import {
  decodePDFRawStream, degrees, PDFArray, PDFDict, PDFDocument, PDFName, PDFNumber,
  PDFRawStream, PDFString, rgb, StandardFonts,
} from "@cantoo/pdf-lib";
import { shapeArcPoints } from "../core/shapes";
import { createStroke } from "../core/stroke";
import type { EquationObject, FrameObject, InstrumentObject, PageObject, PlotObject, ShapeObject, SolidObject, TextObject } from "../core/types";
import type { BoardAsset, PortableBoard } from "../documents/archive";
import { instrumentDimensions, instrumentKinds } from "../instruments/geometry";
import { exportPdf } from "./export";
import { sourceGeometry } from "./source";
import { renderEquation } from "../equations/render";
import { DEFAULT_PLOT_SETTINGS } from "../plot/geometry";
import { defaultSolid, projectSolid } from "../solids/geometry";
import { layoutRichText } from "../richtext/layout";
import type { RichTextObject } from "../core/types";

const decoder = new TextDecoder("latin1");
const unchanged = [1, 0, 0, 1, 0, 0] as const;

test("exports Unicode math and LaTeX as vectors and preserves rotated link annotations within frames", async () => {
  const source = "Preço R$ 40 e π. $\\frac{1}{2}$ [Aula](https://example.org/exercícios)";
  const layout = await layoutRichText(source, 20, (text) => text.length * 10);
  const rich: RichTextObject = { id: "rich", type: "richText", transform: [0, 1.5, -2, 0, 130, 20], locked: false,
    zIndex: 1, props: { ...layout, source, color: "#192038", fontSize: 20 } };
  const full: FrameObject = { id: "full", type: "frame", transform: unchanged, zIndex: 2, locked: false,
    props: { width: 160, height: 900, name: "Show", order: 1 } };
  const cropped: FrameObject = { ...full, id: "cropped", props: { ...full.props, height: 90, order: 2 } };
  const { bytes, fallbackTexts } = await exportPdf({ scene: { version: 1, objects: [rich, full, cropped] }, assets: [] },
    { scope: "frames" });
  assert.equal(fallbackTexts, 0);
  const reopened = await PDFDocument.load(bytes);
  assert.equal(reopened.getPageCount(), 2);
  const annots = reopened.getPage(0).node.Annots();
  assert.equal(annots?.size(), 1);
  const link = annots!.lookup(0, PDFDict);
  assert.equal(link.lookup(PDFName.of("Subtype"), PDFName).asString(), "/Link");
  const action = link.lookup(PDFName.of("A"), PDFDict);
  assert.equal(action.lookup(PDFName.of("S"), PDFName).asString(), "/URI");
  assert.equal(action.lookup(PDFName.of("URI"), PDFString).decodeText(), "https://example.org/exerc%C3%ADcios");
  assert.equal(link.lookup(PDFName.of("QuadPoints"), PDFArray).size(), 8);
  const rect = link.lookup(PDFName.of("Rect"), PDFArray).asRectangle();
  assert.equal(rect.width, 50);
  assert.equal(rect.height, 60);
  assert.equal(reopened.getPage(1).node.Annots()?.size() ?? 0, 0);
  const content = pageStreams(reopened, 0);
  assert.match(content, / Tj\b/);
  assert.match(content, / c\s/);
  assert.match(content, /0 1\.5 -2 0 130 20 cm/);
  assert.doesNotMatch(content, /\sDo\b/);
});

function streamText(stream: PDFRawStream): string {
  return decoder.decode(decodePDFRawStream(stream).decode());
}

function pageStreams(document: PDFDocument, index: number): string {
  const contents = document.getPage(index).node.Contents();
  return contents instanceof PDFArray
    ? contents.asArray().map((reference) => {
      const stream = document.context.lookup(reference);
      assert.ok(stream instanceof PDFRawStream);
      return streamText(stream);
    }).join("\n")
    : contents instanceof PDFRawStream ? streamText(contents) : "";
}

test("exports five annotated PDF pages in frame order with the original background and vector ink", async () => {
  const source = await PDFDocument.create();
  const font = await source.embedFont(StandardFonts.Helvetica);
  const pages: PageObject[] = [];
  const frames: FrameObject[] = [];
  const ink = [];
  const expectedBackgrounds: string[] = [];
  for (let index = 0; index < 5; index++) {
    const original = source.addPage([180, 260]);
    original.setCropBox(8, 16, 140, 210);
    original.setRotation(degrees((index % 4) * 90));
    if (index === 4) original.node.set(PDFName.of("UserUnit"), PDFNumber.of(2));
    const red = (index + 1) / 8;
    original.drawRectangle({ x: 24, y: 40, width: 33, height: 24, color: rgb(red, 0.25, 0.75) });
    const label = `Page ${index + 1}`;
    original.drawText(label, { x: 26, y: 73, size: 12, font });
    expectedBackgrounds.push(`${red} 0.25 0.75 rg`);
    const expectedWidth = (index % 2 ? 210 : 140) * (index === 4 ? 2 : 1);
    const expectedHeight = (index % 2 ? 140 : 210) * (index === 4 ? 2 : 1);
    const geometry = sourceGeometry(original);
    assert.equal(geometry.width, expectedWidth);
    assert.equal(geometry.height, expectedHeight);
    assert.deepEqual(geometry.transform, [
      [1, 0, 0, -1, -8, 226],
      [0, 1, 1, 0, -16, -8],
      [-1, 0, 0, 1, 148, -16],
      [0, -1, -1, 0, 226, 148],
      [2, 0, 0, -2, -16, 452],
    ][index]);
    const page: PageObject = {
      id: `page-${index}`, type: "pdfPage", locked: true, zIndex: index,
      transform: [1, 0, 0, 1, index * 400, 0],
      props: { width: expectedWidth, height: expectedHeight, assetId: "source", pageIndex: index },
    };
    pages.push(page);
    frames.push({
      id: `frame-${index}`, type: "frame", parentId: page.id, locked: false, zIndex: 20 + index,
      transform: page.transform, props: { width: expectedWidth, height: expectedHeight, name: label, order: 4 - index },
    });
    ink.push({
      ...createStroke(`ink-${index}`, [
        { x: index * 400 + 10, y: 15 }, { x: index * 400 + 70, y: 37 },
      ], { color: "#ff0000", size: 5, stabilizer: 0, simulatePressure: true, opacity: 0.5 }, 10 + index),
      parentId: page.id,
    });
  }
  const asset: BoardAsset = { id: "source", mime: "application/pdf", bytes: await source.save() };
  const board: PortableBoard = { scene: { version: 1, objects: [...pages, ...ink, ...frames] }, assets: [asset] };
  const result = await exportPdf(board, { scope: "frames", background: "#131619" });
  if (process.env.WHITEBOARD_PDF_FIXTURES === "1") {
    await mkdir("test-results/pdf", { recursive: true });
    await Promise.all([
      writeFile("test-results/pdf/original.pdf", asset.bytes),
      writeFile("test-results/pdf/annotated.pdf", result.bytes),
    ]);
  }
  assert.equal(result.fallbackPages, 0);
  const reopened = await PDFDocument.load(result.bytes);
  assert.equal(reopened.getPageCount(), 5);

  for (let index = 0; index < 5; index++) {
    const sourceIndex = 4 - index;
    const page = reopened.getPage(index);
    const { width, height } = pages[sourceIndex].props;
    assert.deepEqual(page.getSize(), { width, height });
    const content = pageStreams(reopened, index);
    assert.match(content, new RegExp(`0 0 ${width} ${height} re\\s+W\\s+n`));
    const pdfDraw = content.search(/\/EmbeddedPdfPage[^\s]+ Do/);
    const redInk = content.indexOf("1 0 0 rg");
    assert.ok(pdfDraw !== -1 && redInk > pdfDraw, "the original background is painted before the annotation");
    assert.match(content.slice(redInk), /rg\s+[-\d.]+ [-\d.]+ m\s+[\s\S]+ l\s+[\s\S]*h\s+f/);
    assert.match(content, /\/InkOpacity[^\s]+ gs/);
    const resources = page.node.Resources()!;
    const xobjects = resources.lookup(PDFName.of("XObject"), PDFDict);
    assert.equal(xobjects.keys().length, 1);
    const embedded = reopened.context.lookup(xobjects.get(xobjects.keys()[0]));
    assert.ok(embedded instanceof PDFRawStream);
    assert.equal(embedded.dict.get(PDFName.of("Subtype")), PDFName.of("Form"));
    assert.ok(streamText(embedded).includes(expectedBackgrounds[sourceIndex]));
    assert.match(streamText(embedded), new RegExp(`<${Buffer.from(`Page ${sourceIndex + 1}`).toString("hex")}> Tj`, "i"));
  }
});

test("exports the default ink with the board's light or dark contrast", async () => {
  const stroke = createStroke("ink", [{ x: 2, y: 3 }, { x: 40, y: 10 }], {
    color: "#192038", size: 5, stabilizer: 40, simulatePressure: true,
  }, 0);
  const board: PortableBoard = { scene: { version: 1, objects: [stroke] }, assets: [] };
  for (const [background, expectedInk] of [["#ffffff", "#192038"], ["#171e2d", "#ecf2ff"]]) {
    const { bytes } = await exportPdf(board, { background });
    const colorOperator = [1, 3, 5].map((start) => Number.parseInt(expectedInk.slice(start, start + 2), 16) / 255).join(" ");
    assert.ok(pageStreams(await PDFDocument.load(bytes), 0).includes(`${colorOperator} rg`));
  }
});

test("keeps ink as a filled path in an export with no image or PDF background", async () => {
  const stroke = createStroke("ink", [{ x: 2, y: 3 }, { x: 40, y: 10 }], {
    color: "#112233", size: 5, stabilizer: 40, simulatePressure: true,
  }, 0);
  const frame: FrameObject = {
    id: "frame", type: "frame", transform: unchanged, locked: false, zIndex: 1,
    props: { width: 120, height: 100, name: "Lousa", order: 0 },
  };
  const { bytes } = await exportPdf({ scene: { version: 1, objects: [stroke, frame] }, assets: [] }, { scope: "frames" });
  const result = await PDFDocument.load(bytes);
  assert.match(pageStreams(result, 0), / m\s+[\s\S]+ l\s+[\s\S]*h\s+f/);
  assert.ok(result.context.enumerateIndirectObjects().every(([, object]) =>
    !(object instanceof PDFRawStream) || object.dict.get(PDFName.of("Subtype")) !== PDFName.of("Image")));
});

test("exports all five shapes as paths and accented multiline text as PDF text", async () => {
  const frame: FrameObject = {
    id: "frame", type: "frame", transform: unchanged, locked: false, zIndex: 0,
    props: { width: 640, height: 480, name: "Lousa", order: 0 },
  };
  const points = [{ x: 12, y: 20 }, { x: 55, y: 45 }];
  const shapes = (["line", "arrow", "rectangle", "ellipse", "polygon"] as const).map((kind, index): ShapeObject => ({
    id: kind, type: "shape", transform: [1, 0, 0, 1, 80 * index, 30], locked: false, zIndex: index + 1,
    props: {
      kind, color: "#193050", size: 2,
      points: kind === "polygon" ? [...points, { x: 15, y: 50 }] : points,
    },
  }));
  const text: TextObject = {
    id: "text", type: "text", transform: [1, 0, 0, 1, 40, 125], locked: false, zIndex: 6,
    props: { text: "Equação\nFunção", width: 180, height: 64, fontSize: 20, color: "#193050" },
  };
  const result = await exportPdf({ scene: { version: 1, objects: [frame, ...shapes, text] }, assets: [] }, { scope: "frames" });
  assert.equal(result.fallbackTexts, 0);
  const reopened = await PDFDocument.load(result.bytes);
  const content = pageStreams(reopened, 0);
  assert.match(content, /12 20 m\s+55 45 l\s+S/);
  assert.match(content, /12 20 m\s+55 45 l\s+[\d.]+ [\d.]+ m\s+55 45 l\s+[\d.]+ [\d.]+ l\s+S/);
  assert.match(content, /12 20 43 25 re\s+S/);
  assert.equal(content.match(/^-?[\d. -]+ c$/gm)?.length, 4, "the ellipse uses Bézier curves");
  assert.match(content, /12 20 m\s+55 45 l\s+15 50 l\s+h\s+S/);
  assert.match(content, /1 0 0 -1 0 0 cm\s+q\s+BT/);
  assert.match(content, /1 0 0 1 0 -20 Tm\s+<45717561E7E36F> Tj/i);
  assert.match(content, /1 0 0 1 0 -45 Tm\s+<46756EE7E36F> Tj/i);
  assert.ok(reopened.context.enumerateIndirectObjects().every(([, object]) =>
    !(object instanceof PDFRawStream) || object.dict.get(PDFName.of("Subtype")) !== PDFName.of("Image")));
});

test("exports a rendered equation as filled vector paths, including its fraction bar", async () => {
  const latex = String.raw`\frac{\alpha + x^2}{\sqrt{y}}`;
  const geometry = await renderEquation(latex, 40);
  const equation: EquationObject = {
    id: "equation", type: "equation", transform: unchanged, locked: false, zIndex: 0,
    props: { latex, color: "#193050", fontSize: 40, ...geometry },
  };
  const pdf = await exportPdf({ scene: { version: 1, objects: [equation] }, assets: [] });
  const reopened = await PDFDocument.load(pdf.bytes);
  const content = pageStreams(reopened, 0);
  assert.equal((content.match(/^f$/gm) ?? []).length, geometry.paths.length + 1);
  assert.match(content, / c(?:\r?\n|\s)/);
  assert.ok(geometry.paths.some(({ d }) => / H .* V .* H .* Z$/.test(d)));
  assert.ok(reopened.context.enumerateIndirectObjects().every(([, object]) =>
    !(object instanceof PDFRawStream) || object.dict.get(PDFName.of("Subtype")) !== PDFName.of("Image")));
});

test("exports transformed Cartesian axes, labels, and separate curve branches as vectors", async () => {
  const plot: PlotObject = {
    id: "plot", type: "plot", transform: [1, 0, 0, 1, 20, 30], locked: false, zIndex: 0,
    props: {
      width: 420, height: 300, color: "#192038", size: 2,
      settings: DEFAULT_PLOT_SETTINGS,
      functions: [
        { expression: "1/x", color: "#ff0000" },
        { expression: "2x+1", color: "#0000ff" },
      ],
    },
  };
  const { bytes, fallbackTexts } = await exportPdf({ scene: { version: 1, objects: [plot] }, assets: [] },
    { background: "#171e2d" });
  assert.equal(fallbackTexts, 0);
  const reopened = await PDFDocument.load(bytes);
  assert.deepEqual(reopened.getPage(0).getSize(), { width: 420, height: 300 });
  const content = pageStreams(reopened, 0);
  assert.match(content, /1 0 0 1 20 30 cm/);
  assert.match(content, /\/PlotGridOpacity[^\s]+ gs/);
  const contrasted = [236, 242, 255].map((value) => value / 255).join(" ");
  assert.ok(content.includes(`${contrasted} RG`));
  const redCurve = content.slice(content.indexOf("1 0 0 RG"), content.indexOf("0 0 1 RG"));
  assert.ok((redCurve.match(/ m$/gm) ?? []).length >= 2, "the reciprocal curve uses independent subpaths");
  assert.match(redCurve, / l\s+S/);
  assert.match(content, /0 0 1 RG[\s\S]+ l\s+S/);
  assert.match(content, /<78> Tj/i);
  assert.match(content, /<2D3130> Tj/i);
  assert.ok(reopened.context.enumerateIndirectObjects().every(([, object]) =>
    !(object instanceof PDFRawStream) || object.dict.get(PDFName.of("Subtype")) !== PDFName.of("Image")));
});

test("omits geometry tools and their bounds by default and can include all of them as vectors", async () => {
  const arc: ShapeObject = {
    id: "arc", type: "shape", locked: false, zIndex: 20, transform: unchanged,
    props: { kind: "arc", points: shapeArcPoints({ x: 40, y: 40 }, 20, 0, Math.PI), size: 2, color: "#192038" },
  };
  const tools = instrumentKinds.map((kind, index): InstrumentObject => ({
    id: kind, type: "instrument", locked: false, zIndex: index,
    transform: [1, 0, 0, 1, 200 + index * 420, 100],
    props: { kind, ...instrumentDimensions(kind) },
  }));
  const board: PortableBoard = { scene: { version: 1, objects: [...tools, arc] }, assets: [] };
  const excluded = await PDFDocument.load((await exportPdf(board)).bytes);
  const arcAlone = await PDFDocument.load((await exportPdf({ scene: { version: 1, objects: [arc] }, assets: [] })).bytes);
  assert.deepEqual(excluded.getPage(0).getSize(), arcAlone.getPage(0).getSize());
  const cleanPage = pageStreams(excluded, 0);
  assert.doesNotMatch(cleanPage, /InstrumentBodyOpacity| Tj/);
  assert.equal((cleanPage.match(/ c$/gm) ?? []).length, 2);
  assert.doesNotMatch(cleanPage, /\nh\nS/, "the compass arc remains open");

  const included = await PDFDocument.load((await exportPdf(board, { includeInstruments: true })).bytes);
  assert.ok(included.getPage(0).getWidth() > 1000);
  const fullPage = pageStreams(included, 0);
  assert.match(fullPage, /\/InstrumentBodyOpacity[^\s]+ gs/);
  assert.match(fullPage, /<636D> Tj/i, "ruler unit stays PDF text");
  assert.match(fullPage, /<313830B0> Tj/i, "protractor angles stay PDF text");
  assert.ok(fullPage.indexOf(" c\n") < fullPage.indexOf("1 0 0 1 200 100 cm"), "instruments render above all ink");
  assert.ok(included.context.enumerateIndirectObjects().every(([, object]) =>
    !(object instanceof PDFRawStream) || object.dict.get(PDFName.of("Subtype")) !== PDFName.of("Image")));
});

test("exports geometric solids with real PDF dash patterns, cubic curves and vector fills", async () => {
  const objects = (["cube", "cone", "sphere"] as const).map((kind, index): SolidObject => {
    const settings = { ...defaultSolid, kind, fillFaces: true, showHeight: true, showRadius: true };
    const { width, height } = projectSolid(settings, 2);
    return { id: kind, type: "solid", locked: false, zIndex: index, transform: [1, 0, 0, 1, index * 400 + 20, 15],
      props: { ...settings, size: 2, color: "#204dab", width, height } };
  });
  const { bytes } = await exportPdf({ scene: { version: 1, objects }, assets: [] });
  const reopened = await PDFDocument.load(bytes);
  assert.equal(reopened.getPageCount(), 1);
  const stream = pageStreams(reopened, 0);
  assert.match(stream, /\[\s*6 4\.6\s*\]\s+0 d\s+S/);
  assert.match(stream, /\[\s*\]\s+0 d\s+S/);
  assert.equal((stream.slice(0, stream.indexOf("1 0 0 1 420 15 cm")).match(/\[\s*6 4\.6\s*\]\s+0 d/g) ?? []).length, 4,
    "the cube exports three hidden edges and the optional altitude");
  assert.match(stream, / c\s+(?:c|h|\[)/);
  assert.match(stream, /\/SolidFaceOpacity[^\s]+ gs\s+f/);
  assert.doesNotMatch(stream, /\sDo\b|\sTj\b/);
  assert.ok(reopened.context.enumerateIndirectObjects().every(([, object]) =>
    !(object instanceof PDFRawStream) || object.dict.get(PDFName.of("Subtype")) !== PDFName.of("Image")));
});

test("exports visible crops with local clipping, including a rotated vector PDF and a photo", async () => {
  const source = await PDFDocument.create();
  const original = source.addPage([80, 100]);
  original.setRotation(degrees(90));
  original.drawRectangle({ x: 0, y: 0, width: 80, height: 50, color: rgb(1, 0, 0) });
  original.drawRectangle({ x: 0, y: 50, width: 80, height: 50, color: rgb(0, 0, 1) });

  const crop = { left: 0.5, top: 0.25, right: 1, bottom: 0.75 };
  const page: PageObject = { id: "page", type: "pdfPage", transform: [1, 0, 0, 1, 60, 40], locked: true, zIndex: 0,
    props: { width: 50, height: 40, assetId: "source", pageIndex: 0, crop } };
  const image: PageObject = { id: "photo", type: "image", transform: [1, 0, 0, 1, 140, 40], locked: false, zIndex: 1,
    props: { width: 50, height: 40, assetId: "photo-source", crop } };
  const frame: FrameObject = { id: "frame", type: "frame", transform: unchanged, zIndex: 2, locked: false,
    props: { width: 240, height: 160, name: "Full export region", order: 1 } };
  const marker: ShapeObject = { id: "marker", type: "shape", transform: unchanged, zIndex: 3, locked: false,
    props: { kind: "line", points: [{ x: 20, y: 111 }, { x: 220, y: 111 }], color: "#00cc00", size: 6 } };
  const board: PortableBoard = { scene: { version: 1, objects: [page, image, frame, marker] }, assets: [
    { id: "source", mime: "application/pdf", bytes: await source.save() },
    { id: "photo-source", mime: "image/png", bytes: Uint8Array.from(Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAQAAAAECAIAAAAmkwkpAAAAE0lEQVR4nGP4z8AARGDiPwNxHACeow/xfxmViwAAAABJRU5ErkJggg==", "base64")) },
  ] };

  const { bytes, fallbackPages } = await exportPdf(board, { scope: "frames" });
  assert.equal(fallbackPages, 0);
  const reopened = await PDFDocument.load(bytes);
  assert.deepEqual(reopened.getPage(0).getSize(), { width: 240, height: 160 });
  const operators = pageStreams(reopened, 0);
  assert.match(operators, /0 0 50 40 re\s+W\s+n\s+1 0 0 1 -50 -20 cm\s+0 1 1 0 0 0 cm\s+[\s\S]*?\/EmbeddedPdfPage[^\s]+ Do\s+Q\s+Q/);
  assert.match(operators, /0 0 50 40 re\s+W\s+n\s+1 0 0 -1 -50 60 cm\s+[\s\S]*?\/Image[^\s]+ Do\s+Q\s+Q\s+q\s+1 0 0 1 0 0 cm/);
  const xobjects = reopened.getPage(0).node.Resources()!.lookup(PDFName.of("XObject"), PDFDict);
  const embedded = xobjects.lookup(xobjects.keys().find((key) => key.toString().includes("EmbeddedPdfPage"))!);
  assert.ok(embedded instanceof PDFRawStream);
  assert.equal(embedded.dict.get(PDFName.of("Subtype")), PDFName.of("Form"));
  if (process.env.WHITEBOARD_PDF_FIXTURES === "1") {
    await mkdir("test-results/pdf", { recursive: true });
    await writeFile("test-results/pdf/region-crops.pdf", bytes);
  }
});
