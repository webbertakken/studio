// Synthetic seed data for the direction prototypes. Nouns, models and providers are the minis
// studio's real ones; people, prices, timings and counts are invented for the prototype.

export type PersonId = 'webber' | 'sam' | 'noor' | 'jules'

export type Person = {
  readonly id: PersonId
  readonly name: string
  readonly initials: string
  readonly role: 'Owner' | 'Member'
}

export const people: Record<PersonId, Person> = {
  webber: { id: 'webber', name: 'Webber', initials: 'W', role: 'Owner' },
  sam: { id: 'sam', name: 'Sam', initials: 'S', role: 'Member' },
  noor: { id: 'noor', name: 'Noor', initials: 'N', role: 'Member' },
  jules: { id: 'jules', name: 'Jules', initials: 'J', role: 'Member' },
}

export const me = people.webber

export type MachineState = 'running' | 'ready' | 'paused' | 'offline' | 'waiting-approval'

export type Machine = {
  readonly id: string
  readonly name: string
  readonly owner: PersonId
  readonly gpu: string
  readonly memory: string
  readonly state: MachineState
  readonly sentence: string
  readonly action?: string
  readonly warm: ReadonlyArray<string>
  readonly share: Partial<Record<PersonId, number>>
  readonly runsToday: number
}

export const machines: ReadonlyArray<Machine> = [
  {
    id: 'webber-desktop',
    name: "Webber's desktop",
    owner: 'webber',
    gpu: 'RTX 4090',
    memory: '24 GB',
    state: 'running',
    sentence: 'Making a picture for Sam, 14 s in.',
    warm: ['FLUX.2 klein 4B', 'LaMa'],
    share: { sam: 38, webber: 31, noor: 21, jules: 10 },
    runsToday: 212,
  },
  {
    id: 'sam-tower',
    name: "Sam's tower",
    owner: 'sam',
    gpu: 'RTX 3080',
    memory: '10 GB',
    state: 'ready',
    sentence: 'Ready. FLUX.2 klein 4B is warm.',
    warm: ['FLUX.2 klein 4B'],
    share: { webber: 44, sam: 30, jules: 26 },
    runsToday: 87,
  },
  {
    id: 'noor-laptop',
    name: "Noor's laptop",
    owner: 'noor',
    gpu: 'RTX 4070 Laptop',
    memory: '8 GB',
    state: 'paused',
    sentence: 'Paused by Noor until 18:00.',
    warm: [],
    share: { noor: 61, webber: 39 },
    runsToday: 9,
  },
  {
    id: 'studio-box',
    name: 'Studio box',
    owner: 'webber',
    gpu: 'RTX A5000',
    memory: '24 GB',
    state: 'offline',
    sentence: 'Offline since 14:02; it stopped answering after a driver update.',
    action: 'How to bring it back',
    warm: [],
    share: {},
    runsToday: 0,
  },
]

export const pendingMachine = {
  name: "Jules's PC",
  gpu: 'RTX 3060',
  memory: '12 GB',
  requested: '9 min ago',
}

export type Mode = 'Image' | 'Edit' | 'SVG' | 'Sound' | 'Music' | '3D'

export type ModeAvailability = { readonly mode: Mode; readonly available: boolean; readonly why?: string }

export const modes: ReadonlyArray<ModeAvailability> = [
  { mode: 'Image', available: true },
  { mode: 'Edit', available: true },
  { mode: 'SVG', available: true },
  { mode: 'Sound', available: true },
  { mode: 'Music', available: false, why: 'Add a Suno key to make music' },
  { mode: '3D', available: false, why: 'Enable a mesh model to make 3D' },
]

export type ModelEntry = {
  readonly name: string
  readonly where: 'local' | 'hosted'
  readonly provider?: string
  readonly price: string
  readonly speed: string
  readonly note: string
  readonly isDefault?: boolean
  readonly needs?: string
}

export type RoleEntry = { readonly role: string; readonly purpose: string; readonly models: ReadonlyArray<ModelEntry> }

