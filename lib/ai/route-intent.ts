// Which lane does a question belong in?
//
// SimScript builds SCENES. It cannot express a derivation, and that single
// mismatch was the whole problem: asked to "derive Gauss's law", the model
// still had to answer in create() calls, so it invented create("shape") and
// decNumber.toString(2) and derived nothing. Measured on the course's own
// 100-question set (public/100_Questions_All_Subjects.md): 44 derivations,
// 37 numericals, 19 short notes — most questions are not simulations at all.
//
// So route first, generate second:
//
//   "bouncing ball"          -> simulate  : SimScript, runs on the canvas
//   "derive Gauss's law"     -> explain   : Markdown + LaTeX, lands as notes
//   "RLC response, plot it"  -> both      : explanation AND a scene
//
// This is a pure function on the prompt text — no model call, no latency. A
// classifier round would cost more than the generation it is routing.

export type Intent = 'simulate' | 'explain' | 'both' | 'edit'

/** Changing something that already exists, rather than building something
 *  new. The verbs alone are not enough — "add a graph" is a build on an empty
 *  board and an edit when a mass is selected — so classifyIntent only returns
 *  'edit' when the caller says a page/selection is attached. That keeps this
 *  conservative: with no context, nothing routes to edit and every existing
 *  behaviour is unchanged. */
const EDIT_RE = new RegExp(
  '\\b(?:' + [
    // direct mutation verbs
    'change|edit|modify|update|adjust|tweak|fix|correct|replace|rename',
    'move|shift|align|resize|rotate|scale|reposition|centre|center',
    'delete|remove|get rid of|clear',
    'recolou?r|colou?r it|make it|set the|set its|increase|decrease|reduce|double|halve',
    // "make the mass heavier", "make both springs longer": the thing is here, one of its qualities is to change.
    'make (?:the|its|my|both|all|this|that|these|those)\\b[^.;!?]*\\b(?:heavier|lighter|bigger|smaller|larger|longer|shorter|faster|slower|taller|wider|thinner|thicker|stronger|weaker|higher|lower|stiffer|softer|brighter|darker|red|blue|green|yellow|orange|purple|black|white|gr[ae]y)',
    // Writing INTO something that already exists. This is the case the verb
    // list missed: "write the definition of IRR in this textbox" is not a
    // request for a new note, it is a request to fill the one selected — and
    // it routed to simulate, which created a second note beside it.
    // …into something on the PAGE: "write a short note on the photoelectric effect" names a topic, not a place.
    '(?:write|put|add|insert|type|fill|enter|paste)\\b[^.]*\\b(?:in|into|inside|on|to)\\b\\s+(?:this|that|it|here|the (?:page|slide|note|text ?box|box|label|card|table|graph|board|selected))\\b',
    'set\\s+\\w+(?:\\s+\\w+){0,3}\\s+(?:to|at|as|=)\\s',
    '\\bfill (?:this|that|it|them)\\b|\\bfill in\\b',
    // referring to what is already there. The noun list was too short: a
    // user says textbox/box/label/card for the same thing the code calls a
    // note or a text object.
    'this (?:page|slide|note|object|one|text ?box|box|text|label|card|component|shape|table|graph|chart)',
    // Variables, page-wide or scoped to one system box ("moon gravity in the
    // left box"). Qualified so a bare "explain gravity" stays an explanation.
    '\\b(?:add|create|new|define|delete|remove|rename)\\b[^;!?]*\\bvariables?\\b',
    '\\b(?:system|box|region)\\b[^;!?]*\\b(?:gravity|drag|air resistance|variables?|time ?scale|slow[- ]?motion)\\b',
    '\\b(?:gravity|drag|air resistance|variables?|time ?scale)\\b[^;!?]*\\b(?:in|inside|of|for|on)\\b[^;!?]*\\b(?:system|box|region)\\b',
    '\\bthese\\b|\\bthe selected\\b|\\bselection\\b|\\bselected (?:one|object|item)s?\\b',
  ].join('|') + ')',
  'i'
)

