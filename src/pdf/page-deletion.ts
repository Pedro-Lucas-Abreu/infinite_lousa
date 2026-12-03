import type { BoardChange, BoardObject, PageObject } from "../core/types";

export function pdfPageNumber(page: PageObject): number {
  return (page.props.pageIndex ?? 0) + 1;
}

export function deletePdfPageChanges(objects: readonly BoardObject[], pageId: string): BoardChange[] {
  const page = objects.find(({ id }) => id === pageId);
  if (page?.type !== "pdfPage") return [];

  const changes: BoardChange[] = [{ before: page }];
  for (const object of objects) {
    if (!("parentId" in object) || object.parentId !== pageId) continue;
    // Imported frames mirror the source page; preserve independently edited frames and annotations.
    if (object.type === "frame" &&
      object.props.name === `Página ${pdfPageNumber(page)}` &&
      object.props.width === page.props.width && object.props.height === page.props.height &&
      object.transform.every((value, index) => value === page.transform[index])) {
      changes.push({ before: object });
    } else {
      const { parentId: _, ...detached } = object;
      changes.push({ before: object, after: detached });
    }
  }
  return changes;
}
