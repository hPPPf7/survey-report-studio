import "./style.css";
import { mergeSurveySources, parseImportFiles } from "./csv-import.js";
import { survey4Preset } from "./survey4-data.js";

const STORAGE_KEY = "survey-report-studio-v3";
const LEGACY_WORKSPACE_KEY = "survey-report-studio-v2";
const LEGACY_STORAGE_KEY = "survey-report-studio-v1";

const sample = {
  id: crypto.randomUUID(),
  title: "01：問卷一（期初）：學生學前能力分析問卷",
  distributed: 250,
  respondents: 229,
  questions: [
    {
      id: crypto.randomUUID(),
      text: "您的性別是？",
      options: [
        { id: crypto.randomUUID(), label: "男", value: 120 },
        { id: crypto.randomUUID(), label: "女", value: 108 },
      ],
    },
    {
      id: crypto.randomUUID(),
      text: "您平均每天有多少時間上網？",
      options: [
        { id: crypto.randomUUID(), label: "2 小時以下", value: 11 },
        { id: crypto.randomUUID(), label: "2–5 小時", value: 70 },
        { id: crypto.randomUUID(), label: "5–10 小時", value: 66 },
        { id: crypto.randomUUID(), label: "10 小時以上", value: 81 },
      ],
    },
    {
      id: crypto.randomUUID(),
      text: "您最常使用的社群軟體是哪一個？",
      options: [
        { id: crypto.randomUUID(), label: "Facebook", value: 55 },
        { id: crypto.randomUUID(), label: "Line", value: 43 },
        { id: crypto.randomUUID(), label: "Instagram", value: 102 },
        { id: crypto.randomUUID(), label: "其他", value: 24 },
      ],
    },
  ],
};

let workspace = loadWorkspace();
let state = activeDocument();
let activeQuestionId = state.questions[0]?.id ?? null;
let exportBusy = false;
let draggedQuestionId = null;

const app = document.querySelector("#app");

function normalizeDocument(document) {
  return {
    ...document,
    id: document.id || crypto.randomUUID(),
    title: document.title || "未命名問卷",
    distributed: Number.isFinite(Number(document.distributed)) ? Math.max(0, Math.round(Number(document.distributed))) : 0,
    respondents: Number.isFinite(Number(document.respondents)) ? Math.max(0, Math.round(Number(document.respondents))) : 0,
    questions: Array.isArray(document.questions) ? document.questions : [],
  };
}

function presetDocument(preset) {
  return {
    id: crypto.randomUUID(),
    presetKey: preset.presetKey,
    presetVersion: preset.presetVersion,
    title: preset.title,
    distributed: preset.distributed,
    respondents: preset.respondents,
    importReport: structuredClone(preset.importReport),
    questions: preset.questions.map((question) => ({
      id: crypto.randomUUID(),
      text: question.text,
      options: question.options.map(([label, value]) => ({ id: crypto.randomUUID(), label, value })),
    })),
  };
}

function withSurvey4Preset(documents) {
  const existingIndex = documents.findIndex((document) => document.presetKey === survey4Preset.presetKey);
  if (existingIndex < 0) {
    documents.push(presetDocument(survey4Preset));
  } else if (numberValue(documents[existingIndex].presetVersion) < survey4Preset.presetVersion) {
    const replacement = presetDocument(survey4Preset);
    replacement.id = documents[existingIndex].id;
    documents[existingIndex] = replacement;
  }
  return documents;
}

function loadWorkspace() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY));
    if (saved?.documents?.length) {
      const documents = withSurvey4Preset(saved.documents.map(normalizeDocument));
      return {
        activeId: documents.some((document) => document.id === saved.activeId) ? saved.activeId : documents[0].id,
        documents,
      };
    }
  } catch {}
  try {
    const saved = JSON.parse(localStorage.getItem(LEGACY_WORKSPACE_KEY));
    if (saved?.documents?.length) {
      const documents = withSurvey4Preset(saved.documents.map(normalizeDocument));
      return {
        activeId: documents.some((document) => document.id === saved.activeId) ? saved.activeId : documents[0].id,
        documents,
      };
    }
  } catch {}
  try {
    const legacy = JSON.parse(localStorage.getItem(LEGACY_STORAGE_KEY));
    if (legacy?.questions?.length) {
      const document = normalizeDocument(legacy);
      return { activeId: document.id, documents: withSurvey4Preset([document]) };
    }
  } catch {}
  const document = normalizeDocument(structuredClone(sample));
  return { activeId: document.id, documents: withSurvey4Preset([document]) };
}