/** Writing/authoring verbs. Alone these are ambiguous — "write a note about
 *  X" on an empty board is a build — but with something SELECTED the user is
 *  almost always talking about the thing they just clicked. */
const AUTHOR_RE =
  /\b(?:write|rewrite|summari[sz]e|describe|explain|define|label|title|caption|list|answer|complete|expand|shorten|translate|reword|rephrase)\b/i

/**
 * Does this ask to change what is already on the page?
 *
 * `selected` is the strong signal. A user who has clicked an object and then
 * types an instruction means THAT object: "write the definition of IRR in
 * this textbox" created a second note beside the selected one until the
 * selection was allowed to carry this weight. With nothing selected the
 * decision falls back to explicit edit vocabulary, so an empty board still
 * routes builds to SimScript.
 */
/** Builds a SCENE — a connected simulation, circuit or mechanism.
 *
 *  These must never route to the edit lane. Its op vocabulary can add a
 *  spring and a mass but cannot join them, so "simulate a pendulum on this
 *  page" produced loose parts instead of something that swings. SimScript
 *  expresses the wiring, so a scene request belongs there even when a page is
 *  attached — page-awareness comes from the digest and deterministic
 *  placement, not from changing lanes. */
const SCENE_RE =
  /\b(?:simulate|simulation|circuit|pendulum|oscillat|spring[- ]mass|projectile|rectifier|amplifier|filter|motor|transformer|counter|flip-?flop|inclined plane|free fall|collision)\b/i

/** Explicitly about things that are already here. When one of these is
 *  present the user is describing the CURRENT contents, so a scene word later
 *  in the sentence is a goal ("...to make a proper simulation"), not a
 *  request to build a second one.
 *
 *  Measured failure this fixes: "can you edit their positions to make proper
 *  simulation as these are weird" matched SCENE_RE on "simulation" and was
 *  pulled out of the edit lane, so it re-created the entire page — a
 *  duplicate pendulum, ground, graph and system box — instead of moving the
 *  three objects the user had selected. */
const REFERS_TO_EXISTING_RE =
  /\b(?:their|these|those|them|this one|it)\b|\bthe selected\b|\bselection\b|\balready\b|\bcurrent\b/i

/** Something said before the request itself: "ok, can you please …". */
const LEAD_IN = String.raw`^\s*(?:(?:ok(?:ay)?|so|and|but|now|then|also|hey|hi|please|pls|sir|just|(?:can|could|would|will) you|i want you to|i need you to|help me(?: to)?|tell me|let me know)[\s,]+)*`

/** Asks for an ANSWER: a question, or a coursework problem stated in full ("A 2 kg block is pushed … find its acceleration").
 *  Words like "change", "increase", "current" and "this graph" are what such questions are ABOUT. Matching them anywhere sent
 *  "how does pressure change with temperature?" to the edit lane, which offered to alter the student's page. */
const ASKS_RE = new RegExp(
  LEAD_IN + String.raw`(?:what|what's|whats|why|how(?!\s+about)|when|where|which|who|whose|is|are|was|were|does|do|did|has|have|should|explain|describe|calculate|compute|find|determine|evaluate|estimate|solve|derive|prove|define|state|show that|compare|discuss|differentiate|distinguish|check|verify)\b`,
  'i'
)
const PROBLEM_RE = /^\s*(?:an?|the|one|two|three|four|five|if|when|given|consider|suppose|assume|for|in)\b[\s\S]*\b(?:find|calculate|determine|compute|evaluate|what|how|derive|obtain)\b/i
export const asksForAnswer = (p: string): boolean => ASKS_RE.test(p) || PROBLEM_RE.test(p)

