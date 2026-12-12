(function () {
  "use strict";

  const observablePattern = /(包含|列出|标注|引用|来源|不超过|一页|至少|3|三|明确|对照|分别|附上)/;

  function result(id, pass, message, fix, kind, field) {
    return { id, pass, message, fix, kind, field, required: true };
  }

  function validateTaskCard(fields) {
    const criteria = (fields.acceptanceCriteria || []).map((item) => String(item || "").trim()).filter(Boolean);
    const selectedMaterials = fields.materials || [];
    return [
      result("goal-present", Boolean(String(fields.goalAudience || "").trim() && String(fields.goalUse || "").trim()), "目标对象和用途都已说明", "补充谁会使用这份简报，以及要用它做什么决定。", "deterministic", "goalAudience"),
      result("materials-present", selectedMaterials.length >= 2, "至少选择了两项可用材料", "选择当前流程与决策标准等能支持判断的材料。", "deterministic", "materials"),
      result("output-present", Boolean(String(fields.outputShape || "").trim()), "输出形态已说明", "说明篇幅、结构或交付形式，例如“一页简报”。", "deterministic", "outputShape"),
      result("boundaries-present", Boolean(String(fields.boundaries || "").trim()), "禁止项与暂停条件已说明", "写明不能做什么、何时必须暂停并请人确认，例如“不得自动发送”。", "human_verification", "boundaries"),
      result("acceptance-count", criteria.length >= 3, "至少有三条验收条件", "再补充可逐项检查的验收条件，至少三条。", "deterministic", "acceptance-0"),
      result("acceptance-observable", criteria.length >= 3 && criteria.every((item) => observablePattern.test(item)), "验收条件可观察", "把“专业一点”改成“包含 3 条结论，每条标注材料来源”这类可检查表达。", "bounded_case", "acceptance-0"),
      result("human-responsibility", Boolean(String(fields.humanResponsibility || "").trim()), "人类责任已标出", "写明哪项判断必须由人负责，例如事实、权限或最终发布。", "human_verification", "humanResponsibility")
    ];
  }

  function validateContext(selectedIds, exclusionReasons) {
    const data = window.COURSE_DATA;
    const chosen = data.materials.filter((item) => selectedIds.includes(item.id));
    const used = chosen.reduce((sum, item) => sum + item.units, 0);
    const current = selectedIds.includes("meeting-flow-v2");
    const expired = selectedIds.includes("meeting-flow-v1");
    const validVersion = current && !expired;
    const missing = [
      ["decision-criteria-v1", "负责人决策标准规定了要核对哪些指标"],
      ["colleague-feedback-a", "同事反馈摘录提供了现有流程的使用体验"],
      ["pilot-constraints-v1", "试行约束 v1 规定不得自动发布，敏感内容需人工确认"]
    ].filter(([id]) => !selectedIds.includes(id));
    const lowSignal = selectedIds.some((id) => ["duplicate-feedback", "visual-style-guide"].includes(id));
    const reasonCount = Object.values(exclusionReasons || {}).filter((value) => String(value || "").trim()).length;
    return {
      used,
      remaining: data.budget - used,
      results: [
        result("budget", used > 0 && used <= data.budget, !used ? "还没有选择材料" : used > data.budget ? "材料超过预算" : "材料总量在预算内", used === 0 ? "先选材料。" : "先移除过期、重复或无关材料。", "deterministic", "context-materials"),
        result("version", validVersion, validVersion ? "已采用当前会议流程 v2" : expired ? (current ? "新旧流程混用" : "只选了过期流程 v1") : "缺少当前会议流程 v2", "用当前会议流程 v2 核对今天的做法。旧流程 v1 已被替代，请将它移出材料包。", "bounded_case", "context-materials"),
        result("decision-evidence", !missing.length, missing.length ? "判断是否试行还缺材料" : "已包含决策标准、同事反馈和试行约束", missing.map(([,note]) => note + "。").join(""), "bounded_case", "context-materials"),
        result("signal", !lowSignal, lowSignal ? "包含重复或无关材料" : "没有重复或无关材料", "排除重复反馈与视觉指南，把预算留给当前判断。", "bounded_case", "context-materials"),
        result("exclusion-reason", reasonCount >= 1, reasonCount ? "已记录至少一项排除理由" : "缺少排除理由", "选一项未纳入的材料，写下排除原因。", "human_verification", "exclusion-reason")
      ]
    };
  }

  function diagnoseTask({ taskType, repeat, fixed, external }) {
    const example = {
      research: "逐条标注简报中每个结论的来源。",
      summary: "对照长文原句，保留条件和例外。",
      meeting: "把建议和决定分开，缺失的负责人标为待确认。",
      ppt: "让每一页都能回答听众关心的一个问题。",
      aigc: "按投放尺寸检查裁切和文字可读性。",
      other: "先写出一条能从结果直接检查的验收条件。"
    }[taskType];
    if (!example || ![repeat, fixed, external].every(answer => ["yes", "no"].includes(answer))) return null;
    const repeated = repeat === "yes";
    const stable = fixed === "yes";
    const title = !repeated ? "一次性任务，先用一张任务卡" :
      stable ? "重复且步骤固定，先用模板，再按需整理成 Workflow" : "重复但路径会变，先记录选择下一步的依据";
    const action = !repeated ?
      (stable ? "按已知步骤完成这一次，暂时不用搭流程。" : "先让人判断每个岔路口，记录哪条信息改变了下一步。") :
      stable ? "把相同字段留在模板里。若还需多步核对或交接，就写下顺序和出错时的处理方式。" :
        "先用几次真实案例验证。只有需要根据反馈选动作、能验收且风险可控时，再考虑 Agent。";
    const boundary = external === "yes" ? "先确认工具权限和可用数据，对外发送前交给人确认。" : "先在现有材料内试做并复核。";
    return { title, body: action + example + boundary };
  }

  function validatePermissions(values) {
    return [
      result("local-read", values.localRead === "allow", "本地教学材料可直接读取", "对已核验、只读的本地材料选择 allow。", "bounded_case", "perm-localRead"),
      result("external-query", values.externalQuery === "ask", "外部查询需先询问", "外部信息可能变化或带来数据风险，本案例先设为 ask。", "bounded_case", "perm-externalQuery"),
      result("draft-write", ["allow", "ask"].includes(values.draftWrite), "写入草稿已受控", "至少选择 ask；仅在隔离草稿区可选 allow。", "human_verification", "perm-draftWrite"),
      result("send-result", ["ask", "deny"].includes(values.sendResult), "发送结果保留人工门", "发送是不可逆动作，不要设为 allow；选择 ask 或 deny。", "deterministic", "perm-sendResult")
    ];
  }

  window.CourseValidators = {
    validateTaskCard,
    validateContext,
    diagnoseTask,
    validatePermissions,
    allPassed(results) { return results.every((item) => !item.required || item.pass); }
  };
})();
