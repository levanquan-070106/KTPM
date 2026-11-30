const express = require('express');
const path = require('path');
const fs = require('fs');
const os = require('os');
const multer = require('multer');
const db = require('./db.js');

// Migration: đảm bảo tài khoản tác giả sinh viên Lê Văn Quân có email Google và MSSV chính xác
try {
  const u3 = db.prepare('SELECT id, email FROM users WHERE id = ?').get('u3');
  if (u3 && (u3.email === 'nt1@edu.vn' || !u3.email.includes('gmail'))) {
    db.prepare(`UPDATE users SET email = 'lethiquan01@gmail.com', original_email = 'lethiquan01@gmail.com', mssv = '202414324' WHERE id = 'u3'`).run();
  }
} catch (e) {
  console.warn('Migration u3 error:', e.message);
}

const app = express();
const PORT = process.env.PORT || 3000;

// Thư mục uploads
const uploadsDir = path.join(__dirname, 'uploads');
if (!fs.existsSync(uploadsDir)) {
  fs.mkdirSync(uploadsDir, { recursive: true });
}

// Multer storage
const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, uploadsDir),
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname);
    const baseName = path.basename(file.originalname, ext).replace(/[^a-zA-Z0-9_\-\u00C0-\u024F\u1E00-\u1EFF]/g, '_');
    cb(null, `${Date.now()}_${baseName}${ext}`);
  }
});

const upload = multer({
  storage,
  limits: { fileSize: 50 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    const allowed = ['.docx', '.doc', '.pptx', '.ppt', '.pdf', '.xlsx', '.xls', '.zip', '.rar'];
    const ext = path.extname(file.originalname).toLowerCase();
    if (allowed.includes(ext)) cb(null, true);
    else cb(new Error(`Định dạng ${ext} không được hỗ trợ!`));
  }
});

// Middleware
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));

// Serve files
app.use('/uploads', express.static(uploadsDir));
app.use(express.static(__dirname));

// ═══════════════════════════════════════════════════════════
//  API ROUTES – KẾT NỐI VỚI CƠ SỞ DỮ LIỆU SQLITE
// ═══════════════════════════════════════════════════════════

// Health check cho Keep-Alive chống ngủ đông
app.get('/api/health', (req, res) => {
  res.json({ ok: true, updatedAt: db.getUpdatedAt(), time: new Date().toISOString() });
});

// Helper lấy toàn bộ groups kèm mảng members
function getFullGroups() {
  const groups = db.prepare('SELECT id, class_id as classId, name, project, tech, leader_id as leaderId, description, created_at as createdAt FROM groups').all();
  const members = db.prepare('SELECT group_id as groupId, user_id as userId FROM group_members').all();
  return groups.map(g => ({
    ...g,
    members: members.filter(m => m.groupId === g.id).map(m => m.userId)
  }));
}

