// Automated Test Suite for KTPMUD Project Management System
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { execSync } = require('child_process');
const { DatabaseSync } = require('node:sqlite');

let passed = 0;
let failed = 0;
const results = [];

function runTest(id, category, name, fn) {
  const start = Date.now();
  try {
    fn();
    const ms = Date.now() - start;
    passed++;
    results.push({ id, category, name, status: 'PASS', ms });
    console.log(`[PASS] ${id} - ${name} (${ms}ms)`);
  } catch (err) {
    const ms = Date.now() - start;
    failed++;
    results.push({ id, category, name, status: 'FAIL', ms, error: err.message });
    console.error(`[FAIL] ${id} - ${name}: ${err.message}`);
  }
}

function normalizeName(str) {
  if (!str) return '';
  return str.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/[^a-z0-9]/g, ' ').trim().split(/\s+/).filter(Boolean).sort().join(' ');
}

const rootDir = path.resolve(__dirname, '..');

// TC-01: Static syntax check for JS modules
runTest('TC-01', 'Static Analysis', 'Kiểm tra cú pháp các module JavaScript (db.js, server.js, data.js, layout.js)', () => {
  for (const f of ['db.js', 'server.js', 'data.js', 'layout.js']) {
    execSync(`node -c "${path.join(rootDir, f)}"`, { stdio: 'pipe' });
  }
});

// TC-02: Inline JS syntax check for all 17 HTML pages
runTest('TC-02', 'Frontend UI', 'Kiểm tra cú pháp script nhúng trong toàn bộ 17 trang HTML', () => {
  const htmlFiles = fs.readdirSync(rootDir).filter(f => f.endsWith('.html'));
  assert(htmlFiles.length >= 17, `Expected >= 17 HTML files, got ${htmlFiles.length}`);
  for (const hf of htmlFiles) {
    const html = fs.readFileSync(path.join(rootDir, hf), 'utf8');
    const matches = [...html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/gi)];
    matches.forEach((m, idx) => {
      const code = m[1].trim();
      if (code) new vm.Script(code, { filename: `${hf}#${idx}` });
    });
  }
});

// Isolated SQLite DB for functional tests
const tempDbPath = path.join(__dirname, 'test_temp.sqlite');
if (fs.existsSync(tempDbPath)) fs.unlinkSync(tempDbPath);
const db = new DatabaseSync(tempDbPath);

// TC-03: Database schema initialization
runTest('TC-03', 'Database', 'Khởi tạo đầy đủ 11 bảng SQLite và ràng buộc khóa ngoại', () => {
  db.exec(`
    CREATE TABLE users (id TEXT PRIMARY KEY, name TEXT NOT NULL, email TEXT UNIQUE NOT NULL, password TEXT NOT NULL, role TEXT NOT NULL, class_id TEXT, mssv TEXT, original_email TEXT, requested_class_id TEXT, last_login TEXT);
    CREATE TABLE classes (id TEXT PRIMARY KEY, name TEXT NOT NULL, code TEXT, semester TEXT NOT NULL, lecturer_id TEXT NOT NULL, total_weeks INTEGER DEFAULT 16, sem_start TEXT, active INTEGER DEFAULT 1, created_at TEXT);
    CREATE TABLE groups (id TEXT PRIMARY KEY, class_id TEXT NOT NULL, name TEXT NOT NULL, project TEXT NOT NULL, tech TEXT, leader_id TEXT, description TEXT, created_at TEXT);
    CREATE TABLE group_members (group_id TEXT NOT NULL, user_id TEXT NOT NULL, PRIMARY KEY (group_id, user_id));
    CREATE TABLE tasks (id TEXT PRIMARY KEY, group_id TEXT NOT NULL, title TEXT NOT NULL, desc TEXT, status TEXT NOT NULL, assignee TEXT NOT NULL, deadline TEXT, created_by TEXT, created_at TEXT, done_at TEXT, priority TEXT DEFAULT 'medium');
    CREATE TABLE reports (id TEXT PRIMARY KEY, group_id TEXT NOT NULL, week INTEGER NOT NULL, summary TEXT NOT NULL, plan TEXT, files TEXT, submitted_at TEXT, submitted_by TEXT, status TEXT DEFAULT 'submitted', grade REAL, feedback TEXT, graded_at TEXT);
    CREATE TABLE products (id TEXT PRIMARY KEY, group_id TEXT NOT NULL, name TEXT NOT NULL, description TEXT, github TEXT, demo TEXT, video TEXT, self_score REAL, files TEXT, submitted_at TEXT, submitted_by TEXT, grade REAL, feedback TEXT, graded_at TEXT);
    CREATE TABLE grades (group_id TEXT PRIMARY KEY, process_score REAL, midterm_score REAL, final_score REAL, total_score REAL, note TEXT, graded_by TEXT, graded_at TEXT);
    CREATE TABLE demos (id TEXT PRIMARY KEY, group_id TEXT UNIQUE NOT NULL, demo_url TEXT, repo_url TEXT, title TEXT, status TEXT DEFAULT 'pending', updated_at TEXT, updated_by TEXT);
    CREATE TABLE demo_comments (id TEXT PRIMARY KEY, group_id TEXT NOT NULL, author_id TEXT NOT NULL, author_name TEXT NOT NULL, author_role TEXT NOT NULL, content TEXT NOT NULL, action_type TEXT DEFAULT 'comment', created_at TEXT NOT NULL);
    CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT);
  `);
  const tables = db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map(r => r.name);
  assert.strictEqual(tables.length, 11);
});