function activeDocument() {
  return workspace.documents.find((document) => document.id === workspace.activeId) ?? workspace.documents[0];
}

function saveState() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(workspace));
}

function createDocument() {
  const number = workspace.documents.length + 1;
  return {
    id: crypto.randomUUID(),
    title: `問卷 ${number}`,
    distributed: 0,
    respondents: 0,
    questions: [
      {
        id: crypto.randomUUID(),
        text: "新題目",
        options: [
          { id: crypto.randomUUID(), label: "選項一", value: 0 },
          { id: crypto.randomUUID(), label: "選項二", value: 0 },
        ],
      },
    ],
  };
}

function duplicateDocument(document) {
  const copy = structuredClone(document);
  copy.id = crypto.randomUUID();
  copy.title = `${document.title}（副本）`;
  copy.questions.forEach((question) => {
    question.id = crypto.randomUUID();
    question.options.forEach((option) => (option.id = crypto.randomUUID()));
  });
  return copy;
}

function switchDocument(id) {
  const next = workspace.documents.find((document) => document.id === id);
  if (!next) return;
  workspace.activeId = id;
  state = next;
  activeQuestionId = state.questions[0]?.id ?? null;
  saveState();
  render();
}

function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function numberValue(value) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? Math.max(0, Math.round(parsed)) : 0;
}

function percentage(value, respondents = state.respondents) {
  const denominator = Math.max(numberValue(respondents), 1);
  return Math.min(100, (numberValue(value) / denominator) * 100);
}

function questionRespondents(question) {
  if (question.multiple) {
    return numberValue(question.respondents) || numberValue(state.respondents);
  }
  return question.options.reduce((total, option) => total + numberValue(option.value), 0);
}

function reportTitleSize(title) {
  const length = [...String(title || "")].length;
  return Math.min(24, Math.max(12, Math.floor(650 / Math.max(length, 1))));
}

function estimatedQuestionHeight(question) {
  const questionLines = Math.max(1, Math.ceil([...String(question.text || "")].length / 27));
  const questionBaseNote = questionRespondents(question) !== numberValue(state.respondents) ? 22 : 0;
  const questionTextHeight = questionLines * 18 + 18 + questionBaseNote;
  const optionHeight = Math.max(
    28,
    question.options.reduce((sum, option) => {
      const optionLines = Math.max(1, Math.ceil([...String(option.label || "")].length / 12));
      return sum + Math.max(28, optionLines * 18 + 6);
    }, 0),
  );
  return Math.max(52, questionTextHeight, optionHeight);
}

function pageGroups(measuredHeights = null, measuredCapacities = null) {
  const pages = [];
  let page = [];
  let used = 0;
  state.questions.forEach((question, index) => {
    const height = measuredHeights?.get(index) ?? estimatedQuestionHeight(question);
    const estimatedCapacity = pages.length === 0 ? 890 : 982;
    const measuredCapacity = pages.length === 0 ? measuredCapacities?.first : measuredCapacities?.continuation;
    const capacity = Math.floor(measuredCapacity ?? estimatedCapacity) - 2;
    if (page.length && used + height > capacity) {
      pages.push(page);
      page = [];
      used = 0;
    }
    page.push({ question, index });
    used += height;
  });
  if (page.length || pages.length === 0) pages.push(page);
  return pages;
}

