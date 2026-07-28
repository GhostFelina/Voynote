import {
  CANVAS,
  GALAXY_CORES,
  accentForIndex,
  nextGalaxyStyle,
  stellarForId,
  uuid,
} from '@voynote/core';
import type { Edge, Galaxy, Note } from '@voynote/core';

/**
 * A seeded board for the public demo.
 *
 * Real content, not lorem ipsum. An empty canvas demonstrates nothing, and
 * placeholder text demonstrates less — the demo has to look like a board
 * somebody has actually been thinking in for a few months. So this is ~120
 * genuine notes across eight themed clusters, wired the way notes really end
 * up wired: dense inside a topic, a handful of bridges between topics, and a
 * few orphans nobody got round to filing.
 *
 * Positions are generated rather than hand-placed. Each cluster scatters its
 * notes on a golden-angle spiral around a centre, which gives even coverage
 * with no visible rings or seams — hand-tuning 120 coordinates would be
 * unmaintainable and would look worse.
 *
 * `count` scales the board past the curated core for the performance demo.
 */

const NOW = '2026-01-01T00:00:00.000Z';

/**
 * When each demo note was last touched.
 *
 * Stars are coloured by age — white when fresh, cooling through amber into a
 * red giant as a note goes untouched — so a board where every note carries the
 * same timestamp renders as one flat colour and demonstrates nothing. Worse, a
 * *fixed* timestamp means the whole demo drifts redder every month it is left
 * up, and eventually the board is uniformly dead.
 *
 * So ages are generated relative to the moment the board is built, and spread
 * with a cubic bias toward the recent end. That is the shape a real board has:
 * a lot of things you touched this week, a long tail you have not opened in a
 * year, and the tail is exactly what the colour is there to show you.
 */
function ageFor(index: number, total: number): string {
  const DAY = 24 * 60 * 60 * 1000;

  // Golden-ratio stepping rather than `index / total`, so neighbouring notes in
  // a cluster differ in age instead of forming a visible gradient along the
  // spiral they were placed on.
  const spread = ((index * 0.6180339887) % 1 + 1) % 1;
  const days = spread ** 3 * 620;

  // A deterministic wobble, so two notes at the same point in the sequence do
  // not land on precisely the same hour.
  const jitter = ((index * 37) % 19) / 19 - 0.5;

  void total;
  return new Date(Date.now() - (days + jitter * 4) * DAY).toISOString();
}

type Shape = 'capsule' | 'rect' | 'circle' | 'diamond' | 'hexagon' | 'sticky';

interface Seed {
  title: string;
  body: string;
  shape?: Shape;
  hub?: boolean;
}

/**
 * Galaxy centres are spaced so neighbours clear each other.
 *
 * A galaxy measures out to roughly 1000 world units from its centre, so the
 * original 1500-unit spacing guaranteed overlap — nine galaxies merged into
 * one bright smear and the whole point of the view was lost. Centres are now
 * at least ~2800 apart.
 */
interface Cluster {
  tag: string;
  /** Human name shown on the galaxy when zoomed out. */
  label: string;
  /** Centre in world units. */
  cx: number;
  cy: number;
  /** Index into the shared accent palette. */
  accent: number;
  /** How tightly the notes pack around the centre. */
  spread: number;
  notes: Seed[];
}

/* ------------------------------------------------------------------ */
/* The board                                                           */
/* ------------------------------------------------------------------ */

