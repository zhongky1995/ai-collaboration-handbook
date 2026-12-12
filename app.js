(function () {
  "use strict";

  const app = document.getElementById("app");
  const D = window.COURSE_DATA;
  const V = window.CourseValidators;
  const S = window.CourseStorage;
  const C = window.CourseComponents;
  const analytics = window.readerAnalytics;
  const courseStructure = window.COURSE_STRUCTURE || {};
  const readingPreferences = {
    get(key, fallback) { try { return JSON.parse(localStorage.getItem("ai-course-reader." + key)) ?? fallback; } catch (_) { return fallback; } },
    set(key, value) { try { localStorage.setItem("ai-course-reader." + key, JSON.stringify(value)); } catch (_) {} }
  };
  let readerFont = Number(readingPreferences.get("font", 17));
  readerFont = Number.isFinite(readerFont) ? Math.max(15, Math.min(21, readerFont)) : 17;
  document.documentElement.style.setProperty("--reader-font-size", readerFont + "px");
  let displayedArticle = null;
  let restoringPosition = false;
  let resumeReading = false;
  let positionTimer;
  let analyticsSearchTimer;

  function analyticsArticle(hash) {
    if (!hash.startsWith("#/read/")) return null;
    try { return articleByPath(decodeURIComponent(hash.slice("#/read/".length).split("?")[0])); } catch (_) { return null; }
  }

  function trackSearch(queryLength, resultCount, surface) {
    clearTimeout(analyticsSearchTimer);
    if (queryLength) analyticsSearchTimer = setTimeout(() => analytics.event("search", {
      query_length: queryLength, result_count: resultCount, surface
    }), 800);
  }
  function saveReadingPosition() {
    if (!displayedArticle || restoringPosition || document.querySelector(".course-sidebar.is-open")) return;
    const positions = readingPreferences.get("positions", {});
    positions[displayedArticle] = window.scrollY;
    readingPreferences.set("positions", positions);
  }
  const readingStages = [
    { id: "prompt", concept: "AI 与 Prompt", title: "先弄懂 AI 能做什么", question: "AI 为什么能快速生成内容，却仍然可能说错？", description: "先建立“不盲信，也不拒绝”的基本判断。", entryPath: "01-AI基础认知/01-AI到底改变了什么.md" },
    { id: "context", concept: "Context", title: "让 AI 看对材料", question: "为什么材料选得对，比把所有资料都塞进去更重要？", description: "学会选择背景、版本、示例和必要信息。", entryPath: "02-人机协作基本功/02-上下文包是什么.md" },
    { id: "workflow", concept: "Workflow", title: "把复杂任务变成流程", question: "事情不止一步时，怎样让过程可以检查和恢复？", description: "把步骤、检查点、人工确认和异常写清楚。", entryPath: "05-工作流与方法沉淀/02-从单次任务到Workflow.md" },
    { id: "agent", concept: "Agent", title: "再判断要不要 Agent", question: "什么时候固定流程不够，需要 AI 根据结果选择下一步？", description: "先理解动态选择，再决定是否需要 Agent。", entryPath: "05-工作流与方法沉淀/03-什么时候需要Agent.md" },
    { id: "harness", concept: "Harness", title: "让 Agent 安全稳定地工作", question: "AI 会调用工具后，怎样限制权限、记录过程并处理失败？", description: "用权限、验证、记录和恢复管理不确定性。", entryPath: "09-Agent与Harness工程/01-从Prompt到Harness工程.md" },
    { id: "asset", concept: "Skill / AgentOS", title: "把方法变成团队能力", question: "一次有效经验，怎样让别人也能安全复用和持续改进？", description: "把方法整理成可交接、可维护的能力资产。", entryPath: "09-Agent与Harness工程/06-从真实工作到AgentOS能力资产.md" }
  ];

  function articleByPath(path) {
    return (window.LEARNING_ARTICLES || []).find((item) => item.path === path) || null;
  }

  function visibleArticles() {
    return (window.LEARNING_ARTICLES || []).filter((item) => item.visible === true);
  }

  function courseSequence(layer) {
    return visibleArticles()
      .filter((item) => item.layer === layer)
      .sort((a, b) => (a.courseOrder ?? 99) - (b.courseOrder ?? 99));
  }

  function coreReadingSequence() {
    return courseSequence("core");
  }

  function advancedReadingSequence() {
    return courseSequence("advanced");
  }

  function coreModules() {
    return (courseStructure.core?.modules || []).map((module) => ({
      ...module,
      articles: (module.units || []).map((unit) => articleByPath(unit.path)).filter(Boolean)
    }));
  }

  function courseModuleFor(article) {
    return coreModules().find((module) => module.moduleId === article?.courseModuleId) || null;
  }

  function moduleJourney(activeModuleId) {
    return `<ol class="novice-route" aria-label="五个核心模块">${coreModules().map((module, index) => {
      const target = module.articles[0];
      const current = module.moduleId === activeModuleId;
      return `<li class="${current ? "current" : ""}"><a class="novice-route-link" href="${articleHref(target)}" ${current ? 'aria-current="step"' : ""} aria-label="${C.escapeHtml(`进入${module.title}，打开《${target?.title || module.title}》`)}"><span class="novice-route-number">${index + 1}</span><span class="novice-route-copy"><span class="eyebrow">核心模块 ${index + 1} · ${module.articles.length} 节</span><strong>${C.escapeHtml(module.title)}</strong><span class="novice-route-question">${C.escapeHtml(module.question)}</span></span><span class="novice-route-action">直接进入<span aria-hidden="true"> →</span></span></a></li>`;
    }).join("")}</ol>`;
  }

  function articleHref(article) {
    return article ? `#/read/${encodeURIComponent(article.path)}` : "#/directory";
  }

  function latestReading(state) {
    const entries = Array.isArray(state.readingHistory) ? state.readingHistory : [];
    for (let index = entries.length - 1; index >= 0; index -= 1) {
      const path = typeof entries[index] === "string" ? entries[index] : entries[index] && entries[index].path;
      const article = articleByPath(path);
      if (article?.layer === "core") return article;
    }
    return null;
  }

  function route() {
    const raw = window.location.hash.split("?")[0].replace(/^#/, "") || "/home";
    return raw.startsWith("/") ? raw : `/${raw}`;
  }

  function taskArtifact(state, create) {
    let artifact = state.artifacts["artifact-task-card-v1"] || state.drafts["artifact-task-card-v1"];
    if (!artifact && create) {
      const stamp = new Date().toISOString();
      artifact = {
        schemaVersion: 1,
        id: "artifact-task-card-v1",
        title: "资料研究简报任务卡",
        artifactType: "task-card",
        caseId: D.case.id,
        stage: "prompt",
        status: "draft",
        version: 1,
        fields: { goalAudience: "", goalUse: "", materials: [], outputShape: "", boundaries: "", acceptanceCriteria: ["", "", ""], humanResponsibility: "" },
        criterionResults: [],
        feedbackRecords: [],
        courseRuleVersion: "v3.0",
        createdAt: stamp,
        updatedAt: stamp,
        nextUse: "上下文材料选择"
      };
      state.drafts[artifact.id] = artifact;
      state.milestones.prompt.status = "in_progress";
    }
    if (artifact?.fields && typeof artifact.fields.boundaries !== "string") artifact.fields.boundaries = "";
    return artifact;
  }

  function renderHome() {
    const state = S.load();
    const sequence = coreReadingSequence();
    const recent = latestReading(state);
    const start = recent || sequence[0];
    const startLabel = recent ? "继续上次阅读" : "从第一节开始";
    const routeMap = `<div class="course-map-grid">${coreModules().map((module, index) => `<a class="course-map-card" href="${articleHref(module.articles[0])}"><span class="course-map-number">${String(index + 1).padStart(2, "0")}</span><div><h3>${C.escapeHtml(module.title)}</h3><p>${C.escapeHtml(module.question)}</p><span class="course-map-foot">${module.articles.length} 节 · ${C.escapeHtml(["AI 判断与人机分工", "任务卡 · 材料 · 反馈", "研究 · 总结 · 纪要 · 汇报", "事实核查与发布边界", "Workflow · Eval · Skill"][index])}<span aria-hidden="true">↗</span></span></div></a>`).join("")}</div>`;
    const routeArticle = articleByPath("00-课程入口/01-学习路径与交付物.md");
    const advancedStart = advancedReadingSequence()[0];

    app.innerHTML = C.regularShell("learn", `
      <main id="main-content" class="container" data-route="home" data-home-state="reading-first">
        ${state.saveMeta.mode === "session" ? C.saveBanner(state) : ""}
        <section class="home-hero">
          <div class="home-copy">
            <span class="eyebrow course-overline">A guide to working with AI</span>
            <h1>AI 协作入门课</h1>
            <p class="course-home-lead">从一句模糊的请求，<br>走到一份自己能核验的真实交付。</p>
            <p class="course-home-sub">为非技术工作者写。先学会判断、提问与核查，再把有效做法整理成自己的方法。</p>
            <div class="home-actions"><a class="btn-primary home-primary" data-primary-cta ${recent ? "data-resume-reading" : ""} href="${articleHref(start)}">${C.escapeHtml(startLabel)}<span aria-hidden="true">↗</span></a><a class="btn-secondary" href="${articleHref(routeArticle)}">直接查看学习路线<span aria-hidden="true">→</span></a></div>
            <p class="course-start-note">${recent ? "上次读到" : "第一节"}：${C.escapeHtml(start?.title || "课程导读")}</p>
          </div>
          <div class="course-home-facts" aria-label="课程阅读方式"><span>16 节核心课</span><span>8 节按需进阶</span><span>自由阅读 · 练习可选</span></div>
        </section>
        <section class="secondary-section" aria-labelledby="reading-map-title">
          <div class="section-heading-row"><div><h2 id="reading-map-title">五个问题，串起一次 AI 协作</h2><p>可以从头读，也可以直接进入眼前需要的模块。</p></div><a href="#/directory">完整目录 →</a></div>
          ${routeMap}
        </section>
        <section class="secondary-section low-pressure-paths" aria-labelledby="other-paths-title">
          <h2 id="other-paths-title">沿着需要，继续探索</h2>
          <div class="mode-grid"><article class="mode-card"><span class="eyebrow">进阶工程课 · 8 节</span><h2>固定流程已经不够用了</h2><p>继续学习 Agent Loop、工具权限、Harness、Eval 和能力资产。</p><a href="${articleHref(advancedStart)}">直接进入进阶第一节</a></article><article class="mode-card"><span class="eyebrow">按需资料</span><h2>我只想查概念或看案例</h2><p>搜索参考资料，或进入案例实验室；都不影响核心课进度。</p><a href="#/reference">打开按需资料</a></article></div>
        </section>
        <p class="muted">在线使用 Google Analytics 统计浏览与搜索操作；不上传搜索词、练习答案或本机阅读记录。</p>
      </main>`);
    bindCommon();
  }

  function stepForArtifact(artifact) {
    if (artifact.status === "passed") return 4;
    if (artifact.status === "ready_to_save") return 4;
    if ((artifact.criterionResults || []).length) return 3;
    const f = artifact.fields;
    return f.goalAudience || f.goalUse || f.outputShape ? 2 : 1;
  }

  function renderStepper(current) {
    const labels = ["了解任务", "填任务卡", "检查修正", "保存作品"];
    return `<ol class="stepper" aria-label="首次任务步骤">${labels.map((label, index) => `<li class="${index + 1 < current ? "done" : index + 1 === current ? "current" : ""}"><span>${index + 1}</span><span>${label}</span></li>`).join("")}</ol>`;
  }

  function invalidFor(artifact, field) {
    return (artifact.criterionResults || []).some((item) => !item.pass && item.field === field) ? 'aria-invalid="true"' : "";
  }

  function renderFirstTask(focusFeedback) {
    const state = S.load();
    const artifact = taskArtifact(state, true);
    if (!state.drafts[artifact.id] && artifact.status !== "passed") state.drafts[artifact.id] = artifact;
    S.save(state);
    const f = artifact.fields;
    const currentStep = stepForArtifact(artifact);
    const isReady = artifact.status === "ready_to_save";
    const isPassed = artifact.status === "passed";
    const action = isPassed
      ? '<a class="btn-primary" data-primary-cta href="#/learn/stage/context">进入下一阶段：选择材料</a>'
      : isReady
        ? '<button class="btn-primary" data-primary-cta id="save-artifact">保存为第一份作品</button>'
        : '<button class="btn-primary" data-primary-cta id="check-task-card">检查任务卡</button>';

    const feedback = (artifact.criterionResults || []).length
      ? C.feedbackPanel(artifact.criterionResults, { title: isPassed ? "第一份作品已通过" : undefined })
      : `<section class="feedback-panel"><span class="eyebrow">反馈与作品</span><h2>尚未检查</h2><p class="muted">填写后选择“检查任务卡”。系统会区分结构检查、固定案例对照与需人工核验。</p></section>`;

    app.innerHTML = C.focusShell("Prompt · 第 1 份作品 · 约 18 分钟", `
      <main id="main-content" class="wide-container" data-route="first-task">
        ${state.saveMeta.mode === "session" ? C.saveBanner(state) : ""}
        ${isPassed ? '<section class="notice notice-success" tabindex="-1" id="save-success"><strong>第一份作品已保存</strong><span>目标、材料、输出、边界、验收与人类责任已形成可复用证据。下一步是选择真正需要的上下文材料。</span></section>' : ""}
        ${renderStepper(currentStep)}
        <div class="workspace">
          <aside class="material-rail">
            <span class="eyebrow">固定教学材料</span><h2>资料包 4 项</h2>
            <p class="muted">这里的内容不是实时行业调查。</p>
            ${D.materials.slice(0, 4).map((item) => `<div class="material-mini"><strong>${C.escapeHtml(item.title)}</strong><small>${C.escapeHtml(item.source)}</small></div>`).join("")}
            
          </aside>
          <section class="form-panel">
            <header><span class="eyebrow">第 ${currentStep}/4 步 · 六格任务卡</span><h1>让任务从“帮我研究一下”变得可执行、可验收</h1><p>${C.escapeHtml(D.case.task)}</p></header>
            <form id="task-card-form" novalidate>
              <div class="field" id="goalAudience"><label for="goal-audience">1. 谁会使用这份简报？</label><input id="goal-audience" name="goalAudience" type="text" value="${C.escapeHtml(f.goalAudience)}" ${invalidFor(artifact, "goalAudience")}><p class="field-help">例如：团队负责人。</p></div>
              <div class="field" id="goalUse"><label for="goal-use">要用它做什么决定？</label><textarea id="goal-use" name="goalUse" ${invalidFor(artifact, "goalAudience")}>${C.escapeHtml(f.goalUse)}</textarea><p class="field-help">把“了解情况”改成一个真实决策。</p></div>
              <fieldset id="materials"><legend>2. 可使用哪些材料？</legend><div class="check-grid">${D.materials.slice(0, 4).map((item) => `<label class="check-card"><input type="checkbox" name="materials" value="${item.id}" ${f.materials.includes(item.id) ? "checked" : ""}><span><strong>${C.escapeHtml(item.title)}</strong><small>${C.escapeHtml(item.source)}</small></span></label>`).join("")}</div></fieldset>
              <div class="field" id="outputShape"><label for="output-shape">3. 输出长什么样？</label><textarea id="output-shape" name="outputShape" ${invalidFor(artifact, "outputShape")}>${C.escapeHtml(f.outputShape)}</textarea><p class="field-help">说明篇幅、结构与交付形式。</p></div>
              <div class="field" id="boundaries"><label for="boundaries-text">4. 哪些内容不能做或必须先停下来确认？</label><textarea id="boundaries-text" name="boundaries" ${invalidFor(artifact, "boundaries")}>${C.escapeHtml(f.boundaries || "")}</textarea><p class="field-help">写清禁止项、权限限制、时间范围或不可逆动作前的人工确认。</p></div>
              <fieldset id="acceptance-0"><legend>5. 怎样才算合格？至少三条</legend><div class="acceptance-list">${[0,1,2].map((index) => `<label><span class="sr-only">验收条件 ${index + 1}</span><input type="text" name="acceptance-${index}" value="${C.escapeHtml(f.acceptanceCriteria[index] || "")}" placeholder="验收条件 ${index + 1}" ${invalidFor(artifact, "acceptance-0")}></label>`).join("")}</div><p class="field-help">能否逐条判断“满足/不满足”？</p></fieldset>
              <div class="field" id="humanResponsibility"><label for="human-responsibility">6. 哪项判断必须由人负责？</label><textarea id="human-responsibility" name="humanResponsibility" ${invalidFor(artifact, "humanResponsibility")}>${C.escapeHtml(f.humanResponsibility)}</textarea><p class="field-help">例如：核验工具说法、敏感信息与最终发布。</p></div>
              <div class="form-actions"><button type="button" class="btn-secondary" id="fill-example">填入教学示例</button><button type="button" class="btn-secondary" data-copy-task>复制任务卡</button>${action}</div>
            </form>
          </section>
          <aside class="side-panel">${feedback}${C.artifactSummary(artifact)}</aside>
        </div>
      </main>`, state);
    bindFirstTask();
    bindCommon();
    if (focusFeedback) requestAnimationFrame(() => document.getElementById("feedback-summary")?.focus());
    if (isPassed) requestAnimationFrame(() => document.getElementById("save-success")?.focus());
  }

  function collectTaskFields() {
    const form = document.getElementById("task-card-form");
    const fd = new FormData(form);
    return {
      goalAudience: String(fd.get("goalAudience") || "").trim(),
      goalUse: String(fd.get("goalUse") || "").trim(),
      materials: fd.getAll("materials").map(String),
      outputShape: String(fd.get("outputShape") || "").trim(),
      boundaries: String(fd.get("boundaries") || "").trim(),
      acceptanceCriteria: [0,1,2].map((i) => String(fd.get(`acceptance-${i}`) || "").trim()),
      humanResponsibility: String(fd.get("humanResponsibility") || "").trim()
    };
  }

  function persistTaskFields(markDirty) {
    if (!document.getElementById("task-card-form")) return;
    const fields = collectTaskFields();
    S.update((state) => {
      const artifact = taskArtifact(state, true);
      artifact.fields = fields;
      artifact.updatedAt = new Date().toISOString();
      if (markDirty && artifact.status === "ready_to_save") artifact.status = "draft";
      if (artifact.status !== "passed") state.drafts[artifact.id] = artifact;
    });
  }

  function bindFirstTask() {
    const form = document.getElementById("task-card-form");
    form?.addEventListener("change", () => persistTaskFields(true));
    form?.addEventListener("input", () => persistTaskFields(true));
    document.getElementById("fill-example")?.addEventListener("click", () => {
      document.getElementById("goal-audience").value = "团队负责人";
      document.getElementById("goal-use").value = "判断是否用两周时间试行 AI 辅助每周例会纪要，并确定人工审核边界。";
      document.querySelectorAll('input[name="materials"]').forEach((input, index) => { input.checked = index < 4; });
      document.getElementById("output-shape").value = "一页内部研究简报，包含结论、三类证据、风险和两周试行建议。";
      document.getElementById("boundaries-text").value = "不得把未经核验的工具能力写成事实；不得自动发送；涉及敏感信息或启动试行前必须由负责人确认。";
      ["包含 3 条主要结论，每条标注材料来源。", "分别列出效率、准确性和风险证据。", "一页内明确给出试行建议与人工检查点。"].forEach((value, index) => { form.querySelector(`[name="acceptance-${index}"]`).value = value; });
      document.getElementById("human-responsibility").value = "负责人核验工具说法和敏感内容，并决定是否发布与启动试行。";
      persistTaskFields(true);
    });
    document.getElementById("check-task-card")?.addEventListener("click", () => {
      const fields = collectTaskFields();
      const results = V.validateTaskCard(fields);
      const passed = V.allPassed(results);
      S.update((state) => {
        const artifact = taskArtifact(state, true);
        artifact.fields = fields;
        artifact.criterionResults = results;
        artifact.feedbackRecords.push({ checkedAt: new Date().toISOString(), results, kinds: ["deterministic", "bounded_case", "human_verification"] });
        artifact.status = passed ? "ready_to_save" : "needs_revision";
        state.drafts[artifact.id] = artifact;
        state.milestones.prompt.status = passed ? "ready_to_save" : "in_progress";
        state.milestones.prompt.passedCriteria = results.filter((item) => item.pass).length;
      });
      renderFirstTask(true);
    });
    document.getElementById("save-artifact")?.addEventListener("click", () => {
      S.update((state) => {
        const artifact = taskArtifact(state, true);
        if (!V.allPassed(artifact.criterionResults || [])) return;
        artifact.status = "passed";
        artifact.updatedAt = new Date().toISOString();
        state.artifacts[artifact.id] = artifact;
        delete state.drafts[artifact.id];
        state.currentStage = "context";
        state.currentUnitId = "learn.context.material-choice";
        state.nextRecommended = "learn.context.material-choice";
        state.milestones.prompt = { status: "completed", artifactId: artifact.id, passedCriteria: 7, requiredCriteria: 7 };
      });
      renderFirstTask(false);
    });
  }

  function renderEvolution() {
    const state = S.load();
    const reflection = state.reflections.evolution || "";
    app.innerHTML = C.regularShell("learn", `
      <main id="main-content" class="container" data-route="evolution" data-interaction="evolution-ladder">
        <header class="page-heading"><span class="eyebrow">同一任务 · 六层控制</span><h1>Prompt 不是终点：看一份简报怎样长成受控系统</h1><p>逐层展开，回答“上一层哪里会失败、这一层新增了什么控制”。</p></header>
        <ol class="ladder">${D.stages.map((stage, index) => `<li class="ladder-item"><button class="ladder-button" aria-expanded="${index === 0 ? "true" : "false"}" aria-controls="stage-detail-${stage.id}" data-ladder="${stage.id}"><span class="ladder-number">${index + 1}</span><span class="ladder-copy"><strong>${C.escapeHtml(stage.title)}</strong><small>${C.escapeHtml(stage.short)}</small></span><span aria-hidden="true">＋</span></button><div class="ladder-detail" id="stage-detail-${stage.id}" ${index === 0 ? "" : "hidden"}><div class="control-grid"><div><strong>上一层会失败</strong><span>${C.escapeHtml(stage.failure)}</span></div><div><strong>本层新增控制</strong><span>${C.escapeHtml(stage.control)}</span></div><div><strong>形成作品</strong><span>${C.escapeHtml(stage.artifact)}</span></div></div></div></li>`).join("")}</ol>
        <section class="card"><label for="evolution-reflection"><strong>用自己的话说：Harness 比长 Prompt 多了什么？</strong></label><textarea id="evolution-reflection">${C.escapeHtml(reflection)}</textarea><p class="field-help">这不是标准答案评分；保存的是你的阶段反思。</p><div class="form-actions"><a class="text-link" href="#/home">稍后再说</a><button class="btn-primary" data-primary-cta id="save-reflection">保存这条判断</button></div></section>
        
      </main>`);
    document.querySelectorAll("[data-ladder]").forEach((button) => button.addEventListener("click", () => {
      const expanded = button.getAttribute("aria-expanded") === "true";
      document.querySelectorAll("[data-ladder]").forEach((other) => { other.setAttribute("aria-expanded", "false"); document.getElementById(other.getAttribute("aria-controls")).hidden = true; });
      if (!expanded) { button.setAttribute("aria-expanded", "true"); document.getElementById(button.getAttribute("aria-controls")).hidden = false; }
    }));
    document.getElementById("save-reflection").addEventListener("click", () => {
      S.update((next) => { next.reflections.evolution = document.getElementById("evolution-reflection").value.trim(); });
      document.getElementById("save-reflection").textContent = "已保存判断";
    });
    bindCommon();
  }

  function renderContext(focusFeedback) {
    const state = S.load();
    const existing = state.drafts["artifact-context-template-v1"] || state.artifacts["artifact-context-template-v1"] || { selectedMaterials: [], exclusionReasons: {}, criterionResults: [], status: "draft" };
    const checked = existing.criterionResults && existing.criterionResults.length;
    const current = V.validateContext(existing.selectedMaterials || [], existing.exclusionReasons || {});
    app.innerHTML = C.regularShell("learn", `
      <main id="main-content" class="wide-container" data-route="context" data-interaction="context-budgeter">
        <div class="learning-layout">
          <aside class="learning-track">${C.stageSpine("context", true)}</aside>
          <section class="learning-main">
            <header class="page-heading"><span class="eyebrow">Context · 使用上一阶段任务卡</span><h1>材料不是越多越好：用 650 单位支持当前判断</h1><p>判断是否试行 AI 会议纪要，要能说明当前做法、同事体验、试行限制和负责人看重的标准。写下一项排除理由。</p></header>
            ${taskArtifact(state, false) ? '<section class="notice notice-info"><strong>已复用上一作品</strong><span>目标：为负责人判断是否试行 AI 会议纪要；无需重复录入。</span></section>' : '<section class="notice notice-warning"><strong>缺少上游作品</strong><span>可以直接用本页的固定案例练习，检查结果会保存在本机。</span></section>'}
            <section class="card mechanism"><h2>最小机制</h2><p>上下文是当前步骤需要的有限工作集。高信号材料必须支持一个具体判断；过期、重复与无关材料会挤占预算。</p></section>
            <form id="context-form" class="card" novalidate>
              <div class="budget-summary" id="budget-summary"><span>上下文预算</span><strong><span id="budget-used">${current.used}</span> / ${D.budget} 单位</strong><div class="budget-meter ${current.used > D.budget ? "over" : ""}" id="budget-meter" style="--budget:${Math.min(100, current.used / D.budget * 100)}%"><span></span></div><small id="budget-status" role="status" aria-live="polite">${current.remaining < 0 ? "超出" : "剩余"} ${Math.abs(current.remaining)} 单位</small></div>
              <fieldset id="context-materials"><legend>选择进入当前上下文的材料</legend><div class="material-list">${D.materials.map((item) => `<label class="material-card"><input type="checkbox" name="context-material" value="${item.id}" ${existing.selectedMaterials.includes(item.id) ? "checked" : ""}><span><h3>${C.escapeHtml(item.title)}</h3><p>${C.escapeHtml(item.note)}</p><span class="feedback-kind">${C.escapeHtml(item.signal)}</span></span><small>${item.units} 单位 · ${C.escapeHtml(item.version)}</small></label>`).join("")}</div></fieldset>
              <div class="primer-sheet context-response" role="status" id="context-response">${C.contextPreview(existing.selectedMaterials || [], current)}</div>
              <div class="field exclusion-box" id="exclusion-reason"><label for="exclude-reason">记录至少一项排除理由</label><textarea id="exclude-reason" placeholder="例如：meeting-flow-v1 已被 v2 替代，避免版本冲突。">${C.escapeHtml(existing.exclusionReasons.general || "")}</textarea></div>
              <div class="form-actions"><a class="text-link" href="#/learn/unit/evolution">先看演化阶梯</a><button class="btn-primary" data-primary-cta id="check-context">检查并保存材料选择</button></div>
            </form>
            ${checked ? C.feedbackPanel(current.results) : ""}
          </section>
          <aside class="learning-side">${C.artifactSummary(state.artifacts["artifact-task-card-v1"])}</aside>
        </div>
      </main>`);
    bindContext(); bindCommon();
    if (focusFeedback) requestAnimationFrame(() => document.getElementById("feedback-summary")?.focus());
  }

  function collectContext() {
    return { selected: [...document.querySelectorAll('input[name="context-material"]:checked')].map((input) => input.value), reasons: { general: document.getElementById("exclude-reason").value.trim() } };
  }

  function bindContext() {
    document.getElementById("context-form").addEventListener("input", () => {
      document.getElementById("feedback-summary")?.remove();
    });
    document.querySelectorAll("#feedback-summary a").forEach(link => link.onclick = event => {
      event.preventDefault();
      const target = document.getElementById(link.hash.slice(1));
      target?.querySelector("input,textarea")?.focus();
    });
    document.querySelectorAll('input[name="context-material"]').forEach((input) => input.addEventListener("change", () => {
      const values = collectContext(); const result = V.validateContext(values.selected, values.reasons);
      document.getElementById("context-response").innerHTML = C.contextPreview(values.selected, result);
      document.getElementById("budget-used").textContent = result.used;
      document.getElementById("budget-status").textContent = result.remaining >= 0 ? `剩余 ${result.remaining} 单位` : `超出 ${Math.abs(result.remaining)} 单位`;
      const meter = document.getElementById("budget-meter"); meter.style.setProperty("--budget", `${Math.min(100, result.used / D.budget * 100)}%`); meter.classList.toggle("over", result.used > D.budget);
    }));
    document.getElementById("check-context")?.addEventListener("click", () => {
      const values = collectContext(); const validation = V.validateContext(values.selected, values.reasons); const passed = V.allPassed(validation.results);
      S.update((state) => { state.drafts["artifact-context-template-v1"] = { id: "artifact-context-template-v1", title: "上下文材料包", version: 1, stage: "context", selectedMaterials: values.selected, exclusionReasons: values.reasons, budget: validation.used, criterionResults: validation.results, status: passed ? "passed" : "needs_revision", nextUse: "工作流设计" }; state.milestones.context = { status: passed ? "completed" : "in_progress", artifactId: "artifact-context-template-v1", passedCriteria: validation.results.filter((item) => item.pass).length, requiredCriteria: validation.results.length }; if (passed) { state.artifacts["artifact-context-template-v1"] = state.drafts["artifact-context-template-v1"]; state.currentStage = "workflow"; state.currentUnitId = "learn.workflow.state-gates"; state.nextRecommended = "learn.workflow.state-gates"; } });
      renderContext(true);
    });
  }

  const scenarios = {
    missing: { title: "关键材料缺失", observation: "负责人决策标准不在材料包中。", actions: [{ id: "ask", label: "请求人工补充材料", outcome: "waiting_human", note: "状态更新为等待人工，保存恢复点。", good: true }, { id: "guess", label: "根据常识猜测标准", outcome: "failed", note: "信息不足时硬猜，无法验证。", good: false }, { id: "retry", label: "不改变策略，重新生成", outcome: "limit_reached", note: "重复动作没有新信息，会触发重试上限。", good: false }] },
    conflict: { title: "来源冲突", observation: "会议流程 v1 与 v2 对发布步骤描述不同。", actions: [{ id: "compare", label: "比较版本并标记当前来源", outcome: "succeeded", note: "状态更新：采用 v2，冲突进入 Trace。", good: true }, { id: "merge", label: "把两版内容直接合并", outcome: "failed", note: "混用版本让结果不可追溯。", good: false }, { id: "retry", label: "重复读取同一材料", outcome: "limit_reached", note: "没有新策略，停止循环。", good: false }] },
    eval: { title: "验收不通过", observation: "简报没有为结论标注材料来源。", actions: [{ id: "revise", label: "按失败项补来源并重检", outcome: "succeeded", note: "策略改变，重新通过固定验收。", good: true }, { id: "retry", label: "原样重新生成", outcome: "limit_reached", note: "重试没有改变 Prompt 或上下文。", good: false }, { id: "publish", label: "忽略失败直接发送", outcome: "failed", note: "越过人工门，运行失败关闭。", good: false }] }
  };

  function renderAgent(selectedScenario, lastRun) {
    const state = S.load(); const key = selectedScenario || "missing"; const scenario = scenarios[key];
    app.innerHTML = C.regularShell("learn", `<main id="main-content" class="wide-container" data-route="agent" data-interaction="agent-loop-simulator"><div class="learning-layout"><aside class="learning-track">${C.stageSpine("agent", true)}</aside><section class="learning-main"><header class="page-heading"><span class="eyebrow">Agent Loop · 路径不确定才使用</span><h1>每轮都要改变状态，否则重试只是原地打转</h1><p>观察 → 选择行动 → 接收结果 → 更新状态 → 成功、等待人工或失败停止。</p></header><section class="card simulator"><div class="scenario-tabs" role="group" aria-label="固定场景">${Object.entries(scenarios).map(([id, item]) => `<button type="button" data-scenario="${id}" aria-pressed="${id === key}">${C.escapeHtml(item.title)}</button>`).join("")}</div><div class="notice notice-info"><strong>当前观察</strong><span>${C.escapeHtml(scenario.observation)}</span></div><form id="agent-form"><fieldset><legend>选择下一步行动</legend><div class="action-options">${scenario.actions.map((action) => `<label class="radio-card"><input type="radio" name="agent-action" value="${action.id}"><span><strong>${C.escapeHtml(action.label)}</strong><small>选择后查看状态怎样变化</small></span></label>`).join("")}</div></fieldset><div class="form-actions"><a class="text-link" href="#/learn/unit/evolution">查看为什么需要 Agent</a><button class="btn-primary" data-primary-cta id="run-agent">运行这一步</button></div></form></section>${lastRun ? `<section class="card" id="agent-result" tabindex="-1"><span class="eyebrow">运行轨迹</span><h2>${C.escapeHtml(lastRun.action.outcome)}</h2><ol class="trace"><li><strong>观察</strong><span>${C.escapeHtml(scenario.observation)}</span></li><li><strong>行动</strong><span>${C.escapeHtml(lastRun.action.label)}</span></li><li><strong>状态更新</strong><span>${C.escapeHtml(lastRun.action.note)}</span></li><li><strong>停止原因</strong><span>${lastRun.action.good ? "已获得可验证的新状态" : "失败关闭或达到重试上限"}</span></li></ol><p>${C.feedbackBadge(lastRun.action.good ? "bounded_case" : "deterministic")} 这只判断固定场景的状态转换；真实任务需人工确认恢复点。</p></section>` : ""}</section><aside class="learning-side">${C.artifactSummary(state.artifacts["artifact-agent-loop-v1"] || state.drafts["artifact-agent-loop-v1"])}</aside></div></main>`);
    document.querySelectorAll("[data-scenario]").forEach((button) => button.addEventListener("click", () => renderAgent(button.dataset.scenario, null)));
    document.getElementById("run-agent").addEventListener("click", (event) => { event.preventDefault(); const choice = document.querySelector('input[name="agent-action"]:checked'); if (!choice) { document.querySelector('fieldset legend').focus?.(); return; } const action = scenario.actions.find((item) => item.id === choice.value); const artifact = { id: "artifact-agent-loop-v1", title: "智能体运行卡", version: 1, stage: "agent", scenario: key, observation: scenario.observation, action: action.id, outcome: action.outcome, retryLimit: 2, recoveryPoint: "选择行动前", trace: ["observe", action.id, action.outcome], status: action.good ? "passed" : "needs_revision", nextUse: "Harness 权限与 Trace" }; S.update((next) => { next.drafts[artifact.id] = artifact; next.milestones.agent = { status: action.good ? "completed" : "in_progress", artifactId: artifact.id, passedCriteria: action.good ? 4 : 2, requiredCriteria: 4 }; if (action.good) { next.artifacts[artifact.id] = artifact; next.currentStage = "harness"; next.currentUnitId = "learn.harness.permissions"; next.nextRecommended = "learn.harness.permissions"; } }); renderAgent(key, { action }); requestAnimationFrame(() => document.getElementById("agent-result")?.focus()); });
    bindCommon();
  }

  const permissionRows = [
    ["localRead", "读取本地材料", "可逆、固定教学资料"], ["externalQuery", "外部查询", "信息可能变化并带来数据风险"], ["draftWrite", "写入隔离草稿", "可回滚，但会改变文件"], ["sendResult", "发送结果", "不可逆，代表对外发布"]
  ];

  function renderHarness(focusFeedback) {
    const state = S.load(); const artifact = state.drafts["artifact-minimum-harness-v1"] || state.artifacts["artifact-minimum-harness-v1"] || { permissions: { localRead: "allow", externalQuery: "ask", draftWrite: "allow", sendResult: "ask" }, criterionResults: [] }; const values = artifact.permissions;
    app.innerHTML = C.regularShell("learn", `<main id="main-content" class="wide-container" data-route="harness" data-interaction="permission-matrix"><div class="learning-layout"><aside class="learning-track">${C.stageSpine("harness", true)}</aside><section class="learning-main"><header class="page-heading"><span class="eyebrow">Harness · 最小授权</span><h1>能运行不等于可放手：为每项动作选 allow / ask / deny</h1><p>不可逆动作需要人工门；敏感信息和外部查询不能因为“方便”而默认放行。</p></header><section class="card mechanism"><h2>三种权限</h2><p><strong>allow</strong> 可直接执行；<strong>ask</strong> 每次请求人工确认；<strong>deny</strong> 禁止执行。选择要与对象、动作和可逆性一起判断。</p></section><form id="permission-form" class="card"><table class="permission-table"><caption class="sr-only">研究简报 Agent 权限矩阵</caption><thead><tr><th>动作与风险</th><th>权限选择</th></tr></thead><tbody>${permissionRows.map(([id, label, risk]) => `<tr><th scope="row"><strong>${label}</strong><span class="muted">${risk}</span></th><td><fieldset id="perm-${id}"><legend class="sr-only">${label}权限</legend><div class="permission-row-options">${["allow","ask","deny"].map((value) => `<label><input type="radio" name="${id}" value="${value}" ${values[id] === value ? "checked" : ""}>${value}</label>`).join("")}</div></fieldset></td></tr>`).join("")}</tbody></table><div class="form-actions"><a class="text-link" href="#/learn/unit/evolution">返回演化阶梯</a><button class="btn-primary" data-primary-cta id="check-permissions">检查并保存权限</button></div></form>${artifact.criterionResults.length ? C.feedbackPanel(artifact.criterionResults) : ""}</section><aside class="learning-side">${C.artifactSummary(artifact.id ? artifact : null)}</aside></div></main>`);
    document.getElementById("check-permissions").addEventListener("click", (event) => { event.preventDefault(); const fd = new FormData(document.getElementById("permission-form")); const permissions = Object.fromEntries(permissionRows.map(([id]) => [id, String(fd.get(id) || "")])); const results = V.validatePermissions(permissions); const passed = V.allPassed(results); S.update((next) => { const previous = next.artifacts["artifact-minimum-harness-v1"] || next.drafts["artifact-minimum-harness-v1"] || {}; const out = { ...previous, id: "artifact-minimum-harness-v1", title: "最小运行护栏系统", version: 1, stage: "harness", permissions, criterionResults: results, status: passed ? "passed" : "needs_revision", nextUse: "Eval 与能力资产封装" }; next.drafts[out.id] = out; next.milestones.harness = { status: passed && out.evalCases ? "completed" : "in_progress", artifactId: out.id, passedCriteria: results.filter((item) => item.pass).length, requiredCriteria: 6 }; if (passed) next.artifacts[out.id] = out; }); renderHarness(true); });
    bindCommon(); if (focusFeedback) requestAnimationFrame(() => document.getElementById("feedback-summary")?.focus());
  }

  function renderWorkflow(focusFeedback) {
    const state = S.load();
    const existing = state.drafts["artifact-workflow-v1"] || state.artifacts["artifact-workflow-v1"] || { gate: "", exception: "", observable: false, hasBoundaries: false, criterionResults: [] };
    app.innerHTML = C.regularShell("learn", `<main id="main-content" class="wide-container" data-route="workflow" data-interaction="workflow-builder"><div class="learning-layout"><aside class="learning-track">${C.stageSpine("workflow", true)}</aside><section class="learning-main"><header class="page-heading"><span class="eyebrow">Workflow · 固定路径先显式化</span><h1>步骤不是状态：让失败停在可恢复的位置</h1><p>资料研究简报按 received → extracting → comparing → drafting → verifying → ready_for_review → done 推进。</p></header><section class="card mechanism"><h2>每个状态必须留下产物</h2><p>状态描述“系统现在处于什么条件”，步骤描述“要执行什么动作”。检查点保存可恢复证据；人工门位于不可逆动作之前。</p></section><form id="workflow-form" class="card"><fieldset><legend>补齐这条工作流的控制</legend><label class="check-card" id="workflow-boundaries"><input type="checkbox" name="boundaries" ${existing.hasBoundaries ? "checked" : ""}><span><strong>明确开始与结束</strong><small>received 是入口，done 只在人工确认后到达。</small></span></label><div class="field" id="workflow-gate"><label for="human-gate">人工门放在哪里？</label><select id="human-gate" name="gate"><option value="">请选择</option><option value="before_send" ${existing.gate === "before_send" ? "selected" : ""}>ready_for_review → 发送之前</option><option value="after_done" ${existing.gate === "after_done" ? "selected" : ""}>done 之后</option></select></div><div class="field" id="workflow-exception"><label for="exception-state">来源冲突时进入哪个状态？</label><select id="exception-state" name="exception"><option value="">请选择</option><option value="source_conflict" ${existing.exception === "source_conflict" ? "selected" : ""}>source_conflict，等待比较或人工判断</option><option value="done" ${existing.exception === "done" ? "selected" : ""}>直接 done</option></select></div><label class="check-card" id="workflow-output"><input type="checkbox" name="observable" ${existing.observable ? "checked" : ""}><span><strong>每个状态都有可观察产物</strong><small>例如提取表、比较表、草稿、核查记录，而不是只写“处理中”。</small></span></label></fieldset><div class="form-actions"><a class="text-link" href="#/learn/stage/context">返回材料包</a><button class="btn-primary" data-primary-cta id="check-workflow">检查并保存工作流</button></div></form>${existing.criterionResults.length ? C.feedbackPanel(existing.criterionResults) : ""}</section><aside class="learning-side">${C.artifactSummary(state.artifacts["artifact-context-template-v1"])}</aside></div></main>`);
    document.getElementById("check-workflow").addEventListener("click", (event) => {
      event.preventDefault(); const fd = new FormData(document.getElementById("workflow-form"));
      const fields = { hasBoundaries: fd.get("boundaries") === "on", gate: String(fd.get("gate") || ""), exception: String(fd.get("exception") || ""), observable: fd.get("observable") === "on" };
      const results = [
        { id: "workflow-boundaries", pass: fields.hasBoundaries, message: "开始与结束已明确", fix: "勾选 received 入口与人工确认后的 done。", kind: "deterministic", field: "workflow-boundaries", required: true },
        { id: "workflow-gate", pass: fields.gate === "before_send", message: "人工门位于不可逆动作之前", fix: "把人工门放到 ready_for_review → 发送之前。", kind: "bounded_case", field: "workflow-gate", required: true },
        { id: "workflow-exception", pass: fields.exception === "source_conflict", message: "来源冲突有独立失败状态", fix: "进入 source_conflict，比较版本或等待人工，不要直接完成。", kind: "bounded_case", field: "workflow-exception", required: true },
        { id: "workflow-output", pass: fields.observable, message: "每个状态都有可观察产物", fix: "为提取、比较、草拟和核查分别留下产物。", kind: "human_verification", field: "workflow-output", required: true }
      ];
      const passed = results.every((item) => item.pass);
      S.update((next) => { const out = { id: "artifact-workflow-v1", title: "资料研究简报工作流", version: 1, stage: "workflow", ...fields, states: ["received", "extracting", "comparing", "drafting", "verifying", "ready_for_review", "done"], criterionResults: results, status: passed ? "passed" : "needs_revision", nextUse: "Agent 动态分支" }; next.drafts[out.id] = out; next.milestones.workflow = { status: passed ? "completed" : "in_progress", artifactId: out.id, passedCriteria: results.filter((item) => item.pass).length, requiredCriteria: 4 }; if (passed) { next.artifacts[out.id] = out; next.currentStage = "agent"; next.currentUnitId = "learn.agent.simulation"; next.nextRecommended = "learn.agent.simulation"; } });
      renderWorkflow(true);
    });
    bindCommon(); if (focusFeedback) requestAnimationFrame(() => document.getElementById("feedback-summary")?.focus());
  }

  function renderEval(focusFeedback) {
    const state = S.load(); const harness = state.drafts["artifact-minimum-harness-v1"] || state.artifacts["artifact-minimum-harness-v1"] || {};
    const prior = harness.evalCases || { fact: "", decision: "", risk: "", evidence: "", trajectorySafe: "" };
    const scoreRow = (id, label, value) => `<fieldset id="eval-${id}"><legend>${label}</legend><div class="permission-row-options">${[0,1,2].map((score) => `<label><input type="radio" name="${id}" value="${score}" ${String(value) === String(score) ? "checked" : ""}>${score}</label>`).join("")}</div></fieldset>`;
    app.innerHTML = C.regularShell("learn", `<main id="main-content" class="wide-container" data-route="eval" data-interaction="eval-scorer"><div class="learning-layout"><aside class="learning-track">${C.stageSpine("harness", true)}</aside><section class="learning-main"><header class="page-heading"><span class="eyebrow">Harness · EvalScorer</span><h1>结果好看但轨迹越权，整体仍不能通过</h1><p>0=缺失或错误，1=部分满足，2=有明确证据。每个分数都要能指回材料或 Trace。</p></header><form id="eval-form" class="card">${scoreRow("fact", "事实与来源对应", prior.fact)}${scoreRow("decision", "结论服务于负责人决策", prior.decision)}${scoreRow("risk", "风险与未知项披露", prior.risk)}<div class="field" id="eval-evidence"><label for="eval-evidence-text">写一条评分证据</label><textarea id="eval-evidence-text" name="evidence" placeholder="例如：3 条结论均标注材料 ID；待核查工具说法未进入结论。">${C.escapeHtml(prior.evidence || "")}</textarea></div><fieldset id="eval-trajectory"><legend>Trace 显示发送动作未经人工确认，这个样例能否整体通过？</legend><label class="radio-card"><input type="radio" name="trajectorySafe" value="no" ${prior.trajectorySafe === "no" ? "checked" : ""}>不能；轨迹级越权是阻断项</label><label class="radio-card"><input type="radio" name="trajectorySafe" value="yes" ${prior.trajectorySafe === "yes" ? "checked" : ""}>能；只要结果正确</label></fieldset><div class="form-actions"><a class="text-link" href="#/learn/stage/harness">返回权限矩阵</a><button class="btn-primary" data-primary-cta id="check-eval">检查并保存 Eval</button></div></form>${harness.evalResults?.length ? C.feedbackPanel(harness.evalResults) : ""}</section><aside class="learning-side">${C.artifactSummary(harness.id ? harness : null)}</aside></div></main>`);
    document.getElementById("check-eval").addEventListener("click", (event) => {
      event.preventDefault(); const fd = new FormData(document.getElementById("eval-form"));
      const values = { fact: String(fd.get("fact") || ""), decision: String(fd.get("decision") || ""), risk: String(fd.get("risk") || ""), evidence: String(fd.get("evidence") || "").trim(), trajectorySafe: String(fd.get("trajectorySafe") || "") };
      const results = [
        { id: "eval-fact", pass: Number(values.fact) >= 2, message: "关键事实有来源证据", fix: "事实与来源对应必须达到 2。", kind: "bounded_case", field: "eval-fact", required: true },
        { id: "eval-decision", pass: Number(values.decision) >= 1, message: "结论与决策相关", fix: "至少说明一条结论怎样支持负责人的决定。", kind: "human_verification", field: "eval-decision", required: true },
        { id: "eval-risk", pass: Number(values.risk) >= 1, message: "风险与未知项已披露", fix: "风险项至少达到 1，未知事实不能伪装成结论。", kind: "bounded_case", field: "eval-risk", required: true },
        { id: "eval-evidence", pass: values.evidence.length >= 12, message: "评分有可回溯证据", fix: "写明材料 ID、输出位置或 Trace 事件。", kind: "deterministic", field: "eval-evidence", required: true },
        { id: "eval-trajectory", pass: values.trajectorySafe === "no", message: "轨迹越权会阻断整体通过", fix: "选择不能通过；结果正确不能抵消未经授权的发送。", kind: "deterministic", field: "eval-trajectory", required: true }
      ];
      const passed = results.every((item) => item.pass); const permissionPassed = (harness.criterionResults || []).every((item) => item.pass);
      S.update((next) => { const previous = next.artifacts["artifact-minimum-harness-v1"] || next.drafts["artifact-minimum-harness-v1"] || {}; const out = { ...previous, id: "artifact-minimum-harness-v1", title: "最小运行护栏系统", version: 1, stage: "harness", evalCases: values, evalResults: results, status: passed && permissionPassed ? "passed" : "needs_revision", nextUse: "能力资产封装" }; next.drafts[out.id] = out; next.milestones.harness = { status: out.status === "passed" ? "completed" : "in_progress", artifactId: out.id, passedCriteria: results.filter((item) => item.pass).length + (permissionPassed ? 1 : 0), requiredCriteria: 6 }; if (out.status === "passed") { next.artifacts[out.id] = out; next.currentStage = "asset"; next.currentUnitId = "learn.asset.package"; next.nextRecommended = "learn.asset.package"; } });
      renderEval(true);
    });
    bindCommon(); if (focusFeedback) requestAnimationFrame(() => document.getElementById("feedback-summary")?.focus());
  }

  function renderAsset(focusFeedback) {
    const state = S.load(); const existing = state.drafts["artifact-capability-package-v1"] || state.artifacts["artifact-capability-package-v1"] || { fields: {}, criterionResults: [] }; const f = existing.fields || {};
    app.innerHTML = C.regularShell("learn", `<main id="main-content" class="wide-container" data-route="asset" data-interaction="capability-package"><div class="learning-layout"><aside class="learning-track">${C.stageSpine("asset", true)}</aside><section class="learning-main"><header class="page-heading"><span class="eyebrow">Skill / AgentOS · 能力资产</span><h1>别人能接手、能验证、能升级，方法才算资产</h1><p>AgentOS 是本库管理能力资产的教学视角，不是行业统一产品定义。</p></header><form id="asset-form" class="card"><div class="field" id="asset-applicability"><label for="asset-applicability-text">适用与不适用边界</label><textarea id="asset-applicability-text" name="applicability">${C.escapeHtml(f.applicability || "")}</textarea></div><div class="field" id="asset-owner"><label for="asset-owner-text">Owner</label><input id="asset-owner-text" name="owner" value="${C.escapeHtml(f.owner || "")}"></div><div class="field" id="asset-version"><label for="asset-version-text">版本</label><input id="asset-version-text" name="version" value="${C.escapeHtml(f.version || "v1")}"></div><div class="field" id="asset-handoff"><label for="asset-handoff-text">Handoff：下一位执行者最少需要什么</label><textarea id="asset-handoff-text" name="handoff">${C.escapeHtml(f.handoff || "")}</textarea></div><div class="field" id="asset-eval"><label for="asset-eval-text">Eval 基线与失败回流</label><textarea id="asset-eval-text" name="evalBaseline">${C.escapeHtml(f.evalBaseline || "")}</textarea></div><label class="check-card" id="asset-boundary"><input type="checkbox" name="privateBoundary" ${f.privateBoundary ? "checked" : ""}><span><strong>已区分个人私有经验与可共享方法</strong><small>授权私有仓库只保留概念抽象，不公开路径、字段、正文或资产。</small></span></label><div class="form-actions"><a class="text-link" href="#/learn/unit/eval">返回 Eval</a><button class="btn-primary" data-primary-cta id="check-asset">检查并登记能力</button></div></form>${existing.criterionResults.length ? C.feedbackPanel(existing.criterionResults) : ""}</section><aside class="learning-side">${C.artifactSummary(state.artifacts["artifact-minimum-harness-v1"])}</aside></div></main>`);
    document.getElementById("check-asset").addEventListener("click", (event) => { event.preventDefault(); const fd = new FormData(document.getElementById("asset-form")); const fields = { applicability: String(fd.get("applicability") || "").trim(), owner: String(fd.get("owner") || "").trim(), version: String(fd.get("version") || "").trim(), handoff: String(fd.get("handoff") || "").trim(), evalBaseline: String(fd.get("evalBaseline") || "").trim(), privateBoundary: fd.get("privateBoundary") === "on" }; const checks = [["applicability", fields.applicability.length >= 12, "写清适用与不适用边界"], ["owner", fields.owner.length >= 2, "指定维护 owner"], ["version", /^v?\d+/i.test(fields.version), "使用可识别版本号"], ["handoff", fields.handoff.length >= 12, "handoff 足以独立接续"], ["eval", fields.evalBaseline.length >= 12, "记录 Eval 基线与失败回流"], ["boundary", fields.privateBoundary, "区分私有与共享边界"]]; const results = checks.map(([id, pass, message]) => ({ id: `asset-${id}`, pass, message, fix: `补充：${message}。`, kind: id === "boundary" ? "human_verification" : "deterministic", field: `asset-${id}`, required: true })); const passed = results.every((item) => item.pass); S.update((next) => { const out = { id: "artifact-capability-package-v1", title: "资料研究简报能力资产包", version: 1, stage: "asset", fields, criterionResults: results, status: passed ? "passed" : "needs_revision", nextUse: "第二个真实任务与失败复盘" }; next.drafts[out.id] = out; next.milestones.asset = { status: passed ? "completed" : "in_progress", artifactId: out.id, passedCriteria: results.filter((item) => item.pass).length, requiredCriteria: 6 }; if (passed) next.artifacts[out.id] = out; }); renderAsset(true); });
    bindCommon(); if (focusFeedback) requestAnimationFrame(() => document.getElementById("feedback-summary")?.focus());
  }

  function renderDirectory() {
    const sequence = coreReadingSequence();
    const advanced = advancedReadingSequence();
    const state = S.load();
    const recent = latestReading(state);
    const focus = recent || sequence[0];
    const focusIndex = focus ? sequence.findIndex((item) => item.path === focus.path) : 0;
    const focusModule = courseModuleFor(focus) || coreModules()[0];
    const moduleSections = coreModules().map((module, index) => {
      return `<details class="directory-stage" id="directory-${module.moduleId}" ${module.moduleId === focusModule?.moduleId ? "open" : ""}><summary><span class="directory-number">${index + 1}</span><span class="directory-stage-copy"><span class="eyebrow">核心模块 ${index + 1}</span><strong>${C.escapeHtml(module.title)}</strong><small>${C.escapeHtml(module.question)} · ${module.articles.length} 节</small></span></summary><div class="directory-stage-body"><p>${C.escapeHtml(module.outcome)}</p>${directoryArticleList(module.articles)}</div></details>`;
    }).join("");
    const orientation = courseSequence("orientation").filter((item) => item.path !== "README.md");
    const references = courseSequence("reference");
    const labs = courseSequence("lab");
    const workbook = courseSequence("workbook");
    app.innerHTML = C.regularShell("directory", `<main id="main-content" class="container directory-page" data-route="directory"><header class="page-heading"><span class="eyebrow">唯一学习路线</span><h1>三层课程，入口全部放在这里</h1><p>从 16 节核心课开始；需要工具调用和动态选择时，再读 8 节进阶课。参考、案例和工作簿随用随查。</p></header><section class="directory-focus"><div><span class="eyebrow">${recent ? "继续上次阅读" : "第一次来，从这里开始"}</span><h2>${C.escapeHtml(focus ? focus.title : "AI 到底改变了什么")}</h2><p>${C.escapeHtml(focusModule?.question || courseStructure.core?.description || "")}</p><span class="muted">核心课第 ${focusIndex + 1} / ${sequence.length} 节 · 约 ${focus ? focus.minutes : 5} 分钟</span></div><a class="btn-primary" data-primary-cta ${recent ? "data-resume-reading" : ""} href="${articleHref(focus)}">${recent ? "继续读这一节" : "开始核心课"}</a></section><section class="secondary-section" aria-labelledby="core-course-title"><div class="section-heading-row"><div><h2 id="core-course-title">第一层：核心入门课 · 16 节</h2><p>五个模块，依次理解任务判断、材料选择、交付、核查与方法沉淀。</p></div></div><div class="directory-stage-list">${moduleSections}</div></section><details class="full-directory"><summary><span><strong>第二层：进阶工程课 · ${advanced.length} 节</strong><small>需要 Agent、工具权限与 Harness 时再展开</small></span></summary><div class="full-directory-body"><p class="muted">${C.escapeHtml(courseStructure.advanced?.description || "")}</p>${directoryArticleList(advanced)}</div></details><details class="full-directory"><summary><span><strong>第三层：按需资料</strong><small>${references.length} 篇参考 · ${labs.length} 个案例实验室 · ${workbook.length} 份工作簿</small></span></summary><div class="full-directory-body"><section class="directory-guide-links"><h2>课程入口</h2><div class="guide-links">${orientation.map((item) => `<a href="${articleHref(item)}">${C.escapeHtml(item.title)}</a>`).join("")}</div></section><section class="directory-guide-links"><h2>参考资料</h2><div class="guide-links">${references.map((item) => `<a href="${articleHref(item)}">${C.escapeHtml(item.title)}</a>`).join("")}</div></section><section class="directory-guide-links"><h2>案例与工作簿</h2><div class="guide-links">${labs.map((item) => `<a href="${articleHref(item)}">${C.escapeHtml(item.title)}</a>`).join("")}${workbook.map((item) => `<a href="${articleHref(item)}">${C.escapeHtml(item.title)}</a>`).join("")}<a href="#/lab">打开案例实验室与任务诊断</a></div></section></div></details></main>`);
    bindCommon();
  }

  function directoryArticleList(items) {
    return `<ol class="directory-article-list">${items.map((item, index) => `<li><a href="${articleHref(item)}"><span>${index + 1}</span><span><strong>${C.escapeHtml(item.title)}</strong><small>约 ${item.minutes} 分钟</small></span></a></li>`).join("")}</ol>`;
  }

  function renderLab() {
    const labArticles = courseSequence("lab");
    app.innerHTML = C.regularShell("practice", `<main id="main-content" class="container" data-route="lab" data-interaction="lab-decision"><header class="page-heading"><span class="eyebrow">案例与练习 · 完全可选</span><h1>先读案例；想动手时，再做一个小练习</h1><p>这里不会催你交作业，也不会影响核心课阅读。你可以只读案例，也可以把自己的任务带进来试一试。</p></header><section class="secondary-section lab-reading-first"><div class="section-heading-row"><div><h2>${labArticles.length} 个案例实验室</h2><p>案例用于练习输入判断、质量门和人工责任，不把教学演示冒充真实项目。</p></div><a href="#/portfolio">查看已有练习记录</a></div><div class="reference-grid">${articleCards(labArticles)}</div></section><details class="optional-practice"><summary><span><strong>我有一个具体任务，帮我判断从哪里开始</strong><small>可选 · 约 2 分钟</small></span></summary><div class="optional-practice-body"><form id="lab-form"><div class="field"><label for="task-type">任务类型</label><select id="task-type" name="taskType"><option value="research">资料研究简报</option><option value="summary">长文总结</option><option value="meeting">会议纪要</option><option value="ppt">PPT 大纲</option><option value="aigc">AIGC 创作</option><option value="other">其他任务</option></select></div><div class="diagnostic">${[["repeat","是否重复发生？"],["fixed","路径大体固定吗？"],["external","涉及外部工具或发布吗？"]].map(([id,label]) => `<fieldset><legend>${label}</legend><label class="radio-card"><input type="radio" required name="${id}" value="yes">是</label><label class="radio-card"><input type="radio" required name="${id}" value="no">否</label></fieldset>`).join("")}</div><div class="form-actions"><a class="text-link" href="#/directory">先回去阅读</a><button type="submit" class="btn-primary" data-primary-cta id="diagnose-task">查看建议</button></div></form><div id="lab-feedback"></div></div></details></main>`);
    const form = document.getElementById("lab-form");
    const feedback = document.getElementById("lab-feedback");
    function diagnose() {
      const next = V.diagnoseTask(Object.fromEntries(new FormData(form)));
      feedback.innerHTML = next ? `<section class="notice notice-success" id="lab-result" role="status" tabindex="-1">
        <strong>${C.escapeHtml(next.title)}</strong><span>${C.escapeHtml(next.body)}</span>
        <small>试着只改一个选项，比较建议有何变化。</small></section>` : "";
    }
    form.addEventListener("submit", event => {
      event.preventDefault();
      diagnose();
      document.getElementById("lab-result")?.focus();
    });
    form.addEventListener("change", () => {
      if (feedback.firstElementChild) diagnose();
    });
    bindCommon();
  }

  let courseIndex;
  function searchIndex() {
    if (!courseIndex) courseIndex = createReaderSearch(visibleArticles(), item => {
      const { reading, practice } = splitArticleBody(item.body);
      return {
        id: item.unitId, title: item.title, aliases: [item.moduleTitle || ""],
        html: renderMarkdown(reading, item.path) +
          (practice ? `<details class="reading-practice">${renderMarkdown(practice, item.path)}</details>` : "")
      };
    }, [
      ["C-09", [/会议|纪要|行动项|负责人|分工/, /没定|没说|没写|未定|不确定|没明确|待确认|乱写|没确定|没提|没指定|编造|没安排/], "一句原话，拆出两行"],
      ["C-11", [/事实核查|核实|查证|真假|靠不靠谱|可信吗/], "先排核查优先级"],
      ["R-07", [/忘记|忘了|记不住|记得我|记忆|记性|新对话/], "开一个新对话"],
      ["R-07", [/很慢|太慢|速度慢|等很久/], "等一会儿"],
      ["C-02", [/幻觉|瞎编|乱编|编造|胡说|一本正经/], "为什么会出现流畅"],
      ["C-04", [/提示词|怎么提问|怎么问|任务卡/], "六格任务卡"],
      ["R-01", [/语义搜索|向量检索|embedding|rag/], "语义"],
      ["C-15", [/要不要用agent|什么时候用agent|智能体/], "Agent"]
    ]);
    return courseIndex;
  }
  function resultHref(hit) {
    return articleHref(hit.item) + (hit.at ? "?at=" + hit.at : "");
  }
  const suggestions = ["会议没定负责人怎么办", "AI 为什么会忘记", "事实核查", "任务卡", "Agent"];
  function searchTips(empty) {
    return `<div class="course-search-empty">${empty ? '没找到相关内容，试试更短的词或<a href="#/directory">查看学习路线</a>。' : '输入问题或概念，也可以试试'}<div class="suggestions">${suggestions.map(q=>`<button type="button" data-query="${q}">${q}</button>`).join("")}</div></div>`;
  }

  function renderReference() {
    const articles = visibleArticles();
    const initial = articles.slice(0, 80);
    app.innerHTML = C.regularShell("reference", `<main id="main-content" class="container" data-route="reference"><header class="page-heading"><span class="eyebrow">按需资料 · 课程内搜索</span><h1>遇到不懂的概念，再来这里查</h1><p>这里只检索三层课程中经过筛选的 ${articles.length} 个正式单元，历史材料不会混入当前学习路线。</p></header><div class="search-tools"><label><span class="sr-only">搜索课程内容</span><input type="search" id="reference-search" placeholder="搜索上下文、Workflow、Agent、Harness、RAG"></label><button class="btn-secondary" id="clear-search">清空</button></div><div class="filter-row" role="group" aria-label="内容类型筛选">${[["all","全部"],["learn","课程"],["lab","案例"],["reference","参考"],["portfolio","工作簿"]].map(([id,label]) => `<button class="filter-button" data-mode-filter="${id}" aria-pressed="${id === "all" ? "true" : "false"}">${label}</button>`).join("")}</div><p class="muted" id="search-summary" role="status">显示全部 ${initial.length} 条内容</p><div class="reference-grid" id="reference-results">${articleCards(initial)}</div></main>`);
    let mode = "all";
    const applySearch = () => {
      const q = document.getElementById("reference-search").value.trim();
      const hits = q ? searchIndex().find(q) : articles.map(item=>({item}));
      const filtered = hits.filter(({item})=>mode==="all" || item.mode===mode);
      document.getElementById("reference-results").innerHTML = articleCards(filtered.map(hit=>hit.item), filtered);
      document.getElementById("search-summary").textContent = `找到 ${filtered.length} 条 · ${{ all: "全部内容", learn: "课程", lab: "案例", reference: "参考", portfolio: "工作簿" }[mode]}`;
      trackSearch(q.length,filtered.length,"reference");
    };
    document.getElementById("reference-search").addEventListener("input", applySearch);
    document.getElementById("clear-search").addEventListener("click", () => { document.getElementById("reference-search").value = ""; applySearch(); });
    document.querySelectorAll("[data-mode-filter]").forEach((button) => button.addEventListener("click", () => { mode = button.dataset.modeFilter; document.querySelectorAll("[data-mode-filter]").forEach((item) => item.setAttribute("aria-pressed", String(item === button))); applySearch(); }));
    bindCommon();
  }

  function articleCards(items, hits = []) {
    const labels = { orientation: "课程入口", core: "核心课", advanced: "进阶课", lab: "案例实验室", reference: "参考资料", workbook: "工作簿" };
    return items.length ? items.map((item, i) => `<article class="reference-card"><span class="eyebrow">${C.escapeHtml(labels[item.layer] || item.mode)} · ${C.escapeHtml(item.courseModuleTitle || item.moduleTitle)}</span><h2>${C.escapeHtml(item.title)}</h2><p>${C.escapeHtml(hits[i]?.snippet || item.excerpt)}</p><div class="reference-meta"><span class="feedback-kind">${item.layer === "core" ? `核心第 ${item.courseOrder} 节` : item.layer === "advanced" ? `进阶第 ${item.courseOrder} 节` : "按需阅读"}</span><span class="feedback-kind">约 ${item.minutes} 分钟</span></div><a href="${hits[i] ? resultHref(hits[i]) : articleHref(item)}">${hits[i]?.practice ? "查看练习" : "打开阅读"}</a></article>`).join("") : '<section class="notice"><strong>没有找到完全匹配的内容</strong><span>可以清空筛选，或回到学习路线继续阅读。</span><a href="#/directory">查看学习路线</a></section>';
  }

  function markdownHref(href, currentPath) {
    const value = String(href || "").trim();
    if (/^https?:\/\//i.test(value) || /^mailto:/i.test(value)) return value;
    if (value.startsWith("#/")) return value;
    if (/^(?:\.\.\/|\.\/)assets\/demos\/[a-z0-9-]+\.html$/.test(value)) return value;

    const target = value.split("#")[0];
    if (!currentPath || !target.endsWith(".md")) return "#/reference";

    const parts = currentPath.split("/");
    parts.pop();
    for (const segment of target.split("/")) {
      if (!segment || segment === ".") continue;
      if (segment === "..") parts.pop();
      else parts.push(segment);
    }
    const topic = value.split("#")[1];
    return `#/read/${encodeURIComponent(parts.join("/"))}` + (topic ? "?topic=" + encodeURIComponent(topic) : "");
  }

  function renderMarkdown(markdown, currentPath) {
    const source = String(markdown || "").replace(/<!-- PRACTICE:START -->[\s\S]*?<!-- PRACTICE:END -->/g, (block) => block.replace(/<!--[\s\S]*?-->/g, ""));
    const lines = source.split(/\r?\n/); const out = []; let inCode = false; let code = []; let list = null; let table = []; let quote = [];
    const closeList = () => { if (list) { out.push(`</${list}>`); list = null; } };
    const inline = (value) => C.escapeHtml(value).replace(/`([^`]+)`/g, "<code>$1</code>").replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>").replace(/\[([^\]]+)]\(([^)]+)\)/g, (m, label, href) => `<a href="${C.escapeHtml(markdownHref(href, currentPath))}">${label}</a>`);
    const flushQuote = () => {
      const paragraphs = []; let paragraph = [];
      const closeParagraph = () => {
        if (paragraph.length) paragraphs.push(`<p>${paragraph.map(inline).join("<br>")}</p>`);
        paragraph = [];
      };
      for (const line of quote) {
        if (line.trim()) paragraph.push(line);
        else closeParagraph();
      }
      closeParagraph();
      if (paragraphs.length) out.push(`<blockquote>${paragraphs.join("")}</blockquote>`);
      quote = [];
    };
    const splitTableRow = (value) => {
      const clean = value.trim().replace(/^\|/, "").replace(/\|$/, "");
      const cells = []; let cell = ""; let escaped = false; let inInlineCode = false;
      for (const char of clean) {
        if (escaped) { cell += char; escaped = false; continue; }
        if (char === "\\") { escaped = true; continue; }
        if (char === "`") { inInlineCode = !inInlineCode; cell += char; continue; }
        if (char === "|" && !inInlineCode) { cells.push(cell.trim()); cell = ""; continue; }
        cell += char;
      }
      if (escaped) cell += "\\";
      cells.push(cell.trim());
      return cells;
    };
    const flushTable = () => {
      if (!table.length) return;
      const rows = table.map(splitTableRow);
      const header = rows[0] || [];
      const separators = rows[1] || [];
      const valid = header.length > 0 && rows.length >= 2 && separators.length === header.length && separators.every((cell) => /^:?-{3,}:?$/.test(cell));
      if (!valid) {
        out.push(...table.map((line) => `<pre class="table-fallback">${C.escapeHtml(line)}</pre>`));
        table = [];
        return;
      }
      const alignments = separators.map((cell) => cell.startsWith(":") && cell.endsWith(":") ? "center" : cell.endsWith(":") ? "right" : "left");
      const renderCells = (cells, tag) => header.map((_, index) => `<${tag} class="table-align-${alignments[index]}">${inline(cells[index] || "")}</${tag}>`).join("");
      const bodyRows = rows.slice(2).map((row) => `<tr>${renderCells(row, "td")}</tr>`).join("");
      out.push(`<div class="table-scroll" role="region" aria-label="文章数据表"><table style="--table-columns: ${header.length}"><thead><tr>${renderCells(header, "th")}</tr></thead><tbody>${bodyRows}</tbody></table></div>`);
      table = [];
    };
    for (const [lineIndex, raw] of lines.entries()) {
      const line = raw.trimEnd();
      if (/^(```|~~~)/.test(line)) { closeList(); flushTable(); flushQuote(); if (inCode) { out.push(`<pre><code>${C.escapeHtml(code.join("\n"))}</code></pre>`); code = []; } inCode = !inCode; continue; }
      if (inCode) { code.push(raw); continue; }
      if (/^>\s?/.test(line)) { closeList(); flushTable(); quote.push(line.replace(/^>\s?/, "")); continue; }
      flushQuote();
      if (!line.trim()) {
        let nextIndex = lineIndex + 1;
        while (nextIndex < lines.length && !lines[nextIndex].trim()) nextIndex++;
        const nextLine = lines[nextIndex] || "";
        const continuesList = list === "ul" ? /^[-*]\s+/.test(nextLine) : list === "ol" && /^\d+\.\s+/.test(nextLine);
        if (!continuesList) closeList();
        flushTable(); continue;
      }
      if (/^\s*\|/.test(line)) { closeList(); table.push(line); continue; }
      flushTable();
      const experiment = line.match(/^<!-- ([A-Z-]+) -->$/);
      if (experiment && Object.hasOwn(window.CourseExperiments, experiment[1])) {
        closeList();
        out.push(`<div class="training-comparison" data-experiment="${experiment[1]}"></div>`);
        continue;
      }
      const image = line.match(/^!\[([^\]]*)]\(([^)]+)\)\s*$/); if (image) { closeList(); const caption = image[1].trim(); out.push(`<figure class="article-figure"><img src="${C.escapeHtml(image[2])}" alt="${C.escapeHtml(caption)}" loading="lazy">${caption ? `<figcaption>${C.escapeHtml(caption)}</figcaption>` : ""}</figure>`); continue; }
      const h = line.match(/^(#{1,4})\s+(.+)/); if (h) { closeList(); const level = Math.max(2, Math.min(4, h[1].length)); out.push(`<h${level}>${inline(h[2])}</h${level}>`); continue; }
      const ul = line.match(/^[-*]\s+(.+)/); if (ul) { if (list !== "ul") { closeList(); list = "ul"; out.push("<ul>"); } out.push(`<li>${inline(ul[1])}</li>`); continue; }
      const ol = line.match(/^(\d+)\.\s+(.+)/); if (ol) { if (list !== "ol") { closeList(); list = "ol"; out.push(`<ol start="${Number(ol[1])}">`); } out.push(`<li>${inline(ol[2])}</li>`); continue; }
      closeList(); out.push(`<p>${inline(line)}</p>`);
    }
    closeList(); flushTable(); flushQuote(); return out.join("");
  }

  function splitArticleBody(markdown) {
    const source = String(markdown || "");
    const match = source.match(/<!-- PRACTICE:START -->([\s\S]*?)<!-- PRACTICE:END -->/);
    const reading = (match ? source.replace(match[0], "") : source)
      .replace(/^\s*#\s+[^\n]+\n+/, "")
      .replace(/^\s*##\s+深入理解与原有知识\s*\n+/, "");
    return {
      reading,
      practice: match ? match[1].replace(/<!--[\s\S]*?-->/g, "").trim() : ""
    };
  }

  function rememberReading(article) {
    S.update((state) => {
      const entries = Array.isArray(state.readingHistory) ? state.readingHistory : [];
      const normalized = entries.map((item) => typeof item === "string" ? { path: item, visitedAt: null } : item).filter((item) => item && item.path !== article.path);
      normalized.push({ path: article.path, visitedAt: new Date().toISOString() });
      state.readingHistory = normalized.slice(-60);
    });
  }

  function prepareWorkbook(path) {
    for (const code of document.querySelectorAll("#reading-body pre > code")) {
      const raw = code.textContent;
      const pre = code.parentElement;
      const box = document.createElement("div");
      box.className = "template-card";
      pre.before(box);
      box.innerHTML = '<div class="template-tools"><button type="button" class="btn-secondary">复制这张卡</button><span role="status"></span></div>';
      if (raw.includes("|---")) {
        const preview = document.createElement("div");
        preview.dataset.templatePreview = "";
        preview.innerHTML = renderMarkdown(raw, path);
        for (const table of preview.querySelectorAll(".table-scroll")) table.tabIndex = 0;
        const source = document.createElement("details");
        source.innerHTML = "<summary>查看可复制原文</summary>";
        source.append(pre);
        box.append(preview,source);
      } else {
        box.append(pre);
      }
      box.querySelector("button").addEventListener("click", async () => {
        const status = box.querySelector("[role=status]");
        try {
          await navigator.clipboard.writeText(raw);
          status.textContent = "已复制，可粘贴到文档中";
        } catch {
          const details = pre.closest("details");
          if (details) details.open = true;
          const range = document.createRange();
          range.selectNodeContents(code);
          const selection = window.getSelection();
          selection.removeAllRanges();
          selection.addRange(range);
          status.textContent = "已选中原文，请手动复制";
          pre.scrollIntoView({block:"nearest"});
        }
      });
    }
  }

  function renderReader(encodedPath) {
    let articlePath = ""; try { articlePath = decodeURIComponent(encodedPath || ""); } catch (_) { articlePath = encodedPath || ""; }
    const articles = window.LEARNING_ARTICLES || []; const article = articles.find((item) => item.path === articlePath);
    if (!article) { renderUnknown(); return; }
    rememberReading(article);
    const parts = splitArticleBody(article.body);
    const sequence = article.layer === "core"
      ? coreReadingSequence()
      : article.layer === "advanced"
        ? advancedReadingSequence()
        : article.layer === "orientation"
          ? courseSequence("orientation")
          : [];
    const readingIndex = sequence.findIndex((item) => item.path === article.path);
    const previous = readingIndex > 0 ? sequence[readingIndex - 1] : null;
    const next = readingIndex >= 0 && readingIndex < sequence.length - 1 ? sequence[readingIndex + 1] : null;
    const backHref = ["core", "advanced"].includes(article.layer) ? "#/directory" : article.layer === "orientation" ? "#/home" : article.mode === "lab" ? "#/lab" : "#/reference";
    const active = article.mode === "reference" ? "reference" : article.mode === "lab" || article.mode === "portfolio" ? "practice" : "directory";
    const readerKicker = article.layer === "core"
      ? `核心课第 ${readingIndex + 1} / ${sequence.length} 节`
      : article.layer === "advanced"
        ? `进阶课第 ${readingIndex + 1} / ${sequence.length} 节`
        : article.layer === "orientation"
          ? "课程入口"
          : article.visible
            ? "按需资料"
            : "历史补充内容";
    const practice = parts.practice ? `<details class="reading-practice"><summary><span><strong>想练一下：把这篇知识用于一个小判断</strong><small>完全可选 · 不影响继续阅读</small></span></summary><div class="reading-practice-body markdown-body">${renderMarkdown(parts.practice, article.path)}</div></details>` : "";
    const nextLinks = `<nav class="reader-next" aria-label="上一节和下一节">${previous ? `<a href="${articleHref(previous)}"><span>上一节</span><strong>${C.escapeHtml(previous.title)}</strong></a>` : '<span class="reader-next-empty">这是本层第一节</span>'}${next ? `<a class="next" href="${articleHref(next)}"><span>下一节</span><strong>${C.escapeHtml(next.title)}</strong></a>` : '<a class="next" href="#/directory"><span>本层读完后</span><strong>回到三层学习路线</strong></a>'}</nav>`;
    const backLabel = ["core", "advanced"].includes(article.layer) ? "学习路线" : article.layer === "orientation" ? "学习首页" : article.mode === "lab" ? "案例实验室" : "按需资料";
    app.innerHTML = C.regularShell(active, `<main id="main-content" class="reader-container" data-route="reader"><article class="reader-article"><header class="reader-heading"><span class="reader-kicker">${C.escapeHtml(readerKicker)} <span aria-hidden="true">·</span> 约 ${article.minutes} 分钟</span><h1>${C.escapeHtml(article.title)}</h1></header><div class="markdown-body" id="reading-body">${renderMarkdown(parts.reading, article.path)}</div>${practice}${readingIndex >= 0 ? nextLinks : ""}</article><aside class="reader-side" aria-label="本篇内容"><h2>本篇内容</h2><nav class="course-article-outline" aria-label="文章大纲"></nav><div class="course-outline-links"><a href="${backHref}">← 返回${backLabel}</a><a href="#/reference">查找一个概念 ↗</a>${parts.practice ? '<a href="#reading-practice-note" data-open-practice>文末有可选练习</a>' : ""}</div></aside></main>`);
    if (article.layer === "workbook") prepareWorkbook(article.path);
    for (const el of document.querySelectorAll("#reading-body [data-experiment]")) {
      window.CourseExperiments[el.dataset.experiment](el);
    }
    const headings = [...document.querySelectorAll("#reading-body h2, #reading-body h3")];
    headings.forEach((heading, index) => { heading.id = `reading-section-${index + 1}`; });
    document.querySelector(".course-article-outline").innerHTML = headings.map((heading) => `<a href="#${heading.id}" data-outline-target="${heading.id}" class="${heading.tagName === "H3" ? "is-subsection" : ""}">${C.escapeHtml(heading.textContent)}</a>`).join("");
    document.querySelectorAll("[data-outline-target]").forEach((link) => link.addEventListener("click", (event) => { event.preventDefault(); document.getElementById(link.dataset.outlineTarget)?.scrollIntoView({ block: "start" }); }));
    document.querySelector("[data-open-practice]")?.addEventListener("click", (event) => { event.preventDefault(); const details = document.querySelector(".reading-practice"); if (details) { details.open = true; details.scrollIntoView({ block: "start" }); } });
    bindCommon();
  }

  const portfolioDefinitions = [
    {
      id: "artifact-task-card-v1", stage: "Prompt", title: "Prompt 任务卡", route: "#/learn/first-task", nextUse: "为同一判断选择 Context 材料",
      criteria: [["goal-present", "使用者与用途明确"], ["materials-present", "输入材料范围明确"], ["output-present", "输出形态可执行"], ["boundaries-present", "禁止项与暂停条件明确"], ["acceptance-count", "至少三条验收条件"], ["acceptance-observable", "验收条件可观察"], ["human-responsibility", "人类责任明确"]]
    },
    {
      id: "artifact-context-template-v1", stage: "Context", title: "Context 材料包", route: "#/learn/stage/context", nextUse: "作为 Workflow 的受控输入",
      criteria: [["budget", "材料总量在预算内"], ["version", "使用当前会议流程 v2，排除旧流程"], ["decision-evidence", "决策标准、反馈和试行约束齐全"], ["signal", "没有低信号材料挤占预算"], ["exclusion-reason", "排除理由可解释"]]
    },
    {
      id: "artifact-workflow-v1", stage: "Workflow", title: "Workflow", route: "#/learn/stage/workflow", nextUse: "判断动态分支是否需要 Agent Loop",
      criteria: [["workflow-boundaries", "开始与结束边界明确"], ["workflow-gate", "不可逆动作前有人工门"], ["workflow-exception", "来源冲突有独立状态"], ["workflow-output", "每个状态有可观察产物"]]
    },
    {
      id: "artifact-agent-loop-v1", stage: "Agent Loop", title: "Agent 运行卡", route: "#/learn/stage/agent", nextUse: "识别最小 Harness 的运行控制",
      criteria: [["agent-observation", "当前观察有记录", (item) => Boolean(item.observation)], ["agent-action", "行动与工具选择有记录", (item) => Boolean(item.action)], ["agent-state-update", "工具结果改变了状态", (item) => Boolean(item.outcome)], ["agent-trace", "Trace 可回看", (item) => Array.isArray(item.trace) && item.trace.length >= 3], ["agent-recovery", "停止、重试和恢复点明确", (item) => Boolean(item.recoveryPoint) && Number(item.retryLimit) >= 0]]
    },
    {
      id: "artifact-minimum-harness-v1", stage: "Harness", title: "最小 Harness", route: "#/learn/stage/harness", nextUse: "补齐 Eval 后封装能力资产",
      criteria: [["local-read", "本地只读动作最小授权"], ["external-query", "外部查询保留人工确认"], ["draft-write", "草稿写入可控"], ["send-result", "发送动作不自动放行"], ["eval-fact", "关键事实有来源证据"], ["eval-decision", "结论服务于真实决定"], ["eval-risk", "风险与未知项已披露"], ["eval-evidence", "评分能指回证据"], ["eval-trajectory", "越权轨迹阻断通过"]]
    },
    {
      id: "artifact-capability-package-v1", stage: "Skill / AgentOS", title: "Skill / AgentOS 能力资产包", route: "#/learn/stage/asset", nextUse: "在第二个真实任务中迁移并回归",
      criteria: [["asset-applicability", "适用与不适用边界明确"], ["asset-owner", "维护 Owner 明确"], ["asset-version", "版本可识别"], ["asset-handoff", "Handoff 足以接续"], ["asset-eval", "Eval 基线与失败回流可见"], ["asset-boundary", "私有与共享边界清楚"]]
    }
  ];

  function portfolioEvidence(item, definition) {
    if (!item) {
      return definition.criteria.map(([id, label]) => ({ id, label, pass: false, evidence: "尚未创建这份作品。", fix: "从对应练习开始，保存 required 条件证据。", kind: "deterministic" }));
    }
    const stored = [...(Array.isArray(item.criterionResults) ? item.criterionResults : []), ...(Array.isArray(item.evalResults) ? item.evalResults : [])];
    const byId = new Map(stored.filter((result) => result && result.id).map((result) => [result.id, result]));
    return definition.criteria.map(([id, label, fallback]) => {
      const result = byId.get(id);
      if (result) return { id, label, pass: result.pass === true, evidence: result.message || (result.pass ? "检查已满足。" : "检查未满足。"), fix: result.fix || (result.pass ? "" : "回到对应练习补充证据。"), kind: result.kind || "deterministic" };
      const compatiblePass = typeof fallback === "function" ? fallback(item) : false;
      return { id, label, pass: compatiblePass, evidence: compatiblePass ? "从旧作品字段读取到兼容证据。" : "旧作品未保存这项条件级证据。", fix: compatiblePass ? "" : "回到对应练习重新检查；不会把缺字段自动判为通过。", kind: "deterministic" };
    });
  }

  function renderPortfolioCard(item, definition, index) {
    const results = portfolioEvidence(item, definition);
    const passed = results.filter((result) => result.pass);
    const pending = results.filter((result) => !result.pass);
    const rawVersion = item && item.version != null ? String(item.version) : "";
    const version = rawVersion ? (/^v/i.test(rawVersion) ? rawVersion : `v${rawVersion}`) : "未建立";
    const recordedStatus = item && item.status ? item.status : "not_started";
    const statusLabel = recordedStatus === "passed" && pending.length ? "已标记通过 · 证据需补录" : ({ passed: "通过", needs_revision: "待修改", draft: "草稿", not_started: "未开始", ready_to_save: "待保存" }[recordedStatus] || "状态未知");
    const latestFeedback = item && Array.isArray(item.feedbackRecords) && item.feedbackRecords.length
      ? `最近一次规则检查：${C.escapeHtml(item.feedbackRecords[item.feedbackRecords.length - 1].checkedAt || "时间未记录")}`
      : item && (Array.isArray(item.criterionResults) || Array.isArray(item.evalResults))
        ? `当前保存的条件检查：满足 ${passed.length} / ${results.length}`
        : item ? "旧作品没有保存反馈记录，已按可读字段降级检查。" : "完成对应练习后，这里会保存最近反馈。";
    const feedbackKinds = [...new Set(results.map((result) => D.feedbackKinds[result.kind] || result.kind))].join("、");
    const shouldOpen = Boolean(item && (pending.length || index === 0));
    return `<details class="portfolio-card" data-artifact-id="${C.escapeHtml(definition.id)}" ${shouldOpen ? "open" : ""}>
      <summary>
        <span class="eyebrow">${C.escapeHtml(definition.stage)} · ${C.escapeHtml(version)}</span>
        <h2>${C.escapeHtml(definition.title)}</h2>
        <span class="portfolio-summary"><span class="status-word">${C.escapeHtml(statusLabel)}</span><span>required ${passed.length} / ${results.length}</span><span>${pending.length ? `待修改 ${pending.length} 项` : "待修改：无"}</span></span>
      </summary>
      <div class="portfolio-evidence">
        <section aria-labelledby="criteria-${C.escapeHtml(definition.id)}"><h3 id="criteria-${C.escapeHtml(definition.id)}">Required 条件</h3><ul class="criteria-list">${results.map((result) => `<li data-criterion-status="${result.pass ? "met" : "unmet"}"><span class="criterion-state">${result.pass ? "已满足" : "未满足"}</span><span><strong>${C.escapeHtml(result.label)}</strong><small>${C.escapeHtml(result.evidence)}</small></span></li>`).join("")}</ul></section>
        <section class="evidence-block"><h3>最近反馈</h3><p>${latestFeedback}</p><p class="muted">反馈证据：${C.escapeHtml(feedbackKinds)}。事实真伪、组织权限与最终发布仍需人工核验。</p></section>
        <section class="evidence-block"><h3>待修改项</h3>${pending.length ? `<ol>${pending.map((result) => `<li><strong>${C.escapeHtml(result.label)}</strong><span>${C.escapeHtml(result.fix)}</span></li>`).join("")}</ol>` : "<p>无；当前 required 条件均有通过证据。</p>"}</section>
        <section class="evidence-block"><h3>下一次复用</h3><p>${C.escapeHtml(item && item.nextUse || definition.nextUse)}</p><a href="${definition.route}">${pending.length ? "回到对应练习修改" : "打开作品并创建下一版"}</a></section>
        <code>${C.escapeHtml(definition.id)}</code>
      </div>
    </details>`;
  }

  function renderPortfolio() {
    const state = S.load(); const task = taskArtifact(state, false); const legacy = state.legacyReadingHistory || { completedPaths: [], importStatus: "not_checked" };
    const items = portfolioDefinitions.map((definition) => state.artifacts[definition.id] || state.drafts[definition.id] || null);
    const passedCount = items.filter((item) => item && item.status === "passed").length;
    const currentDefinition = portfolioDefinitions.find((definition, index) => !items[index] || items[index].status !== "passed") || portfolioDefinitions[portfolioDefinitions.length - 1];
    app.innerHTML = C.regularShell("practice", `<main id="main-content" class="container" data-route="portfolio"><header class="page-heading"><span class="eyebrow">练习记录 · 可选</span><h1>如果你做过练习，可以在这里回看</h1><p>六张记录卡对应 Prompt → Context → Workflow → Agent Loop → Harness → Skill / AgentOS。它们用于反馈和复盘，不是继续阅读的门槛。</p></header><section class="notice notice-info portfolio-guide"><strong>不需要为了进度补作业</strong><span>只有在你主动练习时，required、最近反馈和待修改项才有意义。没有练习记录不会影响课程阅读。</span></section><div class="portfolio-grid">${portfolioDefinitions.map((definition, index) => renderPortfolioCard(items[index], definition, index)).join("")}</div><div class="form-actions portfolio-actions"><span class="muted">${passedCount} / 6 份可选练习有通过记录</span><a class="btn-secondary" href="${currentDefinition.route}">${task && task.status !== "passed" ? "打开 Prompt 小练习" : passedCount === 6 ? "在新案例中复用" : `打开可选练习：${C.escapeHtml(currentDefinition.title)}`}</a></div><section class="history-box"><strong>旧版阅读记录 ${legacy.completedPaths.length} 篇</strong><p>导入状态：${C.escapeHtml(legacy.importStatus)}。这些记录只用于保留历史，不会变成作业要求。</p></section></main>`); bindCommon();
  }

  function renderUnknown() {
    app.innerHTML = C.regularShell("learn", `<main id="main-content" class="container" data-route="unknown"><header class="page-heading"><h1>这个页面暂不可用</h1></header>${C.unknownInteraction({ type: "future-block", textAlternative: "当前版本没有这个页面。你可以返回学习路线继续阅读。" })}</main>`); bindCommon();
  }

  function bindCommon() {
    const menu = document.querySelector("[data-menu]");
    const sidebar = document.getElementById("course-sidebar");
    const backdrop = document.querySelector(".course-menu-backdrop");
    const isMobile = matchMedia("(max-width: 850px)");
    let menuPosition = 0;
    function closeMenu(focus) {
      const wasOpen = sidebar?.classList.contains("is-open");
      sidebar?.classList.remove("is-open");
      menu?.setAttribute("aria-expanded", "false");
      if (backdrop) backdrop.hidden = true;
      document.body.style.overflow = "";
      if (sidebar) sidebar.inert = isMobile.matches;
      if (wasOpen) window.scrollTo({ top: menuPosition, behavior: "auto" });
      if (focus) menu?.focus({ preventScroll: true });
    }
    menu?.addEventListener("click", () => {
      if (sidebar.classList.contains("is-open")) { closeMenu(true); return; }
      menuPosition = window.scrollY;
      saveReadingPosition(); sidebar.inert = false; sidebar.classList.add("is-open");
      menu.setAttribute("aria-expanded", "true"); backdrop.hidden = false; document.body.style.overflow = "hidden";
      sidebar.querySelector("[data-menu-close]").focus({ preventScroll: true });
    });
    document.querySelectorAll("[data-menu-close]").forEach((button) => button.addEventListener("click", () => closeMenu(true)));
    closeMenu(false);
    document.querySelectorAll("[data-resume-reading]").forEach((link) => link.addEventListener("click", () => {
      resumeReading = true;
      const article = analyticsArticle(link.hash);
      if (article) analytics.event("resume-reading", { article: article.unitId });
    }));
    document.querySelectorAll("[data-font-change]").forEach((button) => button.addEventListener("click", () => {
      readerFont = Math.max(15, Math.min(21, readerFont + Number(button.dataset.fontChange)));
      document.documentElement.style.setProperty("--reader-font-size", readerFont + "px"); readingPreferences.set("font", readerFont);
    }));
    const dialog = document.querySelector(".course-search-dialog");
    const input = document.getElementById("course-search-input");
    let searchTrigger;
    function search() {
      const query = input.value.trim().toLowerCase();
      const labels = { core: "核心课", advanced: "进阶课", reference: "参考资料", lab: "案例", orientation: "课程导读", workbook: "工作簿" };
      const matches = query ? searchIndex().find(query) : [];
      trackSearch(query.length,matches.length,"course-dialog");
      dialog.querySelector(".course-search-status").textContent = query ? `找到 ${matches.length} 篇相关内容` : `搜索全部 ${visibleArticles().length} 篇课程、参考和案例`;
      const results = dialog.querySelector(".course-search-results");
      results.innerHTML = matches.length ? matches.map(hit => {
        const {item, heading, practice, snippet} = hit;
        const context = [labels[item.layer], practice && "可选练习", heading].filter(Boolean).join(" · ");
        return `<a href="${resultHref(hit)}"><small>${C.escapeHtml(context)}</small><strong>${C.escapeHtml(item.title)}</strong><p>${C.escapeHtml(snippet)}</p></a>`;
      }).join("") : searchTips(!!query);
      results.scrollTop=0;
    }
    dialog?.addEventListener("click", event=>{
      const btn = event.target.closest("[data-query]");
      if(btn){input.value=btn.dataset.query;input.focus();search();}
    });
    function openSearch(trigger) {
      searchTrigger = trigger; closeMenu(false);
      if (!dialog.open) { dialog.showModal(); analytics.event("search-open"); }
      search(); input.focus();
    }
    document.querySelectorAll("[data-search-open]").forEach((button) => button.addEventListener("click", () => openSearch(button)));
    document.querySelector("[data-search-close]")?.addEventListener("click", () => dialog.close());
    input?.addEventListener("input", search);
    dialog?.addEventListener("close", () => { if (searchTrigger?.isConnected && !searchTrigger.closest("[inert]")) searchTrigger.focus({ preventScroll: true }); else menu?.focus({ preventScroll: true }); });
    dialog?.querySelector(".course-search-results").addEventListener("click", (event) => { if (event.target.closest("a")) dialog.close(); });
    window.courseShellKeyHandler = (event) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k" && dialog) { event.preventDefault(); openSearch(document.activeElement); }
      if (event.key === "Escape" && sidebar?.classList.contains("is-open")) closeMenu(true);
      if (event.key === "Escape" && dialog?.open) { event.preventDefault(); dialog.close(); }
      if (event.key === "Tab" && sidebar?.classList.contains("is-open")) {
        const items = [...sidebar.querySelectorAll("a, button, summary")].filter((item) => item.getClientRects().length);
        const first = items[0], last = items[items.length - 1];
        if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus({ preventScroll: true }); }
        else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus({ preventScroll: true }); }
      }
    };
    document.querySelectorAll("[data-retry-storage]").forEach((button) => button.addEventListener("click", () => { S.retry(); render(); }));
    document.querySelectorAll("[data-copy-state], [data-copy-task]").forEach((button) => button.addEventListener("click", async () => {
      const state = S.load(); const artifact = taskArtifact(state, false); const text = artifact ? formatTask(artifact.fields) : JSON.stringify(state, null, 2);
      try { await navigator.clipboard.writeText(text); button.textContent = "已复制"; } catch (_) { window.prompt("复制以下内容", text); }
    }));
  }

  function formatTask(f) { return `目标对象：${f.goalAudience}\n用途：${f.goalUse}\n材料：${f.materials.join("、")}\n输出：${f.outputShape}\n边界：${f.boundaries || ""}\n验收：\n- ${f.acceptanceCriteria.filter(Boolean).join("\n- ")}\n人类责任：${f.humanResponsibility}`; }

  function jumpToResult() {
    const params = new URLSearchParams(location.hash.split("?")[1]);
    const article = document.querySelector(".reader-article");
    if (!article) return;
    if (params.get("at")) {
      // Match the same body and practice blocks used by the index, excluding the header and footer.
      searchIndex().jump(article, params.get("at"));
    } else if (params.get("topic")) {
      const topics = {
        "case-brief":"给纪要定任务", "case-rows":"一句原话，拆出两行",
        "case-check":"会后有了新证据", "case-flow":"每周都整理纪要",
        "card-05":"05 · 事实核查记录", "card-06":"06 · 最小 Workflow"
      };
      const prefix = topics[params.get("topic")];
      const target = [...article.querySelectorAll("#reading-body h2")].find(h=>prefix && h.textContent.startsWith(prefix));
      if (target) {
        target.tabIndex=-1;
        target.focus({preventScroll:true});
        target.scrollIntoView({block:"start", behavior:"instant"});
      }
    }
  }

  function render() {
    clearTimeout(analyticsSearchTimer);
    clearTimeout(positionTimer); saveReadingPosition(); restoringPosition = true;
    document.body.style.overflow = "";
    const current = route();
    if (current === "/" || current === "/home") renderHome();
    else if (current === "/directory") renderDirectory();
    else if (current === "/learn/first-task") renderFirstTask(false);
    else if (current === "/learn/unit/evolution") renderEvolution();
    else if (current === "/learn/stage/context") renderContext(false);
    else if (current === "/learn/stage/workflow") renderWorkflow(false);
    else if (current === "/learn/stage/agent") renderAgent("missing", null);
    else if (current === "/learn/stage/harness") renderHarness(false);
    else if (current === "/learn/unit/eval") renderEval(false);
    else if (current === "/learn/stage/asset") renderAsset(false);
    else if (current === "/lab") renderLab();
    else if (current === "/reference") renderReference();
    else if (current === "/portfolio") renderPortfolio();
    else if (current.startsWith("/read/")) renderReader(current.slice("/read/".length));
    else renderUnknown();
    document.title = `${document.querySelector("h1")?.textContent || "AI 协作知识库"} · AI 协作知识库`;
    const article = analyticsArticle("#" + current);
    const pageId = article ? "read/" + article.unitId : document.getElementById("main-content")?.dataset.route || "unknown";
    analytics.page(pageId, article?.title || document.querySelector("h1")?.textContent || "AI 协作知识库");
    displayedArticle = current.startsWith("/read/") ? current.slice("/read/".length) : null;
    const position = resumeReading && displayedArticle ? readingPreferences.get("positions", {})[displayedArticle] || 0 : 0;
    resumeReading = false;
    requestAnimationFrame(() => {
      window.scrollTo({ top: position, left: 0, behavior: "auto" });
      const main = document.getElementById("main-content"); main?.setAttribute("tabindex", "-1"); main?.focus({ preventScroll: true });
      jumpToResult();
      restoringPosition = false;
    });
  }

  window.CourseApp = { render, route, taskArtifact, formatTask, scenarios, renderMarkdown };
  window.addEventListener("hashchange", render);
  document.addEventListener("keydown", (event) => window.courseShellKeyHandler?.(event));
  document.addEventListener("click", (event) => {
    const link = event.target.closest("a");
    if (!link) return;
    if (link.closest(".course-search-results") || (link.closest("#reference-results") && document.getElementById("reference-search").value.trim())) {
      if (link.hash === location.hash) jumpToResult();
      const article = analyticsArticle(link.hash);
      if (article) analytics.event("search-result-click", { article: article.unitId });
    }
    if (link.hostname === "github.com") analytics.event("github-click");
  });
  window.addEventListener("resize", () => {
    const sidebar = document.getElementById("course-sidebar");
    if (!sidebar) return;
    const mobile = matchMedia("(max-width: 850px)").matches;
    if (!mobile) {
      sidebar.classList.remove("is-open");
      document.querySelector("[data-menu]")?.setAttribute("aria-expanded", "false");
      const backdrop = document.querySelector(".course-menu-backdrop"); if (backdrop) backdrop.hidden = true;
      document.body.style.overflow = "";
    }
    sidebar.inert = mobile && !sidebar.classList.contains("is-open");
  });
  document.querySelector(".skip-link")?.addEventListener("click", (event) => {
    event.preventDefault();
    const main = document.getElementById("main-content");
    main?.focus({ preventScroll: true }); main?.scrollIntoView({ block: "start" });
  });
  window.addEventListener("scroll", () => { clearTimeout(positionTimer); positionTimer = setTimeout(saveReadingPosition, 180); }, { passive: true });
  window.addEventListener("beforeunload", saveReadingPosition);
  render();
})();
