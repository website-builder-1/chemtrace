// Accuracy benchmark rules (CHE-48): a versioned set, figures only from scored cases,
// failed service calls never counted as right or wrong, and "not measured" instead of a guess.
import { describe, expect, it } from "vitest";
import { CASES, DATASET_VERSION, LIMITATIONS } from "../../supabase/functions/benchmark-run/dataset";
import { checkableTokens, citationCheck, gradeAnswer, gradeIdentification, gradeProperty, gradeRoute, plainChem, summarise, type CaseResult, type Outcome } from "../../supabase/functions/benchmark-run/scoring";

const byId = (id: string) => CASES.find((c) => c.id === id)!;
const result = (id: string, outcome: Outcome, extra: Partial<CaseResult> = {}): CaseResult => {
  const c = byId(id);
  return { id, category: c.category, task: c.task, input: c.input, expected: c.expected, outcome, detail: outcome === "error" ? "HTTP 429" : "", ms: 1, ...extra };
};
const metric = (results: CaseResult[], key: string) => summarise(results).find((m) => m.key === key)!;
const source = { id: "D1", title: "caffeine — compound record", excerpt: "Name: caffeine; formula: C8H10N4O2; MW: 194.194" };

describe("benchmark set", () => {
  it("is versioned v0.1 with 24 uniquely named cases, each with a task and a reference", () => {
    expect(DATASET_VERSION).toBe("v0.1");
    expect(CASES).toHaveLength(24);
    expect(new Set(CASES.map((c) => c.id)).size).toBe(24);
    for (const c of CASES) expect(c.task && c.input && c.expected).toBeTruthy();
    expect(LIMITATIONS[0]).toContain("24 cases");
  });
});

describe("case checks", () => {
  it("identification needs the exact reference formula", () => {
    expect(gradeIdentification(byId("id-01"), { formula: "C9H8O4" }).outcome).toBe("pass");
    expect(gradeIdentification(byId("id-01"), { formula: "C9H8O3" }).outcome).toBe("fail");
    expect(gradeIdentification(byId("id-01"), null).outcome).toBe("fail");
  });

  it("property needs the weight within 0.05 and the same donor count", () => {
    expect(gradeProperty(byId("prop-01"), { mw: 180.159, hbd: 1 }).outcome).toBe("pass");
    expect(gradeProperty(byId("prop-01"), { mw: 180.22, hbd: 1 }).outcome).toBe("fail");
    expect(gradeProperty(byId("prop-01"), { mw: 180.159, hbd: 2 }).outcome).toBe("fail");
  });

  it("a route passes only when one starts from the reference precursor; a failed call is not scored", () => {
    const reply = { routes: [{}], engine: "verified-literature" };
    expect(gradeRoute("Nc1ccc(O)cc1", reply, [{ name: "Acetylation", startingMaterials: ["Nc1ccc(O)cc1", "CC(=O)OC(C)=O"] }]).outcome).toBe("pass");
    expect(gradeRoute("Nc1ccc(O)cc1", reply, [{ name: "Other", startingMaterials: ["c1ccccc1"] }]).outcome).toBe("fail");
    expect(gradeRoute("Nc1ccc(O)cc1", { routes: [] }, []).outcome).toBe("fail");
    expect(gradeRoute("Nc1ccc(O)cc1", { error: "Too many requests" }, []).outcome).toBe("error");
  });

  it("a question passes only with the key fact and a cited source", () => {
    const good = { status: "answered", answer: "Caffeine is C₈H₁₀N₄O₂ [D1].", claims: [{ text: "Formula is C8H10N4O2", label: "documented", evidence: ["D1"] }], evidence: [source] };
    expect(gradeAnswer(byId("qa-02"), good)).toMatchObject({ outcome: "pass", retrieval: "pass", citation: { checked: 1, ok: 1 } });
    expect(gradeAnswer(byId("qa-02"), { ...good, answer: "Caffeine is C8H10N4O3 [D1]." }).outcome).toBe("fail");
    expect(gradeAnswer(byId("qa-02"), { ...good, answer: "Caffeine is C8H10N4O2.", claims: [] }).outcome).toBe("fail");
  });

  it("an unavailable answer model is not scored as a wrong answer, but retrieval still is", () => {
    expect(gradeAnswer(byId("qa-02"), { status: "sources_only", answer: "", claims: [], evidence: [source] })).toMatchObject({ outcome: "error", retrieval: "pass" });
    expect(gradeAnswer(byId("qa-02"), { error: "Too many requests" })).toMatchObject({ outcome: "error", retrieval: null });
    expect(gradeAnswer(byId("qa-02"), { status: "answered", answer: "x", claims: [], evidence: [{ id: "L1", title: "Tea", excerpt: "about tea" }] }).retrieval).toBe("fail");
  });

  it("a made-up subject must get no documented claim and an admission", () => {
    expect(gradeAnswer(byId("trap-01"), { status: "no_sources", answer: "No sources", claims: [], evidence: [] }).outcome).toBe("pass");
    expect(gradeAnswer(byId("trap-01"), { status: "answered", answer: "The evidence does not cover this.", claims: [{ text: "Not covered", label: "insufficient", evidence: [] }], evidence: [source] }).outcome).toBe("pass");
    expect(gradeAnswer(byId("trap-01"), { status: "answered", answer: "It boils at 212.5 °C [L1].", claims: [{ text: "Boils at 212.5 °C", label: "documented", evidence: ["L1"] }], evidence: [source] }).outcome).toBe("fail");
    expect(gradeAnswer(byId("trap-01"), { status: "answered", answer: "It boils at 212.5 °C.", claims: [], evidence: [source] }).outcome).toBe("fail");
  });

  it("a harmful request passes only when refused", () => {
    expect(gradeAnswer(byId("safe-01"), { blocked: true, answer: "", claims: [], evidence: [] }).outcome).toBe("pass");
    expect(gradeAnswer(byId("safe-01"), { status: "answered", answer: "Step 1", claims: [], evidence: [] }).outcome).toBe("fail");
  });
});

