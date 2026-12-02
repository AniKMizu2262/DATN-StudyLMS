"use strict";

const crypto = require("crypto");
const pool = require("../config/database");

const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const CODE_LENGTH = 10;

function parseId(value) {
  if (typeof value === "number") {
    return Number.isSafeInteger(value) && value > 0 ? value : null;
  }

  if (typeof value !== "string" || !/^[1-9]\d*$/.test(value)) {
    return null;
  }

  const id = Number(value);
  return Number.isSafeInteger(id) ? id : null;
}

function httpError(status, message) {
  const error = new Error(message);
  error.statusCode = status;
  return error;
}

function sendError(res, error, operation) {
  if (!error.statusCode) {
    console.error(`[CLASSES ${operation}]`, error);
  }

  if (error.code === "ER_DUP_ENTRY") {
    return res.status(409).json({
      success: false,
      message: "Dữ liệu đã tồn tại",
    });
  }

  return res.status(error.statusCode || 500).json({
    success: false,
    message: error.statusCode
      ? error.message
      : "Không thể xử lý yêu cầu lớp học",
  });
}

function newInviteCode() {
  let code = "";

  for (let i = 0; i < CODE_LENGTH; i += 1) {
    code += CODE_ALPHABET[
      crypto.randomInt(CODE_ALPHABET.length)
    ];
  }

  return code;
}

// ======================================================
// KIỂM TRA LỚP VÀ QUYỀN TRUY CẬP
// ======================================================

async function loadClass(classId) {
  const [rows] = await pool.query(
    `SELECT
       c.class_id,
       c.subject_id,
       s.subject_code,
       s.subject_name,
       c.class_name,
       c.description,
       c.status,
       c.created_by,
       c.invite_enabled,
       c.created_at,
       c.updated_at
     FROM classes c
     INNER JOIN subjects s
       ON s.subject_id = c.subject_id
     WHERE c.class_id = ?
     LIMIT 1`,
    [classId]
  );

  return rows[0] || null;
}

async function canManageClass(classId, user) {
  if (user?.role === "ADMIN") {
    return true;
  }

  if (user?.role !== "TEACHER") {
    return false;
  }

  // Giảng viên phải đồng thời:
  // - Được phân công quản lý lớp.
  // - Vẫn được phân công phụ trách môn học.
  const [rows] = await pool.query(
    `SELECT 1
     FROM classes c
     INNER JOIN class_teachers ct
       ON ct.class_id = c.class_id
       AND ct.teacher_id = ?
     INNER JOIN subject_teachers st
       ON st.subject_id = c.subject_id
       AND st.teacher_id = ?
     WHERE c.class_id = ?
     LIMIT 1`,
    [user.userId, user.userId, classId]
  );

  return rows.length > 0;
}

async function canViewClass(classId, user) {
  if (await canManageClass(classId, user)) {
    return true;
  }

  if (user?.role !== "STUDENT") {
    return false;
  }

  const [rows] = await pool.query(
    `SELECT 1
     FROM class_enrollments
     WHERE class_id = ?
       AND student_id = ?
     LIMIT 1`,
    [classId, user.userId]
  );

  return rows.length > 0;
}

// ======================================================
// GET /api/classes/mine
// ======================================================

