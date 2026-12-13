
// ======================================================
// KDOCUMENT - DỊCH VỤ GỌI API
// REACT + EXPRESS
//
// Chức năng:
// - Quản lý URL backend cho Local và Production.
// - Gửi request đến backend.
// - Tự động thiết lập Content-Type.
// - Hỗ trợ xác thực bằng JWT.
// - Phân tích JSON và xử lý HTTP Error.
// ======================================================

type ApiOptions = RequestInit & {
  token?: string;
};

// ======================================================
// [01] CẤU HÌNH URL BACKEND
// ======================================================

/**
 * Tạo URL API theo môi trường triển khai.
 *
 * Local:
 *   VITE_API_BASE_URL = ""
 *   => /api/...
 *
 * Production:
 *   VITE_API_BASE_URL = "https://your-backend-domain"
 *   => https://your-backend-domain/api/...
 *
 * Lưu ý:
 * - Không thêm /api vào VITE_API_BASE_URL.
 * - Không để dấu / ở cuối URL là tốt nhất.
 * - Vite chỉ đọc biến môi trường VITE_ tại thời điểm build.
 */
export const apiUrl = (endpoint: string): string => {
  const baseUrl = (import.meta.env.VITE_API_BASE_URL || "").trim()
    .replace(/\/+$/, "");

  const path = `/api${endpoint.startsWith("/") ? endpoint : `/${endpoint}`}`;

  return `${baseUrl}${path}`;
};

// ======================================================
// [02] HÀM GỌI API DÙNG CHUNG
// ======================================================

export const apiRequest = async <T>(
  endpoint: string,
  options: ApiOptions = {}
): Promise<T> => {
  const { token, ...requestOptions } = options;

  // ----------------------------------------------------
  // [03] CHUẨN BỊ HEADERS
  // ----------------------------------------------------

  const headers = new Headers(requestOptions.headers);

  // Tự động đặt JSON Content-Type khi body không phải FormData.
  // FormData cần để trình duyệt tự thiết lập multipart boundary.
  if (
    requestOptions.body != null &&
    !(requestOptions.body instanceof FormData) &&
    !headers.has("Content-Type")
  ) {
    headers.set("Content-Type", "application/json");
  }

  // ----------------------------------------------------
  // [04] XÁC THỰC JWT
  // ----------------------------------------------------

  if (token) {
    headers.set("Authorization", `Bearer ${token}`);
  }

  // ----------------------------------------------------
  // [05] GỬI REQUEST ĐẾN BACKEND
  // ----------------------------------------------------

  const response = await fetch(apiUrl(endpoint), {
    ...requestOptions,
    headers,
  });

  // ----------------------------------------------------
  // [06] ĐỌC VÀ PHÂN TÍCH PHẢN HỒI
  // ----------------------------------------------------

  const responseText = await response.text();

  let data: unknown;

  try {
    data = responseText ? JSON.parse(responseText) : null;
  } catch {
    throw new Error(
      `Backend trả về dữ liệu không hợp lệ (HTTP ${response.status})`
    );
  }

  // ----------------------------------------------------
  // [07] XỬ LÝ HTTP ERROR
  // ----------------------------------------------------

  if (!response.ok) {
    const errorData = data as {
      message?: string;
      error?: string;
    } | null;

    throw new Error(
      errorData?.message ||
        errorData?.error ||
        `Yêu cầu thất bại (HTTP ${response.status})`
    );
  }

  // ----------------------------------------------------
  // [08] TRẢ DỮ LIỆU CHO COMPONENT
  // ----------------------------------------------------

  return data as T;
};
