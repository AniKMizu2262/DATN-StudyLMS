
"use strict";

const fs = require("fs");
const path = require("path");
const os = require("os");

// ======================================================
// KDOCUMENT | DAY21 - FRONTEND INTEGRATION
//
// Chạy tại thư mục gốc dự án:
//
// node .\Day21_Integrate.js
//
// Cập nhật:
// 1. AppLayout.tsx
// 2. RoleDashboard.tsx
// 3. App.tsx
//
// Không thay:
// - SubjectsPage.tsx
// - SourcePreview.tsx
// - api.ts
// - Backend / MySQL
//
// Kiểm tra toàn bộ đoạn cần sửa trước khi ghi.
// Lưu backup của các file cũ ngoài repository.
// ======================================================

const root = process.cwd();

const backupDir = path.join(
  os.tmpdir(),
  "Kdocument-Day21-Backup"
);

// ======================================================
// [01] DANH SÁCH CẬP NHẬT
// ======================================================

const tasks = [
  {
    file: "frontend/src/components/layout/AppLayout.tsx",

    edits: [
      [
        '  | "subjects";',

        '  | "subjects"\n' +
          '  | "documents"\n' +
          '  | "review";',
      ],

      [
        '      label: "Quản lý tài liệu",\n' +
          '      icon: "folder_open",\n' +
          "    },",

        '      label: "Quản lý tài liệu",\n' +
          '      icon: "folder_open",\n' +
          '      page: "documents",\n' +
          "    },",
      ],

      [
        '      label: "Kiểm duyệt",\n' +
          '      icon: "fact_check",\n' +
          "    },",

        '      label: "Kiểm duyệt",\n' +
          '      icon: "fact_check",\n' +
          '      page: "review",\n' +
          "    },",
      ],

      [
        '      label: "Tài liệu dùng chung",\n' +
          '      icon: "folder_shared",\n' +
          "    },",

        '      label: "Tài liệu dùng chung",\n' +
          '      icon: "folder_shared",\n' +
          '      page: "documents",\n' +
          "    },",
      ],

      [
        '    case "subjects":\n' +
          '      return role === "TEACHER"\n' +
          '        ? "Môn học phụ trách"\n' +
          '        : "Danh sách môn học";',

        '    case "subjects":\n' +
          '      return role === "TEACHER"\n' +
          '        ? "Môn học phụ trách"\n' +
          '        : "Danh sách môn học";\n' +
          "\n" +
          '    case "documents":\n' +
          '      return role === "ADMIN"\n' +
          '        ? "Tài liệu dùng chung"\n' +
          '        : "Quản lý tài liệu";\n' +
          "\n" +
          '    case "review":\n' +
          '      return "Kiểm duyệt học liệu";',
      ],
    ],
  },

  {
    file: "frontend/src/pages/RoleDashboard.tsx",

    edits: [
      [
        '                title: "Môn học phụ trách",\n' +
          "                description:\n" +
          '                    "Xem các môn học được phân công giảng dạy.",\n' +
          '                icon: "school"',

        '                title: "Môn học phụ trách",\n' +
          "                description:\n" +
          '                    "Xem các môn học được phân công giảng dạy.",\n' +
          '                icon: "school",\n' +
          '                page: "subjects"',
      ],

      [
        '                title: "Quản lý tài liệu",\n' +
          "                description:\n" +
          '                    "Tải lên, chỉnh sửa và kiểm duyệt học liệu.",\n' +
          '                icon: "fact_check"',

        '                title: "Quản lý tài liệu",\n' +
          "                description:\n" +
          '                    "Tải lên và xử lý PDF thành nguồn học liệu RAG.",\n' +
          '                icon: "folder_open",\n' +
          '                page: "documents"',
      ],

      [
        '                title: "Trợ lý Kdocument AI",\n' +
          "                description:\n" +
          '                    "Hỏi đáp theo tài liệu thuộc quyền truy cập.",',

        '                title: "Kiểm duyệt",\n' +
          "                description:\n" +
          '                    "Duyệt tài liệu trước khi xử lý RAG.",\n' +
          '                icon: "fact_check",\n' +
          '                page: "review"\n' +
          "            },\n" +
          "            {\n" +
          '                title: "Trợ lý Kdocument AI",\n' +
          "                description:\n" +
          '                    "Hỏi đáp theo tài liệu thuộc quyền truy cập.",',
      ],
    ],
  },

  {
    file: "frontend/src/App.tsx",

    edits: [
      [
        'import SubjectsPage from "./pages/SubjectsPage";',

        'import SubjectsPage from "./pages/SubjectsPage";\n' +
          'import DocumentsPage from "./pages/DocumentsPage";',
      ],

      [
        "    const canUseAi =\n" +
          '        session?.user.role === "STUDENT" ||\n' +
          '        session?.user.role === "TEACHER";',

        "    const canUseAi =\n" +
          '        session?.user.role === "STUDENT" ||\n' +
          '        session?.user.role === "TEACHER";\n' +
          "\n" +
          "    const canManageDocuments =\n" +
          '        session?.user.role === "TEACHER" ||\n' +
          '        session?.user.role === "ADMIN";',
      ],

      [
        '        if (page === "ai" && !canUseAi) {\n' +
          "            return;\n" +
          "        }\n" +
          "\n" +
          "        setActivePage(page);",

        '        if (page === "ai" && !canUseAi) {\n' +
          "            return;\n" +
          "        }\n" +
          "\n" +
          "        if (\n" +
          '            (page === "documents" || page === "review") &&\n' +
          "            !canManageDocuments\n" +
          "        ) {\n" +
          "            return;\n" +
          "        }\n" +
          "\n" +
          "        setActivePage(page);",
      ],

      [
        "        const currentPage: AppPage =\n" +
          '            activePage === "ai" && !canUseAi\n' +
          '                ? "dashboard"\n' +
          "                : activePage;",

        "        const currentPage: AppPage =\n" +
          '            (activePage === "ai" && !canUseAi) ||\n' +
          "            ((activePage === \"documents\" ||\n" +
          '              activePage === "review") &&\n' +
          "              !canManageDocuments)\n" +
          '                ? "dashboard"\n' +
          "                : activePage;",
      ],

      [
        ") : (\n" +
          "    // [03] Trang tổng quan mặc định",

        ') : (currentPage === "documents" ||\n' +
          '     currentPage === "review") && canManageDocuments ? (\n' +
          "    <DocumentsPage\n" +
          "        token={token}\n" +
          "        role={user.role}\n" +
          '        mode={currentPage === "review" ? "review" : "documents"}\n' +
          "    />\n" +
          "\n" +
          ") : (\n" +
          "    // [03] Trang tổng quan mặc định",
      ],
    ],
  },
];