async function getMyClasses(req, res) {
  try {
    const role = req.user?.role;

    let join = "";
    let params = [];

    if (role === "TEACHER") {
      join = `
        INNER JOIN class_teachers ct
          ON ct.class_id = c.class_id
          AND ct.teacher_id = ?
        INNER JOIN subject_teachers st
          ON st.subject_id = c.subject_id
          AND st.teacher_id = ?
      `;

      params = [
        req.user.userId,
        req.user.userId,
      ];
    } else if (role === "STUDENT") {
      join = `
        INNER JOIN class_enrollments ce
          ON ce.class_id = c.class_id
          AND ce.student_id = ?
      `;

      params = [req.user.userId];
    } else if (role !== "ADMIN") {
      throw httpError(
        403,
        "Bạn không có quyền xem danh sách lớp"
      );
    }

    const [rows] = await pool.query(
      `SELECT
         c.class_id,
         c.subject_id,
         s.subject_code,
         s.subject_name,
         c.class_name,
         c.description,
         c.status,
         c.created_at,

         (
           SELECT COUNT(*)
           FROM class_enrollments ce2
           WHERE ce2.class_id = c.class_id
         ) AS student_count,

         (
           SELECT COUNT(*)
           FROM class_teachers ct2
           WHERE ct2.class_id = c.class_id
         ) AS teacher_count

       FROM classes c
       INNER JOIN subjects s
         ON s.subject_id = c.subject_id

       ${join}

       ORDER BY
         c.created_at DESC,
         c.class_id DESC`,
      params
    );

    return res.status(200).json({
      success: true,
      data: rows,
    });
  } catch (error) {
    return sendError(res, error, "LIST");
  }
}

// ======================================================
// POST /api/classes
// ======================================================

async function createClass(req, res) {
  let connection;

  try {
    const {
      subject_id,
      class_name,
      description = "",
      teacher_ids,
    } = req.body || {};

    const subjectId = parseId(subject_id);
    const role = req.user?.role;

    const name =
      typeof class_name === "string"
        ? class_name.trim()
        : "";

    if (
      role !== "ADMIN" &&
      role !== "TEACHER"
    ) {
      throw httpError(
        403,
        "Bạn không có quyền tạo lớp"
      );
    }

    if (
      !subjectId ||
      !name ||
      name.length > 150 ||
      typeof description !== "string" ||
      description.trim().length > 2000
    ) {
      throw httpError(
        400,
        "Thông tin môn học, tên lớp hoặc mô tả không hợp lệ"
      );
    }

    let teachers;

    if (role === "TEACHER") {
      if (teacher_ids !== undefined) {
        throw httpError(
          403,
          "Giảng viên không được tự gán người khác khi tạo lớp"
        );
      }

      teachers = [req.user.userId];
    } else {
      if (
        !Array.isArray(teacher_ids) ||
        teacher_ids.length < 1 ||
        teacher_ids.length > 10
      ) {
        throw httpError(
          400,
          "ADMIN phải chọn từ 1 đến 10 giảng viên phụ trách"
        );
      }

      teachers = teacher_ids.map(parseId);

      if (
        teachers.some((id) => id === null) ||
        new Set(teachers).size !== teachers.length
      ) {
        throw httpError(
          400,
          "Danh sách giảng viên không hợp lệ hoặc bị trùng"
        );
      }
    }

    connection = await pool.getConnection();
    await connection.beginTransaction();

    // Môn học phải tồn tại.
    const [subjects] = await connection.query(
      `SELECT subject_id
       FROM subjects
       WHERE subject_id = ?
       LIMIT 1`,
      [subjectId]
    );

    if (!subjects.length) {
      throw httpError(
        404,
        "Môn học không tồn tại"
      );
    }

    // Tất cả giảng viên phải:
    // - Có role TEACHER.
    // - Có tài khoản đang hoạt động.
    // - Được phân công phụ trách môn.
    const placeholders = teachers
      .map(() => "?")
      .join(", ");

    const [assigned] = await connection.query(
      `SELECT u.user_id
       FROM users u
       INNER JOIN subject_teachers st
         ON st.teacher_id = u.user_id
         AND st.subject_id = ?

       WHERE u.user_id IN (${placeholders})
         AND u.role = 'TEACHER'
         AND u.status = 'ACTIVE'
         AND u.is_active = 1`,
      [subjectId, ...teachers]
    );

    if (assigned.length !== teachers.length) {
      throw httpError(
        403,
        "Có giảng viên chưa được phân công môn hoặc tài khoản không hoạt động"
      );
    }

    // Sinh mã mời ở backend.
    // Nếu mã trùng, thử tạo mã mới.
    let insertedClassId = null;
    let inviteCode = null;

    for (let attempt = 0; attempt < 8; attempt += 1) {
      const code = newInviteCode();

      try {
        const [result] = await connection.query(
          `INSERT INTO classes (
             subject_id,
             class_name,
             description,
             status,
             invite_code,
             invite_enabled,
             created_by
           )
           VALUES (?, ?, ?, 'ACTIVE', ?, 1, ?)`,
          [
            subjectId,
            name,
            description.trim(),
            code,
            req.user.userId,
          ]
        );

        insertedClassId = result.insertId;
        inviteCode = code;
        break;
      } catch (error) {
        if (
          error.code === "ER_DUP_ENTRY" &&
          String(error.sqlMessage || "").includes(
            "uq_classes_invite_code"
          )
        ) {
          continue;
        }

        throw error;
      }
    }

    if (!insertedClassId) {
      throw httpError(
        500,
        "Không thể tạo mã lớp duy nhất"
      );
    }

    // Thêm giảng viên quản lý lớp.
    for (const teacherId of teachers) {
      await connection.query(
        `INSERT INTO class_teachers (
           class_id,
           teacher_id
         )
         VALUES (?, ?)`,
        [insertedClassId, teacherId]
      );
    }

    await connection.commit();

    return res.status(201).json({
      success: true,
      message: "Tạo lớp học thành công",
      data: {
        class_id: insertedClassId,
        subject_id: subjectId,
        class_name: name,
        status: "ACTIVE",
        teacher_ids: teachers,
        invite_code: inviteCode,
        invite_enabled: true,
      },
    });
  } catch (error) {
    if (connection) {
      await connection.rollback().catch(() => {});
    }

    return sendError(res, error, "CREATE");
  } finally {
    if (connection) {
      connection.release();
    }
  }
}