const CLUSTERS: Cluster[] = [
  {
    tag: 'method',
    label: 'Method',
    cx: 0,
    cy: 0,
    accent: 0,
    spread: 300,
    notes: [
      { title: 'A note is a neuron', body: 'One idea per note. Small enough to link, specific enough to find.', shape: 'circle', hub: true },
      { title: 'Links carry the meaning', body: 'The value is not in the notes. It is in what connects them, and in what the connections turn out to imply.' },
      { title: 'Structure emerges', body: 'Do not design the hierarchy up front. Let it form, then read what formed.' },
      { title: 'Zoom is a thinking tool', body: 'Close up you write. Far out you see the shape of what you know — and the holes.' , shape: 'hexagon' },
      { title: 'Atomic, not tiny', body: 'An atomic note is one complete thought. That can be three sentences or three paragraphs.' },
      { title: 'Write in your own words', body: 'Copying a quote records it. Rewriting it proves you understood it.' },
      { title: 'The inbox is not the system', body: 'Capture fast into one place. The system is what happens after.' },
      { title: 'Density is signal', body: 'Where the graph is thick, you have been thinking. Where it is thin, you have been collecting.' },
      { title: 'Orphans are seeds', body: 'A note with no links is not a failure. It is a cluster that has not grown yet.' },
      { title: 'Name the relationship', body: '"Leads to", "contradicts", "is an instance of" — these are different. Say which.' },
      { title: 'Revisit beats re-read', body: 'Rereading feels productive. Rewriting from memory actually is.' },
      { title: 'Delete generously', body: 'A note you will never open again is drag. Deleting it is maintenance, not loss.' },
      { title: 'Titles are the interface', body: 'You will search a title far more often than you will read a body. Make it a full sentence.' },
      { title: 'Two notes, one link', body: 'When a note wants to say two things, it is two notes with a link between them.' },
      { title: 'Context decays', body: 'In six months you will not remember why this mattered. Write down why now.' },
      { title: 'Don’t organise, connect', body: 'Folders force one answer. Links allow every answer at once.', shape: 'diamond' },
    ],
  },
  {
    tag: 'writing',
    label: 'Writing',
    cx: 3000,
    cy: -1500,
    accent: 3,
    spread: 300,
    notes: [
      { title: 'The first draft is for you', body: 'Every draft after that is for the reader. Do not mix the two jobs.', hub: true },
      { title: 'Cut the throat-clearing', body: 'The real first sentence is usually the third one. Delete up to it.' },
      { title: 'Concrete beats abstract', body: '"Improved performance" says nothing. "Went from 400ms to 40ms" says everything.' },
      { title: 'One idea per paragraph', body: 'If you cannot summarise a paragraph in a clause, it is two paragraphs.' },
      { title: 'Read it out loud', body: 'Your ear catches what your eye forgives. This is the cheapest edit there is.' },
      { title: 'Verbs do the work', body: 'Strong verbs replace adverbs and most adjectives. "Sprinted" beats "ran quickly".' },
      { title: 'Kill your favourite line', body: 'If a sentence is there because you like it rather than because it is needed, it is decoration.' },
      { title: 'Structure before prose', body: 'Rewriting a paragraph is cheap. Rewriting an argument is not. Get the argument right first.' },
      { title: 'Show the seams', body: 'Explaining how you got somewhere is usually more useful than the conclusion.' },
      { title: 'Write the ending first', body: 'If you know where it lands, everything before it knows what to do.' },
      { title: 'Deadlines finish things', body: 'Nothing else does. A piece is never finished, only due.', shape: 'diamond' },
      { title: 'Boring and clear beats clever', body: 'Nobody has ever complained that a thing was too easy to understand.' },
      { title: 'Notes to draft is a real gap', body: 'Having the material is not having the piece. The assembly is its own work.' },
      { title: 'Steal the structure', body: 'Find something that works and copy its skeleton, not its sentences.' },
    ],
  },
  {
    tag: 'product',
    label: 'Product',
    cx: 3000,
    cy: 1550,
    accent: 1,
    spread: 300,
    notes: [
      { title: 'Ship the smallest true thing', body: 'Not the smallest thing. The smallest thing that is actually the product.', hub: true },
      { title: 'Users describe symptoms', body: 'They report what hurts, not what is broken. Diagnosis is your job.' },
      { title: 'Say no to keep the shape', body: 'Every feature you add is a feature you maintain and a decision the user has to make.' },
      { title: 'The demo is the spec', body: 'If you cannot demo it in ninety seconds, you have not decided what it is.' },
      { title: 'Defaults are the product', body: 'Most people never open settings. Whatever the default is, that is what your product does.' },
      { title: 'Latency is a feature', body: 'Under 100ms feels like direct manipulation. Over 300ms feels like a request.' },
      { title: 'Empty states teach', body: 'The blank screen is your best onboarding surface and usually the least designed.' },
      { title: 'Names are architecture', body: 'A bad name for a concept will cost you a year of confused conversations.' },
      { title: 'Instrument the funnel, not the vanity', body: 'Signups tell you about your landing page. Second sessions tell you about your product.' },
      { title: 'Price signals seriousness', body: 'Free attracts everyone. Paid attracts the people who have the problem.' },
      { title: 'Support is research', body: 'Every ticket is an unfunded usability study someone ran for you.' },
      { title: 'Kill features publicly', body: 'Removing something quietly teaches users that nothing is stable.' },
      { title: 'Performance is a promise', body: 'Once it is fast, people build habits around it being fast. Regressions break trust, not just benchmarks.' },
      { title: 'The second user is the hard one', body: 'You will build the right thing for yourself by accident. Everyone after that takes work.' },
    ],
  },
  {
    tag: 'engineering',
    label: 'Engineering',
    cx: -3000,
    cy: 1550,
    accent: 2,
    spread: 300,
    notes: [
      { title: 'Make it work, then make it fast', body: 'In that order, and measure between the two. Guessing at the bottleneck is almost always wrong.', hub: true },
      { title: 'The profiler is not optional', body: 'Every optimisation you did not measure is a rewrite you did for aesthetic reasons.' },
      { title: 'Cache invalidation is a design problem', body: 'Not a hard problem — an underspecified one. Decide who owns freshness.' },
      { title: 'O(n²) hides until it does not', body: 'It is fine at 100 and fatal at 10,000. Know which number your users will bring.' },
      { title: 'Allocation is the frame budget', body: 'At 60fps you have 16ms. A garbage collection pause eats several of them at once.' },
      { title: 'Typed arrays for hot loops', body: 'Objects are ergonomic. Flat numeric arrays are what survives being run 60 times a second.' },
      { title: 'Draw only what is visible', body: 'Culling is the single biggest win in any canvas. Everything else is a rounding error next to it.' },
      { title: 'Idle should mean zero', body: 'A render loop that ticks when nothing changed is a battery bug with a nice frame rate.' },
      { title: 'Batch state changes', body: 'On a 2D context, changing fill style costs more than the fill. Group by colour.' },
      { title: 'Row level security or nothing', body: 'If the database is reachable from the browser, a table without policies is a public table.' },
      { title: 'Migrations are the schema', body: 'Whatever is in the migration files is real. Whatever you did by hand in a console is a time bomb.' },
      { title: 'Offline first is not a feature', body: 'It is an architecture. Retrofitting it means rewriting the data layer.' },
      { title: 'Last-writer-wins needs a server clock', body: 'Two offline devices with skewed clocks will silently eat each other’s edits.' },
      { title: 'Errors should be loud locally', body: 'And quiet in production. Never the other way round.' },
      { title: 'Delete code like you delete notes', body: 'Unused code is not free. It is read, maintained, and eventually trusted by mistake.' },
    ],
  },
  {
    tag: 'learning',
    label: 'Learning',
    cx: -3000,
    cy: -1500,
    accent: 4,
    spread: 300,
    notes: [
      { title: 'Recall beats recognition', body: 'Highlighting feels like learning. Closing the book and writing what you remember is learning.', hub: true },
      { title: 'Space the repetition', body: 'The forgetting curve is the mechanism, not the enemy. Review just before you would forget.' },
      { title: 'Teach it to find the gaps', body: 'You do not know what you cannot explain. Explaining is the test.' },
      { title: 'Interleave the practice', body: 'Blocked practice feels better and works worse. Mixing topics is uncomfortable and sticks.' },
      { title: 'Desirable difficulty', body: 'If it feels easy, you are probably rehearsing what you already know.' },
      { title: 'Start with the whole', body: 'Skim the entire thing badly before reading any part well. Context makes the details cheap.' },
      { title: 'Notes are not comprehension', body: 'A perfect summary you cannot use is a transcription exercise.' },
      { title: 'Learn in public', body: 'The prospect of being wrong in front of people is remarkably clarifying.' },
      { title: 'Depth compounds, breadth does not', body: 'Two years on one thing beats three months each on eight.' },
      { title: 'Read the primary source', body: 'Summaries lose exactly the parts that would have changed your mind.' },
      { title: 'Confusion is the signal', body: 'The place you get stuck is the only place learning is available.' },
      { title: 'Sleep is part of the study', body: 'Consolidation happens overnight. An all-nighter trades the encoding for the storage.' },
    ],
  },
  {
    tag: 'reading',
    label: 'Reading',
    cx: 0,
    cy: -3100,
    accent: 8,
    spread: 280,
    notes: [
      { title: 'Thinking, Fast and Slow — anchoring', body: 'The first number you hear moves your estimate even when you know it is arbitrary. Knowing this does not help much.', shape: 'sticky' },
      { title: 'The Design of Everyday Things — affordance', body: 'A door that needs a "PUSH" sign is a door that failed. Signage is a patch over a design problem.', shape: 'sticky' },
      { title: 'How to Take Smart Notes — the slip-box', body: 'Luhmann’s point was never the index cards. It was that writing is thinking, and the box makes it visible.', shape: 'sticky' },
      { title: 'Seeing Like a State — legibility', body: 'Systems simplify reality to manage it, then mistake the simplification for the reality.', shape: 'sticky' },
      { title: 'The Mythical Man-Month — Brooks’s law', body: 'Adding people to a late project makes it later. Communication cost grows faster than headcount.', shape: 'sticky' },
      { title: 'Understanding Comics — the gutter', body: 'The reader does the work between the panels. Leaving space is a technique, not an omission.', shape: 'sticky' },
      { title: 'Deep Work — attention residue', body: 'Switching tasks leaves part of your attention behind. The cost is not the switch, it is the drag afterwards.', shape: 'sticky' },
      { title: 'Antifragile — via negativa', body: 'Improvement by removal is more reliable than improvement by addition, and much harder to sell.', shape: 'sticky' },
      { title: 'The Timeless Way of Building — patterns', body: 'A pattern is a solution to a problem in a context. Drop the context and it becomes a rule, and rules rot.', shape: 'sticky' },
      { title: 'Zen and the Art of Motorcycle Maintenance — gumption traps', body: 'Most failures are not technical. They are the slow leak of motivation while you are stuck.', shape: 'sticky' },
    ],
  },
  {
    tag: 'travel',
    label: 'Travel',
    cx: 5400,
    cy: 0,
    accent: 5,
    spread: 260,
    notes: [
      { title: 'Book the flight, not the trip', body: 'Committing to the date is the only decision that makes the rest of the planning happen.', hub: true },
      { title: 'One neighbourhood, four days', body: 'Depth beats coverage on a short trip. You will remember the café, not the checklist.' },
      { title: 'Screenshot everything offline', body: 'The moment you need the map is the moment you have no signal.' },
      { title: 'Eat where the queue is local', body: 'The reliable signal is not the review score. It is who is standing in line at 12:30 on a Tuesday.' },
      { title: 'Transit card on day one', body: 'An hour spent on this at the airport saves three over a week.' },
      { title: 'Photograph the small things', body: 'Signage, menus, doorways. In a year those will bring the place back better than the skyline shot.' },
      { title: 'Leave one day unplanned', body: 'The best part of a trip is almost never the part you booked.' },
      { title: 'Write the notes that night', body: 'Not at the end of the trip. By then everything has blurred into one long day.' },
      { title: 'Copy of the passport, separately', body: 'Boring, and the only thing that matters on the one day it matters.' },
      { title: 'Jet lag: light, not sleep', body: 'Morning light shifts the clock faster than napping does. Go outside.' },
    ],
  },
  {
    tag: 'habits',
    label: 'Habits',
    cx: -5400,
    cy: 0,
    accent: 6,
    spread: 270,
    notes: [
      { title: 'Systems over goals', body: 'A goal is a direction. A system is what you do on a Tuesday when you do not feel like it.', hub: true },
      { title: 'Two-day rule', body: 'Missing once is an accident. Missing twice is the start of the new habit.' },
      { title: 'Make the first step trivial', body: 'Not "go for a run". Put the shoes by the door. The rest follows more often than you would think.' },
      { title: 'Environment beats willpower', body: 'Willpower is a limited budget. Moving the thing out of reach costs nothing to maintain.' },
      { title: 'Track the streak, not the outcome', body: 'You do not control whether it works. You control whether you showed up.' },
      { title: 'Stack onto an existing habit', body: 'After I pour the coffee, I write one note. The old habit becomes the alarm clock for the new one.' },
      { title: 'Reduce decisions, not effort', body: 'Deciding is the expensive part. Same time, same place, no negotiation.' },
      { title: 'Rest is scheduled, not earned', body: 'If rest is a reward, you will only take it when you are already too tired to enjoy it.' },
      { title: 'Measure one thing at a time', body: 'Changing three variables at once tells you nothing about any of them.' },
      { title: 'Boredom is the failure mode', body: 'Most habits do not break because they got hard. They break because they stopped being interesting.' },
      { title: 'Design for the bad day', body: 'A routine that only works when you feel good is not a routine, it is a mood.' },
      { title: 'Quit deliberately', body: 'Dropping something on purpose is maintenance. Letting it rot is how everything else gets contaminated.', shape: 'diamond' },
    ],
  },
  {
    tag: 'inbox',
    label: 'Inbox',
    cx: 1600,
    cy: -5000,
    accent: 9,
    spread: 340,
    notes: [
      { title: 'Look into: spaced repetition for code review', body: 'Unfiled. Nothing links here yet — this is where a new cluster starts.', shape: 'sticky' },
      { title: 'Idea: colour by last edited', body: 'A board where cold notes fade. Would show neglect at a glance. Maybe too clever.', shape: 'sticky' },
      { title: 'Someone should measure this', body: 'Does the graph view actually change what people write, or just how it looks?', shape: 'sticky' },
      { title: 'Half-thought about naming', body: 'Neuron / synapse / brain is a nice metaphor. Does it survive translation into ten languages?', shape: 'sticky' },
      { title: 'Read later: quadtree vs uniform grid', body: 'Suspect the grid wins for evenly-sized boxes. Should benchmark rather than assume.', shape: 'sticky' },
      { title: 'Question with no home yet', body: 'What is the smallest number of notes at which the graph view becomes worth looking at?', shape: 'sticky' },
    ],
  },
];

