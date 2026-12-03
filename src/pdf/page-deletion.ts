import type { BoardChange, BoardObject, PageObject } from "../core/types";

export function pdfPageNumber(page: PageObject): number {
  return (page.props.pageIndex ?? 0) + 1;
}

export function isImportedPageFrame(object: BoardObject, page: PageObject): object is Extract<BoardObject, { type: "frame" }> {
  return object.type === "frame" && object.parentId === page.id &&
    object.props.name === `Página ${pdfPageNumber(page)}` &&
    object.props.width === page.props.width && object.props.height === page.props.height &&
    object.transform.every((value, index) => value === page.transform[index]);
}

export function cropPdfFrameChanges(objects: readonly BoardObject[], page: PageObject, after: PageObject): BoardChange[] {
  return objects.filter((object) => isImportedPageFrame(object, page)).map((before) => ({
    before, after: { ...before, transform: after.transform, props: { ...before.props, width: after.props.width, height: after.props.height } },
  }));
}

export function deletePdfPageChanges(objects: readonly BoardObject[], pageId: string): BoardChange[] {
  const page = objects.find(({ id }) => id === pageId);
  if (page?.type !== "pdfPage") return [];

  const changes: BoardChange[] = [{ before: page }];
  for (const object of objects) {
    if (!("parentId" in object) || object.parentId !== pageId) continue;
    // Imported frames mirror the source page; preserve independently edited frames and annotations.
    if (isImportedPageFrame(object, page)) {
      changes.push({ before: object });
    } else {
      const { parentId: _, ...detached } = object;
      changes.push({ before: object, after: detached });
    }
  }
  return changes;
}