// ======================================================
// [02] KIỂM TRA TẤT CẢ FILE TRƯỚC KHI SỬA
// ======================================================

try {
  const staged = [];

  for (const task of tasks) {
    const filePath = path.join(
      root,
      task.file
    );

    if (!fs.existsSync(filePath)) {
      throw new Error(
        `Không tìm thấy ${task.file}`
      );
    }

    const original = fs.readFileSync(
      filePath,
      "utf8"
    );

    const lineEnding = original.includes("\r\n")
      ? "\r\n"
      : "\n";

    let updated = original.replace(
      /\r\n/g,
      "\n"
    );

    for (const [before, after] of task.edits) {
      // Đã cập nhật rồi thì bỏ qua.
      if (updated.includes(after)) {
        continue;
      }

      const count =
        updated.split(before).length - 1;

      if (count !== 1) {
        throw new Error(
          `Cần kiểm tra lại ${task.file}: ` +
            `tìm thấy ${count} vị trí thay vì 1. ` +
            "Chưa ghi file nào."
        );
      }

      updated = updated.replace(
        before,
        after
      );
    }

    staged.push({
      task,
      original,
      updated: updated.replace(
        /\n/g,
        lineEnding
      ),
    });
  }

  // ====================================================
  // [03] KIỂM TRA FILE TRANG MỚI
  // ====================================================

  for (const file of [
    "frontend/src/pages/DocumentsPage.tsx",
    "frontend/src/pages/DocumentsPage.css",
  ]) {
    if (
      !fs.existsSync(
        path.join(root, file)
      )
    ) {
      throw new Error(
        `Chưa tạo ${file}. Chưa ghi file nào.`
      );
    }
  }

  // ====================================================
  // [04] BACKUP VÀ GHI FILE
  // ====================================================

  fs.mkdirSync(backupDir, {
    recursive: true,
  });

  for (const {
    task,
    original,
    updated,
  } of staged) {
    const backup = path.join(
      backupDir,
      task.file.replace(
        /[\\/]/g,
        "__"
      )
    );

    // Không ghi đè backup gốc nếu chạy script lại.
    if (!fs.existsSync(backup)) {
      fs.writeFileSync(
        backup,
        original,
        "utf8"
      );
    }

    fs.writeFileSync(
      path.join(root, task.file),
      updated,
      "utf8"
    );

    console.log(
      "DAY21 OK:",
      task.file
    );
  }

  console.log(
    "Đã nối menu, dashboard và router."
  );

  console.log(
    "Backup:",
    backupDir
  );
} catch (error) {
  console.error(
    "DAY21 ERROR:",
    error.message
  );

  process.exitCode = 1;
}
