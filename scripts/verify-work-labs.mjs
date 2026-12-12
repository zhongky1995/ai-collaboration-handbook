import assert from "node:assert/strict";
import { mkdirSync, readFileSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || "playwright");
const root = new URL("../", import.meta.url);
const lessons = JSON.parse(readFileSync(new URL("content-index.json", root)));
const out = new URL("test-results/work-labs/", root);
mkdirSync(out, {recursive:true});
const browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath:process.env.CHROME_PATH } : {});
const errors = [];
async function test(width, standalone) {
  const page = await browser.newPage({viewport:{width,height:880},offline:true,reducedMotion:"reduce"});
  page.setDefaultTimeout(4000);
  page.on("pageerror", error => errors.push(error.message));
  if (standalone) await page.goto(pathToFileURL(standalone).href);
  const open = async (unitId, key) => {
    if (!standalone) {
      const path = lessons.find(item => item.unitId === unitId).path;
      await page.goto(new URL("index.html#/read/" + encodeURIComponent(path),root).href);
    }
    const el = page.locator('[data-experiment="' + key + '"]');
    await el.locator("[data-reset]").waitFor();
    return el;
  };
  const capture = async el => {
    const name = await el.getAttribute("data-experiment");
    const overflow = await el.evaluate(node => Math.max(node.scrollWidth-node.clientWidth, document.documentElement.scrollWidth-innerWidth));
    assert.ok(overflow < 2, name + " overflow " + overflow);
    if (!standalone) await el.screenshot({path:fileURLToPath(new URL(name+"-"+width+".png",out)),style:".course-topbar,.skip-link {visibility:hidden !important}"});
    await el.locator("[data-reset]").click();
  };
  let lab = await open("C-04", "TASK-BUILDER");
  const draft = lab.locator("[data-draft]");
  const text = async () => (await draft.textContent()).replace(/\s/g,"");
  const baseline = await text();
  await lab.locator("[name=format]").check();
  assert.equal(await text(),baseline);
  assert.equal(await draft.locator("[role=row]").count(),8);
  await lab.locator("[name=sources]").check();
  assert.match(await text(),/没有示例导入功能/);
  await lab.locator("[name=limits]").check();
  assert.match(await text(),/功能未确认/);
  await lab.locator("[data-all]").click();
  assert.match(await text(),/官网 A|官网A/);
  assert.match(await text(),/产品负责人核验/);
  await lab.locator("[name=sources]").uncheck();
  assert.doesNotMatch(await text(),/〔官网/);
  assert.match(await text(),/待补/);
  assert.ok(await lab.locator(".work-change").count() >= 3);
  await capture(lab);
  assert.equal(await text(),baseline);
  assert.equal(await lab.locator("input:checked").count(),0);

  lab = await open("C-05","EVIDENCE-BUDGET");
  const brief = lab.locator("[data-brief]");
  const pick = id => lab.locator('input[value="'+id+'"]');
  assert.match(await brief.innerText(),/已过期/);
  await pick("meeting-flow-v2").check();
  assert.match(await brief.innerText(),/两版冲突/);
  await lab.locator("[data-base]").click();
  assert.match(await lab.innerText(),/590 \/ 650/);
  const ready = await brief.innerText();
  assert.match(ready,/小范围试行/);
  await pick("pilot-constraints-v1").uncheck();
  assert.match(await brief.innerText(),/缺试行约束/);
  await pick("pilot-constraints-v1").check();
  await pick("duplicate-feedback").check();
  assert.match(await brief.innerText(),/超出预算 20/);
  assert.match(await brief.innerText(),/仍只有三条/);
  await capture(lab);
  assert.equal(await pick("meeting-flow-v1").isChecked(),true);
  await lab.locator("[data-clear]").click();
  assert.match(await lab.innerText(),/0 \/ 650/);
  if (!standalone) {
    await page.goto(new URL("index.html#/learn/stage/context",root).href);
    const inputs = page.locator('[name=context-material]');
    await inputs.first().waitFor();
    assert.equal(await page.locator('[name=context-material]:checked').count(),0);
    for (const id of ["meeting-flow-v2","colleague-feedback-a","pilot-constraints-v1","decision-criteria-v1"]) {
      await page.locator('[name=context-material][value="'+id+'"]').check();
    }
    assert.equal(await page.locator("#context-response").innerText(),ready);
    await page.fill("#exclude-reason","重复反馈不增加证据");
    await page.click("#check-context");
    await page.locator(".feedback-panel.is-ready").waitFor();
    lab = await open("C-05","EVIDENCE-BUDGET");
    await lab.locator("[data-clear]").click();
    await page.goto(new URL("index.html#/learn/stage/context",root).href);
    await page.locator("#context-response").waitFor();
    assert.equal(await page.locator("#context-response").innerText(),ready);
    assert.equal(await page.locator("#exclude-reason").inputValue(),"重复反馈不增加证据");
  }
  lab = await open("C-09","MINUTES-STATUS");
  const rows = lab.locator("select");
  const review = () => lab.locator("[data-review]").click();
  await review();
  assert.match(await lab.innerText(),/3 条待选择/);
  for (const [i,val] of ["1","2","3"].entries()) await rows.nth(i).selectOption(val);
  await review();
  assert.match(await lab.innerText(),/2 \/ 3/);
  await rows.first().selectOption("0");
  await review();
  assert.match(await lab.innerText(),/三条都对/);
  await lab.locator("[data-switch]").click();
  assert.equal(await rows.first().inputValue(),"0");
  assert.equal(await lab.locator("[data-review-state]").count(),0);
  await review();
  assert.match(await lab.innerText(),/2 \/ 3/);
  await capture(lab);
  assert.equal(await rows.first().inputValue(),"");
  await lab.locator('[name=chair-version][value="1"]').check();
  for (const [i,val] of ["1","2","3"].entries()) await rows.nth(i).selectOption(val);
  await review();
  assert.match(await lab.innerText(),/三条都对。周四已成为决定/);
  await page.close();
  console.log(width,standalone ? "offline preview" : "course", "passed");
}
try {
  for (const width of [1280,390,320]) await test(width);
  if (process.argv[2]) for (const width of [1280,390]) await test(width,process.argv[2]);
  assert.deepEqual(errors,[]);
} finally { await browser.close(); }