function renderQuestionEditor(question, index) {
  const displayNumber = index + 1;
  return `
    <article class="question-card ${question.id === activeQuestionId ? "is-active" : ""}" data-question-id="${question.id}">
      <div class="question-card__head">
        <span class="question-number">${String(displayNumber).padStart(2, "0")}</span>
        <input class="question-input" data-action="question-text" data-question-id="${question.id}" value="${escapeHtml(question.text)}" aria-label="第 ${displayNumber} 題題目" />
        <div class="card-actions">
          <span class="drag-handle" draggable="true" data-question-id="${question.id}" title="拖曳移動題目" aria-label="拖曳移動題目">⠿</span>
          <label class="move-position" title="輸入要移至的題號">移至
            <input type="number" min="1" max="${state.questions.length}" value="${displayNumber}" data-action="move-position" data-question-id="${question.id}" aria-label="將第 ${displayNumber} 題移至題號" />
          </label>
          <button class="icon-button" data-action="move-up" data-question-id="${question.id}" title="上移" aria-label="上移">↑</button>
          <button class="icon-button" data-action="move-down" data-question-id="${question.id}" title="下移" aria-label="下移">↓</button>
          <button class="icon-button danger" data-action="delete-question" data-question-id="${question.id}" title="刪除題目" aria-label="刪除題目">×</button>
        </div>
      </div>
      <div class="option-editor">
        ${question.options
          .map(
            (option) => `
            <div class="option-row">
              <span class="option-dot"></span>
              <input data-action="option-label" data-question-id="${question.id}" data-option-id="${option.id}" value="${escapeHtml(option.label)}" aria-label="選項名稱" />
              <input class="value-input" type="number" min="0" step="1" data-action="option-value" data-question-id="${question.id}" data-option-id="${option.id}" value="${numberValue(option.value)}" aria-label="選項值" />
              <button class="remove-option" data-action="delete-option" data-question-id="${question.id}" data-option-id="${option.id}" aria-label="刪除選項">×</button>
            </div>`,
          )
          .join("")}
        <button class="add-option" data-action="add-option" data-question-id="${question.id}">＋ 新增選項</button>
      </div>
    </article>
  `;
}

function renderReportQuestion(question, index) {
  const displayNumber = index + 1;
  const actualRespondents = questionRespondents(question);
  const questionBase =
    actualRespondents !== numberValue(state.respondents)
      ? `<span class="question-base">此題適用 ${actualRespondents} 人</span>`
      : "";
  const options = question.options.length
    ? question.options
    : [{ id: "empty", label: "尚未新增選項", value: 0 }];
  return `
    <div class="report-question" data-question-index="${index}">
      <div class="report-number">${displayNumber}</div>
      <div class="report-question-text"><span>${escapeHtml(question.text || "未命名題目")}</span>${questionBase}</div>
      <div class="report-options">
        ${options
          .map(
            (option) => `
            <div class="report-option">
              <div class="report-label">${escapeHtml(option.label || "未命名選項")}</div>
              <div class="report-value">${numberValue(option.value)}</div>
              <div class="bar-track"><div class="bar-fill" style="width:${percentage(option.value, actualRespondents).toFixed(2)}%"></div></div>
            </div>`,
          )
          .join("")}
      </div>
    </div>
  `;
}

function renderReportPage(group, pageIndex, totalPages) {
  return `
    <section class="report-page" data-page="${pageIndex + 1}">
      ${
        pageIndex === 0
          ? `<header class="report-header">
              <h1 style="font-size:${reportTitleSize(state.title)}px">${escapeHtml(state.title || "未命名問卷")}</h1>
              <div class="report-meta">
                <span>發放人數 <strong>${numberValue(state.distributed)}</strong> 人</span>
                <span>施測人數 <strong>${numberValue(state.respondents)}</strong> 人</span>
              </div>
            </header>`
          : ""
      }
      <div class="report-table">
        <div class="report-table-head">
          <span>題目</span><span>選項</span><span>值</span><span>比例</span>
        </div>
        ${group.map(({ question, index }) => renderReportQuestion(question, index)).join("")}
      </div>
    </section>
  `;
}

const IMPORT_MESSAGE_CATEGORIES = [
  {
    id: "title",
    label: "問卷名稱檢查",
    matches: (message) => /問卷名稱|未提供問卷名稱/.test(message),
  },
  {
    id: "structure",
    label: "題目／版本差異",
    matches: (message) => /題選擇題|僅存在於|文字不同|標點／空白格式/.test(message),
  },
  {
    id: "options",
    label: "選項差異",
    matches: (message) => /缺少選項|不同選項|補入.*選項/.test(message),
  },
  {
    id: "respondents",
    label: "人數檢查",
    matches: (message) => /人作答|施測人數|超過施測人數/.test(message),
  },
  {
    id: "other",
    label: "其他提示",
    matches: () => true,
  },
];

function groupMessagesByCourse(messages, courses = []) {
  const courseNames = courses.map(([name]) => name);
  const groups = courseNames.map((name, index) => ({ name, order: index + 1, messages: [] }));
  const shared = { name: "跨課程／合併結果", order: null, messages: [] };

  messages.forEach((message) => {
    const courseIndex = courseNames.findIndex((name) => message.startsWith(`${name} `));
    (courseIndex >= 0 ? groups[courseIndex] : shared).messages.push(message);
  });

  return [...groups.filter((group) => group.messages.length), ...(shared.messages.length ? [shared] : [])];
}