export const roles: ReadonlyArray<RoleEntry> = [
  {
    role: 'Make a picture',
    purpose: 'Image mode, from a prompt',
    models: [
      { name: 'FLUX.2 klein 4B', where: 'local', price: 'Free', speed: '~20 s warm', note: 'Best all-rounder on the team', isDefault: true, needs: '8 GB' },
      { name: 'Z-Image Turbo', where: 'local', price: 'Free', speed: '~9 s warm', note: 'Fast drafts, weaker text', needs: '8 GB' },
      { name: 'Qwen-Image 2512', where: 'local', price: 'Free', speed: '~70 s warm', note: 'Best lettering', needs: '16 GB' },
      { name: 'Krea 2 Turbo', where: 'local', price: 'Free', speed: '~25 s warm', note: 'Painterly', needs: '12 GB' },
      { name: 'FLUX.2 pro', where: 'hosted', provider: 'BFL', price: '$0.03', speed: '~8 s', note: 'When the team GPUs are busy' },
      { name: 'Imagen 4', where: 'hosted', provider: 'Google', price: '$0.04', speed: '~6 s', note: 'Photographic' },
    ],
  },
  {
    role: 'Change a part',
    purpose: 'Edit mode, a shape and a verb like "make", "turn", "add"',
    models: [
      { name: 'Qwen-Image-Edit 2511 Lightning', where: 'local', price: 'Free', speed: '~12 s warm', note: 'Default for change', isDefault: true, needs: '16 GB' },
      { name: 'SDXL Inpaint', where: 'local', price: 'Free', speed: '~10 s warm', note: 'Older, smaller', needs: '8 GB' },
    ],
  },
  {
    role: 'Remove a part',
    purpose: 'Edit mode, a shape and "remove" or "erase"',
    models: [
      { name: 'LaMa', where: 'local', price: 'Free', speed: '~3 s warm', note: 'Clean fills on flat art', isDefault: true, needs: '4 GB' },
      { name: 'FLUX.2 klein 4B removal', where: 'local', price: 'Free', speed: '~18 s warm', note: 'Better on photos', needs: '8 GB' },
    ],
  },
  {
    role: 'Trace to SVG',
    purpose: 'SVG mode, from a picture',
    models: [{ name: 'Unlimited SVG', where: 'local', price: 'Free', speed: '~30 s', note: 'Flat art traces best', isDefault: true, needs: 'CPU' }],
  },
  {
    role: 'Make a sound',
    purpose: 'Sound mode, from a prompt',
    models: [
      { name: 'Stable Audio 3 small', where: 'local', price: 'Free', speed: '~15 s warm', note: 'Short effects', isDefault: true, needs: '8 GB' },
      { name: 'ElevenLabs SFX', where: 'hosted', provider: 'ElevenLabs', price: '$0.08', speed: '~5 s', note: 'Longer, cleaner tails' },
    ],
  },
]

export type RunState = 'waiting' | 'running' | 'landed' | 'done' | 'failed' | 'refused'

export type Run = {
  readonly id: string
  readonly what: string
  readonly mode: Mode
  readonly who: PersonId
  readonly viaAgent?: string
  readonly model: string
  readonly machine: string
  readonly state: RunState
  readonly detail: string
  readonly when: string
  readonly cost: string
  readonly art?: string
  readonly reason?: string
  readonly recovery?: string
  readonly unseen?: boolean
  readonly batch?: { readonly done: number; readonly running: number; readonly waiting: number; readonly total: number }
}

export const runs: ReadonlyArray<Run> = [
  { id: 'r1', what: 'Sailboat at dusk, for a 12-difference set', mode: 'Image', who: 'webber', model: 'Qwen-Image 2512', machine: "Sam's tower", state: 'failed', detail: 'Out of memory', when: '4 min ago', cost: 'Free', reason: "Qwen-Image 2512 needs 16 GB; Sam's tower has 10 GB.", recovery: "Run again on Webber's desktop", unseen: true },
  { id: 'r2', what: 'Remove the pencil from the scorecard', mode: 'Edit', who: 'webber', model: 'LaMa', machine: "Sam's tower", state: 'landed', detail: 'Landed', when: '2 min ago', cost: 'Free', art: 'yacht', unseen: true },
  { id: 'r3', what: 'Lighthouse on a stormy cliff, flat vector', mode: 'Image', who: 'sam', model: 'FLUX.2 klein 4B', machine: "Webber's desktop", state: 'running', detail: '0:14 of ~0:20', when: 'now', cost: 'Free' },
  { id: 'r4', what: 'Toy shop: 24 pictures for Find the Differences', mode: 'Image', who: 'webber', viaAgent: 'minis-cli', model: 'FLUX.2 klein 4B', machine: '2 machines', state: 'running', detail: '18 of 24 done', when: 'since 13:40', cost: 'Free', batch: { done: 18, running: 2, waiting: 4, total: 24 } },
  { id: 'r5', what: 'Dice clatter on a wooden table', mode: 'Sound', who: 'jules', model: 'Stable Audio 3 small', machine: 'Next free GPU', state: 'waiting', detail: '2nd in line · ~1 min', when: 'queued 30 s ago', cost: 'Free' },
  { id: 'r6', what: 'Klaverjassen cover, emerald felt', mode: 'Image', who: 'noor', model: 'FLUX.2 pro', machine: 'BFL', state: 'done', detail: 'Done in 7 s', when: '11 min ago', cost: '$0.03', art: 'klaverjassen' },
  { id: 'r7', what: 'Eight poker chip stacks, top view ×8', mode: 'Image', who: 'noor', model: 'FLUX.2 pro', machine: 'BFL', state: 'refused', detail: 'Over the BFL cap', when: '12 min ago', cost: '$0.24', reason: 'BFL has $1.30 left of its $50 monthly cap; this needs $0.24 × 8.', recovery: 'Run on the team GPUs instead' },
  { id: 'r8', what: 'Tiny dinosaur tower, isometric', mode: 'Image', who: 'sam', model: 'Krea 2 Turbo', machine: "Webber's desktop", state: 'done', detail: 'Done in 26 s', when: '25 min ago', cost: 'Free', art: 'dinoTd' },
  { id: 'r9', what: 'Chess board, trace to SVG', mode: 'SVG', who: 'jules', model: 'Unlimited SVG', machine: "Sam's tower", state: 'done', detail: 'Done in 31 s', when: '40 min ago', cost: 'Free', art: 'chess' },
]

