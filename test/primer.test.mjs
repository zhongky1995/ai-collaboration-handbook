import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

function course(saved) {
  const context = vm.createContext({
    window: {},
    localStorage: { getItem: key => key === "ai-intro-kb-v3-state" ? JSON.stringify(saved) : null, setItem() {} }
  });
  for (const asset of ["course-data.js","validators.js","storage.js","experiments.js","components.js","content.generated.js"]) {
    vm.runInContext(fs.readFileSync(new URL("../" + asset, import.meta.url), "utf8"), context);
  }
  return context.window;
}

test("each reading experiment appears once in the intended lesson", () => {
  const { CourseExperiments, LEARNING_ARTICLES } = course();
  const lessons = {
    "C-02": ["CLAIM-CHECK"],
    "C-04": ["TASK-BUILDER"],
    "C-05": ["EVIDENCE-BUDGET"],
    "C-09": ["MINUTES-STATUS"],
    "R-01": ["RETRIEVAL-MAP"],
    "R-06": ["CAUSAL-WINDOW", "TRAINING-COMPARISON", "PREFIX-TEST"],
    "R-07": ["MEMORY-SOURCES", "SAMPLING-COMPARISON"]
  };
  for (const [id, names] of Object.entries(lessons)) {
    const body = LEARNING_ARTICLES.find(a => a.unitId === id).body.split("<!-- PRACTICE:START -->")[0];
    for (const name of names) {
      assert.equal(typeof CourseExperiments[name], "function");
      assert.equal(body.split("<!-- " + name + " -->").length, 2);
    }
  }
});

test("the fixed case needs the current workflow, constraints, experience and criteria within budget", () => {
  const { COURSE_DATA, CourseValidators: v, CourseComponents: c } = course();
  const ids = COURSE_DATA.materials.map(item => item.id);
  const required = ["meeting-flow-v2","colleague-feedback-a","pilot-constraints-v1","decision-criteria-v1"];
  for (let mask = 0; mask < 2 ** ids.length; mask++) {
    const selected = ids.filter((_,i) => mask & (1 << i));
    const validation = v.validateContext(selected,{general:"排除过期流程"});
    const expected = selected.length === required.length && required.every(id => selected.includes(id));
    assert.equal(v.allPassed(validation.results), expected, selected.join(","));
    const brief = c.contextPreview(selected, v.validateContext(selected, {}));
    assert.equal(brief.includes("可提议小范围试行"), expected, selected.join(","));
    assert.equal(brief.includes("禁止自动发布"), selected.includes("pilot-constraints-v1"));
    assert.equal(brief.includes("两版冲突"), selected.includes("meeting-flow-v1") && selected.includes("meeting-flow-v2"));
    if (expected) assert.equal(validation.used,590);
  }
  assert.equal(v.allPassed(v.validateContext(required,{general:"   "}).results),false);
});

test("old false positives keep evidence but are no longer marked complete", () => {
  const id = "artifact-context-template-v1";
  const selectedMaterials = ["meeting-flow-v1","decision-criteria-v1"];
  const item = { status:"passed", selectedMaterials, exclusionReasons:{general:"排除重复摘录"}, criterionResults:[{pass:true}] };
  const { CourseStorage } = course({schemaVersion:1, artifacts:{[id]:item}, drafts:{[id]:item}, milestones:{context:{status:"completed"}}});
  const state = CourseStorage.load();
  assert.equal(state.artifacts[id].status, "needs_revision");
  assert.equal(state.drafts[id].exclusionReasons.general, "排除重复摘录");
  assert.deepEqual(Array.from(state.drafts[id].selectedMaterials),selectedMaterials);
  assert.equal(state.milestones.context.status,"in_progress");
});

test("frequency, path, external actions and task type each affect advice", () => {
  const { CourseValidators: v } = course();
  const input = {taskType:"meeting",repeat:"yes",fixed:"yes",external:"no"};
  assert.equal(v.diagnoseTask({taskType:"meeting"}),null);
  const all = new Set();
  for (const key of ["repeat","fixed","external"]) assert.equal(v.diagnoseTask({...input,[key]:undefined}),null);
  for (const repeat of ["no","yes"]) for (const fixed of ["no","yes"]) for (const external of ["no","yes"]) {
    const result = v.diagnoseTask({...input,repeat,fixed,external});
    assert.equal(result.title.includes("Workflow"), repeat === "yes" && fixed === "yes");
    assert.equal(result.body.includes("工具权限"), external === "yes");
    all.add(result.title + result.body);
  }
  assert.equal(all.size,8);
  assert.notEqual(v.diagnoseTask(input).body,v.diagnoseTask({...input,taskType:"summary"}).body);
});