function categorizeImportMessages(messages = [], courses = []) {
  const pending = [...messages];
  return IMPORT_MESSAGE_CATEGORIES.map((category) => {
    const categoryMessages = [];
    for (let index = pending.length - 1; index >= 0; index -= 1) {
      if (category.matches(pending[index])) {
        categoryMessages.unshift(pending[index]);
        pending.splice(index, 1);
      }
    }
    return {
      ...category,
      count: categoryMessages.length,
      courses: groupMessagesByCourse(categoryMessages, courses),
    };
  }).filter((category) => category.count);
}

function renderMessageCourses(courseGroups) {
  return courseGroups
    .map(
      (course) => `
        <section class="warning-course">
          <div class="warning-course__title">
            <strong>${course.order ? `${String(course.order).padStart(2, "0")} · ` : ""}${escapeHtml(course.name)}</strong>
            <span>${course.messages.length} 項</span>
          </div>
          <ol>${course.messages.map((message) => `<li>${escapeHtml(message)}</li>`).join("")}</ol>
        </section>
      `,
    )
    .join("");
}

function renderImportReport(report) {
  if (!report) return "";
  const errors = report.errors ?? [];
  const warningCategories = categorizeImportMessages(report.warnings, report.courses);
  const status = report.errors?.length ? "error" : report.warnings?.length ? "warning" : "success";
  const statusText = status === "error" ? "匯入失敗" : status === "warning" ? "已匯入，請留意提示" : "資料檢查通過";
  return `
    <div class="import-report ${status}">
      <div class="import-report__summary">
        <strong>${statusText}</strong>
        <span>${numberValue(report.sourceCount)} 份檔案 · ${numberValue(report.skippedOpenQuestions)} 題非選擇題已略過</span>
      </div>
      ${
        errors.length
          ? `<details class="warning-category error-category" open>
              <summary><span>匯入錯誤</span><strong>${errors.length} 項</strong></summary>
              <div class="warning-category__body">${renderMessageCourses(groupMessagesByCourse(errors, report.courses))}</div>
            </details>`
          : ""
      }
      ${warningCategories
        .map(
          (category, index) => `
            <details class="warning-category" ${index === 0 && !errors.length ? "open" : ""}>
              <summary><span>${index + 1}. ${category.label}</span><strong>${category.count} 項</strong></summary>
              <div class="warning-category__body">${renderMessageCourses(category.courses)}</div>
            </details>
          `,
        )
        .join("")}
      ${
        report.courses?.length
          ? `<details><summary>各課程施測人數</summary><ul class="course-counts">${report.courses
              .map(([name, count]) => `<li><span>${escapeHtml(name)}</span><strong>${numberValue(count)} 人</strong></li>`)
              .join("")}</ul></details>`
          : ""
      }
    </div>
  `;
}