export type Asset = {
  readonly id: string
  readonly accession: string
  readonly title: string
  readonly art: string
  readonly kind: 'Picture' | 'Edit' | 'SVG' | 'Sound'
  readonly who: PersonId
  readonly model: string
  readonly machine: string
  readonly made: string
  readonly size: string
  readonly status: 'Accepted' | 'Waiting' | 'Rejected' | 'Draft'
  readonly project: 'Minis' | 'None'
  readonly versions: number
  readonly favourite?: boolean
  readonly delivered?: string
}

const assetSeed: ReadonlyArray<[string, string, Asset['kind'], PersonId, string, string, Asset['status'], number, boolean?, string?]> = [
  ['yacht', 'Yacht scorecard on felt, pencil removed', 'Edit', 'webber', 'LaMa', "Sam's tower", 'Waiting', 3, true],
  ['klaverjassen', 'Klaverjassen cover, emerald felt', 'Picture', 'noor', 'FLUX.2 pro', 'BFL', 'Accepted', 4, true, 'Minis · Card games'],
  ['dinoTd', 'Tiny dinosaur tower, isometric', 'Picture', 'sam', 'Krea 2 Turbo', "Webber's desktop", 'Waiting', 2],
  ['chess', 'Chess board, traced', 'SVG', 'jules', 'Unlimited SVG', "Sam's tower", 'Accepted', 1, false, 'Minis · Chess'],
  ['findTheDifferences', 'Toy shop, picture 7', 'Picture', 'webber', 'FLUX.2 klein 4B', "Webber's desktop", 'Waiting', 1],
  ['gameOfElements', 'Four elements, emblem set', 'Picture', 'sam', 'FLUX.2 klein 4B', "Sam's tower", 'Accepted', 6, true, 'Minis · Game of Elements'],
  ['bonaken', 'Bonaken table, warm lamp light', 'Picture', 'webber', 'Qwen-Image 2512', "Webber's desktop", 'Accepted', 3, false, 'Minis · Bonaken'],
  ['capitalism', 'Board of streets, top down', 'Picture', 'noor', 'Z-Image Turbo', "Noor's laptop", 'Rejected', 2],
  ['glimpse', 'Glimpse: colour grid puzzle', 'Picture', 'jules', 'FLUX.2 klein 4B', "Webber's desktop", 'Waiting', 1],
  ['brix', 'Brick wall, bright tiles', 'Picture', 'sam', 'Z-Image Turbo', "Sam's tower", 'Draft', 5],
  ['poker', 'Poker table, green baize', 'Picture', 'noor', 'Imagen 4', 'Google', 'Accepted', 2, false, 'Minis · Poker'],
  ['checkers', 'Checkers board, worn wood', 'Picture', 'webber', 'FLUX.2 klein 4B', "Webber's desktop", 'Draft', 1],
  ['abalone', 'Marbles on a hex board', 'Picture', 'jules', 'Krea 2 Turbo', "Sam's tower", 'Waiting', 2],
  ['fruitSweeper', 'Fruit crate, sweeper grid', 'Picture', 'sam', 'FLUX.2 klein 4B', "Webber's desktop", 'Accepted', 3, true, 'Minis · Fruit Sweeper'],
  ['hexagon', 'Hexagon tiles, pastel', 'Picture', 'noor', 'Z-Image Turbo', "Noor's laptop", 'Draft', 1],
  ['letterSwap', 'Letter tiles on felt', 'Picture', 'webber', 'Qwen-Image 2512', "Webber's desktop", 'Accepted', 2, false, 'Minis · Letter Swap'],
  ['quickFireQuiz', 'Quiz stage, spotlights', 'Picture', 'jules', 'FLUX.2 pro', 'BFL', 'Waiting', 1],
  ['tenThousand', 'Dice cup and six dice', 'Picture', 'sam', 'FLUX.2 klein 4B', "Sam's tower", 'Accepted', 2],
  ['trivia', 'Trivia cards fanned', 'Picture', 'noor', 'FLUX.2 klein 4B', "Webber's desktop", 'Draft', 1],
  ['dudo', 'Dudo cups on a tavern table', 'Picture', 'webber', 'Krea 2 Turbo', "Webber's desktop", 'Waiting', 4],
  ['doodleGames', 'Doodle pad, crayons', 'Picture', 'jules', 'Z-Image Turbo', "Sam's tower", 'Rejected', 1],
  ['wordGames', 'Word tiles, morning light', 'Picture', 'sam', 'FLUX.2 klein 4B', "Webber's desktop", 'Draft', 2],
]