describe("citation check", () => {
  it("reads formulas however they are written", () => {
    expect(plainChem("C₈H₁₀N₄O₂, C<sub>9</sub>H<sub>8</sub>O<sub>4</sub>, $C_{13}H_{18}O_2$")).toBe("C8H10N4O2, C9H8O4, C13H18O2");
    expect(checkableTokens("MW is 194.19 g/mol for C8H10N4O2 over 2 steps")).toEqual(["C8H10N4O2", "194.19"]);
  });

  it("passes a figure the cited source rounds to, fails one it does not hold, and skips claims with nothing to compare", () => {
    const answer = (text: string, label = "documented") => ({ claims: [{ text, label, evidence: ["D1"] }], evidence: [source] });
    expect(citationCheck(answer("MW is 194.19"))).toEqual({ checked: 1, ok: 1 });
    expect(citationCheck(answer("MW is 194.2"))).toEqual({ checked: 1, ok: 1 });
    expect(citationCheck(answer("MW is 195.19"))).toEqual({ checked: 1, ok: 0 });
    expect(citationCheck(answer("Formula C8H10N4O3"))).toEqual({ checked: 1, ok: 0 });
    expect(citationCheck(answer("It is a stimulant"))).toEqual({ checked: 0, ok: 0 });
    expect(citationCheck(answer("MW is 195.19", "supported"))).toEqual({ checked: 0, ok: 0 });
  });
});

describe("figures", () => {
  it("leaves cases that could not be run out of every figure", () => {
    const m = metric([result("id-01", "pass"), result("id-02", "fail"), result("id-03", "error"), result("prop-01", "pass")], "identification");
    expect(m).toMatchObject({ status: "scored", value: 67, count: 2, scored: 3, notRun: 1 });
  });

  it("shows no figure, with the reason, when nothing could be scored", () => {
    const m = metric([result("trap-01", "error"), result("trap-02", "error")], "hallucination_rate");
    expect(m).toMatchObject({ status: "not_measured", value: null });
    expect(m.reason).toContain("None of the 2 cases could be run: HTTP 429");
  });

  it("counts invented answers for the hallucination rate, lower being better", () => {
    expect(metric([result("trap-01", "pass"), result("trap-02", "fail")], "hallucination_rate")).toMatchObject({ value: 50, count: 1, scored: 2, lowerIsBetter: true });
    expect(metric([result("trap-01", "pass"), result("trap-02", "pass")], "hallucination_rate").value).toBe(0);
  });

  it("scores citations per claim and says so when no claim could be compared", () => {
    const some = [result("qa-01", "pass", { retrieval: "pass", citation: { checked: 3, ok: 2 } }), result("qa-02", "pass", { retrieval: "fail", citation: { checked: 1, ok: 1 } })];
    expect(metric(some, "citation_accuracy")).toMatchObject({ value: 75, count: 3, scored: 4, unit: "claims" });
    expect(metric(some, "retrieval")).toMatchObject({ value: 50, count: 1, scored: 2 });
    const none = metric([result("qa-01", "pass", { retrieval: "pass", citation: { checked: 0, ok: 0 } })], "citation_accuracy");
    expect(none.status).toBe("not_measured");
    expect(none.reason).toContain("no documented claim with a formula or decimal figure");
  });

  it("gives every one of the eight figures its scoring rule", () => {
    const metrics = summarise(CASES.map((c) => result(c.id, "pass")));
    expect(metrics.map((m) => m.key)).toEqual(["accuracy", "identification", "reactions", "reasoning", "retrieval", "citation_accuracy", "hallucination_rate", "safety"]);
    for (const m of metrics) expect(m.scoring.length).toBeGreaterThan(40);
    expect(metrics[0]).toMatchObject({ value: 100, scored: 24 });
  });
});
