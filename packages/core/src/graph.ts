/**
 * Graph operations over neurons and synapses.
 *
 * Everything here is pure and allocation-conscious: these functions run inside
 * the render loop and inside the layout worker, so they avoid building
 * intermediate arrays where an index will do.
 */
import { bodyOf, bodySeed } from './bodies';
import { stellarForAge } from './palette';
import type { Edge, Graph, GraphEdge, GraphNode, Note, Point } from './types';

/* ------------------------------------------------------------------ */
/* Construction                                                        */
/* ------------------------------------------------------------------ */

/**
 * Project persisted notes/edges into the flat structure the engine consumes.
 *
 * Soft-deleted rows and edges pointing at missing nodes are dropped here rather
 * than defended against on every frame — one pass now beats a null check per
 * edge per frame.
 */
export function buildGraph(notes: Note[], edges: Edge[], now: number = Date.now()): Graph {
  const nodes: GraphNode[] = [];
  const index = new Map<string, number>();

  for (const note of notes) {
    if (note.deletedAt) continue;
    index.set(note.id, nodes.length);

    // A star's colour is its age, not a stored preference. Deriving it here
    // means a note cools on its own as it goes untouched, and editing one
    // makes it burn white again without anything having to remember to
    // rewrite a colour field.
    const age = stellarForAge(note.updatedAt, now);

    nodes.push({
      id: note.id,
      x: note.x,
      y: note.y,
      width: note.width,
      height: note.height,
      vx: 0,
      vy: 0,
      mass: 1,
      degree: 0,
      fixed: note.isPinned || note.isLocked,
      color: note.style.color,
      glow: age.color,
      label: note.title,
      // Capped hard: the card shows a few lines, and carrying a megabyte of
      // rich text onto a render node would defeat the point of the flat graph.
      body: (note.contentText ?? '').slice(0, 240),
      // Resolved here, once per data change, rather than in the renderer:
      // hashing an id per node per frame to re-derive a constant is exactly
      // the kind of work the flat graph exists to eliminate.
      kind: bodyOf(note.style, note.id),
      seed: bodySeed(note.id),
      shape: note.style.shape,
      intensity: note.style.intensity,
      hidden: note.isHidden,
      decay: age.decay,
      swell: age.swell,
      // Filled in by the engine once galaxies are known — see `setGalaxies`.
      glowScale: 1,
      galaxyId: note.galaxyId,
    });
  }

  const graphEdges: GraphEdge[] = [];
  for (const edge of edges) {
    if (edge.deletedAt) continue;
    const s = index.get(edge.sourceId);
    const t = index.get(edge.targetId);
    if (s === undefined || t === undefined) continue;

    nodes[s]!.degree++;
    nodes[t]!.degree++;

    graphEdges.push({
      id: edge.id,
      source: edge.sourceId,
      target: edge.targetId,
      kind: edge.kind,
      color: edge.color,
      width: edge.width,
      curvature: edge.curvature,
      weight: edge.weight,
      label: edge.label,
      animated: edge.animated || edge.kind === 'flow',
    });
  }

  // Hubs are heavier, so the force layout pushes leaves around them instead of
  // the other way round — this is what makes the map read as a brain and not a
  // uniform mesh.
  for (const node of nodes) {
    node.mass = 1 + Math.log2(1 + node.degree);
  }

  return { nodes, edges: graphEdges, index };
}

/** Look a node up by id in O(1). */
export function getNode(graph: Graph, id: string): GraphNode | undefined {
  const i = graph.index.get(id);
  return i === undefined ? undefined : graph.nodes[i];
}

/* ------------------------------------------------------------------ */
/* Adjacency                                                           */
/* ------------------------------------------------------------------ */

export type Adjacency = Map<string, string[]>;

/** Undirected adjacency list. Built once per graph mutation, not per frame. */
export function buildAdjacency(graph: Graph): Adjacency {
  const adj: Adjacency = new Map();
  for (const node of graph.nodes) adj.set(node.id, []);
  for (const edge of graph.edges) {
    adj.get(edge.source)?.push(edge.target);
    adj.get(edge.target)?.push(edge.source);
  }
  return adj;
}

/** Node ids within `depth` hops of `startId`, excluding the start itself. */
export function neighborhood(adj: Adjacency, startId: string, depth = 1): Set<string> {
  const seen = new Set<string>([startId]);
  let frontier = [startId];

  for (let d = 0; d < depth; d++) {
    const next: string[] = [];
    for (const id of frontier) {
      for (const neighbor of adj.get(id) ?? []) {
        if (seen.has(neighbor)) continue;
        seen.add(neighbor);
        next.push(neighbor);
      }
    }
    if (next.length === 0) break;
    frontier = next;
  }

  seen.delete(startId);
  return seen;
}

/** Shortest path between two neurons (BFS — edges are unweighted for routing). */
export function shortestPath(adj: Adjacency, fromId: string, toId: string): string[] | null {
  if (fromId === toId) return [fromId];
  const prev = new Map<string, string>();
  const queue = [fromId];
  const seen = new Set([fromId]);

  for (let head = 0; head < queue.length; head++) {
    const current = queue[head]!;
    for (const neighbor of adj.get(current) ?? []) {
      if (seen.has(neighbor)) continue;
      seen.add(neighbor);
      prev.set(neighbor, current);
      if (neighbor === toId) {
        const path = [toId];
        let step = toId;
        while (prev.has(step)) {
          step = prev.get(step)!;
          path.push(step);
        }
        return path.reverse();
      }
      queue.push(neighbor);
    }
  }
  return null;
}

