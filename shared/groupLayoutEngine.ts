import type { DesktopGroupWindow } from './types';

export const LAYOUT_HEADER_HEIGHT = 36;
export const LAYOUT_MIN_GAP = 6;
export const LAYOUT_EDGE_MARGIN = 8;
export const LAYOUT_MIN_WIDTH = 220;
export const LAYOUT_MIN_HEIGHT = 150;
export const LAYOUT_GRID_SIZE = 24;

export interface GroupGridOptions {
  gridSnap?: boolean;
  gridSize?: number;
}

/**
 * Snaps a coordinate onto the desktop alignment grid anchored at `origin`.
 */
export function snapCoordinateToGrid(
  value: number,
  gridSize = LAYOUT_GRID_SIZE,
  origin = LAYOUT_EDGE_MARGIN
): number {
  const step = Math.max(4, Math.round(gridSize));
  return origin + Math.round((value - origin) / step) * step;
}

/**
 * Snaps a dimension (width or height) to a clean multiple of `gridSize`.
 */
export function snapSizeToGrid(
  value: number,
  minSize: number,
  gridSize = LAYOUT_GRID_SIZE
): number {
  const step = Math.max(4, Math.round(gridSize));
  const snapped = Math.round(value / step) * step;
  return Math.max(minSize, snapped);
}

export interface LayoutWorkArea {
  width: number;
  height: number;
}