function render(options = {}) {
  const editorScrollTop = options.keepScroll ? document.querySelector(".editor-scroll")?.scrollTop ?? 0 : 0;
  const previewScroll = options.keepScroll
    ? {
        top: document.querySelector(".report-stage")?.scrollTop ?? 0,
        left: document.querySelector(".report-stage")?.scrollLeft ?? 0,
      }
    : null;
  const groups = pageGroups();
  app.innerHTML = `
    <div class="app-shell">
      <header class="topbar">
        <div class="brand">
          <span class="brand-mark"><i></i><i></i><i></i></span>
          <div><strong>問卷圖表製作器</strong><span>Survey Report Studio</span></div>
        </div>
        <div class="top-actions">
          <span class="save-status"><span class="status-dot"></span>${workspace.documents.length} 份問卷已自動儲存</span>
          <button class="button secondary" data-action="export-image">匯出圖片</button>
          <button class="button primary" data-action="export-pdf">匯出 PDF</button>
        </div>
      </header>
      <main class="workspace">
        <aside class="editor-panel">
          <div class="editor-title">
            <div><span class="eyebrow">內容設定</span><h2>編輯問卷</h2></div>
            <span class="question-count">${state.questions.length} 題</span>
          </div>
          <div class="editor-scroll">
            <section class="document-card">
              <div class="document-card__head">
                <label for="document-switcher">問卷檔案</label>
                <span>${workspace.documents.length} 份</span>
              </div>
              <select id="document-switcher" data-action="document-switch" aria-label="切換問卷檔案">
                ${workspace.documents
                  .map(
                    (document, index) =>
                      `<option value="${document.id}" ${document.id === workspace.activeId ? "selected" : ""}>${String(index + 1).padStart(2, "0")} · ${escapeHtml(document.title)}</option>`,
                  )
                  .join("")}
              </select>
              <div class="document-actions">
                <button data-action="import-files">匯入 CSV／ZIP</button>
                <button data-action="add-document">＋ 新增問卷</button>
                <button data-action="duplicate-document">複製</button>
                <button class="danger" data-action="delete-document" ${workspace.documents.length === 1 ? "disabled" : ""}>刪除</button>
              </div>
              <input class="file-input" type="file" data-action="import-file-input" accept=".csv,.zip" multiple aria-label="選擇問卷 CSV 或 ZIP 檔案" />
              ${renderImportReport(state.importReport)}
            </section>
            <section class="settings-card">
              <label>問卷名稱<input data-action="title" value="${escapeHtml(state.title)}" placeholder="輸入問卷名稱" /></label>
              <div class="settings-grid">
                <label>發放人數<input type="number" min="0" data-action="distributed" value="${numberValue(state.distributed)}" /></label>
                <label>施測人數<input type="number" min="1" data-action="respondents" value="${numberValue(state.respondents)}" /></label>
              </div>
            </section>
            <div class="question-list">
              ${state.questions.map(renderQuestionEditor).join("")}
            </div>
            <button class="add-question" data-action="add-question"><span>＋</span>新增題目</button>
          </div>
        </aside>
        <section class="preview-panel">
          <div class="preview-toolbar">
            <div><span class="eyebrow">即時預覽</span><strong>A4 直式 · ${groups.length} 頁</strong></div>
            <span>比例 = 選項值 ÷ 該題適用人數</span>
          </div>
          <div class="report-stage">
            <div class="report" id="report">${groups.map((group, index) => renderReportPage(group, index, groups.length)).join("")}</div>
          </div>
        </section>
      </main>
      <div class="toast" role="status"></div>
      <div class="export-overlay ${exportBusy ? "is-visible" : ""}"><div class="spinner"></div><strong>正在處理資料…</strong></div>
    </div>
  `;
  repaginateReport();
  if (options.keepScroll) {
    document.querySelector(".editor-scroll").scrollTop = editorScrollTop;
    restorePreviewScroll(previewScroll);
  }
}

function restorePreviewScroll(position) {
  if (!position) return;
  const stage = document.querySelector(".report-stage");
  if (!stage) return;
  stage.scrollTop = position.top;
  stage.scrollLeft = position.left;
}

function setReportPages(groups) {
  const report = document.querySelector("#report");
  if (report) report.innerHTML = groups.map((group, index) => renderReportPage(group, index, groups.length)).join("");
  const pageLabel = document.querySelector(".preview-toolbar strong");
  if (pageLabel) pageLabel.textContent = `A4 直式 · ${groups.length} 頁`;
}

function repaginateReport() {
  const report = document.querySelector("#report");
  const firstPage = report?.querySelector(".report-page");
  const firstHead = firstPage?.querySelector(".report-table-head");
  const questionElements = report?.querySelectorAll(".report-question");
  if (!firstPage || !firstHead || questionElements.length !== state.questions.length) return;

  const heights = new Map(
    [...questionElements].map((element) => [numberValue(element.dataset.questionIndex), element.getBoundingClientRect().height]),
  );
  const pageStyle = getComputedStyle(firstPage);
  const contentBottom = firstPage.getBoundingClientRect().bottom - Number.parseFloat(pageStyle.paddingBottom);
  const firstCapacity = contentBottom - firstHead.getBoundingClientRect().bottom;
  const continuationPage = report.querySelector('.report-page[data-page="2"]');
  const continuationHead = continuationPage?.querySelector(".report-table-head");
  const continuationCapacity =
    continuationPage && continuationHead
      ? continuationPage.getBoundingClientRect().bottom -
        Number.parseFloat(getComputedStyle(continuationPage).paddingBottom) -
        continuationHead.getBoundingClientRect().bottom
      : firstPage.clientHeight -
        Number.parseFloat(pageStyle.paddingTop) -
        Number.parseFloat(pageStyle.paddingBottom) -
        firstHead.getBoundingClientRect().height;

  setReportPages(pageGroups(heights, { first: firstCapacity, continuation: continuationCapacity }));
}