export const assets: ReadonlyArray<Asset> = assetSeed.map(([art, title, kind, who, model, machine, status, versions, favourite, delivered], index) => ({
  id: `a${index + 1}`,
  accession: `2026.${String(412 - index).padStart(4, '0')}`,
  title,
  art,
  kind,
  who,
  model,
  machine,
  made: index < 3 ? 'Today' : index < 9 ? 'Yesterday' : `${Math.floor(index / 3)} days ago`,
  size: kind === 'SVG' ? 'Vector, 42 KB' : '1024 × 768',
  status,
  project: delivered ? 'Minis' : 'None',
  versions,
  favourite,
  delivered,
}))

export const threads = [
  { id: 't1', title: 'Klaverjassen cover, emerald felt', art: 'klaverjassen', version: 4, of: 4, when: '11 min ago', mode: 'Image' as Mode },
  { id: 't2', title: 'Yacht scorecard on felt', art: 'yacht', version: 3, of: 3, when: '2 min ago', mode: 'Edit' as Mode },
  { id: 't3', title: 'Bonaken table, warm lamp', art: 'bonaken', version: 3, of: 5, when: 'yesterday', mode: 'Image' as Mode },
]

export const reviewQueues = [
  { id: 'pictures', name: 'Pictures', waiting: 12, from: 'Toy shop batch and 4 others' },
  { id: 'sounds', name: 'Sounds', waiting: 3, from: 'Dice clatter and 2 others' },
  { id: 'minis-differences', name: 'Minis · Differences', waiting: 7, from: 'Find the Differences sets', app: true },
]

export const reviewWaitingTotal = reviewQueues.reduce((total, queue) => total + queue.waiting, 0)

export const approvals = [
  { id: 'p1', what: "Jules's PC wants to join", detail: 'RTX 3060 · 12 GB · asked 9 min ago', action: 'Review' },
  { id: 'p2', what: 'An agent asks to sign in for Noor', detail: 'codex on noor-mbp · 3 min ago', action: 'Review' },
]

export const spend = [
  { provider: 'BFL', used: 48.7, cap: 50, state: 'near' as const },
  { provider: 'Google', used: 6.2, cap: 30, state: 'ok' as const },
  { provider: 'ElevenLabs', used: 2.08, cap: 10, state: 'ok' as const },
  { provider: 'Replicate', used: 0, cap: 20, state: 'ok' as const },
  { provider: 'Suno', used: 0, cap: 0, state: 'unset' as const },
]

export const agents = [
  { name: 'minis-cli', forWhom: 'webber' as PersonId, where: 'weaver', lastUsed: 'now', scopes: 'Make, Review' },
  { name: 'claude-code', forWhom: 'sam' as PersonId, where: 'sam-xps', lastUsed: '2 days ago', scopes: 'Make' },
]

export const apps = [
  {
    name: 'Minis',
    status: 'Connected',
    entries: ['Differences', 'Pictures', 'Drawings', 'Puzzles', 'Game settings'],
    destination: 'Minis · game assets',
    delivered: 41,
  },
]

export const queueSummary = { running: 3, waiting: 5, waitForNew: '~1 min' }

export const kindCounts = { Picture: 18, Edit: 1, SVG: 1, Sound: 2 }
