function decodeBytes(bytes) {
  const data = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  if (data[0] === 0xff && data[1] === 0xfe) return new TextDecoder("utf-16le").decode(data.subarray(2));
  if (data[0] === 0xfe && data[1] === 0xff) return new TextDecoder("utf-16be").decode(data.subarray(2));
  return new TextDecoder("utf-8").decode(data).replace(/^\uFEFF/, "");
}

function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = "";
  let quoted = false;
  for (let index = 0; index < text.length; index += 1) {
    const character = text[index];
    if (quoted) {
      if (character === '"' && text[index + 1] === '"') {
        field += '"';
        index += 1;
      } else if (character === '"') {
        quoted = false;
      } else {
        field += character;
      }
    } else if (character === '"') {
      quoted = true;
    } else if (character === ",") {
      row.push(field);
      field = "";
    } else if (character === "\n") {
      row.push(field.replace(/\r$/, ""));
      if (row.some((value) => value !== "")) rows.push(row);
      row = [];
      field = "";
    } else {
      field += character;
    }
  }
  row.push(field.replace(/\r$/, ""));
  if (row.some((value) => value !== "")) rows.push(row);
  return rows;
}

function isOpenQuestion(text) {
  return (
    (text.includes("建議") && (text.includes("填寫") || text.includes("具體"))) ||
    text.includes("請試舉例說明") ||
    text.includes("舉例說明")
  );
}

function isMultipleQuestion(text) {
  return text.includes("複選");
}

function normalizeText(text) {
  return String(text ?? "")
    .normalize("NFKC")
    .replaceAll("?", "？")
    .replaceAll("平臺", "平台")
    .replace(/[\u200B-\u200D\u2060\uFEFF]/g, "")
    .replace(/[（(][^）)]*(?:單選|複選|多選)[^）)]*[）)]/g, "")
    .replace(/^(?:第\s*)?\d+\s*[.、:：\-]\s*/u, "")
    .replace(/(?:可複選|可多選|複選題|多選題|單選題)/g, "")
    .replace(/[\p{P}\p{S}\s]+/gu, "")
    .toLowerCase();
}

function normalizeOption(text) {
  return String(text ?? "")
    .normalize("NFKC")
    .replace(/[\u200B-\u200D\u2060\uFEFF]/g, "")
    .replace(/[\p{P}\p{S}\s]+/gu, "")
    .toLowerCase();
}

function normalizePunctuationOnly(text) {
  return String(text ?? "")
    .normalize("NFKC")
    .replace(/[\u200B-\u200D\u2060\uFEFF]/g, "")
    .replace(/[\p{P}\p{S}\s]+/gu, "")
    .toLowerCase();
}

const STANDARD_OPTION_SETS = [
  ["非常同意", "同意", "無意見", "不同意", "非常不同意"],
  ["非常滿意", "滿意", "普通", "不滿意", "非常不滿意"],
];

function optionCatalog(members) {
  const labels = new Map();
  const orderedKeys = [];
  members.forEach(({ question }) => {
    question.options.forEach((option) => {
      const key = normalizeOption(option.label);
      if (!key || labels.has(key)) return;
      labels.set(key, option.label.trim());
      orderedKeys.push(key);
    });
  });

  let inferred = [];
  for (const template of STANDARD_OPTION_SETS) {
    const templateKeys = template.map(normalizeOption);
    const matches = templateKeys.filter((key) => labels.has(key));
    if (matches.length < 3) continue;
    inferred = template.filter((label, index) => !labels.has(templateKeys[index]));
    template.forEach((label, index) => {
      labels.set(templateKeys[index], label);
    });
    const extraKeys = orderedKeys.filter((key) => !templateKeys.includes(key));
    return { labels, orderedKeys: [...templateKeys, ...extraKeys], inferred };
  }

  return { labels, orderedKeys, inferred };
}

