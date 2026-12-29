// Rule-based text helpers for research questions: recognising possible chemical names without a model,
// and choosing and ranking literature by the question's own words. Pure, so it is unit-tested.

// Words that are never a chemical name on their own.
const STOP = new Set(`a an the and or but nor so yet of in on at to for from by with without into onto over under about between
is are was were be been being am do does did done can could should would will may might must shall has have had having
how what why when where which who whom whose that this these those it its their there here than then also only very more most less
please tell explain describe give show list compare summarise summarize me us you your our my i we they
make makes made making manufacture manufactures manufactured manufacturing produce produces produced producing production
prepare prepares prepared preparing preparation synthesis synthesise synthesize synthesised synthesized synthesising synthesizing synthetic
route routes pathway pathways process processes step steps method methods procedure procedures reaction reactions mechanism mechanisms
industrial industrially industry commercial commercially laboratory lab scale large small pilot plant
condition conditions temperature temperatures pressure pressures time yield yields solvent solvents catalyst catalysts reagent reagents
property properties boiling melting point points density solubility soluble structure formula molecular weight mass pka logp
toxic toxicity hazard hazards hazardous safe safety risk risks used use uses using work works working typical typically common commonly
best better good main major key new old first second third final overall general chemistry chemical chemicals compound compounds
molecule molecules substance substances drug drugs medicine medicines material materials product products starting
green sustainable cheap cheapest cost costs price prices supplier suppliers uk us usa eu europe india china japan
high low room hot cold aqueous anhydrous pure purity grade currently today modern history historical`.split(/\s+/));

// Generic class words that only mean something next to another word ("acetic acid", "sodium chloride").
const NEVER_ALONE = new Set(`acid acids base bases salt salts oxide oxides chloride chlorides bromide iodide fluoride sulfate sulphate
nitrate carbonate hydroxide hydride ester esters ether ethers alcohol alcohols amine amines ketone aldehyde anhydride solution gas liquid
solid metal`.split(/\s+/));

const words = (text: string) => text.toLowerCase().replace(/[^a-z0-9,()\[\]'+\-\s]/g, " ").split(/\s+/)
  .map((t) => t.replace(/^[,'()\-]+|[,'\-]+$/g, "")).filter(Boolean);

/**
 * Possible chemical names and structures in a question, most specific first. These are only candidates:
 * the caller must confirm each against PubChem/RDKit before treating it as a compound.
 */
export function candidateEntities(question: string, max = 6): string[] {
  const out: string[] = [];
  const add = (c: string) => { if (c && !out.some((x) => x.toLowerCase() === c.toLowerCase())) out.push(c); };

  // Structures written in the question (SMILES), kept with their original capitals.
  for (const raw of question.split(/\s+/)) {
    const t = raw.replace(/^[("'“]+|[)"'”?.,;:!]+$/g, "");
    if (t.length >= 3 && /^[A-Za-z0-9@+\-\[\]()=#$\\/%.]+$/.test(t) && /[=#()\[\]]/.test(t) && /[CNOSPcnos]/.test(t)) { add(t); question = question.replace(raw, " "); }
  }

  // Runs of consecutive words that are not ordinary English or generic chemistry vocabulary.
  const runs: string[][] = [];
  let cur: string[] = [];
  for (const w of words(question)) {
    if (STOP.has(w) || w.length < 2 || /^\d+$/.test(w)) { if (cur.length) runs.push(cur); cur = []; } else cur.push(w);
  }
  if (cur.length) runs.push(cur);

  for (const run of runs) {
    // Longest names first ("sodium borohydride" before "sodium"), up to three words.
    for (let n = Math.min(3, run.length); n >= 1; n--) {
      for (let i = 0; i + n <= run.length; i++) {
        const gram = run.slice(i, i + n);
        if (n === 1 && (NEVER_ALONE.has(gram[0]) || gram[0].length < 3)) continue;
        add(gram.join(" "));
      }
    }
  }
  return out.slice(0, max);
}

const TOPIC_SYNONYMS: Array<[RegExp, string[]]> = [
  [/^(make|makes|made|making|manufactur\w*|produc\w*|prepar\w*|synthes\w*)$/, ["synthesis", "manufacture", "production", "preparation"]],
  [/^(industr\w*|commercial\w*)$/, ["industrial", "process"]],
  [/^(mechanism\w*)$/, ["mechanism"]],
  [/^(toxic\w*|hazard\w*|safe\w*)$/, ["toxicity", "safety"]],
];
const PLAIN_STOP = new Set(`a an the and or but of in on at to for from by with without is are was were be been do does did can could should would
will how what why when where which who that this these those it its under about than then also me us you your i we they please tell explain
describe give show list`.split(/\s+/));

/** The question's meaningful words, with common verbs mapped to the nouns papers use. Entity names are excluded. */
export function topicTerms(question: string, entities: string[] = []): string[] {
  const ent = new Set(entities.flatMap((e) => words(e)));
  const out: string[] = [];
  const add = (t: string) => { if (!out.includes(t)) out.push(t); };
  for (const w of words(question)) {
    if (PLAIN_STOP.has(w) || ent.has(w) || w.length < 3) continue;
    const syn = TOPIC_SYNONYMS.find(([re]) => re.test(w));
    if (syn) syn[1].forEach(add); else add(w);
  }
  return out.slice(0, 8);
}

const stem = (t: string) => t.toLowerCase().slice(0, Math.max(4, Math.min(6, t.length)));
const mentions = (content: string, term: string) => content.includes(stem(term));

/**
 * Orders retrieved text by how much of the question it covers, and drops text that does not mention
 * what was asked: with entities, a chunk must mention one; without, it must cover at least two topic
 * words (or the only one). Input order (the database's relevance order) breaks ties.
 */
export function rankChunks<T extends { content: string }>(rows: T[], entities: string[], terms: string[]): T[] {
  const need = entities.length ? 0 : Math.min(2, terms.length);
  return rows.map((row, i) => {
    const text = row.content.toLowerCase();
    const hasEntity = entities.some((e) => text.includes(e.toLowerCase()));
    const covered = terms.filter((t) => mentions(text, t)).length;
    return { row, i, hasEntity, covered };
  })
    .filter((x) => entities.length ? x.hasEntity : x.covered >= need && x.covered > 0)
    .sort((a, b) => b.covered - a.covered || a.i - b.i)
    .map((x) => x.row);
}