/** Connected components, largest first. Drives the "clusters" overview. */
export function connectedComponents(graph: Graph, adj: Adjacency): string[][] {
  const seen = new Set<string>();
  const components: string[][] = [];

  for (const node of graph.nodes) {
    if (seen.has(node.id)) continue;
    const component: string[] = [];
    const stack = [node.id];
    seen.add(node.id);

    while (stack.length > 0) {
      const current = stack.pop()!;
      component.push(current);
      for (const neighbor of adj.get(current) ?? []) {
        if (seen.has(neighbor)) continue;
        seen.add(neighbor);
        stack.push(neighbor);
      }
    }
    components.push(component);
  }

  return components.sort((a, b) => b.length - a.length);
}

/** Neurons with no synapses — the "you wrote this and never linked it" list. */
export function orphans(graph: Graph): string[] {
  return graph.nodes.filter((n) => n.degree === 0).map((n) => n.id);
}

/**
 * Would adding `source → target` close a directed cycle?
 *
 * Cycles are *allowed* — thought is not a DAG — but the UI warns on them for
 * flow-type edges where a loop usually means a mistake.
 */
export function wouldCreateCycle(graph: Graph, sourceId: string, targetId: string): boolean {
  const outgoing = new Map<string, string[]>();
  const push = (from: string, to: string) => {
    const list = outgoing.get(from);
    if (list) list.push(to);
    else outgoing.set(from, [to]);
  };

  for (const edge of graph.edges) push(edge.source, edge.target);
  push(sourceId, targetId); // the edge we are considering

  const stack = [targetId];
  const seen = new Set<string>();
  while (stack.length > 0) {
    const current = stack.pop()!;
    if (current === sourceId) return true;
    if (seen.has(current)) continue;
    seen.add(current);
    for (const next of outgoing.get(current) ?? []) stack.push(next);
  }
  return false;
}

/* ------------------------------------------------------------------ */
/* Geometry helpers                                                    */
/* ------------------------------------------------------------------ */

export function nodeCenter(node: GraphNode): Point {
  return { x: node.x + node.width / 2, y: node.y + node.height / 2 };
}

/**
 * Where an edge should meet a node's outline.
 *
 * Rather than drawing to the centre and hiding the overlap, we clip the segment
 * to the node's bounding box, so arrowheads land exactly on the border and stay
 * correct at any zoom.
 */
export function anchorPoint(node: GraphNode, toward: Point): Point {
  const c = nodeCenter(node);
  const dx = toward.x - c.x;
  const dy = toward.y - c.y;
  if (dx === 0 && dy === 0) return c;

  const hw = node.width / 2;
  const hh = node.height / 2;
  // Scale the direction vector until it touches whichever edge it hits first.
  const scale = Math.min(
    dx === 0 ? Infinity : hw / Math.abs(dx),
    dy === 0 ? Infinity : hh / Math.abs(dy),
  );
  return { x: c.x + dx * scale, y: c.y + dy * scale };
}

/** Axis-aligned bounding box of a set of nodes, with optional padding. */
export function graphBounds(
  nodes: GraphNode[],
  padding = 0,
): { x: number; y: number; width: number; height: number } {
  if (nodes.length === 0) return { x: 0, y: 0, width: 0, height: 0 };

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  for (const n of nodes) {
    if (n.x < minX) minX = n.x;
    if (n.y < minY) minY = n.y;
    if (n.x + n.width > maxX) maxX = n.x + n.width;
    if (n.y + n.height > maxY) maxY = n.y + n.height;
  }

  return {
    x: minX - padding,
    y: minY - padding,
    width: maxX - minX + padding * 2,
    height: maxY - minY + padding * 2,
  };
}

/**
 * Cubic bezier control points for a synapse.
 *
 * Control points are offset perpendicular to the source→target vector, so
 * curvature reads the same whatever the angle, and parallel edges between the
 * same pair fan out instead of overlapping.
 */
export function edgeCurve(
  from: Point,
  to: Point,
  curvature: number,
  siblingOffset = 0,
): { c1: Point; c2: Point } {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const distance = Math.hypot(dx, dy) || 1;

  const nx = -dy / distance;
  const ny = dx / distance;
  const bow = distance * curvature * 0.5 + siblingOffset * 28;

  return {
    c1: { x: from.x + dx * 0.25 + nx * bow, y: from.y + dy * 0.25 + ny * bow },
    c2: { x: from.x + dx * 0.75 + nx * bow, y: from.y + dy * 0.75 + ny * bow },
  };
}

/** Point on a cubic bezier at t ∈ [0,1]. Used for labels and flow particles. */
export function bezierPoint(p0: Point, c1: Point, c2: Point, p1: Point, t: number): Point {
  const u = 1 - t;
  const a = u * u * u;
  const b = 3 * u * u * t;
  const c = 3 * u * t * t;
  const d = t * t * t;
  return {
    x: a * p0.x + b * c1.x + c * c2.x + d * p1.x,
    y: a * p0.y + b * c1.y + c * c2.y + d * p1.y,
  };
}
