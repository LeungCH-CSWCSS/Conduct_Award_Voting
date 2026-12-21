import fs from "node:fs";

const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
const JSON_PATH = process.env.JSON_PATH || "docs/summary.json";
const IMPORT_MODE = process.env.IMPORT_MODE || "upsert";

if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
  throw new Error("缺少 SUPABASE_URL 或 SUPABASE_SERVICE_ROLE_KEY 環境變數");
}

if (!fs.existsSync(JSON_PATH)) {
  throw new Error(`找不到檔案：${JSON_PATH}`);
}

const raw = fs.readFileSync(JSON_PATH, "utf-8");
const data = JSON.parse(raw);

const students = data.students || [];
const teacherWeights = data.teacher_weights || [];

console.log(`讀取成功：${JSON_PATH}`);
console.log(`模式：${IMPORT_MODE}`);
console.log(`學生筆數：${students.length}，教師權重筆數：${teacherWeights.length}`);

const baseUrl = SUPABASE_URL.replace(/\/$/, "");
const baseHeaders = {
  "Content-Type": "application/json",
  apikey: SUPABASE_SERVICE_ROLE_KEY,
  Authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`,
};

async function clearTable(table, filterColumn) {
  const url = `${baseUrl}/rest/v1/${table}?${filterColumn}=not.is.null`;
  const res = await fetch(url, {
    method: "DELETE",
    headers: baseHeaders,
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`[${table}] 清空失敗 (${res.status}): ${text}`);
  }
  console.log(`[${table}] 已清空舊資料`);
}

async function upsertTable(table, rows, conflictCols) {
  if (!rows.length) {
    console.log(`[${table}] 無資料可寫入`);
    return;
  }
  const url = `${baseUrl}/rest/v1/${table}?on_conflict=${conflictCols}`;
  const chunkSize = 200;
  for (let i = 0; i < rows.length; i += chunkSize) {
    const chunk = rows.slice(i, i + chunkSize);
    const res = await fetch(url, {
      method: "POST",
      headers: {
        ...baseHeaders,
        Prefer: "resolution=merge-duplicates,return=minimal",
      },
      body: JSON.stringify(chunk),
    });
    if (!res.ok) {
      const text = await res.text();
      throw new Error(`[${table}] 寫入失敗 (${res.status}): ${text}`);
    }
    console.log(`[${table}] 已寫入 ${Math.min(i + chunkSize, rows.length)} / ${rows.length} 筆`);
  }
}

const studentsPayload = students.map((s) => ({
  student_code: String(s.id).trim(),
  class_code: String(s.class).trim(),
  seat_no: Number(s.no),
  name_zh: s.name_zh || "",
  name_en: s.name_en || "",
  eligible: Boolean(s.eligible),
}));

// 改用 Map 去除重複的 (teacher_code, class_code)
const teacherClassesMap = new Map();

for (const t of teacherWeights) {
  const teacher_code = String(t.teacher).trim();
  const class_code = String(t.class).replace(/^F\./i, "").trim();
  const key = `${teacher_code}::${class_code}`;

  const item = {
    teacher_code,
    class_code,
    is_ct: Boolean(t.is_ct),
    max_lesson: Number(t.max_lesson || 0),
    weight: Number(t.weight || 1),
    subjects: t.subjects || "",
  };

  if (teacherClassesMap.has(key)) {
    const existing = teacherClassesMap.get(key);
    console.warn(`[警告] 發現重複教師班別，已合併：${teacher_code} - ${class_code}`);

    // 合併策略：is_ct 取 OR、max_lesson/weight 取最大值、subjects 合併不重複字串
    const mergedSubjects = Array.from(
      new Set(
        [existing.subjects, item.subjects]
          .flatMap((s) => String(s).split(/[,，/]/))
          .map((s) => s.trim())
          .filter(Boolean)
      )
    ).join(", ");

    teacherClassesMap.set(key, {
      ...existing,
      is_ct: existing.is_ct || item.is_ct,
      max_lesson: Math.max(existing.max_lesson, item.max_lesson),
      weight: Math.max(existing.weight, item.weight),
      subjects: mergedSubjects,
    });
  } else {
    teacherClassesMap.set(key, item);
  }
}

const teacherClassesPayload = Array.from(teacherClassesMap.values());
console.log(`教師權重去重後筆數：${teacherClassesPayload.length}`);

if (IMPORT_MODE === "replace") {
  await clearTable("teacher_classes", "teacher_code");
  await clearTable("students", "student_code");
}

await upsertTable("students", studentsPayload, "student_code");
await upsertTable("teacher_classes", teacherClassesPayload, "teacher_code,class_code");

console.log("全部匯入完成！");