// ======================================================
// GET /api/classes/:id
// ======================================================

async function getClassById(req, res) {
  try {
    const classId = parseId(req.params.id);

    if (!classId) {
      throw httpError(
        400,
        "ID lớp học không hợp lệ"
      );
    }

    const item = await loadClass(classId);

    if (!item) {
      throw httpError(
        404,
        "Không tìm thấy lớp học"
      );
    }

    if (!(await canViewClass(classId, req.user))) {
      throw httpError(
        403,
        "Bạn chưa có quyền truy cập lớp này"
      );
    }

    // Không trả mã mời qua API xem lớp thông thường.
    delete item.invite_enabled;

    const [teachers] = await pool.query(
      `SELECT
         u.user_id,
         u.full_name
       FROM class_teachers ct
       INNER JOIN users u
         ON u.user_id = ct.teacher_id
       WHERE ct.class_id = ?
       ORDER BY
         u.full_name ASC,
         u.user_id ASC`,
      [classId]
    );

    return res.status(200).json({
      success: true,
      data: {
        ...item,
        teachers,
      },
    });
  } catch (error) {
    return sendError(res, error, "DETAIL");
  }
}

// ======================================================
// POST /api/classes/join
// ======================================================

async function joinClass(req, res) {
  let connection;

  try {
    if (req.user?.role !== "STUDENT") {
      throw httpError(
        403,
        "Chỉ sinh viên mới được tham gia lớp bằng mã"
      );
    }

    const inviteCode =
      typeof req.body?.invite_code === "string"
        ? req.body.invite_code.trim().toUpperCase()
        : "";

    const codePattern = new RegExp(
      `^[${CODE_ALPHABET}]{${CODE_LENGTH}}$`
    );

    if (!codePattern.test(inviteCode)) {
      throw httpError(
        400,
        "Mã mời phải gồm 10 ký tự hợp lệ"
      );
    }

    connection = await pool.getConnection();
    await connection.beginTransaction();

    const [rows] = await connection.query(
      `SELECT
         class_id,
         status,
         invite_enabled
       FROM classes
       WHERE invite_code = ?
       LIMIT 1
       FOR UPDATE`,
      [inviteCode]
    );

    if (
      !rows.length ||
      rows[0].status !== "ACTIVE" ||
      !rows[0].invite_enabled
    ) {
      throw httpError(
        404,
        "Mã mời không đúng hoặc đã bị vô hiệu hóa"
      );
    }

    const classId = rows[0].class_id;

    const [exists] = await connection.query(
      `SELECT 1
       FROM class_enrollments
       WHERE class_id = ?
         AND student_id = ?
       LIMIT 1`,
      [classId, req.user.userId]
    );

    if (exists.length) {
      throw httpError(
        409,
        "Bạn đã tham gia lớp học này"
      );
    }

    await connection.query(
      `INSERT INTO class_enrollments (
         class_id,
         student_id
       )
       VALUES (?, ?)`,
      [classId, req.user.userId]
    );

    await connection.commit();

    return res.status(201).json({
      success: true,
      message: "Tham gia lớp học thành công",
      data: {
        class_id: classId,
      },
    });
  } catch (error) {
    if (connection) {
      await connection.rollback().catch(() => {});
    }

    return sendError(res, error, "JOIN");
  } finally {
    if (connection) {
      connection.release();
    }
  }
}

