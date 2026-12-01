
const express = require("express");
const cors = require("cors");
require("dotenv").config();
const profileRouter = require("./routes/profile.routes");
// DAY25 - XÁC MINH GIẢNG VIÊN
const teacherVerificationRouter =
  require("./routes/teacherVerification.routes");
const pool = require("./config/database");

const authRoutes = require("./routes/auth.routes");
// DAY24 - ĐĂNG KÝ CÔNG KHAI
const publicRegisterRouter =
  require("./routes/publicRegister.routes");
const subjectRoutes = require("./routes/subject.routes");
const documentRoutes = require("./routes/document.routes");

const adminUsersRouter = require(
  "./routes/adminUsers.routes"
);

const createRagRouter = require("./routes/rag.routes");
const createChatRouter = require("./routes/chat.routes");

const verifyToken = require("./middleware/auth.middleware");

const freshAccountGuard = require(
  "./middleware/freshAccount.middleware"
);
const passwordResetRouter =
  require("./routes/passwordReset.routes");
const app = express();
const PORT = process.env.PORT || 3000;

// ======================================================
// MIDDLEWARE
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
// DAY24 - KIỂM TRA JWT VỚI DATABASE
// ======================================================

// Chặn token của tài khoản đã khóa
// hoặc token mang vai trò cũ.
app.use("/api", freshAccountGuard);

// ======================================================
// DAY24 - CHẶN ĐĂNG NHẬP TÀI KHOẢN ĐÃ KHÓA
// ======================================================

// Thực hiện trước login controller hiện tại.
// Không can thiệp vào xác minh mật khẩu.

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

    next();
  } catch (error) {
    next(error);
  }
});

// ======================================================
// ĐĂNG KÝ CÁC NHÓM API
// ======================================================
// DAY24 - ĐĂNG KÝ SINH VIÊN
app.use("/api/auth", publicRegisterRouter);
// DAY24 - QUÊN MẬT KHẨU BẰNG EMAIL OTP
app.use("/api/auth", passwordResetRouter);
app.use("/api/auth", authRoutes);
app.use("/api/subjects", subjectRoutes);
app.use("/api/documents", documentRoutes);

// DAY24 - CRUD tài khoản
app.use("/api/admin/users", adminUsersRouter);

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
// DAY25 - HỒ SƠ VÀ XÉT DUYỆT GIẢNG VIÊN
app.use(
  "/api/teacher-verifications",
  teacherVerificationRouter
);
// DAY25 - Ảnh đại diện và đổi mật khẩu.
app.use("/api/profile", profileRouter);
// ======================================================
// KHỞI CHẠY SERVER
// ======================================================

app.listen(PORT, () => {
  console.log(
    `Server is running at http://localhost:${PORT}`
  );
});