/** …unless it goes on to order a change ("why are they so close? move them apart"), or says where to write the answer. */
const THEN_CHANGE_RE = /[.,;?!]\s*(?:please\s+|then\s+|and\s+|so\s+)*(?:change|fix|correct|replace|rename|move|align|resize|rotate|delete|remove|set|increase|decrease|make (?:it|them|the))\b/i
const WRITE_INTO_RE = /\b(?:write|put|insert|type|fill|enter|paste)\b[^.]*\b(?:in|into|inside|on|to)\b\s+(?:this|that|it|here|the (?:page|slide|note|text ?box|box|label|card|table|graph|board|selected))\b|\bfill (?:this|that|it|them|in)\b/i

export function wantsEdit(prompt: string, hasContext: boolean, selected = false): boolean {
  if (!hasContext) return false
  if (asksForAnswer(prompt) && !THEN_CHANGE_RE.test(prompt) && !WRITE_INTO_RE.test(prompt) && !(selected && AUTHOR_RE.test(prompt))) return false

  const editish = EDIT_RE.test(prompt)
  // A scene word only wins when the prompt is NOT plainly about existing
  // objects. "Simulate a pendulum" builds; "fix their positions to make a
  // proper simulation" edits what is already there.
  if (SCENE_RE.test(prompt) && !(editish && REFERS_TO_EXISTING_RE.test(prompt)) && !selectedEditish(prompt, selected)) {
    return false
  }
  if (editish) return true
  return selected && AUTHOR_RE.test(prompt)
}

/** With objects selected, a repair verb means "repair THESE" — a user does
 *  not select three things and then ask for a fourth scene. */
const REPAIR_RE = /\b(?:fix|repair|correct|sort out|clean up|tidy|rearrange|arrange|align|reposition|adjust|make (?:it|this|these|them) (?:a )?proper)\b/i
const selectedEditish = (prompt: string, selected: boolean) => selected && REPAIR_RE.test(prompt)

/** Asks for worked mathematics: a derivation, a proof, a calculation. */
const EXPLAIN_RE = new RegExp(
  [
    // derivation / proof verbs
    'derive|derivation|prove|proof|show that|obtain the expression|starting from',
    // calculation verbs
    'calculate|compute|determine|find|evaluate|convert|simplify|verify|solve',
    // exposition verbs
    'explain|describe|state and|differentiate between|compare|distinguish',
    'define|discuss|what is|why does|how does',
  ].join('|'),
  'i'
)