/**
 * Bridges between clusters, as `[clusterTag, noteIndex]` pairs with a label.
 *
 * These are the connections that make the graph interesting: within a cluster
 * everything is related, so it is the cross-links that carry information.
 */
const BRIDGES: Array<[string, number, string, number, string]> = [
  ['method', 1, 'writing', 7, 'applies to'],
  ['method', 5, 'learning', 2, 'is really'],
  ['method', 10, 'learning', 0, 'is'],
  ['method', 12, 'product', 7, 'same problem'],
  ['method', 11, 'engineering', 14, 'same rule'],
  ['method', 3, 'product', 6, 'informs'],
  ['method', 14, 'travel', 7, 'why write nightly'],
  ['method', 8, 'inbox', 0, 'example'],
  ['writing', 0, 'product', 3, 'both are drafts'],
  ['writing', 10, 'product', 0, 'forces'],
  ['writing', 2, 'engineering', 1, 'measure, do not claim'],
  ['writing', 11, 'product', 7, 'clarity compounds'],
  ['product', 5, 'engineering', 0, 'requires'],
  ['product', 12, 'engineering', 7, 'depends on'],
  ['product', 9, 'reading', 0, 'anchoring applies'],
  ['product', 2, 'reading', 7, 'via negativa'],
  ['engineering', 6, 'method', 3, 'why zoom works'],
  ['engineering', 11, 'travel', 2, 'same lesson'],
  ['learning', 5, 'reading', 2, 'method from'],
  ['learning', 7, 'writing', 0, 'in public means'],
  ['learning', 3, 'reading', 6, 'attention residue'],
  ['reading', 3, 'product', 8, 'metrics simplify'],
  ['reading', 4, 'product', 2, 'why say no'],
  ['reading', 8, 'engineering', 2, 'context matters'],
  ['travel', 7, 'method', 6, 'capture fast'],
  ['habits', 0, 'method', 6, 'the system is'],
  ['habits', 2, 'product', 0, 'same instinct'],
  ['habits', 6, 'writing', 10, 'why deadlines work'],
  ['habits', 11, 'method', 11, 'delete generously'],
  ['habits', 4, 'learning', 1, 'showing up is'],
  ['habits', 3, 'engineering', 7, 'design the default'],
];