function parseSummary(name, text) {
  const lines = text.split(/\r?\n/);
  const title = lines.find((line) => line.startsWith("問卷名稱:"))?.split(":").slice(1).join(":").trim() ?? "";
  const total = Number(lines.find((line) => line.startsWith("總問卷數:"))?.split(":")[1]) || 0;
  const valid = Number(lines.find((line) => line.startsWith("有效問卷數:"))?.split(":")[1]) || total;
  const questions = [];
  lines.forEach((line) => {
    const parts = line.split("\t");
    if (!/^\d+$/.test(parts[0] ?? "") || parts.length < 5) return;
    const options = [];
    for (let index = 2; index + 1 < parts.length; index += 3) {
      if (!Number.isFinite(Number(parts[index + 1]))) continue;
      options.push({ label: parts[index].trim(), value: Number(parts[index + 1]) });
    }
    if (!options.length || isOpenQuestion(parts[1])) return;
    const questionText = parts[1].trim();
    questions.push({
      number: Number(parts[0]),
      text: questionText,
      multiple: isMultipleQuestion(questionText),
      answered: isMultipleQuestion(questionText) ? valid : options.reduce((sum, option) => sum + option.value, 0),
      options,
    });
  });
  return { name, type: "summary", title, total, valid, questions };
}

function parseRaw(name, text) {
  const rows = parseCsv(text);
  if (rows.length < 2) throw new Error(`${name} 沒有作答資料`);
  const headers = rows[0].map((header) => header.trim());
  const dateIndex = headers.indexOf("日期");
  const questionStart = dateIndex >= 0 ? dateIndex + 1 : 8;
  const data = rows.slice(1).filter((row) => row.some((value) => String(value).trim() !== ""));
  const questions = [];
  headers.slice(questionStart).forEach((textValue, offset) => {
    const text = textValue.trim();
    const number = offset + 1;
    if (!text || isOpenQuestion(text)) return;
    const counts = new Map();
    const multiple = isMultipleQuestion(text);
    let answered = 0;
    data.forEach((row) => {
      const value = String(row[questionStart + offset] ?? "").trim();
      if (!value) return;
      answered += 1;
      const selections = multiple ? [...new Set(value.split(/\s{2,}/).map((item) => item.trim()).filter(Boolean))] : [value];
      selections.forEach((selection) => counts.set(selection, (counts.get(selection) ?? 0) + 1));
    });
    questions.push({
      number,
      text,
      multiple,
      answered,
      options: [...counts].map(([label, value]) => ({ label, value })),
    });
  });
  return {
    name,
    type: "raw",
    title: "",
    total: data.length,
    valid: data.length,
    originalQuestionCount: headers.length - questionStart,
    questions,
  };
}

function parseSurveyText(name, text) {
  if (text.includes("問卷名稱:") && text.includes("有效問卷數:")) return parseSummary(name, text);
  return parseRaw(name, text);
}

export async function parseImportFiles(files) {
  const sources = [];
  for (const file of files) {
    const bytes = new Uint8Array(await file.arrayBuffer());
    if (file.name.toLowerCase().endsWith(".zip")) {
      const { default: JSZip } = await import("jszip");
      const archive = await JSZip.loadAsync(bytes);
      const entries = Object.values(archive.files).filter((entry) => !entry.dir && entry.name.toLowerCase().endsWith(".csv"));
      if (!entries.length) throw new Error(`${file.name} 中找不到 CSV`);
      for (const entry of entries) {
        const payload = await entry.async("uint8array");
        sources.push(parseSurveyText(file.name.replace(/\.zip$/i, ""), decodeBytes(payload)));
      }
    } else if (file.name.toLowerCase().endsWith(".csv")) {
      sources.push(parseSurveyText(file.name.replace(/\.csv$/i, ""), decodeBytes(bytes)));
    }
  }
  if (!sources.length) throw new Error("請選擇 CSV 或 ZIP 檔案");
  return sources;
}

