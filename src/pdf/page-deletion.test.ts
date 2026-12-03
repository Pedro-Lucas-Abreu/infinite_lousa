import assert from "node:assert/strict";
import test from "node:test";
import { PDFDocument } from "@cantoo/pdf-lib";
import { Scene } from "../core/scene";
import { createStroke } from "../core/stroke";
import type { FrameObject, PageObject } from "../core/types";
import { readArchive, writeArchive } from "../documents/archive";
import { BoardDocument } from "../documents/store";
import { framesForPages } from "../ui/frames";
import { exportPdf } from "./export";
import { deletePdfPageChanges, pdfPageNumber } from "./page-deletion";

const pages: PageObject[] = [100, 120, 140].map((width, index) => ({
  id: `page-${index}`, type: "pdfPage", locked: true, zIndex: index,
  transform: [1, 0, 0, 1, 0, index * 250],
  props: { assetId: "document", pageIndex: index, width, height: 200 },
}));

test("deleting a locked PDF page preserves its annotations and any edited frame", () => {
  const frames = framesForPages(pages, 0);
  const [first, middle, last] = pages;
  const ink = {
    ...createStroke("annotation", [{ x: 0, y: 260 }, { x: 15, y: 280 }],
      { color: "#112233", size: 3, stabilizer: 0, simulatePressure: true }, 5),
    parentId: middle.id,
  };
  const editedFrame: FrameObject = {
    ...frames[1], id: "edited", props: { ...frames[1].props, name: "Revisão", order: 5 },
  };
  const objects = [first, middle, last, ...frames, ink, editedFrame];

  assert.deepEqual(deletePdfPageChanges(objects, "missing"), []);
  assert.deepEqual(deletePdfPageChanges(objects, frames[1].id), []);
  const changes = deletePdfPageChanges(objects, middle.id);
  assert.deepEqual(changes.map(({ before, after }) => [before?.id, after?.id]), [
    [middle.id, undefined], [frames[1].id, undefined], [ink.id, ink.id], [editedFrame.id, editedFrame.id],
  ]);
  for (const { before, after } of changes.slice(2)) {
    assert.ok(before && "parentId" in before && before.parentId === middle.id);
    assert.ok(after && !("parentId" in after));
    const { parentId: _, ...expected } = before;
    assert.deepEqual(after, expected);
  }
});

test("removal and undo keep source bytes and PDF page indices through saving and export", async () => {
  const scene = new Scene();
  const board = await BoardDocument.open(scene);
  const source = await PDFDocument.create();
  for (const { props: { width, height } } of pages) source.addPage([width, height]);
  const asset = { id: "document", mime: "application/pdf", bytes: await source.save() };
  const frames = framesForPages(pages, 0);
  board.applyChanges([...pages, ...frames].map((after) => ({ after })), [asset]);

  board.applyChanges(deletePdfPageChanges(scene.all(), pages[1].id));
  assert.equal(scene.get(pages[1].id), undefined);
  assert.equal(scene.get(frames[1].id), undefined);
  assert.deepEqual(scene.all().filter((object): object is PageObject => object.type === "pdfPage").map(pdfPageNumber), [1, 3]);
  const portable = readArchive(writeArchive(board.portable()));
  assert.deepEqual(portable.assets[0].bytes, asset.bytes);
  const exported = await PDFDocument.load((await exportPdf(portable, { scope: "frames" })).bytes);
  assert.deepEqual(exported.getPages().map((page) => page.getWidth()), [100, 140]);

  assert.equal(board.undo(), true);
  assert.deepEqual(scene.get(pages[1].id), pages[1]);
  assert.deepEqual(scene.get(frames[1].id), frames[1]);
  assert.equal(board.redo(), true);
  assert.equal(scene.get(pages[1].id), undefined);
  assert.equal(scene.get(frames[1].id), undefined);
});
