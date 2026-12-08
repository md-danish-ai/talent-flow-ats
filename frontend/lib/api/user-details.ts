import { api } from "./base";
import { ENDPOINTS } from "./endpoints";
import { BASE_URL, type ApiRequestOptions } from "./client";
import { UserDetails } from "@types";

export const addUserDetails = (data: UserDetails) =>
  api.post<UserDetails>(ENDPOINTS.USER_DETAILS.ADD, data);

export const updateUserDetails = (data: UserDetails) =>
  api.put<UserDetails>(ENDPOINTS.USER_DETAILS.UPDATE, data);

export const getUserDetailsById = (
  id: string | number,
  options?: Pick<ApiRequestOptions, "cookies">,
) => api.get<UserDetails>(ENDPOINTS.USER_DETAILS.GET_BY_ID(id), options);

export interface ExportUserDetailsExcelParams {
  user_id?: number;
  search?: string;
  department_id?: number;
  test_level_id?: number;
  status?: string;
  date_from?: string;
  date_to?: string;
  fallbackFilename?: string;
}

export async function downloadUserDetailsExcel(
  params: ExportUserDetailsExcelParams = {},
): Promise<void> {
  const authRow = document.cookie
    .split(";")
    .find((r) => r.trim().startsWith("auth_token="));
  let token = authRow ? authRow.trim().substring("auth_token=".length) : "";
  token = token.replace(/^"|"$/g, "").replace(/^%22|%22$/g, "");
  try {
    token = decodeURIComponent(token);
  } catch {
    /* keep raw */
  }

  const queryParams = new URLSearchParams();
  if (params.user_id !== undefined) {
    queryParams.append("user_id", String(params.user_id));
  }
  if (params.search) queryParams.append("search", params.search);
  if (params.department_id !== undefined) {
    queryParams.append("department_id", String(params.department_id));
  }
  if (params.test_level_id !== undefined) {
    queryParams.append("test_level_id", String(params.test_level_id));
  }
  if (params.status) queryParams.append("status", params.status);
  if (params.date_from) queryParams.append("date_from", params.date_from);
  if (params.date_to) queryParams.append("date_to", params.date_to);

  const qs = queryParams.toString();
  const urlPath = qs
    ? `${BASE_URL}${ENDPOINTS.USER_DETAILS.EXPORT_EXCEL}?${qs}`
    : `${BASE_URL}${ENDPOINTS.USER_DETAILS.EXPORT_EXCEL}`;

  const res = await fetch(urlPath, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) {
    throw new Error("Excel export failed");
  }

  const blob = await res.blob();
  const objectUrl = URL.createObjectURL(blob);

  const contentDisposition = res.headers.get("content-disposition");
  let filename = params.fallbackFilename || "users_details_export.xlsx";
  if (contentDisposition) {
    const match = contentDisposition.match(/filename=["']?([^"';]+)["']?/i);
    if (match && match[1]) {
      filename = match[1];
    }
  }

  const a = document.createElement("a");
  a.href = objectUrl;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(objectUrl);
}
