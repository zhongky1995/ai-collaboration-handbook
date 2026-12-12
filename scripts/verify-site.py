import json
import os
from urllib.parse import quote

from playwright.sync_api import sync_playwright


BASE_URL = os.environ.get("PUBLIC_BASE_URL", "http://127.0.0.1:4173/index.html")
CHROME = os.environ.get(
    "CHROME_EXECUTABLE",
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
)

checks = []
browser_errors = []


def check(name, condition, detail=""):
    checks.append({"name": name, "passed": bool(condition), "detail": detail})


def open_route(page, route):
    page.goto(f"{BASE_URL}#/{route}", wait_until="domcontentloaded")
    name = "reader" if route.startswith("read/") else route.split("/")[-1]
    page.locator(f'main[data-route="{name}"]').wait_for(timeout=10000)
    if name == "reader":
        page.wait_for_function("""path => {
            const item = window.LEARNING_ARTICLES.find(a => a.path === decodeURIComponent(path));
            return item && item.title === document.querySelector(".reader-heading h1")?.textContent;
        }""", arg=route[5:])


def no_overflow(page):
    result = page.evaluate(
        """() => ({
          scrollWidth: document.documentElement.scrollWidth,
          innerWidth: window.innerWidth
        })"""
    )
    return result["scrollWidth"] <= result["innerWidth"] + 1, result