export function mergeSurveySources(sources) {
  const errors = [];
  const warnings = [];
  const canonical = sources.find((source) => source.type === "summary") ?? sources[0];
  const titledSources = sources.filter((source) => String(source.title ?? "").trim());
  const referenceTitleSource = titledSources[0];

  sources.forEach((source) => {
    if (!String(source.title ?? "").trim()) {
      warnings.push(`${source.name} 檔案未提供問卷名稱，無法檢查名稱是否一致`);
      return;
    }
    if (source === referenceTitleSource) return;
    if (normalizePunctuationOnly(source.title) !== normalizePunctuationOnly(referenceTitleSource.title)) {
      errors.push(
        `${source.name} 問卷名稱不同：「${source.title}」（基準：「${referenceTitleSource.title}」）`,
      );
    } else if (source.title.normalize("NFKC").trim() !== referenceTitleSource.title.normalize("NFKC").trim()) {
      warnings.push(`${source.name} 問卷名稱僅標點／空白格式不同，視為相同問卷`);
    }
  });

  const questionCount = canonical.questions.length;
  sources.forEach((source) => {
    if (!source.questions.length) errors.push(`${source.name} 找不到可統計的選擇題`);
    else if (source.questions.length !== questionCount) {
      warnings.push(`${source.name} 有 ${source.questions.length} 題選擇題，基準版本為 ${questionCount} 題`);
    }
  });
  if (errors.length) return { errors, warnings, sources, questions: [], respondents: 0, title: "" };

  const respondents = sources.reduce((sum, source) => sum + source.valid, 0);
  const groups = [];
  const orderedSources = [canonical, ...sources.filter((source) => source !== canonical)];
  orderedSources.forEach((source) => {
    source.questions.forEach((question) => {
      const key = normalizeText(question.text);
      let group = groups.find((item) => item.key === key);
      if (!group) {
        group = { key, text: question.text, members: [] };
        groups.push(group);
      }
      group.members.push({ source, question });
    });
  });

  const questions = groups.map((group, position) => {
    const displayNumber = position + 1;
    const catalog = optionCatalog(group.members);
    const counts = new Map(catalog.orderedKeys.map((key) => [key, 0]));
    const questionRespondents = group.members.reduce((sum, member) => sum + member.source.valid, 0);
    const multiple = group.members.some((member) => member.question.multiple);
    const baseQuestionText = group.members[0].question.text;

    group.members.slice(1).forEach(({ source, question }) => {
      const textDiffers = String(question.text).normalize("NFKC").trim() !== String(baseQuestionText).normalize("NFKC").trim();
      if (textDiffers && normalizePunctuationOnly(question.text) === normalizePunctuationOnly(baseQuestionText)) {
        warnings.push(`${source.name} 第 ${displayNumber} 題的標點／空白格式與基準版本不同，已合併計算`);
      }
    });

    if (catalog.inferred.length) {
      warnings.push(`第 ${displayNumber} 題補入未出現的標準選項：${catalog.inferred.join("、")}（值為 0）`);
    }

    group.members.forEach(({ source, question }) => {
      if (source.type === "summary") {
        const actualOptions = new Set(question.options.map((option) => normalizeOption(option.label)));
        const missing = catalog.orderedKeys
          .filter((key) => !actualOptions.has(key))
          .map((key) => catalog.labels.get(key));
        if (missing.length) {
          warnings.push(`${source.name} 第 ${displayNumber} 題缺少選項：${missing.join("、")}`);
        }
      }
      if (question.answered !== source.valid) {
        warnings.push(`${source.name} 第 ${displayNumber} 題有 ${question.answered} 人作答，與施測人數 ${source.valid} 人不一致`);
      }
      question.options.forEach((option) => {
        const optionKey = normalizeOption(option.label);
        if (option.value > source.valid) {
          warnings.push(`${source.name} 第 ${displayNumber} 題選項「${option.label}」為 ${option.value} 人，超過施測人數 ${source.valid} 人`);
        }
        if (!counts.has(optionKey)) {
          warnings.push(`${source.name} 第 ${displayNumber} 題出現不同選項「${option.label}」`);
          catalog.labels.set(optionKey, option.label.trim());
          counts.set(optionKey, 0);
        }
        counts.set(optionKey, counts.get(optionKey) + option.value);
      });
    });

    const options = [...counts].map(([key, value]) => ({ label: catalog.labels.get(key), value }));
    if (group.members.length !== sources.length) {
      const included = group.members.map((member) => member.source.name);
      warnings.push(`第 ${displayNumber} 題僅存在於 ${included.length}/${sources.length} 份檔案，比例將以 ${questionRespondents} 人計算`);
    }
    return {
      number: displayNumber,
      text: group.text,
      multiple,
      respondents: questionRespondents,
      options,
    };
  });

  return {
    errors,
    warnings: [...new Set(warnings)],
    sources,
    questions,
    respondents,
    title: canonical.title || "匯入問卷",
    skippedOpenQuestions: Math.max(
      0,
      ...sources
        .filter((source) => source.type === "raw")
        .map((source) => source.originalQuestionCount - source.questions.length),
    ),
  };
}