function updatePreview() {
  const stage = document.querySelector(".report-stage");
  const previewScroll = { top: stage?.scrollTop ?? 0, left: stage?.scrollLeft ?? 0 };
  setReportPages(pageGroups());
  repaginateReport();
  restorePreviewScroll(previewScroll);
}

function findQuestion(id) {
  return state.questions.find((question) => question.id === id);
}

function moveQuestionToPosition(questionId, targetIndex) {
  const currentIndex = state.questions.findIndex((question) => question.id === questionId);
  const safeTarget = Math.max(0, Math.min(state.questions.length - 1, targetIndex));
  if (currentIndex < 0 || currentIndex === safeTarget) return false;
  const [question] = state.questions.splice(currentIndex, 1);
  state.questions.splice(safeTarget, 0, question);
  activeQuestionId = question.id;
  updateAndRender();
  return true;
}

function updateAndRender({ keepScroll = true } = {}) {
  saveState();
  render({ keepScroll });
}

function showToast(message, type = "success") {
  const toast = document.querySelector(".toast");
  toast.textContent = message;
  toast.className = `toast is-visible ${type}`;
  clearTimeout(showToast.timer);
  showToast.timer = setTimeout(() => toast.classList.remove("is-visible"), 2800);
}

async function handleImportFiles(files) {
  if (!files.length) return;
  setExportBusy(true);
  try {
    const sources = await parseImportFiles(files);
    const result = mergeSurveySources(sources);
    const report = {
      sourceCount: sources.length,
      courses: sources.map((source) => [source.name, source.valid]),
      skippedOpenQuestions: result.skippedOpenQuestions ?? 0,
      warnings: result.warnings,
      errors: result.errors,
    };

    if (result.errors.length) {
      state.importReport = report;
      saveState();
      render({ keepScroll: true });
      showToast("檔案結構不一致，未匯入資料", "error");
      return;
    }

    const warningCategories = categorizeImportMessages(result.warnings, report.courses);
    const warningText = warningCategories.length
      ? `\n\n偵測到以下差異：\n${warningCategories
          .map((category, index) => `${index + 1}. ${category.label}：${category.count} 項`)
          .join("\n")}\n\n匯入後可依種類及課程順序展開查看完整內容。`
      : "";
    const confirmed = window.confirm(
      `將合併 ${sources.length} 份檔案並取代目前「${state.title || "未命名問卷"}」的題目資料。${warningText}\n\n是否繼續？`,
    );
    if (!confirmed) return;

    const distributedInput = window.prompt("請確認發放人數：", String(state.distributed || result.respondents));
    if (distributedInput === null) return;

    state.title = result.title;
    state.distributed = numberValue(distributedInput);
    state.respondents = result.respondents;
    state.questions = result.questions.map((question) => ({
      id: crypto.randomUUID(),
      text: question.text,
      multiple: question.multiple,
      respondents: question.respondents,
      options: question.options.map((option) => ({ id: crypto.randomUUID(), label: option.label, value: option.value })),
    }));
    state.importReport = report;
    delete state.presetKey;
    activeQuestionId = state.questions[0]?.id ?? null;
    saveState();
    render();
    showToast(`已合併 ${sources.length} 份檔案，共 ${result.respondents} 份有效問卷`);
  } catch (error) {
    state.importReport = {
      sourceCount: files.length,
      courses: [],
      skippedOpenQuestions: 0,
      warnings: [],
      errors: [error instanceof Error ? error.message : "無法讀取檔案"],
    };
    saveState();
    render({ keepScroll: true });
    showToast("CSV 匯入失敗，請查看提示", "error");
  } finally {
    setExportBusy(false);
  }
}

app.addEventListener("focusin", (event) => {
  const id = event.target.dataset.questionId;
  if (id) {
    activeQuestionId = id;
    document.querySelectorAll(".question-card").forEach((card) => card.classList.toggle("is-active", card.dataset.questionId === id));
  }
});