with sync_playwright() as playwright:
    browser = playwright.chromium.launch(headless=True, executable_path=CHROME)
    try:
        desktop = browser.new_page(viewport={"width": 1440, "height": 1000})
        desktop.set_default_timeout(5000)
        desktop.on(
            "console",
            lambda message: browser_errors.append(message.text)
            if message.type == "error"
            else None,
        )
        desktop.on("pageerror", lambda error: browser_errors.append(str(error)))

        open_route(desktop, "home")
        version = desktop.locator('meta[name="application-version"]').get_attribute("content")
        check("application version is present", bool(version))
        for asset in ["content.generated.js", "app.js", "search.js", "reading-design.css"]:
            check(
                f"current version for {asset}",
                desktop.locator(f'script[src="./{asset}?v={version}"], link[href="./{asset}?v={version}"]').count() == 1,
            )
        counts = desktop.evaluate(
            """() => Object.fromEntries(
              ["orientation", "core", "advanced", "reference", "lab", "workbook"]
                .map(layer => [layer, window.LEARNING_ARTICLES.filter(item => item.layer === layer).length])
            )"""
        )
        check("38 formal units", sum(counts.values()) == 38, counts)
        check(
            "layer counts",
            counts
            == {
                "orientation": 3,
                "core": 16,
                "advanced": 8,
                "reference": 7,
                "lab": 3,
                "workbook": 1,
            },
            counts,
        )
        check("five direct core modules", desktop.locator(".course-map-card").count() == 5)
        check(
            "learning route is direct",
            desktop.get_by_role("link", name="直接查看学习路线").get_attribute("href")
            == f"#/read/{quote('00-课程入口/01-学习路径与交付物.md', safe='')}",
        )
        overflow, detail = no_overflow(desktop)
        check("desktop home has no overflow", overflow, detail)

        for index in range(5):
            open_route(desktop, "home")
            desktop.locator(".course-map-card").nth(index).click()
            desktop.locator('main[data-route="reader"]').wait_for()
            check(
                f"core module {index + 1} opens reader",
                "#/read/" in desktop.url,
                desktop.url,
            )

        open_route(desktop, "directory")
        core_section = desktop.locator('[aria-labelledby="core-course-title"]')
        check(
            "directory has 16 core lessons",
            core_section.locator(".directory-article-list li").count() == 16,
        )
        advanced = desktop.locator("details.full-directory").nth(0)
        advanced.locator("summary").click()
        check(
            "directory has 8 advanced lessons",
            advanced.locator(".directory-article-list li").count() == 8,
        )

        open_route(
            desktop,
            f"read/{quote('01-AI基础认知/01-AI到底改变了什么.md', safe='')}",
        )
        check(
            "core reader order",
            desktop.locator(".reader-kicker").inner_text().startswith("核心课第 1 / 16 节"),
        )
        c01_reading = desktop.locator(".reader-article > .markdown-body")
        c01_text = c01_reading.inner_text()
        check(
            "first lesson builds problem bridge",
            "三个更重要的问题" in c01_text
            and "把“生成完成”和“可以采用”当作两件事" in c01_text,
        )
        check(
            "first lesson defines candidate state",
            "已经值得讨论，但还没有通过采用条件" in c01_text
            and "材料事实" in c01_text
            and "未知项" in c01_text,
        )
        check(
            "first lesson has three decision gates",
            all(
                label in c01_text
                for label in ["任务能描述吗", "结果能验收吗", "出错能兜底吗"]
            ),
        )
        check(
            "first lesson renders four learning tables",
            c01_reading.locator("table").count() == 4,
            c01_reading.locator("table").count(),
        )
        check(
            "optional practice is collapsed",
            desktop.locator(".reading-practice").get_attribute("open") is None,
        )

        open_route(
            desktop,
            f"read/{quote('03-高频场景实战/01-用AI做资料研究完整案例.md', safe='')}",
        )
        check("markdown tables render", desktop.locator(".markdown-body table").count() >= 1)

        open_route(
            desktop,
            f"read/{quote('00-课程入口/01-学习路径与交付物.md', safe='')}",
        )
        desktop.get_by_role(
            "link", name="AI 不是答案机器：它先给你一个候选"
        ).click()
        desktop.get_by_role("heading", name="AI 不是答案机器：它先给你一个候选", exact=True).wait_for()
        check(
            "relative article link works",
            desktop.locator(".reader-heading h1").inner_text()
            == "AI 不是答案机器：它先给你一个候选",
        )

        open_route(desktop, "reference")
        check(
            "search starts with 38 formal units",
            "38" in desktop.locator("#search-summary").inner_text(),
        )
        desktop.locator("#reference-search").fill("Harness")
        check(
            "search finds Harness",
            desktop.locator(".reference-card", has_text="Harness").count() >= 1,
        )

        desktop.locator("#reference-search").fill("会议没定负责人怎么办")
        desktop.locator("#reference-results a").first.click()
        desktop.locator(".reading-hit").wait_for()
        check("question opens meeting example", "拆出两行" in desktop.locator(".reading-hit").inner_text())
        desktop.locator('[href$="topic=case-check"]').click()
        desktop.locator('[href$="topic=card-05"]').click()
        desktop.locator(".template-card").first.wait_for()
        desktop.wait_for_function("""() => document.activeElement.tagName === "H2" """)
        check("template opens to the matching table", "05 ·" in desktop.evaluate("document.activeElement.textContent"))
        check("workbook provides ten copy actions", desktop.locator(".template-tools button").count() == 10)
        open_route(desktop, "learn/first-task")
        check("six-grid task card", desktop.locator("#boundaries-text").count() == 1)
        desktop.locator("#fill-example").click()
        desktop.locator("#check-task-card").click()
        desktop.locator("#feedback-summary").wait_for()
        check(
            "task example passes seven checks",
            desktop.locator("#feedback-summary li").count() == 7
            and "这一步已满足规则"
            in desktop.locator("#feedback-summary").inner_text(),
        )

        asset_response = desktop.request.get(
            BASE_URL.rsplit("/", 1)[0] + "/assets/aigc/aigc-workflow-sample.png"
        )
        check("image asset loads", asset_response.ok, asset_response.status)

        mobile = browser.new_page(viewport={"width": 390, "height": 844})
        mobile.on(
            "console",
            lambda message: browser_errors.append(message.text)
            if message.type == "error"
            else None,
        )
        mobile.on("pageerror", lambda error: browser_errors.append(str(error)))
        for route in ["home", "directory", "learn/first-task"]:
            open_route(mobile, route)
            overflow, detail = no_overflow(mobile)
            check(f"mobile {route} has no overflow", overflow, detail)
        open_route(mobile, "home")
        check("mobile has five direct core modules", mobile.locator(".course-map-card").count() == 5)
    finally:
        browser.close()

check("no browser errors", not browser_errors, browser_errors)
failed = [item for item in checks if not item["passed"]]
result = {
    "status": "pass" if not failed else "fail",
    "summary": {
        "total": len(checks),
        "passed": len(checks) - len(failed),
        "failed": len(failed),
    },
    "checks": checks,
    "browserErrors": browser_errors,
}
print(json.dumps(result, ensure_ascii=False, indent=2))
if failed:
    raise SystemExit(1)