/** Names something that can actually be built and run on the canvas. */
const SIMULATE_RE = new RegExp(
  // From the start of a word: "investigate" is not a gate, nor "research" a search.
  '\\b(?:' + [
    // mechanics
    'pendulum|oscillat|spring|projectile|collision|bounce|bouncing|falling|free fall',
    'inclined plane|friction|damped|mass on|block|pulley|rotat',
    // circuits & electronics
    'circuit|resistor|capacitor|inductor|rlc|r-l-c|voltage divider|rectifier',
    'transistor|bjt|mosfet|diode|op-?amp|amplifier|filter|oscillator',
    // digital
    'gate|flip-?flop|counter|multiplexer|decoder|adder|register|latch|truth table',
    // machines, optics, fields
    'motor|transformer|generator|lens|mirror|diffraction|interference|grating',
    'magnetic field|electric field|charge moving|wave',
    // data structures & algorithms -> the DSA Lab runs the C++ and animates it.
    // Without this clause every one of these routed to explain and the lab was
    // unreachable: even "open a DSA lab with merge sort" came back as prose.
    '\\w*sort|sorting|search|binary tree|\\bbst\\b|\\bheap\\b|linked list|\\bstack\\b|\\bqueue\\b',
    'traversal|traverse|\\bbfs\\b|\\bdfs\\b|breadth-?first|depth-?first|dijkstra|shortest path',
    'recursion|recursive|backtrack|memoi[sz]|dynamic programming|\\bdsa\\b|data structure',
    'algorithm|hash ?map|hash ?table|unordered_map|\\bmap\\b|\\bdeque\\b|priority ?queue',
    'array|vector|pointer|struct|c\\+\\+|cpp',
    // engineering economics -> the cashflow card draws the timeline AND
    // computes PW/FW/AW/IRR/BC live, so these are buildable, not just prose.
    'cash ?flow|\\bnpv\\b|\\birr\\b|\\bmarr\\b|present worth|future worth|annual worth',
    'payback period|salvage|annuit|depreciat|benefit.{0,5}cost|capital recovery',
    'engineering econom|rate of return|time value of money|compound interest',
    // computer-science topics -> the Step Lab runs and draws the algorithm.
    'schedul|round robin|\\bfcfs\\b|\\bsjf\\b|page replacement|paging|thrashing|deadlock|banker|disk scheduling|\\bcache\\b|pipeline|hazard',
    '8085|8086|microprocessor|assembly|booth|ieee ?754|floating point|two.s complement|karnaugh|k-?map|quine',
    '\\btcp\\b|congestion|sliding window|go-back|selective repeat|subnet|\\bvlsm\\b|\\bcidr\\b|routing|distance vector|link state|\\bcrc\\b|hamming|line cod|manchester|modulation|\\bpcm\\b|fourier',
    '\\bdfa\\b|\\bnfa\\b|automat|turing|pushdown|context.free|grammar|parse tree|huffman|\\bavl\\b|b-?tree|hashing|topological|spanning tree|prim\\b|kruskal',
    'a\\*|minimax|alpha.?beta|perceptron|k-?means|neural network|backprop|genetic algorithm|fuzzy|gradient descent|bayes|regression',
    'bresenham|\\bdda\\b|clipping|b[eé]zier|rasteri|projection|phong|shading|normal form|functional dependenc|serializab|relational algebra',
    'monte carlo|queue simulation|m/m/1|markov|random number|bisection|newton.raphson|simpson|runge|euler method|central limit|confidence interval',
    'block diagram|sequence diagram|\\buml\\b|feedback loop|transfer function|\\bpid\\b|state machine|flowchart',
    // explicit asks
    'simulate|simulation|animate|plot|graph|draw|build|show me',
  ].join('|') + ')',
  'i'
)

/** Verbs that only ever mean "put a scene on the canvas". When one of these
 *  leads the prompt there is nothing to explain — the user is asking for an
 *  object, not an answer.
 *
 *  `design` is deliberately absent. In a course context "Design a mod-6
 *  counter and draw its timing diagram" is an exam question, not a build
 *  order: routing it to simulate-only silently dropped the state table and
 *  timing diagram that carry most of the marks. */
const BUILD_ONLY_RE = /^\s*(?:simulate|animate|build|create|make|add|place|put)\b/i

/** Asks for a slide deck. A deck is WRITTEN output: its content is prose the
 *  explain lane produces, so this must beat BUILD_ONLY_RE even though every
 *  natural phrasing opens with a build verb ("make me slides on...").
 *
 *  Measured failure this fixes: "make me slides on different states of matter
 *  and their related graphs" matched BUILD_ONLY_RE on "make", routed to
 *  simulate-only, and came back as three blocks joined by springs — with an
 *  empty deck, because slide-building consumes the explain lane's blocks and
 *  that lane never ran.
 *
 *  `slide` alone is not enough: a block SLIDING down an incline is mechanics,
 *  so the noun is matched only in its deck sense (plural, or next to a deck
 *  word), never as the verb. */
const SLIDES_RE =
  /\bslides\b|\bslide deck\b|\bdeck\b|\bpresentation\b|\bpowerpoint\b|\bppt\b|\bpptx\b/i

/**
 * Does this prompt ask for a presentation?
 *
 * Separate from the lane router because it answers a different question:
 * `classifyIntent` decides how to GENERATE, this decides what to DO with the
 * result. A deck still needs the explain lane's prose behind it, so the two
 * compose rather than compete.
 */
export function wantsSlides(prompt: string): boolean {
  return SLIDES_RE.test(prompt)
}