app.addEventListener("input", (event) => {
  const action = event.target.dataset.action;
  if (action === "move-position") return;
  const question = findQuestion(event.target.dataset.questionId);
  if (action === "title") {
    state.title = event.target.value;
    const selectedOption = document.querySelector("#document-switcher")?.selectedOptions[0];
    const index = workspace.documents.findIndex((document) => document.id === state.id);
    if (selectedOption) selectedOption.textContent = `${String(index + 1).padStart(2, "0")} · ${state.title || "未命名問卷"}`;
  }
  if (action === "distributed") state.distributed = numberValue(event.target.value);
  if (action === "respondents") state.respondents = numberValue(event.target.value);
  if (action === "question-text" && question) question.text = event.target.value;
  if (["option-label", "option-value"].includes(action) && question) {
    const option = question.options.find((item) => item.id === event.target.dataset.optionId);
    if (option) option[action === "option-label" ? "label" : "value"] = action === "option-label" ? event.target.value : numberValue(event.target.value);
  }
  saveState();
  clearTimeout(app.inputTimer);
  app.inputTimer = setTimeout(updatePreview, 120);
});

app.addEventListener("change", async (event) => {
  if (event.target.dataset.action === "document-switch") switchDocument(event.target.value);
  if (event.target.dataset.action === "move-position") {
    const target = numberValue(event.target.value);
    if (!target) {
      event.target.value = state.questions.findIndex((question) => question.id === event.target.dataset.questionId) + 1;
      return;
    }
    if (moveQuestionToPosition(event.target.dataset.questionId, target - 1)) showToast(`題目已移至第 ${Math.min(target, state.questions.length)} 題`);
  }
  if (event.target.dataset.action === "import-file-input") {
    await handleImportFiles([...event.target.files]);
    event.target.value = "";
  }
});

app.addEventListener("dragstart", (event) => {
  const handle = event.target.closest(".drag-handle");
  if (!handle) return;
  draggedQuestionId = handle.dataset.questionId;
  event.dataTransfer.effectAllowed = "move";
  event.dataTransfer.setData("text/plain", draggedQuestionId);
  requestAnimationFrame(() => handle.closest(".question-card")?.classList.add("is-dragging"));
});

app.addEventListener("dragover", (event) => {
  if (!draggedQuestionId) return;
  const card = event.target.closest(".question-card");
  if (!card || card.dataset.questionId === draggedQuestionId) return;
  event.preventDefault();
  event.dataTransfer.dropEffect = "move";
  document.querySelectorAll(".question-card").forEach((item) => item.classList.remove("drag-before", "drag-after"));
  const after = event.clientY > card.getBoundingClientRect().top + card.getBoundingClientRect().height / 2;
  card.classList.add(after ? "drag-after" : "drag-before");
});

app.addEventListener("drop", (event) => {
  const card = event.target.closest(".question-card");
  if (!draggedQuestionId || !card || card.dataset.questionId === draggedQuestionId) return;
  event.preventDefault();
  const currentIndex = state.questions.findIndex((question) => question.id === draggedQuestionId);
  const targetIndex = state.questions.findIndex((question) => question.id === card.dataset.questionId);
  let insertionIndex = targetIndex + (card.classList.contains("drag-after") ? 1 : 0);
  if (currentIndex < insertionIndex) insertionIndex -= 1;
  const movedQuestionId = draggedQuestionId;
  draggedQuestionId = null;
  moveQuestionToPosition(movedQuestionId, insertionIndex);
  showToast(`題目已移至第 ${insertionIndex + 1} 題`);
});

app.addEventListener("dragend", () => {
  draggedQuestionId = null;
  document.querySelectorAll(".question-card").forEach((card) => card.classList.remove("is-dragging", "drag-before", "drag-after"));
});

