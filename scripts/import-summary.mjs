import fs from "node:fs";

const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
const JSON_PATH = process.env.JSON_PATH || "docs/summary.json";
const IMPORT_MODE = process.env.IMPORT_MODE || "upsert";

if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
  throw new Error("缺少 SUPABASE_URL 或 SUPABASE_SERVICE_ROLE_KEY 環境變數");
}

const raw = fs.readFileSync(JSON_PATH, "utf-8");
const data = JSON.parse(raw);

console.log(`讀取成功：${JSON_PATH}`);
console.log(`學生總數：${data.students?.length || 0}，教師權重筆數：${data.teacher_weights?.length || 0}`);

const headers = {
  "Content-Type": "application/json",
  apikey: SUPABASE_SERVICE_ROLE_KEY,
  Authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`,
  Prefer: "resolution=merge-duplicates,return=minimal",
};

// 轉換學生資料格式
const studentsPayload = (data.students || []).map((s) => ({
  student_code: s.id,
  class_code: s.class,
  seat_no: Number(s.no),
  name_zh: s.name_zh || "",
  name_en: s.name_en || "",
  eligible: Boolean(s.eligible),
}));

// 分批寫入 Supabase (每批 200 筆)
async function upsertTable(table, rows, conflictCol) {
  if (!rows.length) {
    console.log(`[${table}] 無資料可寫入`);
    return;
  }
  const url = `${SUPABASE_URL.replace(/\/$/, "")}/rest/v1/${table}?on_conflict=${conflictCol}`;
  const chunkSize = 200;
  for (let i = 0; i < rows.length; i += chunkSize) {
    const chunk = rows.slice(i, i + chunkSize);
    const res = await fetch(url, {
      method: "POST",
      headers,
      body: JSON.stringify(chunk),
    });
    if (!res.ok) {
      const text = await res.text();
      throw new Error(`[${table}] 寫入失敗 (${res.status}): ${text}`);
    }
    console.log(`[${table}] 已寫入 ${Math.min(i + chunkSize, rows.length)} / ${rows.length} 筆`);
  }
}

await upsertTable("students", studentsPayload, "student_code");
console.log("匯入流程完成！");
