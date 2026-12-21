// ===== 請填入你的 Supabase 連線資訊（anon key 可公開） =====
const SUPABASE_URL = "https://nizljjslafbuoxnmotwx.supabase.co";
const SUPABASE_ANON_KEY = "請在這裡貼上你的_SUPABASE_ANON_KEY";
// =========================================================

const { createClient } = window.supabase;
const supabaseClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

const loginCard = document.getElementById("login-card");
const appCard = document.getElementById("app-card");
const userEmailEl = document.getElementById("user-email");
const btnLogin = document.getElementById("btn-login");
const btnLogout = document.getElementById("btn-logout");
const teacherSelect = document.getElementById("teacher-select");
const classSelect = document.getElementById("class-select");
const studentSelect = document.getElementById("student-select");
const weightBadge = document.getElementById("weight-badge");
const btnSubmit = document.getElementById("btn-submit");
const messageEl = document.getElementById("message");

let currentUser = null;
let allTeacherClasses = [];
let myVotes = [];

function showMessage(text, isError = false) {
  messageEl.textContent = text;
  messageEl.className = isError ? "status-err" : "status-ok";
}

btnLogin.addEventListener("click", async () => {
  const { error } = await supabaseClient.auth.signInWithOAuth({
    provider: "google",
    options: {
      redirectTo: window.location.origin + window.location.pathname,
    },
  });
  if (error) showMessage("登入失敗：" + error.message, true);
});

btnLogout.addEventListener("click", async () => {
  await supabaseClient.auth.signOut();
  location.reload();
});

async function loadInitialData() {
  const [{ data: tcData, error: tcErr }, { data: vData, error: vErr }] = await Promise.all([
    supabaseClient.from("teacher_classes").select("*").order("teacher_code").order("class_code"),
    supabaseClient.from("votes").select("*").eq("voter_email", currentUser.email),
  ]);

  if (tcErr) {
    showMessage("讀取教師班別失敗：" + tcErr.message, true);
    return;
  }
  if (vErr) {
    showMessage("讀取已投選票失敗：" + vErr.message, true);
    return;
  }

  allTeacherClasses = tcData || [];
  myVotes = vData || [];

  const teachers = [...new Set(allTeacherClasses.map((r) => r.teacher_code))];
  teacherSelect.innerHTML = `<option value="">-- 請選擇教師代號 --</option>`;
  teachers.forEach((t) => {
    const opt = document.createElement("option");
    opt.value = t;
    opt.textContent = t;
    teacherSelect.appendChild(opt);
  });
}

teacherSelect.addEventListener("change", () => {
  const tCode = teacherSelect.value;
  classSelect.innerHTML = `<option value="">-- 請選擇班別 --</option>`;
  studentSelect.innerHTML = `<option value="">請先選擇班別</option>`;
  weightBadge.classList.add("hidden");
  btnSubmit.disabled = true;
  messageEl.textContent = "";

  if (!tCode) return;

  const classes = allTeacherClasses.filter((r) => r.teacher_code === tCode);
  classes.forEach((c) => {
    const voted = myVotes.some((v) => v.class_code === c.class_code);
    const opt = document.createElement("option");
    opt.value = c.class_code;
    opt.textContent = `${c.class_code}（權重 ${c.weight} 票${c.is_ct ? "・班主任" : ""}）${voted ? " [已投]" : ""}`;
    classSelect.appendChild(opt);
  });
});

classSelect.addEventListener("change", async () => {
  const tCode = teacherSelect.value;
  const cls = classSelect.value;
  studentSelect.innerHTML = `<option value="">載入中...</option>`;
  btnSubmit.disabled = true;
  messageEl.textContent = "";

  if (!tCode || !cls) {
    weightBadge.classList.add("hidden");
    return;
  }

  const record = allTeacherClasses.find((r) => r.teacher_code === tCode && r.class_code === cls);
  if (record) {
    weightBadge.textContent = `本班權重：${record.weight} 票`;
    weightBadge.classList.remove("hidden");
  }

  const alreadyVoted = myVotes.find((v) => v.class_code === cls);
  if (alreadyVoted) {
    studentSelect.innerHTML = `<option value="">此班別已完成投票</option>`;
    showMessage(`你已投過 ${cls} 班。`, false);
    return;
  }

  const { data: students, error } = await supabaseClient
    .from("students")
    .select("student_code, seat_no, name_zh, name_en")
    .eq("class_code", cls)
    .eq("eligible", true)
    .order("seat_no");

  if (error) {
    showMessage("讀取學生名單失敗：" + error.message, true);
    return;
  }

  studentSelect.innerHTML = `<option value="">-- 請選擇候選學生 --</option>`;
  (students || []).forEach((s) => {
    const opt = document.createElement("option");
    opt.value = s.student_code;
    opt.textContent = `${s.seat_no} - ${s.name_zh} (${s.name_en})`;
    studentSelect.appendChild(opt);
  });
});

studentSelect.addEventListener("change", () => {
  btnSubmit.disabled = !studentSelect.value;
});

btnSubmit.addEventListener("click", async () => {
  const tCode = teacherSelect.value;
  const cls = classSelect.value;
  const stuCode = studentSelect.value;
  if (!tCode || !cls || !stuCode) return;

  const record = allTeacherClasses.find((r) => r.teacher_code === tCode && r.class_code === cls);
  const weight = record ? record.weight : 1;

  btnSubmit.disabled = true;
  const { error } = await supabaseClient.from("votes").insert({
    voter_email: currentUser.email,
    class_code: cls,
    candidate_student_code: stuCode,
    weight_applied: weight,
  });

  if (error) {
    showMessage("送出失敗：" + error.message, true);
    btnSubmit.disabled = false;
    return;
  }

  showMessage(`投票成功！已記錄 ${cls} 班選票（權重 ${weight} 票）。`, false);
  await loadInitialData();
  teacherSelect.value = tCode;
  teacherSelect.dispatchEvent(new Event("change"));
});

async function init() {
  const { data: { session } } = await supabaseClient.auth.getSession();
  if (session?.user) {
    currentUser = session.user;
    userEmailEl.textContent = currentUser.email;
    loginCard.classList.add("hidden");
    appCard.classList.remove("hidden");
    await loadInitialData();
  } else {
    loginCard.classList.remove("hidden");
    appCard.classList.add("hidden");
  }
}

init();