export interface DemoBoard {
  notes: Note[];
  edges: Edge[];
  galaxies: Galaxy[];
}

export function buildDemoBoard(count?: number): DemoBoard {
  const boardId = uuid();
  const workspaceId = uuid();
  const ownerId = uuid();

  const notes: Note[] = [];
  const edges: Edge[] = [];
  const galaxies: Galaxy[] = [];
  /** Cluster tag -> galaxy id, so notes can be assigned as they are built. */
  const galaxyIdOf = new Map<string, string>();
  /** `${tag}:${index}` → position in `notes`, so bridges can resolve ids. */
  const byKey = new Map<string, number>();

  /* --- notes ------------------------------------------------------ */

  CLUSTERS.forEach((cluster, clusterIndex) => {
    // One galaxy per cluster. Radius is a starting guess — the engine
    // re-measures it from the actual members as soon as the board loads.
    const style = nextGalaxyStyle(clusterIndex);
    const galaxyId = uuid();
    galaxyIdOf.set(cluster.tag, galaxyId);

    galaxies.push({
      id: galaxyId,
      boardId,
      name: cluster.label,
      color: style.color,
      icon: style.icon,
      shape: style.shape,
      /*
       * Cycled, not hashed.
       *
       * `galaxyCoreFor` hashes the id, which is right for a galaxy somebody
       * made — it needs a stable answer with nobody having chosen. It is wrong
       * for a *demo*, where nine random draws from four options reliably give
       * three black holes in a row and no pulsar at all, and the board's entire
       * argument is that regions are told apart by their centres. Cycling
       * guarantees all four are on screen at once.
       */
      core: GALAXY_CORES[clusterIndex % GALAXY_CORES.length],
      x: cluster.cx,
      y: cluster.cy,
      radius: cluster.spread * 2.6,
      rotation: clusterIndex * 0.7,
      isCollapsed: false,
      createdAt: NOW,
      updatedAt: NOW,
      deletedAt: null,
      rev: 1,
    });

    cluster.notes.forEach((seed, index) => {
      // Golden-angle spiral: even coverage, no visible rings, deterministic.
      const angle = index * 2.399963;
      const radius = index === 0 ? 0 : cluster.spread * Math.sqrt(index) * 0.62;
      const jitterX = ((index * 37) % 11) - 5;
      const jitterY = ((index * 53) % 11) - 5;

      const shape: Shape = seed.shape ?? 'capsule';
      const width = shape === 'circle' ? 190 : shape === 'sticky' ? 220 : 250;
      const height = shape === 'circle' ? 190 : shape === 'diamond' ? 170 : 140;

      byKey.set(`${cluster.tag}:${index}`, notes.length);

      // Colour comes from the note's own id, so every board is a sky: mostly
      // white, a scattering of yellow, a few warm ones. Assigning by cluster
      // instead would produce nine solid blocks of colour, which reads as a
      // chart rather than as a field of stars.
      const noteId = uuid();

      notes.push({
        id: noteId,
        boardId,
        workspaceId,
        ownerId,
        kind: 'note',
        title: seed.title,
        content: null,
        contentText: seed.body,
        encrypted: null,
        isEncrypted: false,
        isHidden: false,
        x: cluster.cx + Math.cos(angle) * radius + jitterX * 6,
        y: cluster.cy + Math.sin(angle) * radius * 0.82 + jitterY * 6,
        width,
        height,
        z: 0,
        rotation: 0,
        style: {
          shape,
          // Two colours, and they are genuinely different jobs. `color` paints
          // the note body when you are close enough to read it, so it wants a
          // saturated accent. `glow` paints the point of light when the board
          // is a sky, so it wants a star temperature. Using one value for both
          // gave every note a flat grey slab up close *and* washed out the
          // warm end of the palette from far away.
          color: accentForIndex(cluster.accent + (seed.hub ? 0 : index % 3)),
          fontFamily: 'inter',
          fontSize: 15,
          fontWeight: 400,
          opacity: 1,
          borderWidth: 1,
          borderRadius: 18,
          // Hubs are the giants of the field: white, and far brighter.
          glow: seed.hub ? '#FFFFFF' : stellarForId(noteId),
          intensity: seed.hub ? 3.2 : 1,
        },
        tags: [cluster.tag],
        frameId: null,
        galaxyId,
        isPinned: seed.hub ?? false,
        isLocked: false,
        isCollapsed: false,
        reminder: null,
        reminderState: null,
        assetPath: null,
        assetMime: null,
        assetBytes: null,
        createdAt: NOW,
        updatedAt: ageFor(notes.length, 0),
        deletedAt: null,
        rev: 1,
      });
    });
  });

  const edge = (
    sourceIndex: number,
    targetIndex: number,
    label: string,
    kind: Edge['kind'] = 'arrow',
    weight = 1,
  ): void => {
    const source = notes[sourceIndex];
    const target = notes[targetIndex];
    if (!source || !target || source.id === target.id) return;

    edges.push({
      id: uuid(),
      boardId,
      sourceId: source.id,
      targetId: target.id,
      kind,
      sourceAnchor: 'auto',
      targetAnchor: 'auto',
      label,
      color: source.style.color,
      width: 1.5,
      curvature: 0.3,
      weight,
      animated: kind === 'flow',
      createdAt: NOW,
      updatedAt: NOW,
      deletedAt: null,
      rev: 1,
    });
  };

  /* --- intra-cluster wiring --------------------------------------- */
  // Every note links back to its hub, plus a couple of lateral links, which is
  // the shape real clusters take: a spine with cross-talk, not a star or a chain.

  for (const cluster of CLUSTERS) {
    const hub = byKey.get(`${cluster.tag}:0`);
    if (hub === undefined) continue;

    for (let i = 1; i < cluster.notes.length; i++) {
      const current = byKey.get(`${cluster.tag}:${i}`);
      if (current === undefined) continue;

      // Spine. Inbox notes stay deliberately unconnected — orphans are part of
      // what an honest board looks like.
      if (cluster.tag !== 'inbox') {
        edge(hub, current, '', i % 6 === 0 ? 'flow' : 'line', 1.2);
      }

      // Lateral links, skipping some so the density varies.
      if (i >= 2 && i % 3 !== 0) {
        const previous = byKey.get(`${cluster.tag}:${i - 2}`);
        if (previous !== undefined && cluster.tag !== 'inbox') {
          edge(previous, current, '', i % 5 === 0 ? 'dashed' : 'line', 0.8);
        }
      }
    }
  }

  /* --- bridges ---------------------------------------------------- */

  for (const [fromTag, fromIndex, toTag, toIndex, label] of BRIDGES) {
    const source = byKey.get(`${fromTag}:${fromIndex}`);
    const target = byKey.get(`${toTag}:${toIndex}`);
    if (source === undefined || target === undefined) continue;
    edge(source, target, label, 'arrow', 2.2);
  }

  /* --- filler, for the stress test -------------------------------- */

  const core = notes.length;
  if (count !== undefined && count > core) {
    const template = notes[0]!;
    const templateEdge = edges[0];

    for (let i = 0; i < count - core; i++) {
      const angle = i * 2.399963;
      const radius = 3200 + Math.sqrt(i) * 170;
      const id = uuid();

      notes.push({
        ...template,
        id,
        title: `Note ${core + i + 1}`,
        contentText: '',
        x: clampWorld(Math.cos(angle) * radius),
        y: clampWorld(Math.sin(angle) * radius * 0.7),
        width: 200,
        height: 120,
        style: {
          ...template.style,
          color: accentForIndex(i),
          glow: stellarForId(id),
          intensity: 1,
          shape: 'capsule',
        },
        isPinned: false,
        tags: ['filler'],
        galaxyId: null,
      });

      // Chain each filler note to a recent neighbour, so the stress test
      // exercises edge rendering too rather than drawing loose dots.
      if (templateEdge) {
        const anchor = notes[Math.max(core, notes.length - 2 - (i % 5))]!;
        edges.push({
          ...templateEdge,
          id: uuid(),
          sourceId: anchor.id,
          targetId: id,
          kind: 'line',
          label: '',
          color: '#5B7CFA',
          weight: 0.5,
          animated: false,
        });
      }
    }
  }

  return { notes, edges, galaxies };
}

/** How many curated notes the board has before any filler. */
export const DEMO_CORE_SIZE = CLUSTERS.reduce((total, cluster) => total + cluster.notes.length, 0);

function clampWorld(value: number): number {
  return Math.max(-CANVAS.WORLD_EXTENT, Math.min(CANVAS.WORLD_EXTENT, value));
}