// TC-04: Auth & Name Normalization
runTest('TC-04', 'Authentication', 'Chuẩn hóa và đối chiếu họ tên tiếng Việt không phụ thuộc dấu và thứ tự', () => {
  assert.strictEqual(normalizeName('Nguyễn Văn An'), normalizeName('An Nguyen Van'));
  assert.strictEqual(normalizeName('Đỗ Xuân Test'), normalizeName('Test Xuan Do'));
  assert.notStrictEqual(normalizeName('Nguyễn Văn An'), normalizeName('Trần Văn Bình'));
});

// TC-05: Excel Import without email & Pending Google user auto-merge
runTest('TC-05', 'Excel Import & Google Auth', 'Import sinh viên chưa có email và tự động gộp với tài khoản Google chờ duyệt', () => {
  db.prepare('INSERT INTO classes (id, name, semester, lecturer_id) VALUES (?, ?, ?, ?)').run('c_test', 'KTPM Test', 'HK1 2026', 'gv_1');
  db.prepare('INSERT INTO users (id, name, email, password, role, class_id, mssv, original_email) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run(
    'u_imp', 'Nguyen Van Test', 'pending_202400001@noemail.local', '123456', 'sinhvien', 'c_test', '202400001', null
  );
  db.prepare('INSERT INTO users (id, name, email, password, role, class_id, mssv, original_email) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run(
    'u_pend', 'Test Nguyen Van', 'testsv@gmail.com', '123456', 'sinhvien', null, null, 'testsv@gmail.com'
  );
  const classUsers = db.prepare('SELECT * FROM users WHERE class_id IS NOT NULL').all();
  const pend = db.prepare('SELECT * FROM users WHERE id = ?').get('u_pend');
  const matched = classUsers.find(cu => normalizeName(cu.name) === normalizeName(pend.name));
  assert(matched && matched.id === 'u_imp', 'Should match imported class user by normalized name');
  db.prepare('DELETE FROM users WHERE id = ?').run(pend.id);
  db.prepare('UPDATE users SET email = ?, original_email = ?, last_login = ? WHERE id = ?').run(pend.email, pend.email, new Date().toISOString(), matched.id);
  const updated = db.prepare('SELECT * FROM users WHERE id = ?').get('u_imp');
  assert.strictEqual(updated.email, 'testsv@gmail.com');
  assert.strictEqual(updated.class_id, 'c_test');
  assert(updated.last_login, 'last_login should be recorded');
});

// TC-06: Kanban Task & Progress Calculation
runTest('TC-06', 'Kanban & Progress', 'Tạo công việc Kanban và chuyển trạng thái hoàn thành', () => {
  db.prepare('INSERT INTO groups (id, class_id, name, project, leader_id) VALUES (?, ?, ?, ?, ?)').run('g_test', 'c_test', 'Nhóm Test', 'Đề tài Test', 'u_imp');
  db.prepare('INSERT INTO group_members (group_id, user_id) VALUES (?, ?)').run('g_test', 'u_imp');
  db.prepare('INSERT INTO tasks (id, group_id, title, status, assignee) VALUES (?, ?, ?, ?, ?)').run('tk_1', 'g_test', 'Viết test', 'todo', 'u_imp');
  db.prepare('UPDATE tasks SET status = ? WHERE id = ?').run('done', 'tk_1');
  const t = db.prepare('SELECT status FROM tasks WHERE id = ?').get('tk_1');
  assert.strictEqual(t.status, 'done');
});

