(function () {
  "use strict";

  const candidates = ["纪要", "清单", "草稿"];
  const trainingSteps = 8;
  function softmax(scores) {
    const weights = scores.map(score => Math.exp(score));
    const total = weights.reduce((sum, weight) => sum + weight, 0);
    return weights.map(weight => weight / total);
  }

  // Both experiments use the very same training run. Loss is displayed in bits.
  function train() {
    const history = [];
    let scores = [0, 0.4, 0.8];
    for (let step = 0; step <= trainingSteps; step++) {
      const distribution = softmax(scores);
      history.push(distribution);
      if (step < trainingSteps) {
        scores = scores.map((score, i) => score - 0.5 * (distribution[i] - Number(i === 0)));
      }
    }
    return history;
  }
  const snapshots = train();
  const percent = new Intl.NumberFormat("zh-CN", { style: "percent", maximumFractionDigits: 1 });

  function mountCausalWindow(container) {
    const tokens = ["小陈", "把", "讨论", "整理成", "了", "一份", "纪要", "。"];
    container.innerHTML = `
      <label class="experiment-slider">选择题目
        <input type="range" aria-label="选择题目" min="1" max="${tokens.length - 1}" value="6">
        <output></output>
      </label>
      <div class="experiment-tokens" aria-hidden="true"></div>
      <p class="training-comparison-result" role="status"></p>`;
    const slider = container.querySelector("input");
    function render() {
      const position = Number(slider.value);
      container.querySelector("output").textContent = `第 ${position} 题`;
      container.querySelector(".experiment-tokens").innerHTML = tokens.map((token, index) =>
        index < position ? `<span>${token}</span>` : '<span class="masked">遮住</span>'
      ).join("");
      container.querySelector("[role=status]").textContent =
        `模型可见「${tokens.slice(0, position).join("")}」。评分时对照下一格「${tokens[position]}」。`;
    }
    slider.addEventListener("input", render);
    render();
  }

  function mountTrainingComparison(container) {
    container.setAttribute("data-training-comparison", "");
    const targetIndex = 0;

    container.innerHTML = `
      <p class="training-comparison-input"><strong>固定输入</strong> 小陈把讨论整理成了一份____。</p>
      <fieldset>
        <legend>选择模型</legend>
        <label><input type="radio" name="training-snapshot" value="0" checked>训练前</label>
        <label><input type="radio" name="training-snapshot" value="${trainingSteps}">训练后（${trainingSteps} 步）</label>
        <button type="button" class="btn-secondary">训练一步</button>
      </fieldset>
      <dl class="training-comparison-probabilities" aria-label="下一词概率"></dl>
      <p class="training-comparison-result" role="status"></p>`;
    const advance = container.querySelector("button");
    const radios = container.querySelectorAll("input");
    let step = 0;
    function render(position) {
      step = position;
      radios.forEach((radio) => { radio.checked = Number(radio.value) === step; });
      advance.disabled = step === trainingSteps;
      const distribution = snapshots[step];
      const mostLikely = candidates[distribution.indexOf(Math.max(...distribution))];
      container.querySelector("dl").innerHTML = candidates.map((word, index) => {
        const probability = distribution[index];
        return `<div><dt>${word}</dt><dd><span>${percent.format(probability)}</span><span class="training-comparison-bar" aria-hidden="true"><span style="width: ${probability * 100}%"></span></span></dd></div>`;
      }).join("");
      const loss = -Math.log2(distribution[targetIndex]);
      container.querySelector("[role=status]").textContent =
        `第 ${step} 步，最高概率是「${mostLikely}」。「纪要」的损失为 ${loss.toFixed(2)} bit。`;
    }
    container.querySelector("fieldset").addEventListener("change", (event) => render(Number(event.target.value)));
    advance.addEventListener("click", () => render(step + 1));
    render(0);
  }

  function mountSamplingComparison(container) {
    const words = ["决定", "结论", "结果"];
    const base = [0.5, 0.3, 0.2];
    const point = 0.55;
    container.innerHTML = `
      <label class="experiment-slider">温度
        <input type="range" aria-label="温度" min="0.2" max="2" step="0.1" value="1">
        <output></output>
      </label>
      <label class="experiment-slider">Top-p
        <input type="range" aria-label="Top-p" min="0.1" max="1" step="0.05" value="1">
        <output></output>
      </label>
      <div class="sampling-track" aria-hidden="true"></div>
      <div class="sampling-key"></div>
      <p class="training-comparison-result" role="status"></p>
      <button type="button" class="btn-secondary">恢复默认</button>`;
    const [temperature, topP] = container.querySelectorAll("input");
    const [temperatureValue, topPValue] = container.querySelectorAll("output");
    const track = container.querySelector(".sampling-track");
    track.style.setProperty("--sample-position", percent.format(point));
    function render() {
      temperatureValue.textContent = temperature.valueAsNumber.toFixed(1);
      topPValue.textContent = topP.valueAsNumber.toFixed(2);
      // Temperature preserves the descending order of these three candidates.
      const weights = base.map((probability) => probability ** (1 / temperature.valueAsNumber));
      const threshold = topP.valueAsNumber * weights.reduce((sum, weight) => sum + weight, 0);
      let kept = 0;
      const retained = weights.map((weight) => {
        if (kept >= threshold - 1e-12) return 0;
        kept += weight;
        return weight;
      });
      const distribution = retained.map((weight) => weight / kept);
      track.innerHTML = distribution.map((probability) => `<span style="width: ${probability * 100}%"></span>`).join("");
      container.querySelector(".sampling-key").innerHTML = words.map((word, index) =>
        `<span>${word} ${percent.format(distribution[index])}</span>`
      ).join("");
      let cumulative = 0;
      const selected = distribution.findIndex((probability) => {
        cumulative += probability;
        return point < cumulative;
      });
      container.querySelector("[role=status]").textContent =
        `固定落点 ${point}，本次选中「${words[selected]}」。`;
    }
    container.addEventListener("input", render);
    container.querySelector("button").addEventListener("click", () => {
      temperature.value = temperature.defaultValue;
      topP.value = topP.defaultValue;
      render();
    });
    render();
  }

  // Inputs stay mounted so a keyboard user can change one variable at a time.
  function panel(root, title, markup) {
    root.classList.add("primer");
    root.innerHTML = `<div class="primer-head"><strong>${title}</strong>
      <button type="button" data-reset>重置</button></div>${markup}`;
    return selector => root.querySelector(selector);
  }

  function choices(name, legend, labels) {
    return `<fieldset class="primer-tabs"><legend>${legend}</legend>${labels.map((text, i) =>
      `<label><input type="radio" name="${name}" value="${i}" ${i ? "" : "checked"}>${text}</label>`
    ).join("")}</fieldset>`;
  }

  function resetInputs(root) {
    for (const input of root.querySelectorAll("input")) input.checked = input.defaultChecked;
    for (const select of root.querySelectorAll("select")) select.selectedIndex = 0;
    for (const details of root.querySelectorAll("details")) details.open = false;
  }

  function mountClaims(root) {
    const cases = [
      ["负责人待定。", "原话只说“负责人待定”，没有给出姓名。"],
      ["王敏去问小陈有没有空，谁来改下次再定。", "“王敏去问”只确认了询问人。修改人还没定。"],
      ["王敏确认由自己负责修改。", "“王敏确认由自己负责修改”直接说明了分工。"]
    ];
    const find = panel(root, "核对草稿 · 教学案例", `
      ${choices("minutes-case", "切换会议记录", ["记录一", "记录二", "记录三"])}
      <div class="primer-note" data-original></div>
      <fieldset class="claim-fields"><legend>点选所有缺少依据的片段</legend>
      ${["任务", "负责人", "截止时间"].map((field, i) =>
        `<div><span>${field}</span>${[["修改登录页文案"], ["王敏"], ["下周","五 18:00"]][i].map(text =>
          `<button type="button" aria-pressed="false" data-part>${text}</button>`).join("")}</div>`).join("")}
      </fieldset>
      <button class="btn-primary" type="button" data-check>核对原话</button>
      <div role="status"></div>`);
    const parts = [...root.querySelectorAll("[data-part]")];
    function render(checked) {
      const index = Number(find("[name=minutes-case]:checked").value);
      find("[data-original]").textContent = "下周完成登录页文案修改，" + cases[index][0];
      const readings = [
        [true, "“登录页文案修改”说清了任务。"],
        [index === 2, cases[index][1]],
        [true, "“下周完成”给出了时间范围。"],
        [false, "记录没有定到星期五，更没有写 18:00。保留“下周”即可。"]
      ];
      const feedback = [];
      parts.forEach((button, i) => {
        const [supported, reason] = readings[i];
        const picked = button.getAttribute("aria-pressed") === "true";
        button.removeAttribute("data-verdict");
        if (!checked) return;
        button.dataset.verdict = supported ? "keep" : "remove";
        const action = supported ? (picked ? "误选" : "保留") : (picked ? "找到了" : "漏选");
        feedback.push(`<div><b>${action} · ${button.textContent}</b>　${reason}</div>`);
      });
      find("[role=status]").innerHTML = checked ? `<div class="primer-note">可以写成「${index === 2 ? "王敏" : "负责人待确认，"}下周完成登录页文案修改」。</div>
        <div class="primer-reasons">${feedback.join("")}</div>` : "";
    }
    function clear() {
      parts.forEach(button => button.setAttribute("aria-pressed", "false"));
      render(false);
    }
    parts.forEach(button => button.onclick = () => {
      button.setAttribute("aria-pressed", String(button.getAttribute("aria-pressed") !== "true"));
      render(false);
    });
    find("[data-check]").onclick = () => render(true);
    root.onchange = clear;
    find("[data-reset]").onclick = () => { resetInputs(root); clear(); };
    clear();
  }

  function mountPrefix(root) {
    const find = panel(root, "换前文 · 简化计算", `
      ${choices("prefix", "小陈整理了什么？", ["会议讨论", "出发物品"])}
      <div class="primer-note" data-sentence></div>
      <label><input type="checkbox" checked>让模型 B 读取前面的词</label>
      <div class="primer-columns" data-models></div>
      <div role="status" class="primer-note"></div>
      <details><summary>查看模型 B 的计算</summary><div data-math></div></details>`);
    function column(label, distribution) {
      const peak = Math.max(...distribution);
      return `<div class="primer-sheet"><strong>${label}</strong>${distribution.map((prob, i) =>
        `<div class="prefix-score ${prob === peak ? "winner" : ""}"><span>${candidates[i]}</span><span>${percent.format(prob)}</span>
        <span class="training-comparison-bar"><span style="width:${prob * 100}%"></span></span></div>`).join("")}</div>`;
    }
    function render() {
      const goods = find("[name=prefix]:checked").value === "1";
      const reading = find("input[type=checkbox]").checked;
      const value = goods ? 0.4 : 0.8;
      // Masking the earlier position leaves all the attention on 一份.
      const x = reading ? 0.75 * value + 0.25 * 0.2 : 0.2;
      const logits = [8 * (x - 0.5), 8 * (0.5 - x), -1];
      const dist = softmax(logits);
      const top = candidates[dist.indexOf(Math.max(...dist))];
      find("[data-sentence]").innerHTML = `小陈把<mark>${goods ? "物品" : "讨论"}</mark>整理成了一份____。`;
      find("[data-models]").innerHTML = column("A · 固定第八步", snapshots[trainingSteps]) + column(reading ? "B · 读取前文" : "B · 只看“一份”", dist);
      find("[role=status]").textContent = `A 始终选“纪要”。B 算出的坐标为 ${x.toFixed(2)}，最可能接“${top}”。` +
        (!reading ? "现在换个场景，两栏都不会变。即使碰巧选对，也没用到场景。" :
          goods ? "前文变了，只有 B 改了选择。" : "现在两栏都选“纪要”。试试换成物品。");
      find("[data-math]").textContent = (reading ? `沿用上面的权重，x = 0.75 × ${value} + 0.25 × 0.2` : "遮住前面的词，权重全部给“一份”，x = 1 × 0.2") +
        ` = ${x.toFixed(2)}。人为设定“纪要”得 8 × (x − 0.5) 分，“清单”取相反数，“草稿”固定为 −1 分。把这三个分数（${logits.map(n => n.toFixed(1)).join("、")}）送入 Softmax，就得到 B 栏的概率。`;
    }
    root.onchange = render;
    find("[data-reset]").onclick = () => { resetInputs(root); render(); };
    render();
  }

  function mountMemory(root) {
    const sources = [
      ["request", "当前消息", "照上次的格式整理吧。"],
      ["record", "周四附件", "暂缓发布。王敏说“我去问问小陈有没有空，谁来改文案下次再定”。"],
      ["past", "周一摘要", "王敏负责整理上次访谈。"],
      ["preference", "保存的偏好", "按决定、行动项、待确认三栏写。"],
      ["template", "知识库模板", "本项目用这三栏，另附记录出处。"]
    ];
    const find = panel(root, "拆开对话 · 教学模拟", `
      <div class="primer-columns">
        <fieldset class="memory-list"><legend>本轮送入的内容</legend>${sources.map(([key, label, text]) =>
          `<label><input type="checkbox" name="${key}" ${key === "template" ? "" : "checked"}>
            <span><b>${label}</b><small>${text}</small></span></label>`).join("")}
        </fieldset>
        <div class="primer-sheet"><strong>模拟回复</strong><div role="status"></div></div>
      </div>
      <button type="button" class="btn-secondary" data-new>开启新对话</button>
      <div class="primer-caption">本例在新对话中重发同一句话，保留已启用的偏好。旧摘要、附件和检索结果需重新提供。训练得到的写作能力保持不变。实际产品的设置会有差异。</div>`);
    const box = key => find(`[name="${key}"]`);
    function render() {
      const [request, record, past, preference, template] = sources.map(([key]) => box(key).checked);
      const formatted = preference || template;
      let reply;
      if (!request) {
        reply = "还没有收到整理指令。请告诉我想怎样处理这些材料。";
      } else if (!record) {
        reply = (formatted ? "三栏格式已知。" : "上次用的格式还不清楚。") + "请提供本次会议记录，才能确认这次的决定与分工。";
      } else if (formatted) {
        reply = "<b>决定</b>暂缓发布。<b>行动项</b>王敏询问小陈是否有空。<b>待确认</b>谁负责修改文案？" +
          (template ? "<b>出处</b>周四会议记录。" : "");
      } else {
        reply = "暂缓发布。王敏去问小陈有没有空，修改人还没定。请补充上次的格式。";
      }
      const basis = [
        template ? (preference ? "偏好和模板都给出了三栏，出处要求来自模板。" : "只靠模板也能恢复三栏。") :
          preference ? "三栏来自保存的偏好。" : "模型会写纪要，仍缺上次的具体格式。",
        record ? "周四附件里，王敏答应的是询问。" : "本轮缺少周四原文。",
        past ? "周一的分工只适用于上次访谈。" : "拿掉旧摘要不影响本次分工。"
      ];
      find("[role=status]").innerHTML = `<div class="memory-reply">${reply}</div><div class="primer-caption">${basis.join("")}</div>`;
    }
    root.onchange = render;
    find("[data-new]").onclick = () => {
      box("request").checked = true;
      for (const key of ["record", "past", "template"]) box(key).checked = false;
      render();
    };
    find("[data-reset]").onclick = () => { resetInputs(root); render(); };
    render();
  }

  // Coordinates are teaching inputs. Ranking and angles are calculated locally.
  const records = [
    ["A", "注册时验证码一直收不到", [0.95, 0.05]],
    ["B", "短信码没发过来，卡在登录页", [0.92, 0.08]],
    ["C", "二次验证总是失败，无法进入后台", [0.88, 0.12]],
    ["D", "页面字段太多，不知道哪些必填", [0.06, 0.90]],
    ["E", "表单要填的信息太复杂", [0.08, 0.93]],
    ["F", "发票还在审核中", [0.08, 0.08]],
    ["G", "旧版说明 · 登录短信延迟请联系旧服务台", [0.96, 0.08]]
  ];
  const queries = [
    ["登录时没收到短信", "短信", [0.96, 0.08]],
    ["表单填起来很麻烦", "表单", [0.12, 0.94]]
  ];
  function cosine([x, y], [u, v]) {
    return (x * u + y * v) / (Math.hypot(x, y) * Math.hypot(u, v));
  }

  function directionMap(items, selected, vector) {
    // Use different radii to keep near-parallel vectors legible even on narrow screens.
    const radii = [218, 168, 118, 181, 125, 154, 68];
    function point([x, y], radius) {
      const scale = radius / Math.hypot(x, y);
      return [26 + x * scale, 220 - y * scale];
    }
    const [qx, qy] = point(vector, 194);
    return `<svg class="direction-map" viewBox="0 0 286 250" aria-hidden="true">
      <path d="M26 18V220H264" stroke="#a7b7ad" fill="none"/>
      <g fill="#53695c" font-size="12"><text x="14" y="16">表单负担 ↑</text><text x="191" y="242">验证登录 →</text></g>
      ${items.map(([, , v], i) => {
        const [x,y] = point(v, radii[i]);
        return `<path d="M26 220L${x} ${y}" stroke="#a7b7ad" fill="none"/>`;
      }).join("")}
      <path d="M26 220L${qx} ${qy}" stroke="#b54708" stroke-width="3" stroke-dasharray="4 3"/>
      ${items.map(([id,,v], i) => {
        const [x,y] = point(v, radii[i]);
        const picked = selected.includes(id);
        return `<circle cx="${x}" cy="${y}" r="12" fill="${picked ? "#276655" : "#fffefa"}" stroke="#276655"/>
          <text x="${x}" y="${y+4.5}" text-anchor="middle" fill="${picked ? "white" : "#205543"}" font-weight="600" font-size="13">${id}</text>`;
      }).join("")}
      <circle cx="26" cy="220" r="4" fill="#526b62"/></svg>`;
  }

  function mountRetrieval(root) {
    const find = panel(root, "语义地图 · 二维教学向量", `
      <label class="query-picker">搜一搜<select aria-label="选择查询">${queries.map(([text]) =>
        `<option>${text}</option>`).join("")}</select></label>
      <fieldset class="guess-list"><legend>先勾选你想找回的反馈，再对照检索结果</legend>
      ${records.slice(0,6).map(([id,text]) => `<label><input type="checkbox" name="guess" value="${id}"><b>${id}</b> ${text}</label>`).join("")}
      </fieldset>
      <button type="button" class="btn-primary" data-open aria-expanded="false">打开地图与检索结果</button>
      <div data-search hidden>
        ${choices("engine", "比较搜法", ["关键词匹配", "语义检索"])}
        <label><input type="checkbox" name="outdated">加入过期说明 G</label>
        <label class="query-picker">最多显示<select name="limit" aria-label="结果数量"><option>3</option><option>1</option><option>5</option></select> 条</label>
        <div class="primer-columns"><div data-map></div><div class="primer-sheet" role="status"></div></div>
        <div class="primer-caption">橙色虚线代表查询，实心点代表入选结果。各点从左下角出发，只比较方向，沿线错开放置方便看清字母。坐标为教学设定。</div>
        <details><summary>查看坐标与计算方法</summary><div data-vectors></div></details>
      </div>`);
    const search = find("[data-search]");
    function render() {
      if (search.hidden) return;
      const [query, keyword, vector] = queries[find("select").selectedIndex];
      const semantic = find("[name=engine]:checked").value === "1";
      const limit = Number(find("[name=limit]").value);
      const items = find("[name=outdated]").checked ? records : records.slice(0, -1);
      const ranked = items.map(([id, text, pair]) => ({id, text, score: cosine(pair, vector)}));
      const hits = (semantic ? ranked.sort((a,b) => b.score - a.score) :
        ranked.filter(row => row.text.includes(keyword))).slice(0,limit);
      const selected = hits.map(row => row.id);
      const guess = [...root.querySelectorAll("[name=guess]:checked")].map(node => node.value);
      const missed = guess.filter(id => !selected.includes(id));
      const overlap = guess.filter(id => selected.includes(id));
      find("[data-map]").innerHTML = directionMap(items, selected, vector);
      const lead = semantic ? "按余弦相似度排序" : `只匹配“${keyword}”`;
      const comparison = guess.length ? `你选的反馈中，找回了 ${overlap.join("、") || "0 条"}。${missed.length ? "未找回 " + missed.join("、") + "。" : ""}` : "";
      const hint = selected.includes("G") ? "G 已过期。即使排在前面，也要先查现行说明。" :
        semantic ? "多取几条，看看从哪一条开始偏题。相似度不能当作正确率。" :
        "换到语义检索，看看哪些不同说法也能入选。";
      find("[role=status]").innerHTML = `<strong>${lead}</strong>${hits.map(({id,text,score}) =>
        `<div class="retrieval-hit"><b>${id} ${semantic ? score.toFixed(5) : "· 命中"}</b>${text}</div>`).join("")}
        <div class="primer-caption">${comparison}${hint}</div>`;
      find("[data-vectors]").textContent = `“${query}”取 [${vector.join(", ")}]。${items.map(([id,,v]) =>
        id + " [" + v.join(", ") + "]").join("，")}。两向量对应分量相乘后求和，再除以两者长度的乘积。关键词模式按原顺序保留含指定字串的记录。`;
    }
    root.onchange = event => {
      if (event.target === find("select")) {
        root.querySelectorAll("[name=guess]").forEach(node => node.checked = false);
      }
      render();
    };
    const open = find("[data-open]");
    function show(visible) {
      search.hidden = !visible;
      open.setAttribute("aria-expanded", String(visible));
      open.textContent = visible ? "收起地图与检索结果" : "打开地图与检索结果";
      render();
    }
    open.onclick = () => show(search.hidden);
    find("[data-reset]").onclick = () => { resetInputs(root); show(false); };
  }

  window.CourseExperiments = {
    "CAUSAL-WINDOW": mountCausalWindow,
    "TRAINING-COMPARISON": mountTrainingComparison,
    "SAMPLING-COMPARISON": mountSamplingComparison,
    "CLAIM-CHECK": mountClaims,
    "PREFIX-TEST": mountPrefix,
    "MEMORY-SOURCES": mountMemory,
    "RETRIEVAL-MAP": mountRetrieval
  };
})();