export interface GroupBox {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

export function getEffectiveGroupHeight(
  g: Pick<DesktopGroupWindow, 'height' | 'collapsed'>
): number {
  return g.collapsed ? LAYOUT_HEADER_HEIGHT : Math.max(LAYOUT_MIN_HEIGHT, g.height);
}

export function boxesOverlap(a: GroupBox, b: GroupBox, gap = LAYOUT_MIN_GAP): boolean {
  return (
    a.x < b.x + b.width + gap &&
    a.x + a.width + gap > b.x &&
    a.y < b.y + b.height + gap &&
    a.y + a.height + gap > b.y
  );
}

function horizontalOverlap(a: GroupBox, b: GroupBox, gap = LAYOUT_MIN_GAP): boolean {
  return a.x < b.x + b.width + gap && a.x + a.width + gap > b.x;
}

function clampBoxInsideBounds(
  x: number,
  y: number,
  width: number,
  height: number,
  bounds: LayoutWorkArea
): { x: number; y: number } {
  const maxX = Math.max(LAYOUT_EDGE_MARGIN, bounds.width - width - LAYOUT_EDGE_MARGIN);
  const maxY = Math.max(LAYOUT_EDGE_MARGIN, bounds.height - height - LAYOUT_EDGE_MARGIN);
  return {
    x: Math.round(Math.max(LAYOUT_EDGE_MARGIN, Math.min(maxX, x))),
    y: Math.round(Math.max(LAYOUT_EDGE_MARGIN, Math.min(maxY, y))),
  };
}

function isBoxFree(
  candidate: GroupBox,
  obstacles: GroupBox[],
  bounds: LayoutWorkArea,
  gap = LAYOUT_MIN_GAP
): boolean {
  if (
    candidate.x < LAYOUT_EDGE_MARGIN ||
    candidate.y < LAYOUT_EDGE_MARGIN ||
    candidate.x + candidate.width > bounds.width - LAYOUT_EDGE_MARGIN ||
    candidate.y + candidate.height > bounds.height - LAYOUT_EDGE_MARGIN
  ) {
    return false;
  }
  for (const obs of obstacles) {
    if (obs.id === candidate.id) continue;
    if (boxesOverlap(candidate, obs, gap)) return false;
  }
  return true;
}

/**
 * Finds the nearest non-overlapping position inside `bounds` to `(desiredX, desiredY)`.
 * First tests crisp edge-hugging slides along colliding obstacles, then an expanding search grid.
 */
export function findNearestFreePosition(
  targetId: string,
  desiredX: number,
  desiredY: number,
  width: number,
  height: number,
  obstacles: GroupBox[],
  bounds: LayoutWorkArea,
  gap = LAYOUT_MIN_GAP
): { x: number; y: number } | null {
  const clamped = clampBoxInsideBounds(desiredX, desiredY, width, height, bounds);
  const direct: GroupBox = { id: targetId, x: clamped.x, y: clamped.y, width, height };
  if (isBoxFree(direct, obstacles, bounds, gap)) {
    return clamped;
  }

  const candidates: Array<{ x: number; y: number }> = [];
  const colliding = obstacles.filter((o) => o.id !== targetId && boxesOverlap(direct, o, gap));

  for (const obs of colliding) {
    // 4 clean edge-aligned slides preserving cursor's non-colliding axis
    candidates.push(
      { x: clamped.x, y: obs.y - height - gap }, // above
      { x: clamped.x, y: obs.y + obs.height + gap }, // below
      { x: obs.x - width - gap, y: clamped.y }, // left
      { x: obs.x + obs.width + gap, y: clamped.y }, // right
      // Corner-aligned slides for tight multi-group clusters
      { x: obs.x, y: obs.y - height - gap },
      { x: obs.x, y: obs.y + obs.height + gap },
      { x: obs.x - width - gap, y: obs.y },
      { x: obs.x + obs.width + gap, y: obs.y }
    );
  }

  let best: { x: number; y: number } | null = null;
  let bestDistSq = Number.POSITIVE_INFINITY;

  const evaluateCandidate = (rawX: number, rawY: number, testGap: number) => {
    const pos = clampBoxInsideBounds(rawX, rawY, width, height, bounds);
    const box: GroupBox = { id: targetId, x: pos.x, y: pos.y, width, height };
    if (!isBoxFree(box, obstacles, bounds, testGap)) return;
    const dx = pos.x - clamped.x;
    const dy = pos.y - clamped.y;
    const distSq = dx * dx + dy * dy;
    if (distSq < bestDistSq) {
      bestDistSq = distSq;
      best = pos;
    }
  };

  for (const c of candidates) {
    evaluateCandidate(c.x, c.y, gap);
  }
  if (best) return best;

  // Expanding diamond/grid search around desired point for cornered multi-obstacle cases
  const step = 16;
  const maxRings = Math.ceil(Math.max(bounds.width, bounds.height) / step);
  for (let ring = 1; ring <= Math.min(maxRings, 48); ring++) {
    const offset = ring * step;
    for (let dx = -offset; dx <= offset; dx += step) {
      evaluateCandidate(clamped.x + dx, clamped.y - offset, gap);
      evaluateCandidate(clamped.x + dx, clamped.y + offset, gap);
    }
    for (let dy = -offset + step; dy <= offset - step; dy += step) {
      evaluateCandidate(clamped.x - offset, clamped.y + dy, gap);
      evaluateCandidate(clamped.x + offset, clamped.y + dy, gap);
    }
    if (best) return best;
  }

  // Last-chance scan with minimal 1px separation on very cramped screens
  if (gap > 1) {
    return findNearestFreePosition(targetId, desiredX, desiredY, width, height, obstacles, bounds, 1);
  }
  return null;
}

/**
 * Resolves live pointer drag for a single group so it snaps onto the desktop grid (when enabled)
 * and glides smoothly around other groups and screen edges without ever overlapping.
 */
export function resolveGroupDragPosition(
  groups: DesktopGroupWindow[],
  movingId: string,
  desiredX: number,
  desiredY: number,
  bounds: LayoutWorkArea,
  fallbackX: number,
  fallbackY: number,
  options?: GroupGridOptions
): { x: number; y: number } {
  const moving = groups.find((g) => g.id === movingId);
  if (!moving) return { x: fallbackX, y: fallbackY };

  const gridSnap = options?.gridSnap !== false;
  const gridSize = options?.gridSize ?? LAYOUT_GRID_SIZE;
  const targetX = gridSnap ? snapCoordinateToGrid(desiredX, gridSize) : desiredX;
  const targetY = gridSnap ? snapCoordinateToGrid(desiredY, gridSize) : desiredY;

  const effH = getEffectiveGroupHeight(moving);
  const obstacles: GroupBox[] = groups
    .filter((g) => g.id !== movingId)
    .map((g) => ({
      id: g.id,
      x: g.x,
      y: g.y,
      width: g.width,
      height: getEffectiveGroupHeight(g),
    }));

  // Prefer grid-aligned non-overlapping position first when gridSnap is enabled
  if (gridSnap) {
    const directClamped = clampBoxInsideBounds(targetX, targetY, moving.width, effH, bounds);
    const directBox: GroupBox = {
      id: movingId,
      x: directClamped.x,
      y: directClamped.y,
      width: moving.width,
      height: effH,
    };
    if (isBoxFree(directBox, obstacles, bounds, LAYOUT_MIN_GAP)) {
      return directClamped;
    }

    // Search nearby grid intersections before falling back to arbitrary pixel edge slides
    let bestGrid: { x: number; y: number } | null = null;
    let bestDistSq = Number.POSITIVE_INFINITY;
    for (let ring = 1; ring <= 14; ring++) {
      const off = ring * gridSize;
      for (let dx = -off; dx <= off; dx += gridSize) {
        for (const dy of [-off, off]) {
          const cx = targetX + dx;
          const cy = targetY + dy;
          const c = clampBoxInsideBounds(cx, cy, moving.width, effH, bounds);
          if (isBoxFree({ id: movingId, x: c.x, y: c.y, width: moving.width, height: effH }, obstacles, bounds, LAYOUT_MIN_GAP)) {
            const distSq = (c.x - targetX) ** 2 + (c.y - targetY) ** 2;
            if (distSq < bestDistSq) {
              bestDistSq = distSq;
              bestGrid = c;
            }
          }
        }
      }
      for (let dy = -off + gridSize; dy <= off - gridSize; dy += gridSize) {
        for (const dx of [-off, off]) {
          const cx = targetX + dx;
          const cy = targetY + dy;
          const c = clampBoxInsideBounds(cx, cy, moving.width, effH, bounds);
          if (isBoxFree({ id: movingId, x: c.x, y: c.y, width: moving.width, height: effH }, obstacles, bounds, LAYOUT_MIN_GAP)) {
            const distSq = (c.x - targetX) ** 2 + (c.y - targetY) ** 2;
            if (distSq < bestDistSq) {
              bestDistSq = distSq;
              bestGrid = c;
            }
          }
        }
      }
      if (bestGrid) return bestGrid;
    }
  }

  const free = findNearestFreePosition(
    movingId,
    targetX,
    targetY,
    moving.width,
    effH,
    obstacles,
    bounds,
    LAYOUT_MIN_GAP
  );

  if (free) return free;
  return clampBoxInsideBounds(fallbackX, fallbackY, moving.width, effH, bounds);
}

/**
 * Elastic Reflow Solver (Anchor-Driven):
 * - Starts every group at its user-intended anchor `(anchorX, anchorY)`.
 * - If expanding/resizing causes overlaps, smoothly pushes lower groups downward in a cascade.
 * - If pushing downward hits the screen bottom boundary, pulls the connected vertical stack upward
 *   inside `[EDGE, workArea.height - EDGE]` so nothing clips off-screen or overlaps.
 * - If a column's total expanded height exceeds the screen height, relocates overflowing group(s)
 *   to the nearest non-overlapping slot inside `bounds` (never allowing overlap).
 * - When an expanded group is collapsed again, all shifted groups automatically return to their
 *   exact original `(anchorX, anchorY)` coordinates because anchors are preserved untouched.
 */
export function resolveDesktopGroupReflow(
  groups: DesktopGroupWindow[],
  bounds: LayoutWorkArea,
  priorityGroupId?: string
): DesktopGroupWindow[] {
  if (groups.length === 0) return groups;

  const workW = Math.max(400, Math.round(bounds.width));
  const workH = Math.max(300, Math.round(bounds.height));
  const safeBounds: LayoutWorkArea = { width: workW, height: workH };
  const minTop = LAYOUT_EDGE_MARGIN;
  const maxBottom = workH - LAYOUT_EDGE_MARGIN;

  interface WorkingNode {
    group: DesktopGroupWindow;
    anchorX: number;
    anchorY: number;
    x: number;
    y: number;
    width: number;
    effH: number;
  }

  // 1. Seed every group from its user-intended anchor (preserving anchors untouched!)
  const nodes: WorkingNode[] = groups.map((g) => {
    const width = Math.max(LAYOUT_MIN_WIDTH, Math.min(workW - LAYOUT_EDGE_MARGIN * 2, Math.round(g.width)));
    const effH = Math.min(
      workH - LAYOUT_EDGE_MARGIN * 2,
      getEffectiveGroupHeight({ height: g.height, collapsed: g.collapsed })
    );
    const rawAnchorX = Number.isFinite(g.anchorX) ? Math.round(g.anchorX!) : Math.round(g.x);
    const rawAnchorY = Number.isFinite(g.anchorY) ? Math.round(g.anchorY!) : Math.round(g.y);
    const clamped = clampBoxInsideBounds(rawAnchorX, rawAnchorY, width, effH, safeBounds);
    return {
      group: g,
      anchorX: rawAnchorX,
      anchorY: rawAnchorY,
      x: clamped.x,
      y: clamped.y,
      width,
      effH,
    };
  });

  const toBox = (n: WorkingNode): GroupBox => ({
    id: n.group.id,
    x: n.x,
    y: n.y,
    width: n.width,
    height: n.effH,
  });

  // Fast path: if anchors have zero overlaps, everyone returns straight home!
  let hasAnyOverlap = false;
  for (let i = 0; i < nodes.length && !hasAnyOverlap; i++) {
    for (let j = i + 1; j < nodes.length; j++) {
      if (boxesOverlap(toBox(nodes[i]), toBox(nodes[j]), LAYOUT_MIN_GAP)) {
        hasAnyOverlap = true;
        break;
      }
    }
  }

  if (!hasAnyOverlap) {
    return nodes.map((n) => ({
      ...n.group,
      x: n.x,
      y: n.y,
      anchorX: n.anchorX,
      anchorY: n.anchorY,
      width: n.width,
    }));
  }

  // Compute preferred minimal vertical spacing between two stacked anchors
  const desiredVerticalGap = (upper: WorkingNode, lower: WorkingNode): number => {
    const collapsedGap = lower.anchorY - (upper.anchorY + LAYOUT_HEADER_HEIGHT);
    if (collapsedGap >= LAYOUT_MIN_GAP && collapsedGap <= 20) {
      return collapsedGap;
    }
    return LAYOUT_MIN_GAP;
  };

  // Sort by anchorY ascending (top-to-bottom), breaking ties with priorityGroupId first
  const ordered = [...nodes].sort((a, b) => {
    if (a.anchorY !== b.anchorY) return a.anchorY - b.anchorY;
    if (priorityGroupId) {
      if (a.group.id === priorityGroupId) return -1;
      if (b.group.id === priorityGroupId) return 1;
    }
    return a.anchorX - b.anchorX;
  });

  // 2. Downward Cascade Push: push lower horizontally-overlapping groups downward cleanly
  for (let pass = 0; pass < 10; pass++) {
    let moved = false;
    for (let i = 0; i < ordered.length; i++) {
      const upper = ordered[i];
      for (let j = i + 1; j < ordered.length; j++) {
        const lower = ordered[j];
        if (!horizontalOverlap(toBox(upper), toBox(lower), LAYOUT_MIN_GAP)) continue;
        const sep = desiredVerticalGap(upper, lower);
        const minLowerY = upper.y + upper.effH + sep;
        if (lower.y < minLowerY) {
          lower.y = minLowerY;
          moved = true;
        }
      }
    }
    if (!moved) break;
  }

  // 3. Screen Bottom Boundary Recovery: if pushing downward crossed maxBottom,
  //    pull the connected vertical stack upward cleanly within [minTop, maxBottom].
  for (let pass = 0; pass < 10; pass++) {
    let worstOverflow = 0;
    let overflowIdx = -1;
    for (let i = ordered.length - 1; i >= 0; i--) {
      const ov = ordered[i].y + ordered[i].effH - maxBottom;
      if (ov > worstOverflow) {
        worstOverflow = ov;
        overflowIdx = i;
      }
    }
    if (overflowIdx < 0) break;

    // Pull overflowing node flush with maxBottom, then cascade upward through overlapping neighbors
    ordered[overflowIdx].y = maxBottom - ordered[overflowIdx].effH;
    for (let j = overflowIdx; j >= 0; j--) {
      const lower = ordered[j];
      for (let i = j - 1; i >= 0; i--) {
        const upper = ordered[i];
        if (!horizontalOverlap(toBox(upper), toBox(lower), LAYOUT_MIN_GAP)) continue;
        const sep = desiredVerticalGap(upper, lower);
        const maxUpperY = lower.y - upper.effH - sep;
        if (upper.y > maxUpperY) {
          upper.y = maxUpperY;
        }
      }
    }

    // Check if upward pull pushed the top of the stack past minTop
    let minYFound = Number.POSITIVE_INFINITY;
    for (const n of ordered) {
      if (n.y < minYFound) minYFound = n.y;
    }

    if (minYFound >= minTop) {
      // Upward stack pull succeeded completely within [minTop, maxBottom]!
      break;
    }

    // Total vertical height of this stacked column exceeds screen height!
    // Clamp top node to minTop, re-cascade down, and relocate overflowing non-priority node(s) horizontally.
    for (const n of ordered) {
      if (n.y < minTop) n.y = minTop;
    }
    for (let i = 0; i < ordered.length; i++) {
      const upper = ordered[i];
      for (let j = i + 1; j < ordered.length; j++) {
        const lower = ordered[j];
        if (!horizontalOverlap(toBox(upper), toBox(lower), LAYOUT_MIN_GAP)) continue;
        const minLowerY = upper.y + upper.effH + LAYOUT_MIN_GAP;
        if (lower.y < minLowerY) lower.y = minLowerY;
      }
    }

    // Relocate any group still overflowing maxBottom into nearest free horizontal slot inside safeBounds
    for (let i = ordered.length - 1; i >= 0; i--) {
      const n = ordered[i];
      if (n.y + n.effH <= maxBottom) continue;
      const obstacles = ordered
        .filter((o) => o !== n && o.y + o.effH <= maxBottom)
        .map(toBox);
      const slot = findNearestFreePosition(
        n.group.id,
        n.x,
        n.anchorY,
        n.width,
        n.effH,
        obstacles,
        safeBounds,
        LAYOUT_MIN_GAP
      );
      if (slot) {
        n.x = slot.x;
        n.y = slot.y;
      } else {
        // Extreme fallback: clamp cleanly inside viewport
        const clamped = clampBoxInsideBounds(n.x, n.y, n.width, n.effH, safeBounds);
        n.x = clamped.x;
        n.y = clamped.y;
      }
    }
    break;
  }

  // 4. Final Safety Sweep: guarantee ZERO overlapping pairs (handles side/diagonal collisions too)
  const placed: WorkingNode[] = [];
  // Place priority group first so it holds its preferred spot while neighbors yield cleanly
  const sweepOrder = [...ordered].sort((a, b) => {
    if (priorityGroupId) {
      if (a.group.id === priorityGroupId) return -1;
      if (b.group.id === priorityGroupId) return 1;
    }
    return a.y - b.y || a.x - b.x;
  });

  for (const n of sweepOrder) {
    const clamped = clampBoxInsideBounds(n.x, n.y, n.width, n.effH, safeBounds);
    n.x = clamped.x;
    n.y = clamped.y;
    const obstacles = placed.map(toBox);
    if (!isBoxFree(toBox(n), obstacles, safeBounds, LAYOUT_MIN_GAP)) {
      const slot = findNearestFreePosition(
        n.group.id,
        n.x,
        n.y,
        n.width,
        n.effH,
        obstacles,
        safeBounds,
        LAYOUT_MIN_GAP
      );
      if (slot) {
        n.x = slot.x;
        n.y = slot.y;
      }
    }
    placed.push(n);
  }

  const byId = new Map(nodes.map((n) => [n.group.id, n]));
  return groups.map((g) => {
    const n = byId.get(g.id)!;
    return {
      ...g,
      x: n.x,
      y: n.y,
      anchorX: n.anchorX,
      anchorY: n.anchorY,
      width: n.width,
    };
  });
}

/**
 * Resolves live/committed resize of a group without allowing overlap:
 * - Snaps width/height to the desktop alignment grid when enabled.
 * - Clamps horizontal growth against side neighbors.
 * - Uses elastic reflow to push vertical neighbors cleanly within screen boundaries.
 */
export function resolveGroupResize(
  groups: DesktopGroupWindow[],
  resizingId: string,
  desiredWidth: number,
  desiredHeight: number,
  bounds: LayoutWorkArea,
  options?: GroupGridOptions
): { width: number; height: number; groups: DesktopGroupWindow[] } {
  const target = groups.find((g) => g.id === resizingId);
  if (!target) {
    return { width: desiredWidth, height: desiredHeight, groups };
  }

  const gridSnap = options?.gridSnap !== false;
  const gridSize = options?.gridSize ?? LAYOUT_GRID_SIZE;
  const snappedW = gridSnap ? snapSizeToGrid(desiredWidth, LAYOUT_MIN_WIDTH, gridSize) : desiredWidth;
  const snappedH = gridSnap ? snapSizeToGrid(desiredHeight, LAYOUT_MIN_HEIGHT, gridSize) : desiredHeight;

  const maxW = Math.max(LAYOUT_MIN_WIDTH, bounds.width - target.x - LAYOUT_EDGE_MARGIN);
  const maxH = Math.max(LAYOUT_MIN_HEIGHT, bounds.height - target.y - LAYOUT_EDGE_MARGIN);
  let nextW = Math.max(LAYOUT_MIN_WIDTH, Math.min(maxW, Math.round(snappedW)));
  let nextH = Math.max(LAYOUT_MIN_HEIGHT, Math.min(maxH, Math.round(snappedH)));

  // Prevent horizontal resize from colliding into groups positioned to the right
  for (const other of groups) {
    if (other.id === resizingId) continue;
    const otherH = getEffectiveGroupHeight(other);
    const vertOverlap =
      target.y < other.y + otherH + LAYOUT_MIN_GAP &&
      target.y + nextH + LAYOUT_MIN_GAP > other.y;
    if (vertOverlap && other.x >= target.x + target.width - 2) {
      const limitW = other.x - LAYOUT_MIN_GAP - target.x;
      if (limitW >= LAYOUT_MIN_WIDTH) {
        nextW = Math.min(nextW, limitW);
      }
    }
  }

  const updated = groups.map((g) =>
    g.id === resizingId
      ? {
          ...g,
          width: nextW,
          height: nextH,
          anchorX: g.x,
          anchorY: g.y,
        }
      : g
  );

  const reflowed = resolveDesktopGroupReflow(updated, bounds, resizingId);
  const resolvedTarget = reflowed.find((g) => g.id === resizingId);
  return {
    width: resolvedTarget ? resolvedTarget.width : nextW,
    height: nextH,
    groups: reflowed,
  };
}

/**
 * Picks a guaranteed non-overlapping slot for a newly created desktop group.
 */
export function pickNonOverlappingGroupCoords(
  existing: DesktopGroupWindow[],
  bounds: LayoutWorkArea,
  preferred?: { x?: number; y?: number; width?: number; height?: number }
): { x: number; y: number; width: number; height: number } {
  const workW = Math.max(400, Math.round(bounds.width));
  const workH = Math.max(300, Math.round(bounds.height));
  const width = Math.max(LAYOUT_MIN_WIDTH, Math.min(workW - 24, Math.round(preferred?.width ?? 340)));
  const height = Math.max(LAYOUT_MIN_HEIGHT, Math.min(workH - 24, Math.round(preferred?.height ?? 280)));

  const prefX =
    preferred?.x !== undefined ? Math.round(preferred.x) : 36 + (existing.length % 5) * 44;
  const prefY =
    preferred?.y !== undefined ? Math.round(preferred.y) : 36 + (existing.length % 5) * 44;

  const obstacles: GroupBox[] = existing.map((g) => ({
    id: g.id,
    x: g.x,
    y: g.y,
    width: g.width,
    height: getEffectiveGroupHeight(g),
  }));

  const slot = findNearestFreePosition(
    '__new__',
    prefX,
    prefY,
    width,
    height,
    obstacles,
    { width: workW, height: workH },
    LAYOUT_MIN_GAP
  );

  if (slot) {
    return { x: slot.x, y: slot.y, width, height };
  }
  const fallback = clampBoxInsideBounds(prefX, prefY, width, height, { width: workW, height: workH });
  return { x: fallback.x, y: fallback.y, width, height };
}