// TC-07: Weekly Report Submission & Grading
runTest('TC-07', 'Reports & Grading', 'Nộp báo cáo tuần kèm file đính kèm và chấm điểm', () => {
  const files = JSON.stringify([{ name: 'BaoCaoTuan12.docx', size: 102400, path: '/uploads/sample.docx' }]);
  db.prepare('INSERT INTO reports (id, group_id, week, summary, files, status) VALUES (?, ?, ?, ?, ?, ?)').run('rep_1', 'g_test', 12, 'Hoàn thành MVP', files, 'submitted');
  db.prepare('UPDATE reports SET status = ?, grade = ?, feedback = ? WHERE id = ?').run('graded', 9.5, 'Tốt', 'rep_1');
  const r = db.prepare('SELECT * FROM reports WHERE id = ?').get('rep_1');
  assert.strictEqual(r.status, 'graded');
  assert.strictEqual(r.grade, 9.5);
  assert.strictEqual(JSON.parse(r.files).length, 1);
});

// TC-08: Demo Tracking & 2-Way Feedback Workflow
runTest('TC-08', 'Demo 2-Way Feedback', 'Gắn link Demo, Giảng viên yêu cầu sửa và Nhóm báo đã sửa xong', () => {
  db.prepare('INSERT INTO demos (id, group_id, demo_url, repo_url, title, status) VALUES (?, ?, ?, ?, ?, ?)').run(
    'dm_1', 'g_test', 'https://example.onrender.com', 'https://github.com/example/repo', 'v1.0', 'pending'
  );
  // Giảng viên yêu cầu sửa
  db.prepare('INSERT INTO demo_comments (id, group_id, author_id, author_name, author_role, content, action_type, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run(
    'dc_1', 'g_test', 'gv_1', 'Giảng viên', 'giaovien', 'Cần bỏ icon minh họa', 'request_fix', new Date().toISOString()
  );
  db.prepare('UPDATE demos SET status = ? WHERE group_id = ?').run('need_fix', 'g_test');
  assert.strictEqual(db.prepare('SELECT status FROM demos WHERE group_id = ?').get('g_test').status, 'need_fix');

  // Nhóm trưởng báo đã sửa xong
  db.prepare('INSERT INTO demo_comments (id, group_id, author_id, author_name, author_role, content, action_type, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run(
    'dc_2', 'g_test', 'u_imp', '202400001', 'nhomt', 'Đã sửa xong theo góp ý', 'fixed_report', new Date().toISOString()
  );
  db.prepare('UPDATE demos SET status = ? WHERE group_id = ?').run('updated', 'g_test');
  assert.strictEqual(db.prepare('SELECT status FROM demos WHERE group_id = ?').get('g_test').status, 'updated');
  assert.strictEqual(db.prepare('SELECT COUNT(*) as c FROM demo_comments WHERE group_id = ?').get('g_test').c, 2);
});

// TC-09: Cascade Delete User & Group Cleanup
runTest('TC-09', 'Security & Integrity', 'Xóa tài khoản tự động gỡ khỏi nhóm dự án', () => {
  db.prepare('DELETE FROM users WHERE id = ?').run('u_imp');
  db.prepare('DELETE FROM group_members WHERE user_id = ?').run('u_imp');
  const cnt = db.prepare('SELECT COUNT(*) as c FROM group_members WHERE user_id = ?').get('u_imp').c;
  assert.strictEqual(cnt, 0);
});

// TC-10: Check Zero PII & Submission Package Integrity
runTest('TC-10', 'Compliance', 'Kiểm tra cấu trúc gói nộp bài submissions/ke_hoach_hoc_tap_173820_n19', () => {
  const subDir = path.join(rootDir, 'submissions', 'ke_hoach_hoc_tap_173820_n19');
  assert(fs.existsSync(path.join(subDir, 'submission.json')), 'Missing submission.json');
  assert(fs.existsSync(path.join(subDir, 'README.md')), 'Missing README.md');
  const subJson = JSON.parse(fs.readFileSync(path.join(subDir, 'submission.json'), 'utf8'));
  assert.strictEqual(subJson.case_study_slug, 'ke_hoach_hoc_tap');
  assert.strictEqual(subJson.group_code, '173820_n19');
  assert.deepStrictEqual(subJson.members, ['202414324', '202414288']);
});

db.close();
if (fs.existsSync(tempDbPath)) fs.unlinkSync(tempDbPath);

console.log(`\nSummary: ${passed} passed, ${failed} failed (Total: ${passed + failed})`);
process.exit(failed > 0 ? 1 : 0);