// 1. Bootstrap: Lấy toàn bộ dữ liệu ban đầu cho client
app.get('/api/bootstrap', (req, res) => {
  try {
    const users = db.prepare('SELECT id, name, email, password, role, class_id as classId, mssv, original_email as originalEmail, requested_class_id as requestedClassId, last_login as lastLogin FROM users').all();
    const classes = db.prepare('SELECT id, name, code, semester, lecturer_id as lecturerId, total_weeks as totalWeeks, sem_start as semStart, active, created_at as createdAt FROM classes').all()
      .map(c => ({ ...c, active: Boolean(c.active) }));
    const groups = getFullGroups();
    const tasks = db.prepare('SELECT id, group_id as groupId, title, desc, status, assignee, deadline, created_by as createdBy, created_at as createdAt, done_at as doneAt, priority FROM tasks').all();
    const reports = db.prepare('SELECT id, group_id as groupId, week, summary, plan, files, submitted_at as submittedAt, submitted_by as submittedBy, status, grade, feedback, graded_at as gradedAt FROM reports').all()
      .map(r => ({ ...r, files: JSON.parse(r.files || '[]') }));
    const products = db.prepare('SELECT id, group_id as groupId, name, description, github, demo, video, self_score as selfScore, files, submitted_at as submittedAt, submitted_by as submittedBy, grade, feedback, graded_at as gradedAt FROM products').all();
    const grades = db.prepare('SELECT group_id as groupId, process_score as processScore, midterm_score as midtermScore, final_score as finalScore, total_score as totalScore, note, graded_by as gradedBy, graded_at as gradedAt FROM grades').all();
    const demos = db.prepare('SELECT id, group_id as groupId, demo_url as demoUrl, repo_url as repoUrl, title, status, updated_at as updatedAt, updated_by as updatedBy FROM demos').all();
    const demoComments = db.prepare('SELECT id, group_id as groupId, author_id as authorId, author_name as authorName, author_role as authorRole, content, action_type as actionType, created_at as createdAt FROM demo_comments ORDER BY created_at ASC').all();

    res.json({
      success: true,
      updatedAt: db.getUpdatedAt(),
      data: { users, classes, groups, tasks, reports, products, grades, demos, demoComments }
    });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// 1b. Auto-Restore: Tự động khôi phục dữ liệu từ client nếu server vừa thức dậy sau ngủ đông
app.post('/api/restore', (req, res) => {
  try {
    const { updatedAt, data } = req.body || {};
    const clientTs = Number(updatedAt) || 0;
    const serverTs = db.getUpdatedAt();

    if (!data || clientTs <= serverTs) {
      return res.json({ success: true, restored: false, updatedAt: serverTs });
    }

    db.exec('BEGIN');
    try {
      if (Array.isArray(data.users) && data.users.length > 0) {
        // Lưu lại các tài khoản đăng ký qua Google hoặc chưa có trong danh sách phục hồi của client
        const clientIds = new Set(data.users.map(u => u.id));
        const clientEmails = new Set(data.users.map(u => (u.email || '').toLowerCase()));
        let preservedUsers = [];
        try {
          const currentDbUsers = db.prepare('SELECT id, name, email, password, role, class_id as classId, mssv, original_email as originalEmail, requested_class_id as requestedClassId FROM users').all();
          preservedUsers = currentDbUsers.filter(u => 
            !clientIds.has(u.id) && !clientEmails.has((u.email || '').toLowerCase())
          );
        } catch {}

        db.prepare('DELETE FROM users').run();
        const insU = db.prepare('INSERT INTO users (id, name, email, password, role, class_id, mssv, original_email, requested_class_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)');
        data.users.forEach(u => insU.run(u.id, u.name, u.email, u.password || '123456', u.role, u.classId || null, u.mssv || null, u.originalEmail || null, u.requestedClassId || null));

        // Khôi phục lại các tài khoản Google đã đăng ký trên server mà client chưa kịp tải về
        preservedUsers.forEach(u => {
          try {
            insU.run(u.id, u.name, u.email, u.password || '123456', u.role, u.classId || null, u.mssv || null, u.originalEmail || null, u.requestedClassId || null);
          } catch {}
        });
      }

      if (Array.isArray(data.classes)) {
        db.prepare('DELETE FROM classes').run();
        const insC = db.prepare('INSERT INTO classes (id, name, code, semester, lecturer_id, total_weeks, sem_start, active, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)');
        data.classes.forEach(c => insC.run(c.id, c.name, c.code || '', c.semester || '', c.lecturerId, c.totalWeeks || 16, c.semStart || '', c.active ? 1 : 0, c.createdAt || new Date().toISOString()));
      }

      if (Array.isArray(data.groups)) {
        db.prepare('DELETE FROM group_members').run();
        db.prepare('DELETE FROM groups').run();
        const insG = db.prepare('INSERT INTO groups (id, class_id, name, project, tech, leader_id, description, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)');
        const insM = db.prepare('INSERT INTO group_members (group_id, user_id) VALUES (?, ?)');
        const updUClass = db.prepare('UPDATE users SET class_id = COALESCE(class_id, ?) WHERE id = ?');
        data.groups.forEach(g => {
          insG.run(g.id, g.classId, g.name, g.project || '', g.tech || '', g.leaderId || '', g.description || '', g.createdAt || new Date().toISOString());
          if (Array.isArray(g.members)) {
            g.members.forEach(uid => {
              insM.run(g.id, uid);
              updUClass.run(g.classId, uid);
            });
          }
        });
      }

      if (Array.isArray(data.tasks)) {
        db.prepare('DELETE FROM tasks').run();
        const insT = db.prepare('INSERT INTO tasks (id, group_id, title, desc, status, assignee, deadline, created_by, created_at, done_at, priority) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');
        data.tasks.forEach(t => insT.run(t.id, t.groupId, t.title, t.desc || '', t.status || 'todo', t.assignee || '', t.deadline || null, t.createdBy || '', t.createdAt || new Date().toISOString(), t.doneAt || null, t.priority || 'medium'));
      }

      if (Array.isArray(data.reports)) {
        db.prepare('DELETE FROM reports').run();
        const insR = db.prepare('INSERT INTO reports (id, group_id, week, summary, plan, files, submitted_at, submitted_by, status, grade, feedback, graded_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');
        data.reports.forEach(r => insR.run(r.id, r.groupId, r.week, r.summary || '', r.plan || '', JSON.stringify(r.files || []), r.submittedAt || new Date().toISOString(), r.submittedBy || '', r.status || 'submitted', r.grade ?? null, r.feedback ?? null, r.gradedAt ?? null));
      }

      if (Array.isArray(data.products)) {
        db.prepare('DELETE FROM products').run();
        const insP = db.prepare('INSERT INTO products (id, group_id, name, description, github, demo, video, self_score, files, submitted_at, submitted_by, grade, feedback, graded_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');
        data.products.forEach(p => insP.run(p.id, p.groupId, p.name || '', p.description || '', p.github || '', p.demo || '', p.video || '', p.selfScore ?? null, typeof p.files === 'string' ? p.files : JSON.stringify(p.files || []), p.submittedAt || new Date().toISOString(), p.submittedBy || '', p.grade ?? null, p.feedback ?? null, p.gradedAt ?? null));
      }

      if (Array.isArray(data.grades)) {
        db.prepare('DELETE FROM grades').run();
        const insGr = db.prepare('INSERT INTO grades (group_id, process_score, midterm_score, final_score, total_score, note, graded_by, graded_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)');
        data.grades.forEach(gr => insGr.run(gr.groupId, gr.processScore ?? null, gr.midtermScore ?? null, gr.finalScore ?? null, gr.totalScore ?? null, gr.note || '', gr.gradedBy || '', gr.gradedAt ?? null));
      }

      if (Array.isArray(data.demos)) {
        db.prepare('DELETE FROM demos').run();
        const insD = db.prepare('INSERT INTO demos (id, group_id, demo_url, repo_url, title, status, updated_at, updated_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?)');
        data.demos.forEach(d => insD.run(d.id, d.groupId, d.demoUrl || '', d.repoUrl || '', d.title || '', d.status || 'pending', d.updatedAt || new Date().toISOString(), d.updatedBy || ''));
      }

      if (Array.isArray(data.demoComments)) {
        db.prepare('DELETE FROM demo_comments').run();
        const insDc = db.prepare('INSERT INTO demo_comments (id, group_id, author_id, author_name, author_role, content, action_type, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)');
        data.demoComments.forEach(c => insDc.run(c.id, c.groupId, c.authorId, c.authorName || '', c.authorRole || 'sinhvien', c.content || '', c.actionType || 'comment', c.createdAt || new Date().toISOString()));
      }

      db.setUpdatedAt(clientTs);
      db.exec('COMMIT');
      console.log(`♻️ Đã tự động khôi phục dữ liệu SQLite từ bản lưu trình duyệt (ts=${clientTs})`);
      res.json({ success: true, restored: true, updatedAt: clientTs });
    } catch (innerErr) {
      db.exec('ROLLBACK');
      throw innerErr;
    }
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// 2. Auth: Đăng nhập thường
app.post('/api/auth/login', (req, res) => {
  try {
    const { email, password } = req.body;
    if (!email || !password) return res.status(400).json({ success: false, message: 'Vui lòng nhập email và mật khẩu' });

    const q = email.trim().toLowerCase();
    const user = db.prepare(`
      SELECT id, name, email, password, role, class_id as classId, mssv, original_email as originalEmail, requested_class_id as requestedClassId, last_login as lastLogin
      FROM users 
      WHERE LOWER(email) = ? OR LOWER(original_email) = ? OR LOWER(email) = ?
    `).get(q, q, q.replace('@edu.vn', '@ktpmud.edu'));

    if (!user || user.password !== password) {
      return res.status(401).json({ success: false, message: 'Email hoặc mật khẩu không đúng!' });
    }

    const nowIso = new Date().toISOString();
    try {
      db.prepare('UPDATE users SET last_login = ? WHERE id = ?').run(nowIso, user.id);
      user.lastLogin = nowIso;
      db.setUpdatedAt();
    } catch {}

    res.json({ success: true, user });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// 2b. Auth: Đăng nhập Google OAuth (Xác thực bằng Google email)
app.post('/api/auth/google', (req, res) => {
  try {
    const { email, name } = req.body;
    if (!email) return res.status(400).json({ success: false, message: 'Thiếu thông tin email từ Google' });

    function normalizeName(str) {
      if (!str) return '';
      return str.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/[^a-z0-9]/g, ' ').trim().split(/\s+/).filter(Boolean).sort().join(' ');
    }

    const q = email.trim().toLowerCase();
    // Tìm theo email gốc (original_email) hoặc email hệ thống, ưu tiên tài khoản đã được phân lớp
    let user = db.prepare(`
      SELECT id, name, email, password, role, class_id as classId, mssv, original_email as originalEmail, requested_class_id as requestedClassId 
      FROM users 
      WHERE LOWER(original_email) = ? OR LOWER(email) = ?
      ORDER BY CASE WHEN class_id IS NOT NULL THEN 0 ELSE 1 END, id ASC
    `).get(q, q);

    // Nếu chưa thấy, thử tìm theo username tiền tố hoặc MSSV
    if (!user) {
      const userPart = q.split('@')[0];
      user = db.prepare(`
        SELECT id, name, email, password, role, class_id as classId, mssv, original_email as originalEmail, requested_class_id as requestedClassId 
        FROM users 
        WHERE LOWER(email) LIKE ? OR (mssv IS NOT NULL AND ? LIKE '%' || mssv || '%')
        ORDER BY CASE WHEN class_id IS NOT NULL THEN 0 ELSE 1 END, id ASC
      `).get(`${userPart}@%`, q);
    }

    // Nếu chưa thấy, thử so khớp thông minh theo họ tên tiếng Việt (ví dụ: "Đỗ Xuân Nguyện" vs "Xuân Nguyện Đỗ")
    if (!user && name && name.trim()) {
      const targetNorm = normalizeName(name);
      if (targetNorm) {
        const allUsers = db.prepare('SELECT id, name, email, password, role, class_id as classId, mssv, original_email as originalEmail, requested_class_id as requestedClassId FROM users ORDER BY CASE WHEN class_id IS NOT NULL THEN 0 ELSE 1 END, id ASC').all();
        const matched = allUsers.find(u => normalizeName(u.name) === targetNorm);
        if (matched) {
          user = matched;
          try {
            if (user.email && user.email.endsWith('@noemail.local')) {
              db.prepare('UPDATE users SET email = ?, original_email = ? WHERE id = ?').run(q, q, user.id);
              user.email = q;
            } else {
              db.prepare('UPDATE users SET original_email = ? WHERE id = ?').run(q, user.id);
            }
            user.originalEmail = q;
            db.setUpdatedAt();
          } catch {}
        }
      }
    }

    // Nếu tìm thấy tài khoản đang ở trạng thái chờ duyệt (chưa có lớp),
    // kiểm tra xem danh sách lớp đã import (kể cả chưa điền email) có SV trùng MSSV hoặc trùng họ tên không để tự động ghép vào lớp
    if (user && !user.classId) {
      const classUsers = db.prepare('SELECT id, name, email, password, role, class_id as classId, mssv, original_email as originalEmail, requested_class_id as requestedClassId FROM users WHERE class_id IS NOT NULL ORDER BY id ASC').all();
      const targetNorm = normalizeName(name || user.name);
      const matchedClassUser = classUsers.find(cu =>
        (user.mssv && cu.mssv && cu.mssv.trim() === user.mssv.trim()) ||
        (targetNorm && normalizeName(cu.name) === targetNorm)
      );
      if (matchedClassUser) {
        try {
          db.prepare('DELETE FROM users WHERE id = ?').run(user.id);
          db.prepare('DELETE FROM group_members WHERE user_id = ?').run(user.id);
          if (matchedClassUser.email && matchedClassUser.email.endsWith('@noemail.local')) {
            db.prepare('UPDATE users SET email = ?, original_email = ? WHERE id = ?').run(q, q, matchedClassUser.id);
            matchedClassUser.email = q;
          } else {
            db.prepare('UPDATE users SET original_email = ? WHERE id = ?').run(q, matchedClassUser.id);
          }
          matchedClassUser.originalEmail = q;
          db.setUpdatedAt();
          user = matchedClassUser;
        } catch {}
      }
    }

    if (!user) {
      // Yêu cầu: Bất kỳ ai cũng có thể tạo tài khoản qua Google.
      // Nếu chưa có trong hệ thống, tự động tạo tài khoản với trạng thái chưa có lớp (chờ xác nhận)
      const newId = 'u_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
      const userName = name && name.trim() ? name.trim() : email.split('@')[0];
      db.prepare(`
        INSERT INTO users (id, name, email, password, role, class_id, mssv, original_email)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `).run(newId, userName, q, '123456', 'sinhvien', null, null, q);
      db.setUpdatedAt();

      user = {
        id: newId,
        name: userName,
        email: q,
        password: '123456',
        role: 'sinhvien',
        classId: null,
        mssv: null,
        originalEmail: q
      };
    }

    // Nếu có email trường đăng nhập thành công, tự động cập nhật original_email nếu chưa có
    if (!user.originalEmail) {
      try {
        db.prepare('UPDATE users SET original_email = ? WHERE id = ?').run(q, user.id);
        user.originalEmail = q;
      } catch {}
    }

    // Ghi nhận thời điểm đăng nhập thành công gần nhất
    const nowIso = new Date().toISOString();
    try {
      db.prepare('UPDATE users SET last_login = ? WHERE id = ?').run(nowIso, user.id);
      user.lastLogin = nowIso;
      db.setUpdatedAt();
    } catch {}

    res.json({ success: true, user });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// 3. Users CRUD
app.post('/api/users', (req, res) => {
  try {
    const { id, name, email, password, role, classId, mssv, originalEmail, requestedClassId } = req.body;
    db.prepare('INSERT INTO users (id, name, email, password, role, class_id, mssv, original_email, requested_class_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)').run(id, name, email, password, role, classId || null, mssv || null, originalEmail || null, requestedClassId || null);
    const ts = db.setUpdatedAt();
    res.json({ success: true, updatedAt: ts, message: 'Đã thêm người dùng' });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

app.put('/api/users/:id', (req, res) => {
  try {
    const { name, email, password, role, classId, mssv, originalEmail, requestedClassId } = req.body;
    db.prepare(`
      UPDATE users 
      SET name = COALESCE(?, name), 
          email = COALESCE(?, email), 
          password = COALESCE(?, password), 
          role = COALESCE(?, role), 
          class_id = COALESCE(?, class_id), 
          mssv = COALESCE(?, mssv), 
          original_email = COALESCE(?, original_email),
          requested_class_id = ?
      WHERE id = ?
    `).run(name ?? null, email ?? null, password || null, role ?? null, classId ?? null, mssv ?? null, originalEmail ?? null, requestedClassId ?? null, req.params.id);
    const ts = db.setUpdatedAt();
    res.json({ success: true, updatedAt: ts });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

app.delete('/api/users/:id', (req, res) => {
  try {
    db.prepare('DELETE FROM users WHERE id = ?').run(req.params.id);
    db.prepare('DELETE FROM group_members WHERE user_id = ?').run(req.params.id);
    db.prepare('UPDATE groups SET leader_id = NULL WHERE leader_id = ?').run(req.params.id);
    const ts = db.setUpdatedAt();
    res.json({ success: true, updatedAt: ts });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// 4. Classes CRUD
app.post('/api/classes', (req, res) => {
  try {
    const { id, name, code, semester, lecturerId, totalWeeks, semStart, active, createdAt } = req.body;
    db.prepare('INSERT INTO classes (id, name, code, semester, lecturer_id, total_weeks, sem_start, active, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .run(id, name, code, semester, lecturerId, totalWeeks || 16, semStart, active ? 1 : 0, createdAt || new Date().toISOString());
    const ts = db.setUpdatedAt();
    res.json({ success: true, updatedAt: ts });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

app.put('/api/classes/:id', (req, res) => {
  try {
    const { name, code, semester, totalWeeks, semStart, active } = req.body;
    db.prepare('UPDATE classes SET name = COALESCE(?, name), code = COALESCE(?, code), semester = COALESCE(?, semester), total_weeks = COALESCE(?, total_weeks), sem_start = COALESCE(?, sem_start), active = COALESCE(?, active) WHERE id = ?')
      .run(name ?? null, code ?? null, semester ?? null, totalWeeks || 16, semStart ?? null, active !== undefined ? (active ? 1 : 0) : null, req.params.id);
    const ts = db.setUpdatedAt();
    res.json({ success: true, updatedAt: ts });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

app.delete('/api/classes/:id', (req, res) => {
  try {
    const classId = req.params.id;
    // 1. Xóa các sinh viên/nhóm trưởng thuộc lớp này
    db.prepare("DELETE FROM users WHERE class_id = ? AND role != 'giaovien'").run(classId);

    // 2. Xóa các nhóm và dữ liệu liên quan
    const classGroups = db.prepare('SELECT id FROM groups WHERE class_id = ?').all(classId);
    classGroups.forEach(g => {
      db.prepare('DELETE FROM group_members WHERE group_id = ?').run(g.id);
      db.prepare('DELETE FROM tasks WHERE group_id = ?').run(g.id);
      db.prepare('DELETE FROM reports WHERE group_id = ?').run(g.id);
      db.prepare('DELETE FROM grades WHERE group_id = ?').run(g.id);
    });
    db.prepare('DELETE FROM groups WHERE class_id = ?').run(classId);
    db.prepare('DELETE FROM classes WHERE id = ?').run(classId);
    const ts = db.setUpdatedAt();
    res.json({ success: true, updatedAt: ts });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// 5. Groups CRUD
app.post('/api/groups', (req, res) => {
  try {
    const { id, classId, name, project, tech, leaderId, description, createdAt, members } = req.body;
    db.prepare('INSERT INTO groups (id, class_id, name, project, tech, leader_id, description, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .run(id, classId, name, project || '', tech || '', leaderId || null, description || '', createdAt || new Date().toISOString());

    if (Array.isArray(members)) {
      const ins = db.prepare('INSERT OR IGNORE INTO group_members (group_id, user_id) VALUES (?, ?)');
      const updU = db.prepare('UPDATE users SET class_id = ? WHERE id = ?');
      members.forEach(m => {
        if (m) {
          ins.run(id, m);
          if (classId) updU.run(classId, m);
        }
      });
    }
    const ts = db.setUpdatedAt();
    res.json({ success: true, updatedAt: ts });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

app.put('/api/groups/:id', (req, res) => {
  try {
    const { name, project, tech, leaderId, description, members, classId } = req.body;
    db.prepare('UPDATE groups SET name = COALESCE(?, name), project = COALESCE(?, project), tech = COALESCE(?, tech), leader_id = COALESCE(?, leader_id), description = COALESCE(?, description), class_id = COALESCE(?, class_id) WHERE id = ?')
      .run(name ?? null, project ?? null, tech ?? null, leaderId ?? null, description ?? null, classId ?? null, req.params.id);

    if (Array.isArray(members)) {
      db.prepare('DELETE FROM group_members WHERE group_id = ?').run(req.params.id);
      const ins = db.prepare('INSERT OR IGNORE INTO group_members (group_id, user_id) VALUES (?, ?)');
      const grpRow = db.prepare('SELECT class_id FROM groups WHERE id = ?').get(req.params.id);
      const updU = db.prepare('UPDATE users SET class_id = ? WHERE id = ?');
      members.forEach(m => {
        if (m) {
          ins.run(req.params.id, m);
          if (grpRow?.class_id) updU.run(grpRow.class_id, m);
        }
      });
    }
    const ts = db.setUpdatedAt();
    res.json({ success: true, updatedAt: ts });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

app.delete('/api/groups/:id', (req, res) => {
  try {
    db.prepare('DELETE FROM groups WHERE id = ?').run(req.params.id);
    db.prepare('DELETE FROM group_members WHERE group_id = ?').run(req.params.id);
    db.prepare('DELETE FROM tasks WHERE group_id = ?').run(req.params.id);
    db.prepare('DELETE FROM reports WHERE group_id = ?').run(req.params.id);
    const ts = db.setUpdatedAt();
    res.json({ success: true, updatedAt: ts });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// 6. Tasks (Kanban) CRUD
app.post('/api/tasks', (req, res) => {
  try {
    const { id, groupId, title, desc, status, assignee, deadline, createdBy, createdAt, doneAt, priority } = req.body;
    db.prepare('INSERT INTO tasks (id, group_id, title, desc, status, assignee, deadline, created_by, created_at, done_at, priority) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .run(id, groupId, title, desc, status, assignee, deadline, createdBy, createdAt || new Date().toISOString(), doneAt, priority || 'medium');
    const ts = db.setUpdatedAt();
    res.json({ success: true, updatedAt: ts });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

app.put('/api/tasks/:id', (req, res) => {
  try {
    const { title, desc, status, assignee, deadline, doneAt, priority } = req.body;
    db.prepare('UPDATE tasks SET title = COALESCE(?, title), desc = COALESCE(?, desc), status = COALESCE(?, status), assignee = COALESCE(?, assignee), deadline = COALESCE(?, deadline), done_at = COALESCE(?, done_at), priority = COALESCE(?, priority) WHERE id = ?')
      .run(title ?? null, desc ?? null, status ?? null, assignee ?? null, deadline ?? null, doneAt ?? null, priority ?? null, req.params.id);
    const ts = db.setUpdatedAt();
    res.json({ success: true, updatedAt: ts });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

app.delete('/api/tasks/:id', (req, res) => {
  try {
    db.prepare('DELETE FROM tasks WHERE id = ?').run(req.params.id);
    const ts = db.setUpdatedAt();
    res.json({ success: true, updatedAt: ts });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// 7. Reports CRUD
app.post('/api/reports', (req, res) => {
  try {
    const { id, groupId, week, summary, plan, files, submittedAt, submittedBy, status, grade, feedback, gradedAt } = req.body;
    db.prepare('INSERT INTO reports (id, group_id, week, summary, plan, files, submitted_at, submitted_by, status, grade, feedback, graded_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .run(id, groupId, week, summary || '', plan || '', JSON.stringify(files || []), submittedAt || new Date().toISOString(), submittedBy || '', status || 'submitted', grade ?? null, feedback ?? null, gradedAt ?? null);
    const ts = db.setUpdatedAt();
    res.json({ success: true, updatedAt: ts });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

app.put('/api/reports/:id', (req, res) => {
  try {
    const { summary, plan, files, status, grade, feedback, gradedAt } = req.body;
    db.prepare('UPDATE reports SET summary = COALESCE(?, summary), plan = COALESCE(?, plan), files = COALESCE(?, files), status = COALESCE(?, status), grade = COALESCE(?, grade), feedback = COALESCE(?, feedback), graded_at = COALESCE(?, graded_at) WHERE id = ?')
      .run(summary ?? null, plan ?? null, files ? JSON.stringify(files) : null, status ?? null, grade ?? null, feedback ?? null, gradedAt ?? null, req.params.id);
    const ts = db.setUpdatedAt();
    res.json({ success: true, updatedAt: ts });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// 8. Products CRUD
app.post('/api/products', (req, res) => {
  try {
    const { id, groupId, name, description, github, demo, video, selfScore, files, submittedAt, submittedBy, grade, feedback, gradedAt } = req.body;
    db.prepare('INSERT INTO products (id, group_id, name, description, github, demo, video, self_score, files, submitted_at, submitted_by, grade, feedback, graded_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .run(id, groupId, name, description || '', github || '', demo || '', video || '', selfScore ?? null, files ? (typeof files === 'string' ? files : JSON.stringify(files)) : '[]', submittedAt || new Date().toISOString(), submittedBy || '', grade ?? null, feedback ?? null, gradedAt ?? null);
    const ts = db.setUpdatedAt();
    res.json({ success: true, updatedAt: ts });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

app.put('/api/products/:id', (req, res) => {
  try {
    const { name, description, github, demo, video, selfScore, files, grade, feedback, gradedAt } = req.body;
    db.prepare('UPDATE products SET name = COALESCE(?, name), description = COALESCE(?, description), github = COALESCE(?, github), demo = COALESCE(?, demo), video = COALESCE(?, video), self_score = COALESCE(?, self_score), files = COALESCE(?, files), grade = COALESCE(?, grade), feedback = COALESCE(?, feedback), graded_at = COALESCE(?, graded_at) WHERE id = ?')
      .run(name ?? null, description ?? null, github ?? null, demo ?? null, video ?? null, selfScore ?? null, files ? (typeof files === 'string' ? files : JSON.stringify(files)) : null, grade ?? null, feedback ?? null, gradedAt ?? null, req.params.id);
    const ts = db.setUpdatedAt();
    res.json({ success: true, updatedAt: ts });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// 9. Grades CRUD
app.post('/api/grades', (req, res) => {
  try {
    const { groupId, processScore, midtermScore, finalScore, totalScore, note, gradedBy, gradedAt } = req.body;
    const exists = db.prepare('SELECT group_id FROM grades WHERE group_id = ?').get(groupId);
    if (exists) {
      db.prepare('UPDATE grades SET process_score = ?, midterm_score = ?, final_score = ?, total_score = ?, note = ?, graded_by = ?, graded_at = ? WHERE group_id = ?')
        .run(processScore ?? null, midtermScore ?? null, finalScore ?? null, totalScore ?? null, note ?? '', gradedBy ?? '', gradedAt || new Date().toISOString(), groupId);
    } else {
      db.prepare('INSERT INTO grades (group_id, process_score, midterm_score, final_score, total_score, note, graded_by, graded_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
        .run(groupId, processScore ?? null, midtermScore ?? null, finalScore ?? null, totalScore ?? null, note ?? '', gradedBy ?? '', gradedAt || new Date().toISOString());
    }
    const ts = db.setUpdatedAt();
    res.json({ success: true, updatedAt: ts });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// 9b. Sản phẩm Demo & Trao đổi 2 chiều (Thầy <-> Nhóm)
app.post('/api/demos', (req, res) => {
  try {
    const { id, groupId, demoUrl, repoUrl, title, status, updatedAt, updatedBy } = req.body;
    if (!groupId) return res.status(400).json({ success: false, message: 'Thiếu groupId' });
    const now = updatedAt || new Date().toISOString();
    const exists = db.prepare('SELECT id FROM demos WHERE group_id = ?').get(groupId);
    if (exists) {
      db.prepare('UPDATE demos SET demo_url = ?, repo_url = ?, title = ?, status = ?, updated_at = ?, updated_by = ? WHERE group_id = ?')
        .run(demoUrl || '', repoUrl || '', title || '', status || 'pending', now, updatedBy || '', groupId);
    } else {
      db.prepare('INSERT INTO demos (id, group_id, demo_url, repo_url, title, status, updated_at, updated_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
        .run(id || ('demo_' + Date.now()), groupId, demoUrl || '', repoUrl || '', title || '', status || 'pending', now, updatedBy || '');
    }
    const ts = db.setUpdatedAt();
    res.json({ success: true, updatedAt: ts });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

app.post('/api/demos/comments', (req, res) => {
  try {
    const { id, groupId, authorId, authorName, authorRole, content, actionType, newStatus, createdAt } = req.body;
    if (!groupId || !content) return res.status(400).json({ success: false, message: 'Thiếu thông tin bình luận' });
    const now = createdAt || new Date().toISOString();
    db.prepare('INSERT INTO demo_comments (id, group_id, author_id, author_name, author_role, content, action_type, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .run(id || ('dc_' + Date.now()), groupId, authorId || '', authorName || '', authorRole || 'sinhvien', content, actionType || 'comment', now);

    if (newStatus) {
      const exists = db.prepare('SELECT id FROM demos WHERE group_id = ?').get(groupId);
      if (exists) {
        db.prepare('UPDATE demos SET status = ?, updated_at = ? WHERE group_id = ?').run(newStatus, now, groupId);
      } else {
        db.prepare('INSERT INTO demos (id, group_id, demo_url, repo_url, title, status, updated_at, updated_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
          .run('demo_' + Date.now(), groupId, '', '', '', newStatus, now, authorId || '');
      }
    }
    const ts = db.setUpdatedAt();
    res.json({ success: true, updatedAt: ts });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// 10. Upload file
app.post('/api/upload', upload.array('files', 10), (req, res) => {
  try {
    if (!req.files || req.files.length === 0) {
      return res.status(400).json({ success: false, message: 'Chưa chọn file nào' });
    }
    const savedFiles = req.files.map(f => ({
      originalName: f.originalname,
      fileName: f.filename,
      size: f.size,
      path: `/uploads/${f.filename}`,
      type: path.extname(f.originalname).replace('.', '').toLowerCase()
    }));
    res.json({ success: true, files: savedFiles });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// Route mặc định
app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'index.html'));
});

// Khởi chạy server
function getLocalIP() {
  const interfaces = os.networkInterfaces();
  for (const name of Object.keys(interfaces)) {
    for (const iface of interfaces[name]) {
      if (iface.family === 'IPv4' && !iface.internal) {
        return iface.address;
      }
    }
  }
  return 'localhost';
}

app.listen(PORT, '0.0.0.0', () => {
  const localIP = getLocalIP();
  console.log('═══════════════════════════════════════════════════════════');
  console.log('   🚀 HỆ THỐNG KTPMUD ĐANG CHẠY VỚI SQLITE DATABASE!');
  console.log('═══════════════════════════════════════════════════════════');
  console.log(`   🌐 Trên máy của bạn   : http://localhost:${PORT}`);
  console.log(`   👥 Bạn bè cùng Wi-Fi  : http://${localIP}:${PORT}`);
  console.log(`   🗄️ Database SQLite    : ${path.join(__dirname, 'database.sqlite')}`);
  console.log(`   📁 Thư mục uploads    : ${uploadsDir}`);
  console.log('   💡 Nhấn Ctrl + C để dừng server');
  console.log('═══════════════════════════════════════════════════════════');

  // Tự động Keep-Alive ping mỗi 10 phút trên Render để hạn chế ngủ đông
  const externalUrl = process.env.RENDER_EXTERNAL_URL || 'https://ktpm-gwde.onrender.com';
  if (process.env.RENDER || process.env.RENDER_EXTERNAL_URL) {
    setInterval(() => {
      fetch(`${externalUrl}/api/health`).catch(() => {});
    }, 10 * 60 * 1000);
  }
});