app.addEventListener("click", async (event) => {
  const button = event.target.closest("[data-action]");
  if (!button || button.matches("input")) return;
  const action = button.dataset.action;
  const question = findQuestion(button.dataset.questionId);

  if (action === "import-files") {
    document.querySelector('[data-action="import-file-input"]')?.click();
  }

  if (action === "add-document") {
    const document = createDocument();
    workspace.documents.push(document);
    switchDocument(document.id);
    showToast("已新增獨立問卷");
  }

  if (action === "duplicate-document") {
    const document = duplicateDocument(state);
    workspace.documents.push(document);
    switchDocument(document.id);
    showToast("已複製為獨立問卷");
  }

  if (action === "delete-document" && workspace.documents.length > 1) {
    if (!window.confirm(`確定要刪除「${state.title || "未命名問卷"}」？此操作無法復原。`)) return;
    const index = workspace.documents.findIndex((document) => document.id === state.id);
    workspace.documents = workspace.documents.filter((document) => document.id !== state.id);
    const next = workspace.documents[Math.max(0, index - 1)] ?? workspace.documents[0];
    workspace.activeId = next.id;
    state = next;
    activeQuestionId = state.questions[0]?.id ?? null;
    saveState();
    render();
    showToast("問卷已刪除");
  }

  if (action === "add-question") {
    const newQuestion = {
      id: crypto.randomUUID(),
      text: "新題目",
      options: [
        { id: crypto.randomUUID(), label: "選項一", value: 0 },
        { id: crypto.randomUUID(), label: "選項二", value: 0 },
      ],
    };
    state.questions.push(newQuestion);
    activeQuestionId = newQuestion.id;
    updateAndRender();
    requestAnimationFrame(() => document.querySelector(`[data-question-id="${newQuestion.id}"]`)?.scrollIntoView({ behavior: "smooth", block: "center" }));
  }

  if (action === "delete-question" && question) {
    state.questions = state.questions.filter((item) => item.id !== question.id);
    activeQuestionId = state.questions[0]?.id ?? null;
    updateAndRender();
  }

  if (action === "add-option" && question) {
    question.options.push({ id: crypto.randomUUID(), label: `選項 ${question.options.length + 1}`, value: 0 });
    updateAndRender();
  }

  if (action === "delete-option" && question) {
    question.options = question.options.filter((item) => item.id !== button.dataset.optionId);
    updateAndRender();
  }

  if (["move-up", "move-down"].includes(action) && question) {
    const index = state.questions.findIndex((item) => item.id === question.id);
    const next = action === "move-up" ? index - 1 : index + 1;
    if (next >= 0 && next < state.questions.length) {
      [state.questions[index], state.questions[next]] = [state.questions[next], state.questions[index]];
      updateAndRender();
    }
  }

  if (action === "export-image") await exportImage();
  if (action === "export-pdf") await exportPdf();
});

function fileName(extension) {
  const base = (state.title || "問卷統計報告").replace(/[\\/:*?"<>|]/g, "_").slice(0, 60);
  return `${base}.${extension}`;
}

async function capturePages() {
  const { default: html2canvas } = await import("html2canvas");
  const pages = [...document.querySelectorAll(".report-page")];
  return Promise.all(
    pages.map((page) =>
      html2canvas(page, {
        scale: 2,
        backgroundColor: "#ffffff",
        useCORS: true,
        logging: false,
      }),
    ),
  );
}

function setExportBusy(value) {
  exportBusy = value;
  document.querySelector(".export-overlay")?.classList.toggle("is-visible", value);
  document.querySelectorAll("[data-action^='export-']").forEach((button) => (button.disabled = value));
}

async function exportImage() {
  try {
    setExportBusy(true);
    const pages = await capturePages();
    const gap = 32;
    const output = document.createElement("canvas");
    output.width = Math.max(...pages.map((canvas) => canvas.width));
    output.height = pages.reduce((sum, canvas) => sum + canvas.height, 0) + gap * (pages.length - 1);
    const context = output.getContext("2d");
    context.fillStyle = "#e8eaed";
    context.fillRect(0, 0, output.width, output.height);
    let y = 0;
    pages.forEach((canvas) => {
      context.drawImage(canvas, 0, y);
      y += canvas.height + gap;
    });
    const link = document.createElement("a");
    link.download = fileName("png");
    link.href = output.toDataURL("image/png");
    link.click();
    showToast("圖片已匯出");
  } catch {
    showToast("圖片匯出失敗，請再試一次", "error");
  } finally {
    setExportBusy(false);
  }
}

async function exportPdf() {
  try {
    setExportBusy(true);
    const { jsPDF } = await import("jspdf");
    const pages = await capturePages();
    const pdf = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4", compress: true });
    pages.forEach((canvas, index) => {
      if (index) pdf.addPage();
      pdf.addImage(canvas.toDataURL("image/jpeg", 0.94), "JPEG", 0, 0, 210, 297, undefined, "FAST");
    });
    pdf.save(fileName("pdf"));
    showToast("PDF 已匯出");
  } catch {
    showToast("PDF 匯出失敗，請再試一次", "error");
  } finally {
    setExportBusy(false);
  }
}

render();