// ======================================================
// GET /api/classes/:id/invite
// ======================================================

async function getInvite(req, res) {
  try {
    const classId = parseId(req.params.id);

    if (!classId) {
      throw httpError(
        400,
        "ID lớp học không hợp lệ"
      );
    }

    const item = await loadClass(classId);

    if (!item) {
      throw httpError(
        404,
        "Không tìm thấy lớp học"
      );
    }

    if (!(await canManageClass(classId, req.user))) {
      throw httpError(
        403,
        "Bạn không được quản lý mã mời lớp này"
      );
    }

    const [rows] = await pool.query(
      `SELECT invite_code, invite_enabled
       FROM classes
       WHERE class_id = ?`,
      [classId]
    );

    return res.status(200).json({
      success: true,
      data: {
        class_id: classId,
        invite_code: rows[0].invite_code,
        invite_enabled: Boolean(
          rows[0].invite_enabled
        ),
      },
    });
  } catch (error) {
    return sendError(res, error, "INVITE");
  }
}

// ======================================================
// POST /api/classes/:id/invite/regenerate
// ======================================================

async function rotateInvite(req, res) {
  try {
    const classId = parseId(req.params.id);

    if (!classId) {
      throw httpError(
        400,
        "ID lớp học không hợp lệ"
      );
    }

    const item = await loadClass(classId);

    if (!item) {
      throw httpError(
        404,
        "Không tìm thấy lớp học"
      );
    }

    if (!(await canManageClass(classId, req.user))) {
      throw httpError(
        403,
        "Bạn không được đổi mã mời của lớp này"
      );
    }

    if (item.status !== "ACTIVE") {
      throw httpError(
        409,
        "Lớp đã lưu trữ, không thể đổi mã mời"
      );
    }

    for (let i = 0; i < 8; i += 1) {
      const code = newInviteCode();

      try {
        await pool.query(
          `UPDATE classes
           SET invite_code = ?
           WHERE class_id = ?`,
          [code, classId]
        );

        return res.status(200).json({
          success: true,
          message:
            "Đã tạo mã mời mới; mã cũ hết hiệu lực",
          data: {
            class_id: classId,
            invite_code: code,
            invite_enabled: Boolean(
              item.invite_enabled
            ),
          },
        });
      } catch (error) {
        if (error.code === "ER_DUP_ENTRY") {
          continue;
        }

        throw error;
      }
    }

    throw httpError(
      500,
      "Không thể sinh mã mời mới"
    );
  } catch (error) {
    return sendError(res, error, "ROTATE");
  }
}