/** Written deliverables that open with a build verb. "Make me notes on X" and
 *  "make me slides on X" are requests for prose, not for canvas objects —
 *  the same trap BUILD_ONLY_RE fell into, one noun wider. */
const WRITTEN_DELIVERABLE_RE = /\bnotes?\b|\bsummary\b|\bsummarise\b|\bsummarize\b|\breport\b|\bessay\b/i

/** Made of words whichever verb asks for it: "create a quiz", "make 5 MCQs", "make a table comparing …", "create a study plan". */
const WORDS_ONLY_RE = /\b(?:quiz(?:zes)?|mcqs?|multiple.choice|(?:practice|exam|sample|viva|short|long|important) questions?|\d+ questions?|(?:study|revision|lesson) (?:plan|schedule)|time ?table|cheat ?sheet|poem|story|paragraph|essay|assignment|lab report|(?:table|chart|list) (?:comparing|of (?:the )?differences?|showing the differences?)|compar(?:e|ison)|differences?)\b/i

/** Deliverables that are written, not built. If a prompt asks for one of
 *  these it needs the explain lane no matter which verb opened it — a truth
 *  table, a state diagram or a K-map is an answer, not a canvas object. */
const WRITTEN_ARTEFACT_RE =
  /truth table|timing diagram|state (?:table|diagram|reduction)|excitation|transition table|k-?map|karnaugh|characteristic table|state machine|phasor diagram|power triangle|bode|waveform/i

/**
 * Route a prompt to a lane.
 *
 * Bias note: when a question both explains AND names simulatable hardware
 * ("derive the torque equation of a DC motor"), it routes to `both` — the
 * derivation is the answer and the motor is worth showing beside it. That is
 * the common shape of an exam question, so getting it wrong in the safe
 * direction (an extra scene) beats losing the derivation entirely.
 */
export function classifyIntent(prompt: string, hasContext = false, selected = false): Intent {
  const p = prompt.trim()
  // An edit beats every other lane: the user is pointing at something on
  // their page and asking for it to change, which neither a fresh scene nor a
  // derivation answers. Gated on context so this can never fire by accident.
  if (wantsEdit(p, hasContext, selected)) return 'edit'
  // A slide deck is written output, so it counts as a written artefact even
  // though "make me slides..." opens with a build verb. Same for "make me
  // notes/a summary on X" — but NOT "add a note" (a canvas object), which is
  // why this needs the topic preposition rather than the noun alone.
  //
  // The preposition is load-bearing: "make me notes ON the states of matter"
  // asks for writing about a topic, while "add a note summarising the
  // experiment" asks for a note object on the canvas. Matching the bare noun
  // would swallow the second and break the simulate lane.
  const asksForWriting = WRITTEN_DELIVERABLE_RE.test(p) && /\b(?:on|about|for|covering)\b/i.test(p)
  const written = WRITTEN_ARTEFACT_RE.test(p) || wantsSlides(p) || asksForWriting || WORDS_ONLY_RE.test(p)
  if (BUILD_ONLY_RE.test(p) && !written) return 'simulate'

  const explains = EXPLAIN_RE.test(p) || written || asksForAnswer(p)
  // Asked ABOUT what is already here ("what does this graph show?"): the answer is words, not a second graph.
  const aboutHere = hasContext && asksForAnswer(p) && /\b(?:this|these|my|that)\s+(?:\w+\s+)?(?:graph|plot|circuit|simulation|diagram|scene|experiment|drawing|setup|wave|block|table)\b/i.test(p)
  const simulates = SIMULATE_RE.test(p) && !aboutHere && !WORDS_ONLY_RE.test(p)

  if (explains && simulates) return 'both'
  if (explains) return 'explain'
  if (simulates) return 'simulate'
  // Nothing matched: a bare noun phrase ("a pendulum", "Thevenin's theorem").
  // Explaining is the safer default — a wrong explanation is readable and
  // fixable, a wrong scene is silently dead.
  return 'explain'
}
