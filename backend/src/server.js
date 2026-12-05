
"use strict";

const express = require("express");
const cors = require("cors");
require("dotenv").config();

const pool = require("./config/database");

// ======================================================
// IMPORT ROUTERS
// ======================================================

const authRoutes = require("./routes/auth.routes");

const publicRegisterRouter = require(
  "./routes/publicRegister.routes"
);

const passwordResetRouter = require(
  "./routes/passwordReset.routes"
);

const subjectRoutes = require("./routes/subject.routes");

const documentRoutes = require(
  "./routes/document.routes"
);

// Day27 - Quản lý lớp học và mã mời
const classRoutes = require("./routes/class.routes");

const adminUsersRouter = require(
  "./routes/adminUsers.routes"
);

const teacherVerificationRouter = require(
  "./routes/teacherVerification.routes"
);

const profileRouter = require("./routes/profile.routes");

const createRagRouter = require("./routes/rag.routes");

const createChatRouter = require("./routes/chat.routes");

// ======================================================
// IMPORT MIDDLEWARE
// ======================================================

const verifyToken = require(
  "./middleware/auth.middleware"
);

const freshAccountGuard = require(
  "./middleware/freshAccount.middleware"
);

// ======================================================
// INITIALIZE EXPRESS
// ======================================================

const app = express();
const PORT = process.env.PORT || 3000;

// ======================================================
// GLOBAL MIDDLEWARE
// ======================================================

app.use(cors());
app.use(express.json());

// ======================================================
// HEALTH CHECK
// ======================================================

app.get("/api/health", (_req, res) => {
  return res.status(200).json({
    success: true,
    message: "Kdocument API is running",
  });
});

app.get("/api/health/db", async (_req, res) => {
  try {
    const [rows] = await pool.query(
      "SELECT DATABASE() AS database_name, 1 AS connection_test"
    );

    return res.status(200).json({
      success: true,
      message: "MySQL connection successful",
      database: rows[0].database_name,
    });
  } catch (error) {
    console.error(
      "MySQL connection error:",
      error.message
    );

    return res.status(500).json({
      success: false,
      message: "MySQL connection failed",
    });
  }
});

// ======================================================
// ACCOUNT SECURITY
// ======================================================

// Chặn JWT của tài khoản bị khóa hoặc đổi quyền.
app.use("/api", freshAccountGuard);

// Kiểm tra tài khoản trước khi cho phép đăng nhập.
app.post("/api/auth/login", async (req, res, next) => {
  try {
    const email =
      typeof req.body?.email === "string"
        ? req.body.email.trim()
        : "";

    if (email) {
      const [rows] = await pool.query(
        `SELECT is_active
         FROM users
         WHERE email = ?
         LIMIT 1`,
        [email]
      );

      if (
        rows.length > 0 &&
        Number(rows[0].is_active) !== 1
      ) {
        return res.status(403).json({
          success: false,
          message:
            "Tài khoản đã bị vô hiệu hóa. Liên hệ quản trị viên.",
        });
      }
    }

    return next();
  } catch (error) {
    return next(error);
  }
});

// ======================================================
// API ROUTES
// ======================================================

// Đăng ký, đăng nhập và khôi phục mật khẩu
app.use("/api/auth", publicRegisterRouter);
app.use("/api/auth", passwordResetRouter);
app.use("/api/auth", authRoutes);

// Quản lý môn học
app.use("/api/subjects", subjectRoutes);

// Quản lý lớp học - Day27
app.use("/api/classes", classRoutes);

// Quản lý tài liệu
app.use("/api/documents", documentRoutes);

// Quản lý tài khoản
app.use("/api/admin/users", adminUsersRouter);
app.use("/api/admin/overview", require("./routes/adminOverview.routes"));

// RAG
app.use(
  "/api/rag",
  createRagRouter(verifyToken)
);

// Lịch sử hội thoại
app.use(
  "/api/chat",
  createChatRouter(verifyToken)
);

// Xét duyệt giảng viên
app.use(
  "/api/teacher-verifications",
  teacherVerificationRouter
);

// Hồ sơ, ảnh đại diện và đổi mật khẩu
app.use("/api/profile", profileRouter);

// ======================================================
// START SERVER
// ======================================================

app.listen(PORT, () => {
  console.log(
    `Server is running at http://localhost:${PORT}`
  );
});