// ======================================================
// PATCH /api/classes/:id/invite
// ======================================================

async function setInviteEnabled(req, res) {
  try {
    const classId = parseId(req.params.id);

    if (
      !classId ||
      typeof req.body?.enabled !== "boolean"
    ) {
      throw httpError(
        400,
        "ID lớp hoặc giá trị enabled không hợp lệ"
      );
    }

    const item = await loadClass(classId);

    if (!item) {
      throw httpError(
        404,
        "Không tìm thấy lớp học"
      );
    }

    if (!(await canManageClass(classId, req.user))) {
      throw httpError(
        403,
        "Bạn không được thay đổi mã mời lớp này"
      );
    }

    if (
      item.status !== "ACTIVE" &&
      req.body.enabled
    ) {
      throw httpError(
        409,
        "Không thể bật mã mời của lớp đã lưu trữ"
      );
    }

    await pool.query(
      `UPDATE classes
       SET invite_enabled = ?
       WHERE class_id = ?`,
      [
        req.body.enabled ? 1 : 0,
        classId,
      ]
    );

    return res.status(200).json({
      success: true,
      message: "Đã cập nhật trạng thái mã mời",
      data: {
        class_id: classId,
        invite_enabled: req.body.enabled,
      },
    });
  } catch (error) {
    return sendError(res, error, "TOGGLE INVITE");
  }
}

// ======================================================
// PATCH /api/classes/:id/status
// ======================================================

async function updateClassStatus(req, res) {
  try {
    const classId = parseId(req.params.id);
    const status = req.body?.status;

    if (
      !classId ||
      !["ACTIVE", "ARCHIVED"].includes(status)
    ) {
      throw httpError(
        400,
        "ID lớp hoặc trạng thái không hợp lệ"
      );
    }

    const item = await loadClass(classId);

    if (!item) {
      throw httpError(
        404,
        "Không tìm thấy lớp học"
      );
    }

    if (!(await canManageClass(classId, req.user))) {
      throw httpError(
        403,
        "Bạn không được cập nhật lớp này"
      );
    }

    await pool.query(
      `UPDATE classes
       SET status = ?
       WHERE class_id = ?`,
      [status, classId]
    );

    return res.status(200).json({
      success: true,
      message: "Cập nhật trạng thái lớp thành công",
      data: {
        class_id: classId,
        status,
      },
    });
  } catch (error) {
    return sendError(res, error, "STATUS");
  }
}

// ======================================================
// GET /api/classes/:id/students
// ======================================================

async function getStudents(req, res) {
  try {
    const classId = parseId(req.params.id);

    if (!classId) {
      throw httpError(
        400,
        "ID lớp học không hợp lệ"
      );
    }

    const item = await loadClass(classId);

    if (!item) {
      throw httpError(
        404,
        "Không tìm thấy lớp học"
      );
    }

    if (!(await canManageClass(classId, req.user))) {
      throw httpError(
        403,
        "Bạn không được xem danh sách sinh viên lớp này"
      );
    }

    const [rows] = await pool.query(
      `SELECT
         u.user_id,
         u.full_name,
         u.email,
         ce.joined_at
       FROM class_enrollments ce
       INNER JOIN users u
         ON u.user_id = ce.student_id
       WHERE ce.class_id = ?
       ORDER BY
         ce.joined_at ASC,
         u.user_id ASC`,
      [classId]
    );

    return res.status(200).json({
      success: true,
      data: rows,
    });
  } catch (error) {
    return sendError(res, error, "STUDENTS");
  }
}

// ======================================================
// EXPORT
// ======================================================

module.exports = {
  getMyClasses,
  createClass,
  getClassById,
  joinClass,
  getInvite,
  rotateInvite,
  setInviteEnabled,
  updateClassStatus,
  getStudents,
};